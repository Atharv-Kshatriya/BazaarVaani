import re, sys, yaml
class L(yaml.SafeLoader): pass
for tag in ["!Ref","!Sub","!GetAtt","!Select","!Split","!Not","!Equals","!If","!Join"]:
    L.add_multi_constructor(tag, lambda l,suffix,n,t=tag: {t: l.construct_scalar(n) if isinstance(n,yaml.ScalarNode) else l.construct_sequence(n, deep=True)}) if False else None
def ctor(tag):
    def f(l,n):
        if isinstance(n,yaml.ScalarNode): v=l.construct_scalar(n)
        elif isinstance(n,yaml.SequenceNode): v=l.construct_sequence(n,deep=True)
        else: v=l.construct_mapping(n,deep=True)
        return {tag:v}
    return f
for tag in ["!Ref","!Sub","!GetAtt","!Select","!Split","!Not","!Equals","!If","!Join"]:
    L.add_constructor(tag, ctor(tag))
t=yaml.load(open(sys.argv[1] if len(sys.argv) > 1 else "template.yaml"),Loader=L)
res=t['Resources']
def refs(o):
    out=set()
    if isinstance(o,dict):
        for k,v in o.items():
            if k=='!Ref' and isinstance(v,str): out.add(v.split('.')[0])
            elif k=='!GetAtt': out.add((v if isinstance(v,str) else v[0]).split('.')[0])
            elif k=='!Sub':
                s=v if isinstance(v,str) else v[0]
                out|={x.split('.')[0] for x in re.findall(r'\$\{([^}!]+)\}',s)}
            out|=refs(v)
    elif isinstance(o,list):
        for x in o: out|=refs(x)
    return out
glob=refs(t['Globals'])
params=set(t.get('Parameters',{}))
edges={}
for name,r in res.items():
    d=refs(r.get('Properties',{}))
    if r['Type']=='AWS::Serverless::Function': d|=glob
    unknown={x for x in d if x not in res and x not in params and not x.startswith('AWS::')}
    if unknown: print("UNKNOWN REFS in",name,unknown)
    edges[name]={x for x in d if x in res}
    if 'Condition' in r and r['Condition'] not in t.get('Conditions',{}): print("bad condition",name)
for name,r in res.items():
    for ev in (r.get('Properties',{}).get('Events') or {}).values():
        if ev['Type']=='HttpApi':
            edges['HttpApi'].add(name); edges[name].discard('HttpApi')
seen=set()
def dfs(n,path):
    if n in path: raise SystemExit("CYCLE: "+" -> ".join(path[path.index(n):]+[n]))
    if n in seen: return
    for m in edges.get(n,()): dfs(m,path+[n])
    seen.add(n)
for n in edges: dfs(n,[])
print("OK: no cycles,", len(res), "resources")
