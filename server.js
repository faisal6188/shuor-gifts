// سيرفر هدايا شُعور: الأكواد، توقيع الهدايا، وحفظ الصور مشفّرة (مفتاح الصور في رابط الهدية فقط).
const http=require('http'),crypto=require('crypto');
const SITE=process.env.SITE||'https://shuor-gifts.onrender.com',SITES=[SITE,...(process.env.SITE2||'https://shuor-invites.onrender.com').split(',')],MAX=700*1024,DAYS=Number(process.env.KEEP_DAYS)||60,DB=process.env.DATABASE_URL;
const H=s=>crypto.createHash('sha256').update(s).digest('hex'),rnd=n=>crypto.randomBytes(n).toString('base64url');
const KEY=process.env.SIGN_KEY?crypto.createPrivateKey({key:Buffer.from(process.env.SIGN_KEY,'base64'),format:'der',type:'pkcs8'}):null;
const sign=t=>crypto.sign('sha256',Buffer.from(t),{key:KEY,dsaEncoding:'ieee-p1363'}).toString('base64url');
const ABC='23456789ABCDEFGHJKMNPQRSTUVWXYZ',newCode=()=>{let s='';while(s.length<8){const b=crypto.randomBytes(1)[0];if(b<248)s+=ABC[b%31]}return s},norm=c=>String(c||'').toUpperCase().replace(/[^0-9A-Z]/g,'').slice(0,8);
/* ---------- التخزين ---------- */
const pgStore=()=>{const{Pool}=require('pg'),p=new Pool({connectionString:DB,max:4,ssl:/render\.com/.test(DB)?{rejectUnauthorized:false}:false});p.on('error',e=>console.error('db',e.message));const q=(t,a)=>p.query(t,a).then(r=>r.rows);return{
 init:()=>p.query("create table if not exists photos(id text primary key,data bytea not null,at timestamptz default now());create table if not exists codes(code text primary key,note text not null default '',at timestamptz default now(),used_at timestamptz,hash text,pics int not null default 0);create table if not exists meta(k text primary key,v text not null);create table if not exists invites(id text primary key,key text not null,data text not null,at timestamptz default now());create table if not exists rsvps(inv text not null,k text not null,name text not null,n int not null,at timestamptz default now(),primary key(inv,k))"),
 get:k=>q('select v from meta where k=$1',[k]).then(r=>r[0]&&r[0].v),
 once:(k,v)=>q('insert into meta(k,v) values($1,$2) on conflict do nothing returning k',[k,v]).then(r=>r.length>0),
 del:k=>q('delete from meta where k=$1',[k]),
 put:(k,v)=>q('insert into meta(k,v) values($1,$2) on conflict(k) do update set v=excluded.v',[k,v]),
 addCode:(c,n)=>q('insert into codes(code,note) values($1,$2) on conflict do nothing returning code',[c,n]).then(r=>r.length>0),
 list:()=>q('select code,note,at,used_at from codes order by at desc,code limit 300'),
 drop:c=>q('delete from codes where code=$1 and used_at is null returning code',[c]).then(r=>r.length>0),
 code:c=>q('select code,used_at,hash from codes where code=$1',[c]).then(r=>r[0]),
 use:(c,h)=>q('update codes set used_at=now(),hash=$2 where code=$1 and used_at is null returning code',[c,h]).then(r=>r.length>0),
 pic:c=>q('update codes set pics=pics+1 where code=$1 and used_at is null and pics<8 returning code',[c]).then(r=>r.length>0),
 save:(id,d)=>q('insert into photos(id,data) values($1,$2)',[id,d]),
 photo:id=>q('select data from photos where id=$1',[id]).then(r=>r[0]&&r[0].data),
 invAll:()=>q('select i.id,i.key,i.data,coalesce(sum(r.n),0)::int as yes,count(r.k)::int as replies from invites i left join rsvps r on r.inv=i.id group by i.id order by i.at desc limit 500'),
 inv:id=>q('select id,key,data from invites where id=$1',[id]).then(r=>r[0]),
 invPut:(id,k,d)=>q('insert into invites(id,key,data) values($1,$2,$3) on conflict(id) do update set data=excluded.data',[id,k,d]),
 invDel:async id=>{await q('delete from rsvps where inv=$1',[id]);await q('delete from invites where id=$1',[id])},
 rs:id=>q('select k,name,n from rsvps where inv=$1 order by at desc limit 3000',[id]),
 rsPut:(i,k,nm,n)=>q('insert into rsvps(inv,k,name,n) values($1,$2,$3,$4) on conflict(inv,k) do update set name=excluded.name,n=excluded.n,at=now()',[i,k,nm,n]),
 clean:()=>q("delete from photos where at<now()-$1::int*interval '1 day'",[DAYS])}};
const memStore=()=>{const m=new Map(),c=new Map(),ph=new Map(),iv=new Map(),rs=new Map(),of=i=>[...(rs.get(i)||new Map()).values()];return{invAll:async()=>[...iv.values()].reverse().map(x=>({...x,yes:of(x.id).reduce((a,r)=>a+r.n,0),replies:of(x.id).length})),inv:async i=>iv.get(i),invPut:async(i,k,d)=>iv.set(i,{id:i,key:k,data:d}),invDel:async i=>{iv.delete(i);rs.delete(i)},rs:async i=>of(i).reverse(),rsPut:async(i,k,name,n)=>{if(!rs.has(i))rs.set(i,new Map());rs.get(i).set(k,{k,name,n})},init:async()=>{},get:async k=>m.get(k),once:async(k,v)=>!m.has(k)&&!!m.set(k,v),del:async k=>m.delete(k),put:async(k,v)=>m.set(k,v),addCode:async(k,n)=>!c.has(k)&&!!c.set(k,{code:k,note:n,at:new Date,used_at:null,hash:null,pics:0}),list:async()=>[...c.values()].reverse(),drop:async k=>c.has(k)&&!c.get(k).used_at&&c.delete(k),code:async k=>c.get(k),use:async(k,h)=>{const r=c.get(k);if(!r||r.used_at)return false;r.used_at=new Date;r.hash=h;return true},pic:async k=>{const r=c.get(k);return!!r&&!r.used_at&&r.pics++<8},save:async(i,d)=>ph.set(i,d),photo:async i=>ph.get(i),clean:async()=>{}}};
const db=DB?pgStore():memStore();
const ready=(async()=>{if(!DB&&process.env.RENDER){console.error('DATABASE_URL is missing');return false}await db.init();await db.once('secret',rnd(32));const z=process.env.RESET_ADMIN;if(z&&await db.get('reset')!==z){await db.del('owner');await db.put('reset',z)}db.clean().catch(()=>{});return true})().catch(e=>{console.error('db',e.message);return false});
setInterval(()=>db.clean().catch(()=>{}),6*3600e3).unref();
/* ---------- الدخول ---------- */
const slow=(p,s)=>new Promise((y,n)=>crypto.scrypt(p,s,32,(e,k)=>e?n(e):y(k.toString('hex')))),eq=(a,b)=>a.length===b.length&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
const mac=async t=>crypto.createHmac('sha256',await db.get('secret')+(await db.get('owner')||'')).update(t).digest('base64url'),token=async()=>{const e=String(Date.now()+30*864e5);return e+'.'+await mac(e)},authed=async r=>{const[e,s]=String(r.headers.authorization||'').replace('Bearer ','').split('.');return!!s&&Number(e)>Date.now()&&eq(s,await mac(e))};
const hits=new Map();setInterval(()=>hits.clear(),15*60e3).unref();const over=(r,k,max)=>{const f=String(r.headers['x-forwarded-for']||r.socket.remoteAddress).split(',')[0].trim()+k,n=(hits.get(f)||0)+1;hits.set(f,n);return n>max};
const body=async(r,max)=>{const a=[];let n=0;for await(const c of r){n+=c.length;if(n>max)throw Object.assign(new Error('big'),{code:413});a.push(c)}return Buffer.concat(a)},json=async r=>{try{return JSON.parse(await body(r,64e3))||{}}catch(e){throw Object.assign(e,{code:e.code===413?413:400})}};
/* ---------- الدعوات ---------- */
const S=(x,n)=>String(x??'').trim().slice(0,n),day=e=>{e=e||{};const o={d:/^20\d\d-\d\d-\d\d$/.test(e.d)?e.d:'',t:/^\d\d:\d\d$/.test(e.t)?e.t:'20:00',p:S(e.p,120),u:/^https:\/\/[^\s"'<>]+$/.test(e.u||'')?S(e.u,400):''};return o.d?o:null};
const invData=(b,i)=>({v:1,i,n:Math.min(20,Math.max(1,b.n|0)),a:S(b.a,30),b:S(b.b,30),m:S(b.m,400),e:day(b.e),w:day(b.w),x:S(b.x,300),c:Math.min(9999,Math.max(0,b.c|0)),r:b.r?1:0,u:Date.now()}),link=d=>{const t=require('zlib').deflateRawSync(Buffer.from(JSON.stringify(d)),{level:9}).toString('base64url');return t+'.'+sign('inv:'+t)};
const shop=async()=>{try{return JSON.parse(await db.get('shop')||'{}')}catch(e){return{}}};
http.createServer(async(q,s)=>{const org=SITES.includes(q.headers.origin)?q.headers.origin:SITE;const send=(c,b,t)=>{const o=typeof b==='object'&&!Buffer.isBuffer(b);s.writeHead(c,{'Content-Type':t||(o?'application/json':'text/plain'),'Access-Control-Allow-Origin':org,'Vary':'Origin','Access-Control-Allow-Methods':'GET,POST','Access-Control-Allow-Headers':'Content-Type,Authorization','Access-Control-Max-Age':'86400','X-Content-Type-Options':'nosniff','Cache-Control':t?'public,max-age=86400':'no-store'});s.end(o?JSON.stringify(b):b)};
try{const u=new URL(q.url,'http://x'),p=u.pathname,post=q.method==='POST';
 if(q.method==='OPTIONS')return send(204,'');
 const up=await ready;if(p==='/ok')return send(up&&KEY?200:up?200:503,up?(KEY?'ok':'ok, no key'):'no storage');
 if(!up)return send(503,{e:'down'});if(post&&q.headers.origin&&!SITES.includes(q.headers.origin))return send(403,{e:'origin'});
 const g=/^\/p\/([\w-]{12})$/.exec(p);if(g&&!post){const d=await db.photo(g[1]);return d?send(200,d,'application/octet-stream'):send(404,'gone')}
 if(p==='/check'&&post){if(over(q,'c',40))return send(429,{e:'slow'});const r=await db.code(norm((await json(q)).code));return send(200,{s:!r?'bad':r.used_at?'used':'ok'})}
 if(p==='/p'&&post){if(over(q,'c',40))return send(429,{e:'slow'});const c=norm(u.searchParams.get('c'));const d=await body(q,MAX);if(d.length<30)return send(400,{e:'empty'});if(!await db.pic(c))return send(403,{e:'code'});const id=rnd(9);await db.save(id,d);return send(200,{id})}
 if(p==='/redeem'&&post){if(!KEY)return send(503,{e:'key'});if(over(q,'c',40))return send(429,{e:'slow'});const b=await json(q),c=norm(b.code),t=String(b.data||'');if(!/^[zp][\w-]{20,12000}$/.test(t))return send(400,{e:'data'});const h=H(t);if(await db.use(c,h))return send(200,{sig:sign(t)});const r=await db.code(c);return!r?send(403,{e:'bad'}):r.hash===h?send(200,{sig:sign(t)}):send(403,{e:'used'})}
 if(p==='/admin'&&!post)return send(200,{owner:!!await db.get('owner')});
 if(p==='/admin/login'&&post){if(over(q,'l',12))return send(429,{e:'slow'});const w=String((await json(q)).pass||'');if(w.length<8||w.length>100)return send(400,{e:'short'});const o=await db.get('owner');if(!o){const x=rnd(12);if(await db.once('owner',x+':'+await slow(w,x)))return send(200,{token:await token()});return send(403,{e:'wrong'})}const[x,k]=o.split(':');return eq(k,await slow(w,x))?send(200,{token:await token()}):send(403,{e:'wrong'})}
 if(p==='/admin/codes'){if(!await authed(q))return send(401,{e:'login'});if(!post)return send(200,{codes:await db.list()});const b=await json(q);if(b.drop)return send(200,{ok:await db.drop(norm(b.drop))});const n=Math.min(30,Math.max(1,Number(b.count)|0)),note=String(b.note||'').slice(0,60),a=[];while(a.length<n){const c=newCode();if(await db.addCode(c,note))a.push(c)}return send(200,{codes:a})}
 if(p==='/d'&&!post){const x=await shop();return send(200,{sold:x.sold||[],wa:x.wa||''})}
 if(p==='/admin/d'&&post){if(!await authed(q))return send(401,{e:'login'});const b=await json(q),x=await shop();x.sold=x.sold||[];if('wa'in b)x.wa=S(b.wa,20).replace(/\D/g,'').replace(/^00/,'').replace(/^05/,'9665');const n=b.n|0;if(n>=1&&n<=20){x.sold=x.sold.filter(v=>v!==n);if(b.sold)x.sold.push(n)}await db.put('shop',JSON.stringify(x));return send(200,{sold:x.sold,wa:x.wa||''})}
 if(p==='/admin/inv'){if(!await authed(q))return send(401,{e:'login'});if(!KEY)return send(503,{e:'key'});if(!post)return send(200,{list:(await db.invAll()).map(r=>{const d=JSON.parse(r.data);return{id:r.id,key:r.key,data:d,yes:r.yes,replies:r.replies,link:link(d)}})});const b=await json(q);if(b.drop){await db.invDel(S(b.drop,20));return send(200,{ok:true})}const old=b.id?await db.inv(S(b.id,20)):null;if(b.id&&!old)return send(404,{e:'none'});const id=old?old.id:rnd(6),d=invData(b.data||{},id);if(!d.a||!d.b)return send(400,{e:'names'});await db.invPut(id,old?old.key:rnd(9),JSON.stringify(d));return send(200,{id,link:link(d)})}
 const v=/^\/inv\/([\w-]{8})(\/rsvp|\/list)?$/.exec(p);if(v){const r=await db.inv(v[1]);if(!r)return send(404,{e:'none'});const d=JSON.parse(r.data);
  if(!v[2]&&!post)return send(200,{data:d});
  if(v[2]==='/list'&&!post){const k=String(q.headers.authorization||'').replace('Bearer ','');if(!eq(H(k),H(r.key)))return send(403,{e:'key'});return send(200,{a:d.a,b:d.b,c:d.c,list:(await db.rs(r.id)).map(x=>({name:x.name,n:x.n}))})}
  if(v[2]==='/rsvp'&&post){if(over(q,'r',60))return send(429,{e:'slow'});if(!d.r)return send(403,{e:'off'});const b=await json(q),k=S(b.k,40),nm=S(b.name,40),n=Math.min(20,Math.max(0,b.n|0));if(k.length<8||!nm)return send(400,{e:'name'});const L=(await db.rs(r.id)).filter(x=>x.k!==k);if(L.length>=2999)return send(403,{e:'full'});if(d.c&&n&&L.reduce((a,x)=>a+x.n,0)+n>d.c)return send(403,{e:'full'});await db.rsPut(r.id,k,nm,n);return send(200,{ok:true})}}
 send(404,{e:'none'});
}catch(e){if(!e.code||typeof e.code!=='number')console.error(e.message);if(!s.headersSent)send(typeof e.code==='number'?e.code:500,{e:'error'});if(e.code===413)q.destroy()}}).listen(process.env.PORT||3000,()=>console.log('ready'));
