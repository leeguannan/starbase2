import re, json, csv, os
from collections import Counter, defaultdict

ROOT='/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public'
s=open(os.path.join(ROOT,'src/cards.js')).read()

# ---- RARITY
rarity_blk = re.search(r',k=\[(.*?)\],S=\{common:0', s, re.S).group(1)
RAR = {}
for m in re.finditer(r'\{id:"(\w+)",label:"(\w+)",color:"(#\w+)",crew:\[([\d.]+),([\d.]+)\],tag:\[([\d.]+),([\d.]+)\],disc:\[([\d.]+),([\d.]+)\],coll:([\d.]+),dupGems:(\d+)\}', rarity_blk):
    g=m.groups()
    RAR[g[0]]=dict(id=g[0],label=g[1],color=g[2],
        crew0=float(g[3]),crew1=float(g[4]),
        tag0=float(g[5]),tag1=float(g[6]),
        disc0=float(g[7]),disc1=float(g[8]),
        coll=float(g[9]),dupGems=int(g[10]))
print("RARITY:", json.dumps(RAR, indent=1))

# ---- BON F
i=s.find('F=[{lv:0')
print("F slice:", s[i:i+260])
F=[]
for m in re.finditer(r'\{lv:(\d+),bp:(\d+),dept:(\d+),night:([\d.]+),nightMin:(\d+),build:([\d.]+),stamp:(\d+)\}', s[i:i+400]):
    g=m.groups()
    F.append(dict(lv=int(g[0]),bp=int(g[1]),dept=int(g[2]),night=float(g[3]),nightMin=int(g[4]),build=float(g[5]),stamp=int(g[6])))
print("BON:", F)

# ---- PERK map N
Nblk = re.search(r'N=\{"cr-volkova".*?\}\},Ve=', s, re.S).group(0)
PERKS={}
for m in re.finditer(r'"(cr-\w+)":\{key:"(\w+)",label:"([^"]*)"\}', Nblk):
    PERKS[m.group(1)]=dict(key=m.group(2),label=m.group(3))
print("PERK:", PERKS)

# ---- rig/arena Ve
print("Ve:", re.search(r'Ve=\{(.*?)\},Ge=', s, re.S).group(1))
print("mt:", re.search(r'mt=\[(.*?)\],yt=', s, re.S).group(1))
print("yt:", re.search(r',yt=\[(.*?)\],Et=', s, re.S).group(1))

# ---- crew wt
wt = re.search(r'const wt=\[(.*?)\],bt=', s, re.S).group(1)
crew = re.findall(r'\["(\w+)","([^"]+)","(\w+)",(\d+),\[([^\]]*)\],"([^"]*)"\]', wt)
print("CREW count:", len(crew))

# ---- sys de
de = re.search(r'de=\[\{id:"cores".*?\}\],M=', s, re.S).group(0)
SYS={}
for m in re.finditer(r'\{id:"(\w+)",role:"([^"]+)",roles:"([^"]+)",stat:"([^"]+)",how:"([^"]*)"\}', de):
    SYS[m.group(1)]=dict(role=m.group(2),roles=m.group(3),stat=m.group(4),how=m.group(5))
print("SYS:", json.dumps(SYS, indent=1, ensure_ascii=False))

# ---- tags bt
bt = re.search(r'bt=\[("ROOKIE".*?)\],Be=', s, re.S).group(1)
TAGS=[x.strip().strip('"') for x in bt.split(',')]
print("TAGS:", TAGS)

# ---- pe (client wants) : map id -> [tags]
pe_blk = re.search(r'pe=\{(.*?)\},Re=', s, re.S).group(1)
PE={}
for m in re.finditer(r'(\w+):\[([^\]]*)\]', pe_blk):
    PE[m.group(1)]=[t.strip().strip('"') for t in m.group(2).split(',') if t.strip()]
print("PE count:", len(PE))
print(json.dumps(PE, indent=0, ensure_ascii=False))

# ---- Be md map (retired attractions -> tier)
Be_blk = re.search(r'Be=\{\};(\[\[.*?\]\])\.forEach', s, re.S).group(1)
MD={}
for m in re.finditer(r'\[(\d+),"([^"]+)"\]', Be_blk):
    MD[m.group(2)]=int(m.group(1))
print("MD:", MD)

# ---- packs X
print("PACK BLK:", re.search(r'X=\{crewJunior.*?\}\},vt=', s, re.S).group(0)[:2000])

# ---- client id list (pe keys) with names? look for client definitions elsewhere
json.dump(dict(rarity=RAR,bon=F,perks=PERKS,sys=SYS,tags=TAGS,pe=PE,md=MD,
               crew=[dict(slug=c[0],name=c[1],sys=c[2],r=int(c[3]),tags=[t.strip().strip('"') for t in c[4].split(',') if t.strip()],bio=c[5]) for c in crew]),
          open('/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/_cards_raw.json','w'), indent=1, ensure_ascii=False)
print("saved")
