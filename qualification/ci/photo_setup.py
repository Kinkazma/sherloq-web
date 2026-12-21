"""Verify the runtime used by the photographic order before opening a private session."""
from hashlib import sha256
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import urllib.request

from ci import pressure_assets,restore
from ci.photo_link import require
from lab.codec import load

EXTRA=("unified-engine/vendor/libjpeg/jpeg.wasm",)
WHEEL="websockets-17.4-py3-none-any.whl"
ORIGIN="https://files.pythonhosted.org/packages/eb/27/9db924cb0dbf22eade78d98fbae77790f9bf6bc729e6ab29aef9d68e4156/"
WHEEL_HASH="c6bd2c9781915592b209160d0f017d4c7c82ad53075e6b0c24d2a89299e7f9e9"


def install_wire(tmp):
    # Pure Python wheel, no install commands and no shared package cache.
    with urllib.request.urlopen(ORIGIN+WHEEL,timeout=30) as resp:
        data=resp.read(212901)
    require(len(data)==212900 and sha256(data).hexdigest()==WHEEL_HASH)
    path=tmp/WHEEL
    with path.open("xb") as f:
        f.write(data)
    sys.path.insert(0,str(path))


def provision(tmp):
    root=restore.ROOT.parent
    engine=root/"web/engine-source"
    assets=tmp/"verified"
    browsers=tmp/"browsers"
    plan=restore.selection((1,2))
    env=dict(PATH=os.environ["PATH"],HOME=str(tmp),LANG="C.UTF-8",CI="true",
             PLAYWRIGHT_BROWSERS_PATH=str(browsers))
    paths=sorted(set(pressure_assets.patterns(plan)) | {"/web/runtime-sources/"+f for f in EXTRA})
    require(all(re.fullmatch(r"/[a-zA-Z0-9._/-]+",f) and ".." not in f for f in paths))
    require(min(shutil.disk_usage(tmp).free,shutil.disk_usage(root).free)>=8*1024**3)
    def call(args,data=None):
        subprocess.run(args,cwd=root,env=env,input=data,stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL,check=True)
    call(["git","sparse-checkout","set","--no-cone","--stdin"],
         ("/qualification/\n"+"\n".join(paths)+"\n").encode())
    restore.stage(plan,root,assets)
    pressure_assets.supplement(plan,root,assets)
    inventory=load(assets/("dependency-manifest-"+plan.build["dependency"]+".json"))
    for name in EXTRA:
        spec=inventory["files"][name]
        require(0<spec['size']<=2*1024**2)
        src=restore.source(root,"web/runtime-sources/"+name)
        with (assets/name).open("xb") as f:
            part=(src,spec["size"],spec["sha256"])
            restore.assemble(f,restore.File(name,spec["size"],spec["sha256"],(part,),False))
    call(["npm","ci","--prefix",str(engine),"--ignore-scripts","--no-audit","--no-fund"])
    call(["node",str(engine/"node_modules/playwright/cli.js"),"install","chromium"])
    install_wire(tmp)
    return dict(SHERLOQ_ASSETS=str(assets),SHERLOQ_PLAYWRIGHT=str(engine/"node_modules/playwright/index.mjs"),
                PLAYWRIGHT_BROWSERS_PATH=str(browsers))
