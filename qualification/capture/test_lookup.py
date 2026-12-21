"""Private asset references match local public names only, never raw peer paths."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from lab.codec import Invalid
from .lookup import _references,public_tree,resolve


def item(name):
    return dict(assetPathSha256=sha256(name.encode()).hexdigest())


class Names(unittest.TestCase):
    def test_explicit_name_match_never_requires_a_tree(self):
        names=["lib/entry.js","lib/écriture.js","missing.json"]
        items=[item(k) for k in names]
        self.assertEqual([r["name"] for r in resolve(items,names[:2])],[*names[:2],None])
        with self.assertRaises(Invalid):
            resolve(items,["../entry.js"])

    def test_public_names_do_not_open_contents_or_scan_rejected_links(self):
        with TemporaryDirectory() as tmp:
            folder=Path(tmp).resolve()
            first,second,other=[folder/name for name in ("first","second","other")]
            for d in (first,second,other,first/"private-draft",first/".hidden"):
                d.mkdir()
            for f in (other/"secret",second/"model.json",first/"script.mjs",first/"private-draft"/"a",first/".hidden"/"b"):
                f.touch()
            try:
                (first/"model.json").symlink_to(other/"secret")
                (first/"link").symlink_to(other,target_is_directory=True)
            except OSError:
                self.skipTest("Filesystem does not support links")
            roots=(first,second)
            with patch.object(Path,"open",side_effect=AssertionError("Unexpected content access")):
                names=list(public_tree(roots))
                rows=resolve([item("script.mjs"),item("model.json"),item("link/secret")],names,roots)
            self.assertCountEqual(names,["script.mjs","model.json","model.json"])
            self.assertEqual([r.get("resolution") for r in rows],["present","outside-roots",None])
            self.assertNotIn(str(folder),str(rows))
            self.assertNotIn("secret",str(rows))

    def test_failure_and_response_facts_are_separate_and_bounded(self):
        path=item("x.js")
        raw=dict(follow=dict(failure=dict(chain=[dict(frames=[
            dict(path,line=11,column=9,text="secret")]*9)]*4)))
        trace=dict(trace=dict(events=[dict(path,kind="http",code=404),dict(path,kind="manifest",code=200),
                    dict(path,kind="aborted",status=404),dict(kind="http",code="secret")]))
        refs=list(_references(raw,trace))
        self.assertEqual(len(refs),2+3*3)
        self.assertEqual(refs[:2],[(path["assetPathSha256"],dict(kind="response",code=n)) for n in (404,200)])
        self.assertNotIn("secret",str(refs))

    def test_interrupted_body_preserves_status_without_fabricating_a_new_response(self):
        path=item("assets/weights.pack")
        trace=dict(trace=dict(events=[
            dict(path,kind="aborted",code="ERR_ABORTED",status=200),
            dict(path,kind="request",code="ERR_CONNECTION_RESET",status=False),
            dict(path,kind="request",code="secret"),dict(path,kind="aborted",code="ERR_FAILED")]))
        self.assertEqual(list(_references({},trace)),[
            (path["assetPathSha256"],dict(kind="aborted",code="ERR_ABORTED",status=200)),
            (path["assetPathSha256"],dict(kind="request",code="ERR_CONNECTION_RESET"))])
