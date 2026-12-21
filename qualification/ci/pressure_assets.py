"""Small, fixed, model-free supplement to the synthetic CPU checkout."""
import hashlib
from pathlib import Path
from ci import restore
from lab.codec import load,need

WORKERS=("adjust-worker","gradient-strip-worker","transform-strip-worker","pca-covariance-worker")
CODECS=("adjust","gradient","jpeg-rgb-stream","pca-stream","png-export","png-stream")
EXTRA = (tuple(f"unified-engine/src/{name}.js" for name in WORKERS) +
         tuple(f"unified-engine/vendor/{name}/{name}.{ext}" for name in CODECS for ext in ("js","wasm")))


def patterns(plan):
    return sorted(set(restore.patterns(plan)) | {"/web/runtime-sources/"+name for name in EXTRA})


def supplement(plan,root,out):
    """The base stage verified its dependency manifest. Check every additional local asset."""
    ref=plan.build["dependency"]
    path=Path(out)/("dependency-manifest-"+ref+".json")
    need(hashlib.sha256(path.read_bytes()).hexdigest()==ref,"Asset inventory differs")
    inventory=load(path)
    total=0
    for name in EXTRA:
        need(name in inventory["files"] and name not in plan.names,"Unexpected supplement")
        spec=inventory["files"][name]
        need(0<spec["size"]<=2*1024**2,"Unexpected supplemental file size")
        # Some modules only ship as runtime sources in the public repository.
        path=restore.source(root,"web/runtime-sources/"+name)
        need(path is not None,"Missing worker or codec")
        part=(path,spec["size"],spec["sha256"])
        file=restore.File(name,spec["size"],spec["sha256"],(part,),False)
        dest=out/name
        dest.parent.mkdir(parents=True,exist_ok=True)
        with dest.open("xb") as stream:
            try:
                restore.assemble(stream,file)
            except BaseException:
                stream.close()
                dest.unlink()
                raise
        total+=spec["size"]
    return total
