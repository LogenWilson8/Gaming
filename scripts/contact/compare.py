"""Compare two run.sh outputs: every suite's step digest, every matrix case, every event in order.
python3 -I compare.py <live output> <new output>   exits 1 on any difference"""
import json,glob,os,sys
A,B=sys.argv[1:3];bad=0;tot=dict(steps=0,events=0,touchdowns=0,agree=0,cases=0)
for f in sorted(glob.glob(A+'/*.on.json')):
    n=os.path.basename(f)[:-8];a=json.load(open(f));b=json.load(open(f'{B}/{n}.on.json'));o=json.load(open(f'{B}/{n}.off.json'))
    # `game` is the new record checked against the recorder's own numbers; live has none.
    rec=[e.pop('game',None) for e in b['events']]
    td=[r for r,e in zip(rec,b['events']) if e['type']=='touchdown']
    # Collider numbers and everything else in an event must match, in the same order.
    same=a['digest']==b['digest']==o['digest'];ev=a['events']==b['events'];cs=a.get('results')==b.get('results')
    good=sum(bool(r and r['ok']) for r in td)
    g=[[e.get('grade') for e in x['events']] for x in(a,b)]
    print(f"{n:12} steps {a['ticks']:6} {'same' if same else 'DIFFERENT'} | events {len(a['events']):5} {'same, same order' if ev else 'DIFFERENT'} | grades {'same' if g[0]==g[1] else 'DIFFERENT'} | record right {good}/{len(td)}"+(f" | cases {len(a['results'])} {'same' if cs else 'DIFFERENT'}" if 'results' in a else ''))
    bad+=not(same and ev and cs and good==len(td) and g[0]==g[1])
    tot['steps']+=a['ticks'];tot['events']+=len(a['events']);tot['touchdowns']+=len(td);tot['agree']+=good;tot['cases']+=len(a.get('results',[]))
print('total',tot,'suites with a difference:',bad);sys.exit(bool(bad))
