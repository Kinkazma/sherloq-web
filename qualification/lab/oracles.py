"""Minimum independent checks for each positive scientific scope, verified on import.

These rules check the meaning of receipts. Raw measurements are computed on
the browser side. There is deliberately no "generic OK" for an unknown scope.
"""

from .controls import photo_control

PHOTO_SCOPES = {
    "inspection.histogram": ("photograph/histogram-rgb-luma", "histogram",
                             {"channel": 3, "start": 0, "end": 255}),
    "noise.planes": ("photograph/low-bit-rgb8", "lowBit", {"channel": 0, "bit": 0, "filter": 0}),
}

_FIXED = {
    ("file.digest", "encoded-bytes/sha256"): "source-length sha256",
    ("file.digest", "encoded-bytes/sha1-sha256-sha384-sha512"):
        "source-length sha256 sha-1 sha-384 sha-512",
    ("file.hex", "encoded-bytes/window"): "source-length window-offset window-bytes",
    ("metadata.structure", "exiftool/header-app1-orientation-gps"):
        "untrusted-html jpeg-soi app1-length exif-signature orientation latitude longitude",
    ("metadata.structure", "jpeg/dimensions-orientation-gps"):
        "latitude longitude jpeg image-size orientation",
    ("metadata.location", "exif/gps"): "latitude longitude",
    ("metadata.exiftool", "exif/gps"): "latitude longitude",
    ("metadata.thumbnail", "exif/thumbnail-bytes-dimensions"): "available thumbnail-size thumbnail-bytes",
    ("metadata.thumbnail", "jpeg/absent-exif"): "no-embedded-thumbnail",
    ("metadata.location", "jpeg/absent-exif"): "no-gps no-location-row",
    ("metadata.exiftool", "jpeg/absent-exif"): "no-gps file-headers",
    ("metadata.c2pa", "c2pa/unsigned-control"): "no-manifest no-signature-claim",
    ("inspection.histogram", "histogram/rgb-luma-counts-cumulative-unique"):
        "channel-order unique-colors bins cumulative",
    ("jpeg.multiple", "jpeg/luminance-ac-histograms-and-votes"):
        "jpeg-source dct-steps dct-absolute-histograms vote-accounting",
    ("jpeg.quality", "jpeg/quantization-and-curve-consistency"):
        "quantization-tables integer-sum-of-gray-errors curve-normalization minimum-convention table-minimum",
}
_EXACT = frozenset(("inspection.adjust", "inspection.magnifier", "colors.stats", "noise.planes",
                    "noise.minmax", "colors.space", "ela.bitrate", "pixels.defects", "comparison.image"))


def required_checks(operation, scope, params):
    if operation in PHOTO_SCOPES and scope == PHOTO_SCOPES[operation][0]:
        if params != PHOTO_SCOPES[operation][2]:
            return set()
        checks = {"photo-input-rgba8", "photo-export-sha256"}
        if operation == "inspection.histogram":
            checks.update(("original-sha256", "channel-order"))
        return checks
    if (operation,scope) in _FIXED:
        labels = _FIXED[operation,scope]
        if (operation=="inspection.histogram" and params.get("channel") in range(4) and
                params.get("start")==0 and params.get("end")==255):
            labels += " selected-channel-count selected-channel-mean"
    elif operation in _EXACT and scope in (operation+"/rgb8-json-exact", operation+"/rgb8-export-exact"):
        checks = {"rgb8-and-alpha"}
        if operation=="pixels.defects":
            checks.update(("one-black-pixel","original-sha256"))
        return checks
    elif (operation=="colors.pca" and params.get("mode") in ("distance","project","crossprod")
          and scope=="pca/population-basis-and-"+params["mode"]+
              ("-histogram" if params.get("equalize") else "")+"-rgb8"):
        labels = "population-mean-bgr orthonormal ordered-spectrum population-eigenpairs pca-render-rgb8"
        if params.get("equalize"):
            labels += " pca-cdf-envelope"
    elif operation=="detail.gradient" and (params.get("method"),scope) in (
            ("krawetz","gradient/krawetz-vertical-steps-rgb8"),
            ("sobel","gradient/sobel-vertical-step-directions")):
        labels = "vertical-steps"
    elif operation=="ela.classic" and not params.get("equalization"):
        codec=params.get("recompression")
        if scope=="ela/jpeg-admissible-levels" and not codec:
            labels = "jpeg-quality residual-codes"
        elif (scope=="ela/lossless-png-zero-residual" and codec and
              codec.get("codec")=="png" and codec.get("lossless") is True):
            labels = "lossless-codec residual-codes"
        else:
            return set()
    else:
        return set()
    return {"original-sha256",*labels.split()}


def checked_scope(output):
    s=output.get("science") or {}
    checks=s.get("checks", [])
    required=required_checks(output.get("operation"),s.get("scope"),output.get("params") or {})
    ids={c.get("id") for c in checks}
    if str(s.get("scope")).startswith("photograph/"):
        photo=photo_control(output.get("inputSha256"), output.get("width"), output.get("height"))
        pixel=(output.get("photo") or {}).get("client",{}).get("pixelSha256",output.get("pixelSha256"))
        if not photo or pixel != photo["pixelSha256"] or not required:
            return False
        measured={c.get("id"):(c.get("stats") or {}).get("observed") for c in checks}
        if measured.get("photo-export-sha256") != photo[PHOTO_SCOPES[output["operation"]][1]]:
            return False
    return (s.get("schema")=="sherloq.oracle/1" and s.get("status")=="PASSED" and
            bool(required) and required<=ids and len(ids)==len(checks) and
            all(isinstance(c.get("id"),str) and c["id"] and c.get("ok") is True for c in checks))
