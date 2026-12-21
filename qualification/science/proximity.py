"""Offline comparisons of aligned grid summaries. No raster or model required.

Matching tokens can collide. Even identical cell means can hide changes within
cells or between channels. None of these indices measures pixel agreement.
"""
from fractions import Fraction
from math import isfinite, ldexp, sqrt

from lab.codec import need


def _root(value):
    """Round only after scaling a nonnegative rational into floating-point range."""
    if not value:
        return 0.0
    a,b=value.numerator,value.denominator
    power=(a.bit_length()-b.bit_length())//2
    return ldexp(sqrt((a << max(0,-2*power))/(b << max(0,2*power))),power)


def _cosine(xx,xy,yy):
    if not xx or not yy:
        return None,None
    squared=xy*xy/(xx*yy)
    if xy<0:
        cosine=-_root(squared)
        return cosine,1-cosine
    cosine=_root(squared)
    # 1 - cos, stable even when the reported cosine rounds to one.
    return cosine,float(1-squared)/(1+cosine)


def cell_proximity(left_sums,right_sums,sizes,left_tokens,right_tokens):
    """Compare two already aligned small grids with shared sample counts.

    All five sequences have one entry per cell in the same order. Supply
    finite signed sums (int or float), strictly positive integer counts, and
    caller-defined tokens compared by equality at each implicit position.
    Each position counts once for token Jaccard and matchingCellFraction.

    All mean metrics weight each cell by its count. meanRmse and meanBias
    (right minus left) use the original sample unit. Cosines are unitless.
    A zero norm makes both cosine and 1 - cosine undefined (None). Centering
    also excludes any constant profile, even a nonzero one. Exact rational
    arithmetic on the supplied values avoids subtracting rounded moments.
    """
    cells=len(sizes)
    need(cells>0 and all(len(v)==cells for v in (left_sums,right_sums,left_tokens,right_tokens))
         and all(type(n) is int and n>0 for n in sizes),"invalid-cell-layout")
    need(all(type(v) is int or (type(v) is float and isfinite(v))
             for series in (left_sums,right_sums) for v in series),"invalid-cell-sums")
    matches=sum(a==b for a,b in zip(left_tokens,right_tokens))
    samples=sum(sizes)
    x=y=xx=xy=yy=Fraction(0)
    for a,b,n in zip(left_sums,right_sums,sizes):
        a,b=Fraction(a),Fraction(b)
        x+=a
        y+=b
        xx+=a*a/n
        xy+=a*b/n
        yy+=b*b/n
    cx,cy=xx-x*x/samples,yy-y*y/samples
    cosine,distance=_cosine(xx,xy,yy)
    centered,_=_cosine(cx,xy-x*y/samples,cy)
    return dict(cells=cells,matchingCells=matches,matchingCellFraction=matches/cells,
                tokenJaccard=matches/(2*cells-matches),samples=samples,
                meanRmse=_root((xx+yy-2*xy)/samples),meanBias=float((y-x)/samples),
                meanCosineSimilarity=cosine,meanCosineDistance=distance,
                centeredMeanCosine=centered,constantMeans=[cx==0,cy==0],
                zeroNorm=[xx==0,yy==0])


def grid_proximity(left,right,sizes):
    """Validated byte traces. Each channel, including alpha if present, counts once."""
    def tokens(trace):
        return list(zip(trace["local"],trace["sum"],trace["energy"]))
    result=cell_proximity(left["sum"],right["sum"],sizes,tokens(left),tokens(right))
    return dict(result,grid=[left["gx"],left["gy"]],meanUnit="byte-including-alpha",
                biasDirection="right-minus-left")
