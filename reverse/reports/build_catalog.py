import json, csv, os
from collections import Counter, defaultdict

BASE='/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports'
raw=json.load(open(os.path.join(BASE,'_cards_raw.json')))
RAR=raw['rarity']; F=raw['bon']; PERKS=raw['perks']; SYS=raw['sys']; PE=raw['pe']; CREW=raw['crew']
RIDX={'common':0,'rare':1,'epic':2,'legendary':3}
VE={'rig':{'rig':1.2,'arena':.5},'even':{'rig':1,'arena':1},'arena':{'rig':.8,'arena':1.75}}
RIG_SLUGS=set("okafor sato hassan jensen muller kim lindqvist kapoor mbaye naidoo chatterjee cohen nowak liu park wojcik nakamura isaksen volkova kowalczyk".split())
ARENA_SLUGS=set("iyer carter zhang ogundipe berg rao abara halvorsen fischer moreno petrov ndiaye morales dubois kovac eriksson falana marquez zielinska okoro".split())
def lean(slug):
    if slug in RIG_SLUGS: return 'rig'
    if slug in ARENA_SLUGS: return 'arena'
    return 'even'
def We(r,lv):
    if not F[r]['bp']: return 1.0
    if lv>=10: return 2.0
    if lv>=5: return 1.5
    return 1.0
def crew_pct(r,lv,ln):
    k=RAR[['common','rare','epic','legendary'][r]]
    return (k['crew0']+k['crew1']*(lv-1))*We(r,lv)*VE[ln]['rig']
def tag_pct(r,lv,ln):
    k=RAR[['common','rare','epic','legendary'][r]]
    return (k['tag0']+k['tag1']*(lv-1))*We(r,lv)*VE[ln]['rig']
def disc_pct(r,lv):
    k=RAR[['common','rare','epic','legendary'][r]]
    return (k['disc0']+k['disc1']*(lv-1)) if k['disc0']>0 else 0.0
def coll_pct(r,lv):
    return RAR[['common','rare','epic','legendary'][r]]['coll']*(1+2*(lv-1)/9)
def bp(r,lv):
    if F[r]['lv']<=0: return 0
    return F[r]['lv']+sum(1 for n in (5,10) if lv>=n)
COPIES=[1,2,3,4,6,8,11,15,20]   # copies to reach lv n+1
LEVEL_MAX=10
PACKS={'common':['crewJunior'],'rare':['crewJunior','crewSenior'],'epic':['crewJunior','crewSenior'],'legendary':['crewSenior']}
PACK_GEMS={'crewJunior':30,'crewSenior':60}

rows=[]
for c in CREW:
    slug=c['slug']; rid='common'
    r=c['r']; rname=['common','rare','epic','legendary'][r]
    ln=lean(slug)
    perk=PERKS.get(c['slug'] if 'cr-'+slug in PERKS else '', None)
    perk_key=PERKS.get('cr-'+slug)
    pkg=PACKS[rname]
    cost='/'.join(str(PACK_GEMS[p]) for p in pkg)
    matched=[cid for cid,tags in PE.items() if set(tags)&set(c['tags'])]
    rows.append({
      'id':'cr-'+slug,
      'name':c['name'],
      'rarity':rname,
      'cost':cost,
      'base':round(crew_pct(r,1,ln),4),
      'unlock':'PACK '+'+'.join(pkg)+'; SEAT '+c['sys'],
      'sys':c['sys'],
      'role':SYS[c['sys']]['role'],
      'stat':SYS[c['sys']]['stat'],
      'tags':'|'.join(c['tags']),
      'level_max':LEVEL_MAX,
      'copies_to_lv2':COPIES[0],
      'copies_to_lv10':COPIES[8],
      'crew_pct_lv1':round(crew_pct(r,1,ln),4),
      'crew_pct_lv5':round(crew_pct(r,5,ln),4),
      'crew_pct_lv10':round(crew_pct(r,10,ln),4),
      'tag_pct_lv1':round(tag_pct(r,1,ln),4),
      'disc_pct_lv1':round(disc_pct(r,1),4),
      'disc_pct_lv10':round(disc_pct(r,10),4),
      'coll_pct_lv1':round(coll_pct(r,1),4),
      'coll_pct_lv10':round(coll_pct(r,10),4),
      'bp_lv1':bp(r,1),
      'bp_lv10':bp(r,10),
      'lean':ln,
      'rig_mult':VE[ln]['rig'],
      'arena_mult':VE[ln]['arena'],
      'perk':perk_key['key'] if perk_key else '',
      'perk_label':perk_key['label'] if perk_key else '',
      'gem_dup':RAR[rname]['dupGems'],
      'clients_matched':len(matched),
    })
rows.sort(key=lambda x:(x['sys'], ['common','rare','epic','legendary'].index(x['rarity']), x['name']))
out=os.path.join(BASE,'data-cards-catalog.csv')
cols=list(rows[0].keys())
with open(out,'w',newline='',encoding='utf-8') as f:
    w=csv.DictWriter(f,fieldnames=cols); w.writeheader(); w.writerows(rows)
print("wrote",out,len(rows),"rows")

# stats
print("rarity:",Counter(r['rarity'] for r in rows))
print("sys:",Counter(r['sys'] for r in rows))
print("lean:",Counter(r['lean'] for r in rows))
print("tags:",Counter(t for r in rows for t in r['tags'].split('|')))
print("perks:",[ (r['id'],r['perk'],r['perk_label']) for r in rows if r['perk']])
print("sys x rarity:")
c=Counter((r['sys'],r['rarity']) for r in rows)
for s in ['cores','clock','memory','cooling','power','uplink']:
    print(" ",s,[c[(s,x)] for x in ['common','rare','epic','legendary']])
# common cards in dept-eligible set
print("dept eligible per sys (rare+):",Counter(r['sys'] for r in rows if r['rarity']!='common'))
