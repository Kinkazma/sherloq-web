"""Fixed photographic cases. No job-supplied filename or model."""
from hashlib import sha256
from ci.photo_link import require,pack
from ci.pressure_session import requests

PILOT="photo-check"
LOAD="photo-10-30"
ARCHES={"ubuntu-24.04":"linux-x64","ubuntu-24.04-arm":"linux-arm64"}
LIMIT=12*1024**2
# The fourth argument in each specification is never a path.
SIZES={PILOT:((600,400),(640,426),(640,426),(640,426)),
       LOAD:((3873,2582),(6708,4472),(6708,4472),(6708,4472))}
STEPS={PILOT:((0,(0,)),(6,(1,2,3))),
       LOAD:((0,(0,)),(1,(0,)),(2,(1,)),(3,(1,)),(4,(1,)),(5,(1,)),(6,(1,2,3)),(7,(0,)))}


def check_image(raw,size):
    # Sender generates a single baseline JPEG with no comments or attached profiles.
    require(0<len(raw)<=LIMIT and raw.startswith(b"\xff\xd8") and raw.endswith(b"\xff\xd9"))
    i=2
    frame=False
    while i+4<len(raw) and i<65536:
        marker=raw[i+1]
        length=int.from_bytes(raw[i+2:i+4],"big")
        require(raw[i]==255 and length>=2 and i+2+length<len(raw))
        if marker==0xe0:
            require(i==2 and length==16 and raw[i+4:i+9]==b"JFIF\x00")
        elif marker==0xc0:
            require(not frame and length==17 and raw[i+4]==8 and raw[i+9]==3)
            require((int.from_bytes(raw[i+7:i+9],"big"),int.from_bytes(raw[i+5:i+7],"big"))==size)
            frame=True
        elif marker==0xda:
            require(frame and length==12)
            return
        else:
            require(marker in (0xc4,0xdb,0xdd))
        i+=2+length
    require(False)


def contents(order,index,raw):
    check_image(raw,SIZES[order][index])
    return {"slot":index,"length":len(raw),"sha256":sha256(raw).hexdigest()}


def layout(order,items):
    require(len(items)==4 and len({r['sha256'] for r in items})==4)
    base=requests()
    rows=[]
    samples=[]
    for index,(case,slots) in enumerate(STEPS[order]):
        w,h=SIZES[order][slots[0]]
        mp=w*h/1e6
        sid=f"frame-{index}"
        sample=dict(id=sid,fixture="photograph",native=[w,h],sizeMP=mp,
              files=[dict(path=f"p{s}.jpg",sha256=items[s]['sha256']) for s in slots])
        row=dict(base[case],id=f"photo-{index}",sample=sid,fixture="photograph",fixtureSource="registered",
                 sizeMP=mp,native=[w,h],target="Photograph")
        row.pop("series",None)
        samples.append(sample)
        rows.append(row)
    return rows,pack(dict(schema="sherloq.inputs/1",samples=samples))


def write_new(path,raw):
    with path.open('xb') as f:
        f.write(raw)


def receive(channel,folder,order):
    items=[]
    for index in range(4):
        item=channel.read()
        raw=channel.recv(LIMIT)
        require(item==contents(order,index,raw))
        write_new(folder/f"p{index}.jpg",raw)
        items.append(item)
        del raw
    rows,manifest=layout(order,items)
    write_new(folder/"inputs.json",manifest)
    return rows,items
