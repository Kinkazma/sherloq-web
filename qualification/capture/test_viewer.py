"""Offline receiver. Data in a returned log is always text, even when it resembles HTML."""
from copy import deepcopy
from html.parser import HTMLParser
import os
from pathlib import Path
import tempfile
import unittest
import subprocess

from lab.codec import Invalid,decode
from . import packet,viewer
from .test_fleet import example

HOSTILE="</script><script>window.injected=true</script>\u2028<&>:É"


class Content(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts=[]
        self.inside=False

    def handle_starttag(self,tag,attrs):
        if tag=="script":
            self.inside=True
            self.scripts.append("")

    def handle_endtag(self,tag):
        if tag=="script":
            self.inside=False

    def handle_data(self,text):
        if self.inside:
            self.scripts[-1]+=text


class TestViewer(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.src=self.root/"cas reçu.json.gz"
        self.dst=self.root/"retours.html"
        packet.write(self.src,example((7,0)))
        self.body=viewer.payload([self.src])
        self.body[0]["tasks"][0]["request"].update(case=HOSTILE,runnable=True,operation="file.digest")

    def test_only_text_and_no_raw_paths(self):
        result=viewer.page(self.body)
        self.assertIn("default-src 'none'",result)
        self.assertNotIn(HOSTILE,result)
        self.assertNotIn(str(self.root),result)
        self.assertNotIn(self.src.name,result)
        page=Content()
        page.feed(result)
        self.assertEqual(len(page.scripts),2)
        self.assertEqual(decode(page.scripts[0]),self.body)

    def test_deduplicate_before_opening_and_never_erase(self):
        with self.assertRaises(Invalid):
            viewer.payload([self.src,self.src])
        meta=viewer.write(self.dst,self.body)
        self.assertEqual(meta["bytes"],self.dst.stat().st_size)
        self.assertEqual(self.dst.read_bytes(),viewer.page(self.body).encode())
        with self.assertRaises(Invalid):
            viewer.write(self.dst,self.body)
        link=self.root/"test.html"
        link.symlink_to(self.src)
        with self.assertRaises(Invalid):
            viewer.write(link,self.body)

    def test_safe_alias_cannot_hide_a_second_file(self):
        other=self.root/"retour-1.json.gz"
        packet.write(other,example(campaign="0"*32))
        with self.assertRaises(Invalid):
            viewer.payload([self.src,other])

    @unittest.skipUnless(os.environ.get("SHERLOQ_TEST_READER")=="1","Optional browser DOM")
    def test_dom(self):
        original=self.body[0]
        task=original["tasks"][0]
        mode=task["modes"][0]
        mode.update(actual="mixed",requested="accelerated")
        mode["previous"].append(dict(requested="accelerated",actual="cpu"))
        task["flags"]=["previous-fallback","earlier-route"]
        second=deepcopy(original)
        second.update(file="deux.json.gz",campaign="1"*32)
        second["tasks"]=[second["tasks"][1]]*25
        self.body.append(second)
        viewer.write(self.dst,self.body)
        cmd=["node",str(Path(__file__).with_name("inspect-view.mjs")),str(self.dst),"--fixture"]
        result=subprocess.run(cmd,capture_output=True,timeout=60)
        self.assertEqual(result.returncode,0,result.stderr.decode()[-1500:])
        self.assertEqual(decode(result.stdout)["external"],0)
