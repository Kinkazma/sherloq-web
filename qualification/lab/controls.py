"""Independent native RGBA8 controls, analytic DC patterns and a fixed photographic panel."""
from functools import lru_cache
import hashlib
import math
from .codec import HEX, ROOT, load, need, number, sha


@lru_cache(maxsize=1)
def photo_controls():
    doc = load(ROOT/"plans/photo-controls.json")
    need(doc.get("schema") == "sherloq.native-controls/1" and
         sha(doc.get("controls")) == "d0b66bfdb07b107aa6648f31951b9abffd37f2cbb4e3d7b98beafc9d6d1b185b",
         "Unreviewed photographic control measurements")
    return doc["controls"]


def photo_control(digest, width, height):
    photo = photo_controls().get(digest)
    if photo and (photo["width"], photo["height"]) == (width, height):
        return photo
    return None


JPEG_PHOTO="c2dd0de7c538df8d111e479619b129464d0269d0ae5fd18ca91d33a7fdfea95c"
JPEG_NO_ICC="8c4a6eb16833e3f63dccf2199a0501507d77a4c47e795ee3935179415ca51cd8"


def verify_photo(row,o):
    observed=o.get("photo")
    if not row.get("nativeControl"):
        need("photo" not in o, "Unrequested photo probe")
        return
    expected=photo_control(o["inputSha256"],o["width"],o["height"])
    need(expected and row["nativeControl"]==expected and isinstance(observed,dict) and
         row["operation"] in ("inspection.histogram","noise.planes"),"Unbound photo control")
    count=o["width"]*o["height"]
    def signatures(d):
        need(isinstance(d,dict) and all(HEX.fullmatch(str(d.get(k))) for k in
             ("pixelSha256","lowBit","histogram")),"Missing photo signatures")
        if d["pixelSha256"]==expected["pixelSha256"]:
            need(all(d[k]==expected[k] for k in ("lowBit","histogram")),"Probe differs on identical pixels")

    def distance(d,left,right):
        need(isinstance(d,dict),"Missing photo distance")
        n=number(d.get("changed"),"different pixels",0,count,integer=True)
        peak=number(d.get("maxAbs"),"peak difference",0,255,integer=True)
        l1=number(d.get("l1"),"absolute error",0,3*255*count,integer=True)
        need((n==0)==(peak==0)==(left["pixelSha256"]==right["pixelSha256"]) and
             (n+peak-1 if n else 0)<=l1<=n*3*peak and
             (n or all(left[k]==right[k] for k in ("lowBit","histogram"))),"Impossible colour delta")

    def check(p,digest):
        need(isinstance(p,dict) and p.get("schema")=="sherloq.photo-probe/1"
             and p.get("inputSha256")==digest and p.get("independentLoad") is True
             and p.get("clientDisposed") is True and {"default","none"}<=p.keys(),"Incomplete colour probe")
        signatures(p.get("client"))
        for key in ("default","none"):
            if p[key] is not None:
                signatures(p[key])
                distance(p[key].get("clientDifference"),p["client"],p[key])

    check(observed,o["inputSha256"])
    if o["inputSha256"]==JPEG_PHOTO:
        extra=observed.get("withoutICC")
        check(extra,JPEG_NO_ICC)
        distance(observed.get("clientProfileDifference"),observed["client"],extra["client"])
    else:
        need(not {"withoutICC","clientProfileDifference"}.intersection(observed),"Unexpected ICC probe")
    test=o.get("science") or {}
    if test.get("status")=="PASSED":
        key="lowBit" if row["operation"]=="noise.planes" else "histogram"
        need(observed.get("exportSha256")==expected[key],"Incorrect photo export")
    if test.get("reason")=="native-decoder-divergence":
        need(observed["client"]["pixelSha256"]!=expected["pixelSha256"] and
             HEX.fullmatch(str(observed.get("exportSha256"))),"Missing divergent decoder observation")

# These are file digests, independently pinned by the JPEG entropy tests.
PORTABLE_INPUTS = {
    (1, "jpeg-edit"): "50ea38908aff0250deb629e199313acde750382bb67d6269429ed592b3008d6f",
    (1, "exif-jpeg"): "8759524e88170afb7fa30d0ffd587d2ae9fda136bd836088202ca066e31f66e4",
    (3, "jpeg-edit"): "988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad",
    (3, "exif-jpeg"): "26ae9ff70798d09874dfe2934990d5eeb0eab172faf08836d7f2a71e621516b0",
}
FIXTURE = {digest: key[1] for key, digest in PORTABLE_INPUTS.items()}


@lru_cache(maxsize=2)
def rgba_identity(fixture):
    """Derive 125 × 125 luminance blocks from coordinates without a browser codec."""
    digest = hashlib.sha256(b"1000x1000 rgba8\n")
    for y in range(125):
        scanline = bytearray()
        for x in range(125):
            shift = 49 if fixture == "jpeg-edit" and 59 <= x < 84 and 59 <= y < 84 else 0
            u, v = x - shift, y - shift
            gray = 16 + (3*u + 5*v + (u*v) % 17) % 224
            scanline.extend(bytes((gray, gray, gray, 255))*8)
        digest.update(scanline*8)
    return digest.hexdigest()


def decode_checks(outputs):
    for output in outputs:
        fixture = FIXTURE.get(output.get("inputSha256"))
        observed = output.get("pixelSha256")
        photo = photo_control(output.get("inputSha256"), output.get("width"), output.get("height"))
        if not (fixture or photo) or not observed:
            yield "INCONCLUSIVE"
        else:
            expected = photo["pixelSha256"] if photo else rgba_identity(fixture)
            client=(output.get("photo") or {}).get("client",{}).get("pixelSha256",expected)
            yield "PASSED" if observed == client == expected else "FAILED_NUMERICAL"


def verify_probes(output, canvas=False):
    probes = output.get("decodeProbes", [])
    need([p["conversion"] for p in probes] == ["default","none"], "Incomplete decoder probe")
    extra = output.get("canvasProbes", [])
    need([p["conversion"] for p in extra] == (["rgba-direct", "rgba-bitmap"] if canvas else []),
         "Incomplete or unexpected unencoded control")
    expected = rgba_identity(FIXTURE[output["inputSha256"]])
    for p in probes+extra:
        if p.get("status") == "unavailable":
            need(not ({"pixelSha256","changedPixels","agreesWithProduct"} & set(p)), "Unmeasured decoder")
            continue
        need(p.get("status") == "measured" and HEX.fullmatch(p["pixelSha256"]) and p.get("pixels")==1000000
             and p["agreesWithProduct"] is (output["pixelSha256"] == p["pixelSha256"]),
             "Decoder probe not bound to product output")
        count = number(p.get("changedPixels"),"changed pixels",0,10**6,integer=True)
        alpha = number(p.get("alphaChanged"),"alpha changes",0,count,integer=True)
        maximum = number(p.get("maxAbs"),"maximum error",0,255,integer=True)
        mae = number(p.get("mae"),"mean absolute error",0,maximum)
        rmse = number(p.get("rmse"),"root mean square error",0,maximum)
        need((count==0) == (expected == p["pixelSha256"]) and
             (count==0) == (maximum==alpha==0) and (maximum==0) == (mae==rmse==0) and
             mae <= rmse+1e-10 and rmse**2 <= mae*maximum + 1e-8 and
             math.isfinite(rmse), "Impossible decoder statistics")
        if canvas and p in extra:
            need("flatBlocks" in p, "Missing unencoded control contrast")
        if "flatBlocks" in p:
            b = p["flatBlocks"]
            need(b.get("blocks")==15625 and b.get("pairs")==1750000, "Invalid flat-block population")
            blocks = number(b.get("nonuniformBlocks"), "non-uniform tiles", 0, min(15625,count), integer=True)
            edges = number(b.get("unequalPairs"), "unequal pairs", 0, min(blocks*112,4*count), integer=True)
            number(b.get("nonNeutralPixels"), "non-neutral pixels", 0, count, integer=True)
            maximum_jump = number(b.get("maxNeighborChange"), "neighbor difference", 0, min(255,2*maximum),integer=True)
            need(2*blocks <= edges and (edges==0) == (maximum_jump==0), "Impossible flat-block contrast")
