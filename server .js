// يحفظ صور الهدايا مشفّرة. المفتاح موجود في رابط الهدية فقط، فما يقدر أحد يفتح الصور من هنا.
const http=require('http'),crypto=require('crypto');
const SITE=process.env.SITE||'https://shuor-gifts.onrender.com',MAX=700*1024,DAYS=Number(process.env.KEEP_DAYS)||60,URL_=process.env.DATABASE_URL;
let db,mem=new Map();
if(URL_){const{Pool}=require('pg');db=new Pool({connectionString:URL_,max:4,ssl:/render\.com/.test(URL_)?{rejectUnauthorized:false}:false});db.on('error',e=>console.error('db',e.message))}
else if(process.env.RENDER)console.error('DATABASE_URL is missing: uploads are off');
const ready=db?db.query('create table if not exists photos(id text primary key,data bytea not null,at timestamptz default now())').then(()=>true,e=>{console.error('db',e.message);return false}):Promise.resolve(!process.env.RENDER);
const clean=()=>db&&db.query('delete from photos where at<now()-$1*interval \'1 day\'',[DAYS]).catch(()=>{});ready.then(clean);setInterval(clean,6*3600e3).unref();
const hits=new Map();setInterval(()=>hits.clear(),3600e3).unref();
const busy=ip=>{const n=(hits.get(ip)||0)+1;hits.set(ip,n);return n>20};
const send=(res,code,body='',type='text/plain')=>{res.writeHead(code,{'Content-Type':type,'Access-Control-Allow-Origin':SITE,'Access-Control-Allow-Methods':'GET,POST','Access-Control-Allow-Headers':'Content-Type','X-Content-Type-Options':'nosniff','Cache-Control':code===200&&type.includes('octet')?'public,max-age=86400':'no-store'});res.end(body)};
http.createServer(async(req,res)=>{try{
 const path=req.url.split('?')[0];
 if(req.method==='OPTIONS')return send(res,204);
 if(path==='/ok')return send(res,(await ready)?200:503,(await ready)?'ok':'no storage');
 if(req.method==='POST'&&path==='/p'){
  if(req.headers.origin&&req.headers.origin!==SITE)return send(res,403,'origin');
  if(!(await ready))return send(res,503,'no storage');
  if(busy(String(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',')[0]))return send(res,429,'slow down');
  const parts=[];let n=0;for await(const c of req){n+=c.length;if(n>MAX){send(res,413,'too big');return req.destroy()}parts.push(c)}
  if(n<30)return send(res,400,'empty');
  const id=crypto.randomBytes(9).toString('base64url'),data=Buffer.concat(parts);
  if(db)await db.query('insert into photos(id,data) values($1,$2)',[id,data]);else mem.set(id,data);
  return send(res,200,JSON.stringify({id}),'application/json');
 }
 const m=/^\/p\/([\w-]{12})$/.exec(path);
 if(req.method==='GET'&&m){await ready;const d=db?(await db.query('select data from photos where id=$1',[m[1]])).rows[0]?.data:mem.get(m[1]);return d?send(res,200,d,'application/octet-stream'):send(res,404,'gone')}
 send(res,404,'not found');
}catch(e){console.error(e.message);if(!res.headersSent)send(res,500,'error')}}).listen(process.env.PORT||3000,()=>console.log('photos ready'));
