"""Summarise the traces. Usage: python3 -I summary.py <output folder>"""
import json,sys,glob,os,collections
O=sys.argv[1];load=lambda n:json.load(open(f'{O}/{n}.json'))
def q(a,fmt='{:.1f}',k=1):
    a=sorted(x*k for x in a if x is not None);n=len(a)
    return ' / '.join(fmt.format(a[min(n-1,int(p*n))]) for p in(0,.5,.95,1))+f' (n {n})' if n else 'none'
print('# Recorder parity (off against on)')
for f in sorted(glob.glob(O+'/*.on.json')):
    a=json.load(open(f));b=load(os.path.basename(f)[:-8]+'.off');print(f"{a['name'] if 'matrix' not in f else os.path.basename(f)[:-8]:12} ticks {a['ticks']:6} {'IDENTICAL' if a['digest']==b['digest'] else 'DIFFERENT'} {a['digest']}")
print('\n# Render cadence (matrix, against 60 fps)')
m=load('matrix.on');base={r['id']:r for r in m['results']}
for n in('matrix30','matrix120'):
    d=[r['id'] for r in load(n+'.off')['results'] if r['digest']!=base[r['id']]['digest']];print(n,'differs in',len(d),collections.Counter(base[i]['group'] for i in d).most_common(),d[:8])
d=load('nudge.off');print('Self-test, one velocity changed by 0.000001 m/s:','NOTICED' if d['digest']!=m['digest'] else 'MISSED')
def show(T,label):
    real=[e for e in T if e['vn']>1 and e['n'][1]>.76]
    print(f'\n# {label}: {len(T)} touchdowns, {len(real)} over 1 m/s into the slope; min / median / p95 / max')
    if not real:return
    print('capsule clearance, live formula cm',q([e['capsuleProbe'] for e in real],k=100));print('capsule clearance, real shape cm  ',q([e['capsuleReal'] for e in real],k=100))
    print('lowest board corner cm            ',q([e['board'] for e in real],k=100));print('ms to first corner contact        ',q([e['boardMs'] for e in real]));print('ms to capsule contact             ',q([e['capsuleMs'] for e in real]))
    print('facet disagreement deg            ',q([e['facetDeg'] for e in real]))
    z=[e for e in real if e['boardMs'] and e['planeMs'] is not None];print('plane time minus corner time ms   ',q([e['planeMs']-e['boardMs'] for e in z]),'| over 2 ms:',sum(abs(e['planeMs']-e['boardMs'])>2 for e in z))
    z=[e for e in real if e['boardMs'] and e['baseMs'] is not None];print('mid-board touches before a corner ',sum(e['boardMs']-e['baseMs']>.5 for e in z),'max ms early',round(max([e['boardMs']-e['baseMs'] for e in z] or [0]),1),'| already in snow mid-board, corners clear:',sum((e['baseAll'] or 0)<-.005 and e['board']>0 for e in real))
    print('early by over 1 cm',sum(e['board']>.01 for e in real),'late by over 1 cm',sum(e['board']<-.01 for e in real),'within 5 mm',sum(abs(e['board'])<=.005 for e in real))
    d=[x for e in real for x in e['drawn'][:7] if x is not None];print('drawn board, first 100 ms cm      ',q(d,k=100));print('capsule settled after ms          ',q([e['settle']['reachedMs'] for e in real],'{:.0f}'),'| never within 2 s or before leaving:',sum(e['settle']['reachedMs'] is None and e['after']['stays'] for e in real))
    print('grades',dict(collections.Counter(e['grade'] for e in real)),'gain along snow over 1 mm/s:',sum(e['after']['alongOut']-e['after']['alongIn']>.001 for e in real if e['after']['stays']))
allE=[]
for f in sorted(glob.glob(O+'/*.on.json')):
    if 'matrix' in f:continue
    allE+=[dict(e,lab=os.path.basename(f)[:-8]) for e in json.load(open(f))['events']]
main=[e for e in allE if not e['lab'].endswith('touch')]
show([e for e in main if e['type']=='touchdown'],'Seven labs, desktop terrain')
show([e for e in allE if e['type']=='touchdown' and e['lab'].endswith('touch')],'Alpine and impact labs, phone terrain grid')
G={r['id']:r['group'] for r in m['results']};M=m['events']
for g in sorted(set(G.values()),key=lambda s:int(s.split()[0])):show([e for e in M if e['type']=='touchdown' and G[e['case']]==g],'Matrix '+g+f" ({sum(v==g for v in G.values())} cases)")
print('\n# Rail and box contact while airborne')
for n,E in(('labs',main),('matrix',M)):
    F=[e for e in E if e['type']=='feature'];c=collections.Counter((e['kind'],e['result'],e['by']) for e in F)
    for k,v in sorted(c.items()):print(n,*k,v)
    N=[e for e in F if e['result']!='none' and e['by']=='near-only'];print(n,'near-only height above top cm',q([e['d'] for e in N],k=100),'fall speed m/s',q([-e['rise'] for e in N]))
    print(n,'probe fired but no landing or grind:',collections.Counter(e['cleared'] for e in E if e['type']=='near-ignored'))
print('\n# Matrix cases with no touchdown or feature event');ev={e['case'] for e in M};print(collections.Counter(G[r['id']] for r in m['results'] if r['id'] not in ev),[r['id']+': '+r['path'] for r in m['results'] if r['id'] not in ev][:12])
