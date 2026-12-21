import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,relative} from 'node:path';
import {connect} from '../src/infrastructure/db.mjs';
import {httpListenBacklog} from '../src/infrastructure/runtime-config.mjs';
import {createApi} from '../src/api.mjs';
import {runJobs} from '../src/services/jobs.mjs';

if(!process.env.JWT_SECRET){
 if(process.env.DATABASE_URL)throw Error('JWT_SECRET required');
 process.env.JWT_SECRET='local-development-only-change-this-secret';
}
if(!process.env.DATABASE_URL&&process.env.NODE_ENV!=='production')process.env.DEMO_MODE??='true';

const db=await connect();
await db.migrate();
const api=createApi(db);
const port=Number(process.env.PORT||3000);
const backlog=httpListenBacklog();
const root=resolve('frontend');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json'};

http.createServer(async(req,res)=>{
 let admissionRelease;
 try{
  const u=new URL(req.url,`http://localhost:${port}`);
  if(u.pathname.startsWith('/api/')){
   const queueAbort=new AbortController();
   const onRequestAborted=()=>queueAbort.abort();
   req.once('aborted',onRequestAborted);
   admissionRelease=await api.acquireRecommendation(req.method,u.pathname,{signal:queueAbort.signal});
   req.removeListener('aborted',onRequestAborted);
   if(admissionRelease===null){
    if(req.aborted)return;
    req.resume();
    const rejected=api.recommendationCapacityResponse();
    res.writeHead(rejected.status,Object.fromEntries(rejected.headers));
    res.end(Buffer.from(await rejected.arrayBuffer()));
    return;
   }
   let bytes=0;
   const parts=[];
   for await(const chunk of req){
    bytes+=chunk.length;
    if(bytes>2_000_000){res.writeHead(413);res.end();return;}
    parts.push(chunk);
   }
   const response=await api(new Request(u,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(parts)}),{admissionRelease});
   res.writeHead(response.status,Object.fromEntries(response.headers));
   res.end(Buffer.from(await response.arrayBuffer()));
   return;
  }
  const file=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(relative(root,file).startsWith('..'))throw Error('Not found');
  const data=await readFile(file);
  res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff'});
  res.end(data);
 }catch{
  if(!res.headersSent){res.writeHead(404);res.end('Not found');}
 }finally{
  admissionRelease?.();
 }
}).listen({port,host:process.env.LISTEN_HOST,backlog},()=>console.log(`RecoPilot http://localhost:${port} (backlog ${backlog})`));

setInterval(()=>runJobs(db).catch(console.error),2000).unref();
