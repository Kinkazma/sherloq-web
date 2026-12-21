"""Receiver-only overview. No product, network or browser in the default tests."""
from base64 import b64encode
from contextlib import redirect_stdout
from hashlib import sha256
from io import StringIO
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from lab.codec import Invalid,decode,encode
from . import index,overview
from .test_fleet import example,streams
from .test_index import seal
from .test_viewer import Content,HOSTILE


def sample():
    altered=example()
    altered["stages"]["alpha"]["head"]="0"*64
    outage=example((1,5),station="a"*31+"b",campaign="c"*32)
    events=outage["stages"]["beta"]["events"]
    events[1]["device"].update(target="firefox",version="155.0")
    events[3]["result"]["observation"]["results"][0]["error"]=dict(code=HOSTILE,stage=HOSTILE)
    events.append(dict(kind="shutdown-error",at=events[-1]["at"],
                       error=dict(code="shutdown-failed",detail="closure-refused "+HOSTILE)))
    return {"start.json":example((3,None)), "damaged.json":altered,
            "end.json.gz":example(), "other.json":example(fork_at=3,branch=HOSTILE),
            "again.json":example(), "bad name.json":seal(outage)}


def parse(html):
    parser=Content()
    parser.feed(html.decode())
    return decode(parser.scripts[0])


class Overview(unittest.TestCase):
    def test_one_entry_per_argument_preserves_the_index_without_merging(self):
        source=sample()
        with streams(source),patch.object(index,"entries",wraps=index.entries) as reader:
            body=overview.render(iter(source))
            reader.assert_called_once_with(list(source))
            self.assertEqual(body,overview.render(source))
            records=list(index.entries(source))
        rows=parse(body)
        self.assertEqual([{k:v for k,v in row.items() if k not in ("file","ambiguous")} for row in rows],records)
        self.assertEqual([r["index"] for r in rows],list(range(1,7)))
        self.assertEqual(rows[0]["counts"]["pending"],2)
        self.assertFalse(rows[1]["verified"])
        self.assertEqual((rows[2]["sameCampaignAs"],rows[3]["sameCampaignAs"],rows[4]["duplicateOf"]),(1,1,3))
        self.assertEqual(rows[5]["counts"]["shutdownErrors"],1)
        self.assertIn({"stage":"shutdown","code":"closure-refused"},rows[5]["incidents"])
        self.assertTrue(rows[5]["incidentsLimited"])
        self.assertNotIn(HOSTILE.encode(),body)
        self.assertNotIn(b"bad name",body)
        for key in ("events","observation","manifest","deviceId","textContentRaw"):
            self.assertNotIn(('"' + key + '":').encode(),body)

    def test_name_allowlist_repeated_basenames_and_no_path_in_the_document(self):
        unsafe=["-argument.json","a$NAME.json","A B.json","con.json","COM1.json.gz",
                "a..b.json","a;echo.json","a.json\n","t"*95+".json","photo.jpeg","a\\b.json"]
        paths=["one/result.json","two/RESULT.json","three/valid.42-01.json.gz",
               *["secret-folder/"+v for v in unsafe]]
        with streams({Path(path).name:example() for path in paths}):
            body=overview.render(paths)
        rows=parse(body)
        self.assertNotIn(b"secret-folder",body)
        self.assertEqual([r["ambiguous"] for r in rows[:3]],[True,True,False])
        self.assertEqual(rows[2]["file"],"valid.42-01.json.gz")
        self.assertTrue(all(r["file"] is None for r in rows[3:]))

    def test_inline_hashes_and_inert_projection(self):
        # Exercise escaping even if an index field gains unconstrained values later.
        with patch.object(index,"entries",return_value=[dict(index=1,verified=False,reason=HOSTILE)]):
            body=overview.render(["error.json"]).decode()
        self.assertNotIn(HOSTILE,body)
        self.assertEqual(parse(body.encode())[0]["reason"],HOSTILE)
        self.assertIn("default-src 'none'",body)
        self.assertIn("connect-src 'none'",body)
        self.assertNotRegex(body,r"(?i)\b(?:src|href|onclick)=|\bfetch\s*\(|innerHTML|<img\b|<iframe\b")
        for tag in ("style","script"):
            content,=re.findall(f"<{tag}>(.*?)</{tag}>",body,re.S)
            self.assertIn(f"{tag}-src 'sha256-"+b64encode(sha256(content.encode()).digest()).decode()+"'",body)
        with self.assertRaises(Invalid):
            overview.render([])

    def test_cli_writes_new_files_only_and_checks_the_same_order(self):
        with TemporaryDirectory(dir=overview.HERE) as tmp:
            folder=Path(tmp)
            src=folder/"a.json"
            src.write_bytes(encode(example()))
            bad=folder/"truncated.json.gz"
            bad.write_bytes(b"bad gzip")
            dst=folder/"report.html"
            files=[str(src),str(bad),str(folder/"missing.json")]
            def invoke(names,action,target,code):
                with redirect_stdout(StringIO()) as result:
                    self.assertEqual(overview.main([*names,action,str(target)]),code)
                self.assertNotIn(str(folder),result.getvalue())
                return decode(result.getvalue())
            info=invoke(files,"--out",dst,0)
            self.assertEqual(info["unverified"],2)
            self.assertEqual(overview.render(files),dst.read_bytes())
            self.assertEqual(info,invoke(files,"--check",dst,0))
            invoke(files,"--out",dst,1)
            invoke(files,"--out",src,1)
            invoke(files[::-1],"--check",dst,1)
            changed=folder/"other.html"
            changed.write_bytes(dst.read_bytes()+b" ")
            invoke(files,"--check",changed,1)
            self.assertEqual(src.read_bytes(),encode(example()))

    @unittest.skipUnless(os.environ.get("SHERLOQ_TEST_READER")=="1","Optional offline DOM")
    def test_dom(self):
        with TemporaryDirectory(dir=overview.HERE) as tmp:
            path=Path(tmp)/"inventory.html"
            source=sample()
            with streams(source):
                path.write_bytes(overview.render(source))
            result=subprocess.run(["node",str(overview.HERE/"inspect-overview.mjs"),str(path),"--fixture"],
                                  stdin=subprocess.DEVNULL,capture_output=True,timeout=45,
                                  env=dict(os.environ,TMPDIR=tmp,TEMP=tmp,TMP=tmp))
            self.assertEqual(result.returncode,0,result.stderr.decode()[-800:])
            self.assertEqual(decode(result.stdout)["external"],0)
