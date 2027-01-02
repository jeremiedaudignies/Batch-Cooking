// Relais de synchronisation Batch Cooking : base D1 liée sous le nom DB
const ENTETES={'Access-Control-Allow-Origin':'https://jeremiedaudignies.github.io','Content-Type':'application/json','Cache-Control':'no-store'};
const rep=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:ENTETES});
const TABLES=['CREATE TABLE IF NOT EXISTS items(k TEXT PRIMARY KEY,v TEXT,t INTEGER NOT NULL,n INTEGER NOT NULL)','CREATE INDEX IF NOT EXISTS items_n ON items(n)',
  'CREATE TABLE IF NOT EXISTS acces(id INTEGER PRIMARY KEY CHECK(id=1),h TEXT NOT NULL)','CREATE TABLE IF NOT EXISTS echecs(ip TEXT PRIMARY KEY,n INTEGER NOT NULL,h INTEGER NOT NULL)'];
let pret=false;
async function empreinte(s){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('batch-cooking:'+s));return[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
export default{async fetch(req,env){
  if(req.method!=='POST')return rep({ok:true});
  try{
    const db=env.DB;if(!pret){await db.batch(TABLES.map(s=>db.prepare(s)));pret=true}
    const ip=req.headers.get('CF-Connecting-IP')||'?',heure=Math.floor(Date.now()/36e5);
    const d=await req.json(),code=String(d.code||'');
    const e=await db.prepare('SELECT n FROM echecs WHERE ip=? AND h=?').bind(ip,heure).first();
    if(e&&e.n>=10)return rep({erreur:'bloque'},429);
    let a=await db.prepare('SELECT h FROM acces WHERE id=1').first();
    // Le premier appareil connecté fixe le code
    if(!a){if(!d.creer)return rep({vide:true});
      if(code.length<8)return rep({erreur:'court'},400);
      await db.prepare('INSERT OR IGNORE INTO acces(id,h) VALUES(1,?)').bind(await empreinte(code)).run();
      a=await db.prepare('SELECT h FROM acces WHERE id=1').first()}
    if(a.h!==await empreinte(code)){
      await db.prepare('INSERT INTO echecs(ip,n,h) VALUES(?1,1,?2) ON CONFLICT(ip) DO UPDATE SET n=CASE WHEN h=?2 THEN n+1 ELSE 1 END,h=?2').bind(ip,heure).run();
      return rep({erreur:'code'},403)}
    // La valeur la plus récente l'emporte, clé par clé
    if(d.items?.length)await db.prepare("INSERT INTO items(k,v,t,n) SELECT json_extract(value,'$.k'),json_extract(value,'$.v'),json_extract(value,'$.t'),(SELECT COALESCE(MAX(n),0)+1 FROM items) FROM json_each(?1) WHERE true ON CONFLICT(k) DO UPDATE SET v=excluded.v,t=excluded.t,n=excluded.n WHERE excluded.t>items.t").bind(JSON.stringify(d.items)).run();
    // Les appareils restés en 1.17 ne connaissent pas le Stock : il ne leur est pas envoyé
    const r=await db.prepare("SELECT k,v,t,n FROM items WHERE n>?1 AND (?2>=2 OR k NOT LIKE 'st%') ORDER BY n").bind(+d.depuis||0,+d.v||1).all();
    return rep({n:r.results.at(-1)?.n??(+d.depuis||0),items:r.results})
  }catch(x){return rep({erreur:'serveur',detail:String(x?.message||x)},500)}}};
