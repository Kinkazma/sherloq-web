"""Only local plans and receiver signals. No browser or generated orders."""
import unittest
from unittest.mock import patch

from lab.codec import Invalid,ROOT,load
from . import matrix,receive
from .test_exports import plan,interface


def flags(**measurement):
    return receive._output_flags(dict(witness=dict(measurement=measurement)))


class BatchResumeTests(unittest.TestCase):
    def test_explicit_close_only(self):
        for closed in [True,{"runner":True,"importer":True},None,[],[False],0,1,"false",{"x":0},{"x":[False]}]:
            with self.subTest(closed=closed):
                self.assertEqual(flags(closed=closed),set())
        for closed in [False,{"runner":True,"importer":False}]:
            self.assertEqual(flags(closed=closed),{"cleanup-error"})
        self.assertEqual(flags(),set())

    def test_close_and_dispose_are_separate(self):
        sample=dict(schema="sherloq.batch-resume/1",closed=True)
        cleanup=dict(disposed=True,files=0,bytes=0)
        self.assertFalse(flags(**sample,cleanup=cleanup))
        for value in (None,False,[],{"disposed":None}):
            self.assertEqual(flags(**sample,cleanup=value),{"ui-close-unconfirmed"})
        self.assertEqual(flags(**sample,cleanup=dict(cleanup,files=1)),{"cleanup-error"})
        self.assertEqual(flags(**sample,cleanup=dict(cleanup,disposed=False)),{"ui-close-unconfirmed","cleanup-error"})

    @patch("subprocess.Popen",side_effect=AssertionError("Planning must not open the product"))
    def test_optional_private_dialog_and_fixed_matrix(self,_):
        base=interface(plan("field-sample","--exports","none"))
        self.assertNotIn("batch-resume",base)
        self.assertEqual(interface(plan("field-sample","--exports","none","--ui-extra","batch-resume")),
                         base+["batch-resume"])
        self.assertIn("observer-batch-resume",matrix.FIXED)
        grid=load(ROOT/"capture/matrix.example.json")
        grid.update(suite="observer-batch-resume")
        for key in ("seed","cycle"):grid.pop(key)
        report,orders=matrix.prepare(grid)
        self.assertEqual(report["requests"]["total"],3)
        self.assertEqual(len(orders),3)
        with self.assertRaises(Invalid):
            matrix.prepare(dict(grid,draw="rotate"))
