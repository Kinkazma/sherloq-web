"""One deterministic RGB8 source per size. The browser independently checks the PNG samples."""
from functools import lru_cache
from hashlib import sha256
from struct import pack
import zlib

from lab.codec import need

SIZES={1:(1000,1000),10:(4000,2500),30:(6000,5000)}


def chunk(name,data=b""):
    return pack(">I",len(data))+name+data+pack(">I",zlib.crc32(name+data))


@lru_cache(maxsize=3)
def generate(size):
    need(type(size) is int and size in SIZES,"Unsupported size")
    w,h=SIZES[size]
    stream=zlib.compressobj(6)
    identity=sha256(f"{w}x{h} rgba8\n".encode())
    lines={}
    data=[]
    for y in range(h):
        phase=min(h-2,max(1,y))%8
        if phase not in lines:
            values=bytearray()
            for x in range(w):
                band=x*4//w
                left=(w*band+3)//4
                edge=(w*(band+1)+3)//4
                offset=x-left-band
                high=4<=offset<((edge-left-4-band)//8)*8 and offset%8>=4
                y_level=(phase+band)%8>=4
                values.append(32+64*(high+y_level))
            rgb=b"".join(bytes((v,))*3 for v in values)
            rgba=b"".join(bytes((v,v,v,255)) for v in values)
            lines[phase]=(b"\x00"+rgb,rgba)
        scanline,decoded=lines[phase]
        identity.update(decoded)
        data.append(stream.compress(scanline))
    data.append(stream.flush())
    raw=b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",pack(">IIBBBBB",w,h,8,2,0,0,0))+chunk(b"IDAT",b"".join(data))+chunk(b"IEND")
    need(len(raw)<600*1024,"Unexpected chart expansion")
    return raw,sha256(raw).hexdigest(),identity.hexdigest()
