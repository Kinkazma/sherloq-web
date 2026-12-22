"""Rebuild DinoLizer and DinoLizer Mini from epoch=36_val_loss=0.2130.ckpt.

Run with Python 3.11+, PyTorch, NumPy and ml_dtypes. Passing just the checkpoint
verifies the full conversion in memory. An optional --output creates a new
directory of content-addressed chunks, with shared blocks written once.

DinoLizer: Separating VAE and Diffusion Artifacts in Generative Inpainting Localization
Minh Thong Doi, Vincent Itier, Jan Butora, Jérémie Boulanger and Patrick Bas
https://github.com/anonyme610/dinolizer
https://janbutora.github.io/assets/pdfs/dinolizer.pdf
The Mini layout uses SHERLOQ's weight quantization.
"""
import argparse
import hashlib
import json
from pathlib import Path

CHECKPOINT = "96cb26f2536919d67b75a5aff195b683a1d8590fe596e6f1260ab7950883e2a2"
INDEX = {
    "full": "4339b4eac9909ed772bc52fcfec8d77325a35320fdf89729a8a8885ef27394af",
    "mini": "6cca13e40a5fb45c97d0422f817e761e4a75a0e88c7552c1a41433e0aff09735",
}
ROOT = Path(__file__).resolve().parents[1] / "engine-source/src/dinolizer"


def checked_index(variant):
    raw = (ROOT / variant / "weights.json").read_bytes()
    if hashlib.sha256(raw).hexdigest() != INDEX[variant]:
        raise ValueError(f"{variant} weight index mismatch")
    index = json.loads(raw)
    if index["checkpointSha256"] != CHECKPOINT or len(index["parts"]) != 13:
        raise ValueError(f"{variant} checkpoint mismatch")
    return index["parts"]


def read_weights(path):
    import torch

    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != CHECKPOINT:
            raise ValueError("Unexpected DinoLizer checkpoint")
        stream.seek(0)
        data = torch.load(stream, map_location="cpu", weights_only=True)["state_dict"]
    return {k.removeprefix("net.").replace("model.lora_vit.", ""): v for k, v in data.items()}


def build_block(state, index, spec):
    import ml_dtypes
    import numpy as np

    prefix = f"blocks.{index - 1}." if index else ""
    raw = bytearray(spec["bytes"])
    for name, field in spec["fields"].items():
        value = state[prefix + name].detach().numpy()
        if value.ndim == 4:
            value = value.reshape(768, 588)
        if value.ndim == 2:
            value = value.T
        value = np.ascontiguousarray(value)
        if value.dtype != np.dtype("<f4") or list(value.shape) != field["shape"] or not np.isfinite(value).all():
            raise ValueError(f"Unexpected tensor {prefix}{name}")
        start = field["offsetBytes"] if "offsetBytes" in field else 4 * field["offset"]
        if field.get("quant") == "fp8":
            scale = np.float32(np.max(np.abs(value)) / 448.)
            if scale <= 0:
                raise ValueError(f"Empty quantization range for {name}")
            payload = scale.tobytes() + (value / scale).astype(ml_dtypes.float8_e4m3fn).tobytes()
        else:
            payload = value.tobytes()
        if len(payload) != field.get("sizeBytes", len(payload)) or start + len(payload) > len(raw):
            raise ValueError(f"Unexpected size for {prefix}{name}")
        raw[start:start + len(payload)] = payload
    if hashlib.sha256(raw).hexdigest() != spec["sha256"]:
        raise ValueError(f"Converted block mismatch for {spec['file']}")
    return raw


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--output", type=Path, help="New directory for the verified weight chunks")
    args = parser.parse_args()
    variants = {name: checked_index(name) for name in INDEX}
    state = read_weights(args.checkpoint)
    if args.output:
        args.output.mkdir()
    verified = {}
    for parts in variants.values():
        for i, part in enumerate(parts):
            digest = part["sha256"]
            if digest in verified:
                continue
            block = build_block(state, i, part)
            if args.output:
                with (args.output / (digest + ".bin")).open("xb") as out:
                    out.write(block)
            verified[digest] = len(block)
            del block
    print(json.dumps({"blocks": len(verified), "bytes": sum(verified.values()), "checkpoint": CHECKPOINT}))


if __name__ == "__main__":
    main()
