"""Only complete single-input runs may define the minimal set of assets."""
import unittest
from resources.trace import complete_output


class DependencyTrace(unittest.TestCase):
    def test_require_complete_result(self):
        file = {"role": "result", "ext": "json", "bytes": 42}
        good = {"state": "done", "files": [file]}
        self.assertTrue(complete_output({"outputs": [good]}))
        for outputs in (None, [], [None], [good, good], [{"files": [file]}],
                        [dict(good, partial=True)], [dict(good, error="unknown")],
                        [dict(good, files=[])], [dict(good, files=[dict(file, role="scope")])],
                        [dict(good, files=[dict(file, bytes=0)])], [dict(good, files=[{}])]):
            with self.subTest(outputs=outputs):
                self.assertFalse(complete_output({"outputs": outputs}))
