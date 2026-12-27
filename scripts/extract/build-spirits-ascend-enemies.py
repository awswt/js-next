from pathlib import Path
import json,pickle,hashlib
ROOT=Path(r'E:\google\workspace\js')
src=ROOT/'raw_assets/_decoded_tables.pkl'
out=Path('data/tables/seed/spirits-ascend-enemies.json')
t=pickle.load(src.open('rb'))
asc=t['spirit_ascend_campaigns']; ids={int(r['idcampaign']) for r in asc}
troops=[r for r in t['campaign_troops'] if int(r.get('idcampaign') or 0) in ids]
army_rows=[r for r in t['campaign_troop_armys'] if int(r.get('idcampaign') or 0) in ids]
cats={int(r.get('army_categorys') or 0) for r in army_rows}; cats.discard(0)
army_ids={int(r.get('idarmy') or 0) for r in army_rows}; army_ids.discard(0)
armys=[r for r in t['armys'] if int(r.get('category') or 0) in cats or int(r['id']) in army_ids]
tpl_ids={int(r['idarmy_template']) for r in armys}
tpls=[r for r in t['army_templates'] if int(r['id']) in tpl_ids]
skill_ids={int(r['activeskill']) for r in armys if r.get('activeskill')}
skills=[r for r in t['skills'] if int(r['id']) in skill_ids]
def row(r): return {k:v for k,v in r.items() if not isinstance(v,(bytes,bytearray))}
payload={'meta':{'source':'raw_assets/_decoded_tables.pkl','sourceSha256':hashlib.sha256(src.read_bytes()).hexdigest(),'campaignIds':sorted(ids)},'campaigns':[row(r) for r in asc if int(r['idcampaign']) in ids],'troops':[row(r) for r in troops],'troopArmys':[row(r) for r in army_rows],'armys':[row(r) for r in armys],'templates':[row(r) for r in tpls],'skills':[row(r) for r in skills]}
s=json.dumps(payload,ensure_ascii=False,indent=1,default=str)+'\n'; out.write_text(s,encoding='utf-8')
print(len(ids),len(troops),len(army_rows),cats,len(armys),len(tpls),len(s))
