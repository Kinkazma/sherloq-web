"""One compact JSON line per returned packet against a fixed reference, after collection."""
from __future__ import annotations

import argparse
from collections import Counter
import sys
import zlib

from capture.packet import read
from lab.codec import encode, need
from .compare import compare_selections
from .observations import selected

INVALID=(OSError,ValueError,TypeError,KeyError,AttributeError,OverflowError,EOFError,zlib.error)


def summarize(comparison,limit):
    """Count observations, never devices. Preserve pointers for detailed inspection."""
    right=comparison['right']
    builds=sorted({s['build']['dependency'] for s in right['stages'].values()
                   if 'dependency' in s['build']})
    counts,issues,planes=Counter(),Counter(),Counter()
    different,gaps=Counter(),Counter()
    fingerprints,candidates=Counter(),Counter()
    examples=[]

    def note(kind,position,**extra):
        issues[kind]+=1
        if len(examples)<limit:
            examples.append(dict(reason=kind,**position,**extra))

    def localization(reading,at):
        if reading['state']=='not-recorded':
            gaps['localization-not-recorded']+=1
            return
        one,two=reading['observations']
        if reading['state']=='different-thresholds':
            note('localization-different-thresholds',at,
                 thresholds=[one['threshold'],two['threshold']],
                 minimumPixels=[one['minimumPixels'],two['minimumPixels']])
            return
        for key,delta in (('positive',None),('pixels',reading['pixelDelta']),
                          ('bbox',None),('maximum',reading['maximumDelta'])):
            if one.get(key)!=two.get(key):
                note('localization-'+key+'-changed',at,values=[one.get(key),two.get(key)],
                     threshold=one['threshold'],minimumPixels=one['minimumPixels'],
                     **({'delta':delta} if delta is not None else {}))

    def delta(result):
        p=result.get('proximity',{})
        d=result.get('distance') or result
        data={k:p[k] for k in ('meanRmse','meanBias','tokenJaccard','meanCosineSimilarity','meanUnit')
              if k in p}
        data.update({k:d[k] for k in ('estimatedRmse','rmseInterval') if k in d})
        if 'flaggedCells' in d:
            data['changedCells']=len(d['flaggedCells'])
        return data

    for row in comparison['rows']:
        src=row['right'] or row['left']
        loc={key:src.get(key) for key in ('stage','case','sample','repetition','mode')}
        if not row.get('outputs'):
            note(row['state'],loc,left=(row['left'] or {}).get('unavailable'),
                 right=(row['right'] or {}).get('unavailable'))
            continue
        for n,out in enumerate(row['outputs']):
            at=dict(loc,inputIndex=n)
            if out['state']!='paired':
                note(out['state'],at,**({'qualities':out['noiseprintQualities']}
                    if out['state']=='noiseprint-quality' else {}))
                continue
            if 'actual' in out and out['actual'][0]!=out['actual'][1]:
                note('declared-route-changed',at,routes=out['actual'])
            if 'codeSha256' in out and out['codeSha256'][0]!=out['codeSha256'][1]:
                note('code-changed',at)
            if 'providerExecutions' in out and out['providerExecutions'][0]!=out['providerExecutions'][1]:
                note('provider-counts-changed',at,providers=out['providerExecutions'])
            if 'localization' in out:
                localization(out['localization'],at)
            if 'cloneEntries' in out:
                entries=out['cloneEntries']
                if None in entries:
                    gaps['clone-entries-not-recorded']+=1
                elif entries[0]!=entries[1]:
                    note('clone-entries-changed',at,values=entries)
            for key,kind in (('inferenceCallsByProvider','inference-calls'),('detectorExecution','detector-execution'),
                             ('cloneExecution','clone-execution')):
                if key not in out:
                    continue
                pair=out[key]
                omitted=['not-recorded' if v is None else v.get('omitted') or v.get('detectorOmitted')
                         for v in pair]
                if any(omitted):
                    gaps.update(kind+'-'+why for why in set(omitted) if why)
                    continue
                a,b=pair
                # Cache hits and newly computed clone work have different counters by design.
                if key=='cloneExecution':
                    if a!=b:
                        note(kind+'-changed',at,cloneExecution=pair)
                    continue
                # Timings belong to the detailed comparison, not a change in calls.
                if (a.keys()^b.keys())-{'inferenceMs'} and a.get('resultReused')==b.get('resultReused'):
                    gaps[kind+'-partial']+=1
                if any(a[k]!=b[k] for k in (a.keys()&b.keys())-{'inferenceMs'}):
                    note(kind+'-changed',at,**{key:pair})
            if 'scores' in out and None in out['scores']:
                note('score-omitted',at,scores=out['scores'])
            if raw:=out.get('comprintFingerprint'):
                fingerprints[raw['state']]+=1
                if raw['state']=='omitted':
                    gaps.update('comprint-'+why for why in set(raw['omitted']) if why)
                    note('comprint-omitted',at,omitted=raw['omitted'],partCounts=raw['partCounts'])
                elif raw['state']=='incompatible':
                    gaps['comprint-'+raw['reason']]+=1
                    note('comprint-incompatible',at,detail=raw['reason'])
                elif raw['state']=='different':
                    note('comprint-different',at,changedIndices=raw['changedIndices'],sources=raw['sources'])
                if None not in raw['sources'] and raw['sources'][0]!=raw['sources'][1]:
                    note('comprint-source-changed',at,sources=raw['sources'])
            aux=out.get('auxiliaryValues',{})
            if 'omitted' in aux:
                note('auxiliary-omitted',at,omitted=aux['omitted'])
            for i,entry in enumerate(aux.get('entries',[])):
                for key in ('scoreDelta','meanDelta'):
                    if entry.get(key):
                        note('auxiliary-'+key,at,entryIndex=i,delta=entry[key])
                for key in ('ranks','validBlocks'):
                    if key in entry and entry[key][0]!=entry[key][1]:
                        note('auxiliary-'+key,at,entryIndex=i,values=entry[key])
                if 'meanDelta' in entry and entry['meanDelta'] is None:
                    gaps['empty-native-grid']+=1
            for name,reading in (('output',out),('detector',out.get('detector',{}))):
                for key in ('scoreDelta','logitDelta'):
                    if reading.get(key):
                        note(name+'-'+key,at,delta=reading[key])
                if name=='detector' and reading.get('omitted'):
                    note('detector-omitted',at)
            for file in out['files']:
                off=dict(at,exportIndex=file['exportIndex'],extension=file.get('extension'))
                if reading:=file.get('d2prlCandidates'):
                    candidates[reading['state']]+=1
                    if reading['state']=='paired' and not reading['samePlane']:
                        note('d2prl-candidates-changed',off,ones=reading['ones'])
                    elif reading['state'] not in ('paired','placeholder'):
                        gaps['d2prl-candidates-'+reading['state']]+=1
                if file.get('sameFile') is False:
                    counts['different']+=1
                    different[(file.get('extension'),file['state'])]+=1
                elif file.get('sameFile') is True:
                    counts['identical']+=1
                state=file['state']
                if file.get('traceOmitted'):
                    gaps.update('png-'+why for why in set(file['traceOmitted']) if why)
                if state=='numeric-planes':
                    if any(file['unselected']):
                        counts['archivesPartiallySampled']+=1
                    for field in file['fields']:
                        status=field['state']
                        planes[status]+=1
                        where=dict(off,field=field['name'])
                        if field.get('omitted'):
                            gaps.update('plane-'+why for why in set(field['omitted']) if why)
                        if status!='identical-plane':
                            note(status,where,**delta(field))
                        if any(field.get('nonFinite',[])):
                            note('non-finite',where,counts=field['nonFinite'])
                elif state=='bytes-only':
                    if file.get('planesOmitted'):
                        note('planes-omitted',off,omitted=file['planesOmitted'])
                    elif file.get('extension')=='npz':
                        gaps['npz-not-recorded']+=1
                elif state!='identical-samples':
                    note(state,off,**delta(file))
    return dict(state='compared',packet=right['packet'],station=right['station'],
                **({'comprintFingerprints':dict(fingerprints)} if fingerprints else {}),
                **({'d2prlCandidates':dict(candidates)} if candidates else {}),
                browsers=sorted({s['browser'] for s in right['stages'].values()}),
                builds=builds,positions=comparison['positions'],exports=comparison['exports'],
                fileCounts=dict(counts),planes=dict(planes),observations=dict(issues),metricGaps=dict(gaps),
                differingFiles=[dict(extension=ext,state=state,count=count)
                                for (ext,state),count in different.items()],
                examples=examples,examplesOmitted=sum(issues.values())-len(examples))


def scan(reference,paths,limit=6):
    """Keep the original reference in memory, then read one return at a time."""
    left=read(reference)
    lhs=selected(left)
    need(bool(lhs),'No analysis modes in the reference')
    seen={left['sha256']:0}
    for index,path in enumerate(paths,1):
        try:
            packet=read(path)
            key=packet['sha256']
            if key in seen:
                report=dict(state='duplicate',packet=key,first=seen[key])
            else:
                report=summarize(compare_selections(left,lhs,packet,selected(packet)),limit)
                seen[key]=index
            # A damaged entry must not prevent processing later receipts.
            encode(report)
        except INVALID:
            report=dict(state='unreadable')
        finally:
            packet=None
        yield dict(schema='sherloq.trace-series/1',reference=left['sha256'],index=index,**report)


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument('reference')
    cli.add_argument('returns',nargs='+')
    cli.add_argument('--examples',type=int,default=6)
    args=cli.parse_args(argv)
    if not 0<=args.examples<=64:
        cli.error('Choose between 0 and 64 examples per return')
    failed=False
    try:
        for report in scan(args.reference,args.returns,args.examples):
            print(encode(report).decode(),flush=True)
            failed|=report['state']=='unreadable'
    except INVALID:
        print('Invalid reference packet or selection',file=sys.stderr)
        return 1
    return int(failed)


if __name__=='__main__':
    sys.exit(main())
