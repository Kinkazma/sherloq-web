"""Verify Composite provenance after collection, without access to the engine or the model files."""
from lab.codec import need, sha
from .distance import digest

# SHA-256 of each declared tuple, indexed by the NPZ model scalar minus 51.
# Fixed Web 0.35 inventory, independent of any candidate machine's declaration.
# noiseprint/manifest.json  8d1da1f350681f2c354e323c33dba4f73f0cda517334a7bf518d5bd242f10945
# statistics-runtime.json  d81f6132d3c67dd81074567e6e52805478e474052390ba2e495b2e458a158832
KNOWN = (
    "54e9ad97723ecdb39f135bb22fc406b56e69df67eb65140b43b23d6ccc3856a1",  # 51
    "fe179f876119a99736bd674d8b63a890017f53d74ce6751d0db4d764bb57e11e",  # 52
    "7ca34a8037adacfdc87aa4a36d2f1e48331ed6e35c94af98c391e6fdb549d559",  # 53
    "d9c9844fd6cae98bd0341ffcd31ccf656f2de77773891299cc828535773cae93",  # 54
    "929e51a65a41561583784d2e8d7b2ae20b6b030090fbf69e31bf96ff2c8695f2",  # 55
    "91c88052f16c897aacf4640d1fdb43e281cc5e502499f0373d9bfa1ec468f9fa",  # 56
    "1c867835da561bc9afc2428873e54c2d2dadea7450527ab52e58ebf3c2442d45",  # 57
    "80e79a7e1454b8e29121596edf9b812332e3668a14f6456ab5a74e87d3c819d4",  # 58
    "57dc436755e2ec68db8a0fa28e24c5e63d3a10c42b5ef84cc54d6afb0ea00508",  # 59
    "dadb518376506a30ad0c8db4d0062a72146dd9524788fe635235bbe40c751b28",  # 60
    "f891b41e98332506209c1b2e6cdc9e0efa546cd9d4d0fed83c91c9d3f9aee5de",  # 61
    "da4635fbccc23cc74d0354670060f5715a468f181203ca5c7cc88cd1f85ee4d8",  # 62
    "a17e8d284d0cd2149dc2920b1ce072d405ad10c4f5082836b9e2d133b392e053",  # 63
    "d891df2fd1ac6f4fa6f9176c098cb20989352f858fa37ff73a1fbd77151e4266",  # 64
    "79aa52a6e45e0a2b00a47a7c95478f11e7e1ed8dc9d3df3df480cb09814d7002",  # 65
    "3a0bae4991d900218c31e6eb2fc7329972758d07b0c6fde737c704c29cf8dac9",  # 66
    "2346da5f64b3c226885a9d1398c2235829d389cd7348bcfc357623337508a95e",  # 67
    "442689d69cfbaea8843ad1355fb4f2bd103190bad330582faefa33a60349e61b",  # 68
    "07ab4e75c6ba469911de782eb7b9efd6fd926b4374f4aba347c7104316c347db",  # 69
    "d331e715589c42bbd32914f5a67053a49bd0b070d29640bc9b56c7995c876bb1",  # 70
    "3ce38f95eea27b0c10da3b4368e2ef7c1ddb16781954fd6364d85326a011dddf",  # 71
    "be9d379a0301938127dd243a85500a8630bf3686d64e63b64016dc446ba73238",  # 72
    "4d0e180798706e596b034cafa131a0147adc14618443644bb07ff95ab0191502",  # 73
    "73e18ce94b85923169e58cdeb02da333f4daf5be934b48ac7ac0fdcbd6f3ca2a",  # 74
    "ccd9d10ff4fec101f0f739ea2add651e3f7a575c793c04709f85516e84c9e141",  # 75
    "81e99e3dcc9fe0a0a78f3f9e5e1495b1c3e7907eb759f8efa407bebd332c495a",  # 76
    "dff6e34f3ee22f9bd81d2debeea664b58b47097f17d22169223145dc902cfa38",  # 77
    "9df48c1572fd39737693e8f496dc865dfca34decba4e70e7dc88069bc8f659df",  # 78
    "7f5ed9e85addc5072cabe10bd8f20dbfd9f99058e84914f2036211c542306173",  # 79
    "67b31a40072a358746d44a0e43c348e79649f3b9a86ba112f8e85cd803d19a56",  # 80
    "3247cddf7303d48c9ed37f7cc3b72adcc1ae626c85d6f59dd6920c51340d3f8a",  # 81
    "6c700313b73ac362785f0747638a106e0529df876d69d7850e5f1ebe737513da",  # 82
    "f02681727cc801bb29404be88618c73b300aba7a0c49cd2e5c735db942ebf161",  # 83
    "68198516e838c255dbe95da8ea893a9680f0f981704c19619c4a02ab1455631b",  # 84
    "ed7a2ada0edfb734efd19909c2944d1d977c5f953e09ca4a38c4c373ff098d4b",  # 85
    "b363fbebfd1b2be8f26069390017fcba9a5ead49ef1faf9e26283f956df1456c",  # 86
    "9904fcad36056ede0cfcf135c503ab761e253f73acb9040dad95baeddb7c539c",  # 87
    "cde07d95a27995480da1160ead6260f3b885709098b2f91615d26e103b1866b6",  # 88
    "a50a96765e1c08fc86c3c964115d0e4c7e36a010351cacb213a8bc1f1a47406d",  # 89
    "952e44cdb6728c4c5d56b87c40ec9c7c0f39d191ae324d25239ade5f935cfeb6",  # 90
    "f732040c0c6ff86e35f76b864bf1ea2bd4e3b0d2bf6866e259b86e2cd58402fc",  # 91
    "c9c9dcf6fe890ffa449520fa4fc71a296a2deec021076d9f5d629593bf1a5578",  # 92
    "ba109b9427addb1530e6182e0a142326e38ecd2a0ee948f617519d964b8f6466",  # 93
    "ebdb5c35fb37af7d505bef2d99bae161c09fa04c672da2a626153ce68c681e13",  # 94
    "b9d2b84d45339e167aa1266cc90aad77bb342792599c4e06aa1354d8c3c7d0f2",  # 95
    "c99ee52466d73ef06eeb076c36fb32afda85d61e9b683f039a7b28a5c156f0cc",  # 96
    "25acee01d3ccc382a8d39071cde4933fd40fc1e41b767972317847a813787285",  # 97
    "90adc62979a5282be10e40d5c3a7bb1c1503171d856f28bd97dc1cedd84914b8",  # 98
    "95904b6e94fba9547928fa510a87dc105510d55fc543cd11ad7166d96f07c407",  # 99
    "7668597fb6af39a04cd13539f58e8e355fda7271e62a7e8ff61d6f9af0e7dc90",  # 100
    "0e085fc6494359b36746e17adcfaca18e46edb0edff20911dc4689eeb1cf6656",  # 101
)


def composite(out):
    """Admit one observed quality, including automatically selected models."""
    data = out.get("modelIdentity")
    need(data is not None, "missing-composite-identity")
    need(type(data) is dict and set(data) == {"schema", "quality", "weights", "checkpoint",
                                            "statistics", "policy"}
         and data["schema"] == "sherloq.composite-model/1"
         and out.get("modelRequired") is True
         and all(digest(data[k]) for k in ("weights", "checkpoint", "statistics"))
         and data["policy"] == "covariance-floor-v1", "invalid-composite-identity")
    need(type(out.get("params")) is dict, "inconsistent-noiseprint-quality")
    selected, requested = data["quality"], out["params"].get("quality")
    need(type(selected) is int and 51 <= selected <= 101 and type(requested) is int
         and requested in (0, selected), "inconsistent-noiseprint-quality")
    declared = ["noiseprint", selected, data["weights"], data["checkpoint"],
                data["statistics"], data["policy"]]
    need(sha(declared) == out.get("modelSha256") == KNOWN[selected - 51], "unbound-composite-identity")
    files = out.get("files")
    need(type(files) is list and all(type(f) is dict for f in files), "unbound-composite-archive")
    indexes = [i for i, f in enumerate(files) if f.get("ext") == "npz" and f.get("role") == "result"]
    need(len(indexes) == 1 and indexes == [i for i, f in enumerate(files) if "noiseprintQuality" in f],
         "unbound-composite-archive")
    archive = files[indexes[0]]
    need(digest(archive.get("hash")) and type(archive.get("noiseprintQuality")) is int
         and archive["noiseprintQuality"] == selected, "unbound-composite-archive")
    return selected
