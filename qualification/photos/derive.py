"""Optional independent derivation. Reads the four pinned files, writes only digests."""
from __future__ import annotations

import argparse
import hashlib
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from lab.codec import encode, file_sha, load, need, save, sha


def record(width,height,samples):
    histogram=[0]*1024
    prefix=f"{width}x{height} rgba8\n".encode()
    rgba=hashlib.sha256(prefix)
    plane=hashlib.sha256()
    distinct=set()
    count=0
    for r,g,b in samples:
        y=(9798*r+19235*g+3735*b+16384)//32768
        histogram[r]+=1
        histogram[256+g]+=1
        histogram[512+b]+=1
        histogram[768+y]+=1
        distinct.add((r<<16)|(g<<8)|b)
        rgba.update(bytes((r,g,b,255)))
        plane.update(bytes((255*(y%2),))*3)
        count+=1
    need(count==width*height,"Wrong pixel count")
    cumulative=[]
    for i,n in enumerate(histogram):
        cumulative.append(n if i%256==0 else cumulative[-1]+n)
    return dict(width=width,height=height,pixelSha256=rgba.hexdigest(),lowBit=plane.hexdigest(),
                histogram=sha([histogram,cumulative,len(distinct)]))


def derive():
    # The browser and its codecs are absent from this calculation.
    from PIL import Image,features,__version__
    sources=load(HERE/"sources.json")
    controls={}
    for source in sources["files"]:
        path=HERE/source["path"]
        need(path.name in ("camera.png","coffee.png","chelsea.png","rocket.jpg") and path.parent==HERE
             and not path.is_symlink() and file_sha(path)==source["sha256"],"Source changed")
        with Image.open(path) as image:
            need(image.mode in ("L","RGB") and image.size==(source["width"],source["height"])
                 and image.getexif().get(274,1)==1,"Unexpected colour layout or orientation")
            with image.convert("RGB") as x:
                controls[source["sha256"]]=record(x.width,x.height,x.getdata())
    need(len(controls)==4,"Incomplete pack")
    return dict(schema="sherloq.native-controls/1",decoder="Pillow "+__version__,
                jpeg=features.version_feature("libjpeg_turbo"),conversion="RGB8, no ICC conversion",
                sources=file_sha(HERE/"sources.json"),derivation=file_sha(__file__),controls=controls)


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--out",type=Path)
    args=cli.parse_args()
    current=derive()
    if args.out:
        need(not args.out.exists() and not args.out.is_symlink(),"Choose an unused path")
        save(args.out,current)
    else:
        known=load(HERE.parent/"plans/photo-controls.json")
        need(current["controls"]==known["controls"] and current["sources"]==known["sources"]
             and current["derivation"]==known["derivation"],"Recheck the derivation or decoder")
    print(encode({"decoder":current["decoder"],"jpeg":current["jpeg"],
                  "measurements":sha(current["controls"]),"photos":len(current["controls"])}).decode())
