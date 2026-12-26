"""The contract comes from the Web import registry, not the campaign's own list."""
import io
import re
import tempfile
import unittest
from base64 import b64encode
from hashlib import sha256
from pathlib import Path

from ci.campaign_guest import receive_inputs
from ci.campaign_plan import DEFAULT, compile_order, identity, materials, settings
from ci.campaign_fleet import slim_check
from ci.photo_link import Refused, pack
from port.documents import Documents, ROUTES, MAX_BYTES, scenarios, staged

ERRORS = (ValueError, Refused)


def row(ext, data=b'file'):
    return [b64encode(sha256(data).digest()).decode(), len(data), ext]


class Source:
    def __init__(self, value):
        self.stream = io.BytesIO(value)
        self.size = len(value)

    def read(self):
        return {"bytes": self.size}

    def recv(self, limit):
        return self.stream.read(limit)


class Formats(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.order = dict(DEFAULT, suite="file-open", documents=[row("arw"),row("avif",b"two")])

    def test_exact_input_binding(self):
        _, obj = compile_order(self.order, self.root)
        files = obj.private_documents
        self.assertEqual(list(materials(obj)), ["document-001","document-002"])
        self.assertEqual(obj.header["total"], 2)
        for rows in (self.order["documents"][::-1], [row("dng"),row("avif",b"two")]):
            other = dict(self.order,documents=rows)
            _, alt = compile_order(other,self.root)
            self.assertNotEqual(identity(self.order,obj),identity(other,alt))
        self.assertFalse(scenarios())
        with self.assertRaises(ValueError):
            staged(files.scenarios[0])
        single = Documents("file-open",[row("webp")])
        inputs = receive_inputs(Source(b"file"),single.items,self.root)
        with single.bind(self.root,inputs):
            desc = staged(single.scenarios[0])
            self.assertEqual(desc["files"][0]["ext"],"webp")
            self.assertEqual((self.root/"document-001.webp").read_bytes(),b"file")
            with self.assertRaises(ValueError):
                staged("private-batch")
        self.assertFalse(scenarios())

    def test_private_context_required(self):
        with self.assertRaises(ERRORS):
            settings(dict(self.order,action="plan"))
        with self.assertRaises(ERRORS):
            slim_check(self.order,[])
        definition = Documents("file-open",[row("png")]).definition()
        for order in (dict(DEFAULT,suite="file-open"),
                      dict(DEFAULT,suite="custom",options=pack(dict(definition=definition)).decode()),
                      dict(self.order,album=[row("jpg")]),
                      dict(self.order,sampling="sample"),
                      dict(self.order,options='{"ui-count":1}'),
                      dict(self.order,options='{"definition":{}}')):
            with self.subTest(order=order), self.assertRaises(ERRORS):
                compile_order(order,self.root)

    def test_private_modes_follow_the_actual_variant(self):
        from ci.test_album import order, record
        import json
        request = order([record(b"private")])
        options = json.loads(request["options"])
        profile = options["definition"]["steps"][0]["profile"]
        profile["modes"] = ["cpu", "accelerated", "auto"]
        select = profile["select"]
        select.update(nativePhotos=["detail.gradient-default-1mp", "detail.gradient-sobel-1mp"],
                      eligibleOnly=True)
        def compile_selection():
            return compile_order(dict(request, options=json.dumps(options)), self.root)[1]
        plan, = compile_selection().plans.values()
        self.assertEqual({j.row["template"]: j.modes for j in plan.jobs}, {
            "detail.gradient-default-1mp": ("cpu", "auto"),
            "detail.gradient-sobel-1mp": ("cpu", "accelerated", "auto")})
        for forbidden in ({"eligibleOnly": 1}, {"eligibleOnly": False},
                          {"samples": ["album-001"]}, {"publicSweep": "all"}):
            profile["select"] = dict(select, **forbidden)
            with self.assertRaises(ERRORS):
                compile_selection()

    def test_strict_descriptors(self):
        for rows in ([],[row("pdf")],[row("jpg")]*2,[row("svg")],[row("zip")],[row("../jpg")],
                     [row("html")],[row("png")+["foo"]],[[row("png")[0],True,"png"]],
                     [[row("png")[0],MAX_BYTES+1,"png"]],[row("jpg")]*513):
            with self.assertRaises(ERRORS):
                Documents("file-open",rows)
        for ext in ("svg","zip","html","PDF","../dng","DNG"):
            with self.subTest(ext=ext),self.assertRaises(ERRORS):
                Documents("file-batch",[row(ext)])
        with self.assertRaises(ERRORS):
            receive_inputs(Source(b"fail"),Documents("file-open",[row("jpg")]).items,self.root)
        for ext in ROUTES["file-open"]:
            self.assertEqual(Documents("file-open",[row(ext)]).files["document-001"]["ext"],ext)

    def test_links_cannot_become_staged_files(self):
        from port.album import Album
        for docs in (True, False):
            with self.subTest(docs=docs), tempfile.TemporaryDirectory(dir=self.root) as place:
                folder = Path(place)
                plan = Documents("file-open",[row("png")]) if docs else Album([row("png")[:2]+[1,1,"png"]])
                files = receive_inputs(Source(b"file"),plan.items,folder)
                original = next(iter(files.values()))
                link = folder/"copy"
                link.hardlink_to(original)
                before = link.stat().st_mode
                with self.assertRaises(ValueError):
                    if docs:
                        with plan.bind(folder,files):
                            self.fail("Linked source admitted")
                    else:
                        plan.install(folder,files)
                self.assertEqual(link.stat().st_mode,before)

    def test_one_real_batch(self):
        extensions = ["pdf", *sorted(ROUTES["file-open"])]
        self.assertEqual(ROUTES["file-batch"],set(extensions))
        order = dict(DEFAULT,suite="file-batch",documents=[row(ext,ext.encode()) for ext in extensions])
        _,obj = compile_order(order,self.root)
        self.assertEqual(len(materials(obj)),len(extensions))
        self.assertEqual([f["ext"] for f in obj.private_documents.files.values()],extensions)
        self.assertEqual(obj.header["total"],1)
        self.assertEqual(obj.plans["files"].jobs[0].row["params"]["scenario"],"private-batch")
        # A renamed original with identical bytes cannot silently enter a replay.
        changed = dict(order,documents=[row("dng",b"pdf"),*order["documents"][1:]])
        _,alt = compile_order(changed,self.root)
        self.assertNotEqual(identity(order,obj),identity(changed,alt))
        with self.assertRaises(ERRORS):
            slim_check(order,[])
        with self.assertRaises(ERRORS):
            Documents("file-batch",[row("pdf"),row("dng")])


def check_web_inventory(web):
    """Run in the complete source checkout before release, outside the sparse guest."""
    media = (web/"engine-source/src/media-format.js").read_text()
    raw = re.search(r"isCameraRaw=name=>/\\\.\(([^)]+)\)",media).group(1).split("|")
    aliases = re.search(r"const extensions=\{([^}]+)\}",media).group(1)
    entries = set(re.findall(r"'([a-z0-9]+)'",aliases))
    registry = (web/"engine-source/src/image-format-registry.js").read_text()
    ids = set(re.findall(r"\{id:'([a-z0-9]+)'",registry))
    unknown = ids-set(re.findall(r"([a-z0-9]+):\[",aliases))
    shell = web/"wordpress/sherloq-browser/assets"
    entries.update(raw)
    entries.update(unknown)
    entries.update({"pbm","pgm"})  # Portable bitmaps and graymaps handled by the PNM decoder.
    if entries != ROUTES["file-open"]:
        raise ValueError(f"Image coverage drift: {entries ^ ROUTES['file-open']}")
    panel = (shell/"batch-ui.js").read_text()
    media_settings = (shell/"media-settings.js").read_text()
    importer = (shell/"batch-import.js").read_text()
    accepts = re.search(r"export const imageAccept='([^']+)'",media_settings)
    tokens = accepts[1].split(",") if accepts else []
    if (set(tokens) != {"image/*", *("."+e for e in entries)} or len(tokens)!=len(entries)+1
            or "input.accept='.pdf,.zip,'+imageAccept" not in panel
            or "file.accept=imageAccept" not in panel
            or "export function isImportImage(name)" not in media_settings
            or "import {isImportImage} from './media-settings.js?v=0.33.2'" not in importer
            or "isImportImage(name)" not in importer or "isImportImage(entry.name)" not in importer
            or ROUTES["file-batch"]!=entries|{"pdf"}):
        raise ValueError("Batch coverage drift: the shared image registry and matching Web importer are required")
    return len(entries),len(tokens)-1


if __name__ == "__main__":
    unittest.main()
