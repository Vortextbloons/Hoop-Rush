const idx=JSON.parse(require('fs').readFileSync('apps/web/static/data/players-index.json','utf8')).players;
const cache=JSON.parse(require('fs').readFileSync('.raw_nba_cache/nba_headshot_status.json','utf8'));
const {execSync}=require('child_process');
function load(ref){ const s=execSync('git show '+ref+':apps/web/static/data/players-index.json',{maxBuffer:1024*1024*50}).toString(); return JSON.parse(s).players; }
const a=load('233166258'), b=load('e83c2af4b');
const key=p=>p.seasonKey+'|'+p.franchiseId+'|'+p.playerId+'|'+p.eraId;
const am=new Map(a.map(p=>[key(p),p]));
const changed=[];
for(const p of b){ const q=am.get(key(p)); if(q && (q.altIds?.nbaHeadshotAvailable)!==(p.altIds?.nbaHeadshotAvailable)){ changed.push({n:p.displayName,id:p.playerExternalId,val:p.altIds?.nbaHeadshotAvailable,cache:cache[p.playerExternalId], photo:p.altIds?.photoUrl, bbref:p.altIds?.bbref}); } }
console.log('changed',changed.length);
const t=changed.filter(c=>c.val===true); console.log('TRUE 7/??', t.length, t.map(x=>`${x.n}(${x.id}) cache=${x.cache} bbref=${x.bbref} photo=${x.photo?1:0}`).join('\n'));
const f=changed.filter(c=>c.val===false); console.log('FALSE', f.length, 'with bbref', f.filter(x=>x.bbref).length, 'with photo', f.filter(x=>x.photo).length, 'no bbref', f.filter(x=>!x.bbref).map(x=>x.n+':'+x.id).join(', '));
