import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import os from 'node:os';
import {Pool} from 'pg';
import {connect} from '../../src/infrastructure/db.mjs';
import {hash,id,now} from '../../src/domain/core.mjs';
import {randomBytes} from 'node:crypto';

const ROOT=process.cwd();
const REPLICA_COUNT=Number(process.env.HORIZONTAL_TEST_REPLICAS||2);
if(!Number.isInteger(REPLICA_COUNT)||REPLICA_COUNT<1||REPLICA_COUNT>8)throw Error('HORIZONTAL_TEST_REPLICAS must be an integer from 1 to 8');
const SOAK_ONLY=process.env.HORIZONTAL_TEST_SOAK_ONLY==='1';
const TOTAL_POOL_BUDGET=50;
const TOTAL_WAITING_BUDGET=5000;
const distribute=(total,count)=>Array.from({length:count},(_,index)=>Math.floor(total/count)+(index<total%count?1:0));
const POOL_BUDGETS=distribute(TOTAL_POOL_BUDGET,REPLICA_COUNT);
const WAITING_BUDGETS=distribute(TOTAL_WAITING_BUDGET,REPLICA_COUNT);
const REPORT=SOAK_ONLY?'reports/independent_acceptance/ordered_scalability_soak_reproduction.json':`reports/independent_acceptance/ordered_scalability_api_replicas_${REPLICA_COUNT}.json`;
const BASE_PORT=Number(process.env.HORIZONTAL_TEST_PORT||3217);
const PORTS=Array.from({length:REPLICA_COUNT},(_,index)=>BASE_PORT+index);
const APP_NETWORK=process.env.LOAD_DOCKER_NETWORK||'recopilot-local-qa_default';
const APP_NAMES=PORTS.map((_,index)=>`recopilot-horizontal-${process.pid}-${index}`);
const STORE='loadtest-store',WIDGET='uci-demo-widget';
const ADMIN_URL=process.env.LOAD_ADMIN_DATABASE_URL||'postgresql://recopilot:recopilot_local_qa@127.0.0.1:55432/recopilot';
const REDIS_URL=process.env.REDIS_REST_URL||'http://127.0.0.1:18080';
const REDIS_TOKEN=process.env.REDIS_REST_TOKEN||'recopilot-local-qa-token';
const LOAD_CLIENT=resolve(ROOT,'reports/independent_acceptance/node_multi_replica_load.mjs');
const database=`recopilot_replicas_${Date.now()}`;
const databaseUrl=new URL(ADMIN_URL);databaseUrl.pathname=`/${database}`;
const appDatabaseUrl=new URL(databaseUrl.toString());appDatabaseUrl.hostname='postgres';appDatabaseUrl.port='5432';
const admin=new Pool({connectionString:ADMIN_URL,max:1});
const results={created_at:new Date().toISOString(),database,replicas:REPLICA_COUNT,shared_services:['PostgreSQL 16','Redis 7 via Redis REST'],per_replica:{PG_POOL_MAX:POOL_BUDGETS,RECOMMENDATION_MAX_IN_FLIGHT:POOL_BUDGETS,RECOMMENDATION_MAX_WAITING:WAITING_BUDGETS},pool_distribution:POOL_BUDGETS,waiting_budget_distribution:WAITING_BUDGETS,total_pool_budget:TOTAL_POOL_BUDGET,total_waiting_budget:TOTAL_WAITING_BUDGET,stages:[],database_dropped:false,limitations:[]};
const apps=[];
let db,created=false,keyFile,keyDirectory,keys=[];

function percentile(values,p){if(!values.length)return null;const sorted=[...values].sort((a,b)=>a-b);return Number(sorted[Math.max(0,Math.ceil(sorted.length*p)-1)].toFixed(2))}
function startApp(port,index){
 const appEnv={DATABASE_URL:appDatabaseUrl.toString(),JWT_SECRET:'local-horizontal-qa-secret-2026-do-not-use',DEMO_PASSWORD:'LocalDemo!2026',DEMO_PUBLIC_KEY:'rp_loadtest_seed_public',DEMO_SERVER_KEY:'rp_loadtest_seed_server',DEMO_STORE_ID:STORE,DEMO_MERCHANT_ID:'loadtest-merchant',DEMO_OWNER_ID:'loadtest-owner',DEMO_DOMAIN:`http://127.0.0.1:${port}`,DEMO_MODE:'false',REDIS_REST_URL:'http://redis-rest:80',REDIS_REST_TOKEN:REDIS_TOKEN,PG_POOL_MAX:String(POOL_BUDGETS[index]),RECOMMENDATION_MAX_IN_FLIGHT:String(POOL_BUDGETS[index]),RECOMMENDATION_MAX_WAITING:String(WAITING_BUDGETS[index]),RECOMMENDATION_QUEUE_TIMEOUT_MS:'30000',HTTP_LISTEN_BACKLOG:'8192',LOG_REQUESTS:'1',PORT:String(port),LOAD_LEVELS:'100,1000,5000',NODE_OPTIONS:'--import=/app/reports/independent_acceptance/load_dependency_diagnostics.mjs'};
 const args=['run','--rm','--name',APP_NAMES[index],'--network',APP_NETWORK,'--publish',`127.0.0.1:${port}:${port}`,'--volume',`${ROOT}:/app:ro`,'--workdir','/app'];
 for(const [name,value] of Object.entries(appEnv))args.push('-e',`${name}=${value}`);
 args.push('node:22','node','scripts/server.mjs');
 const child=spawn('docker',args,{cwd:ROOT,stdio:['ignore','pipe','pipe']});
 const app={child,port,index,container:APP_NAMES[index],log:''};apps.push(app);
 for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{app.log+=chunk.toString();if(app.log.length>1_000_000)app.log=app.log.slice(-1_000_000)});
 return app;
}
async function waitHealthy(app){
 for(let attempt=0;attempt<100;attempt++){
  if(app.child.exitCode!==null)throw Error(`API replica ${app.index} exited ${app.child.exitCode}: ${app.log.slice(-2000)}`);
  try{const response=await fetch(`http://127.0.0.1:${app.port}/api/v1/health`);if(response.ok)return}catch{}
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 throw Error(`API replica ${app.index} did not become healthy`);
}
async function request(app,path,body,key){
 const response=await fetch(`http://127.0.0.1:${app.port}${path}`,{method:'POST',headers:{'Content-Type':'application/json','x-api-key':key},body:JSON.stringify(body)});
 return {status:response.status,json:await response.json()};
}
function runDockerClient(total,keyOffset=0,mode='recommendations',rateParams={}){
 const urls=JSON.stringify(APP_NAMES.map((name,index)=>`http://${name}:${PORTS[index]}`));
 const args=['run','--rm','--ulimit','nofile=200000:200000','--sysctl','net.ipv4.ip_local_port_range=1024 65535','--network',APP_NETWORK,'-e',`BASE_URLS=${urls}`,'-e',`VUS=${total}`,'-e',`KEY_OFFSET=${keyOffset}`,'-e',`LOAD_MODE=${mode}`,'-e','TEST_KEYS_FILE=/keys.json','-v',`${LOAD_CLIENT}:/load.mjs:ro`,'-v',`${keyFile}:/keys.json:ro`,'node:22','node','/load.mjs'];
 for(const [name,value] of Object.entries(rateParams))args.splice(args.length-3,0,'-e',`${name}=${value}`);
 return new Promise((resolveClient,rejectClient)=>{
  const child=spawn('docker',args,{cwd:ROOT,stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';child.stdout.on('data',chunk=>stdout+=chunk.toString());child.stderr.on('data',chunk=>stderr+=chunk.toString());
  child.once('error',rejectClient);child.once('exit',code=>{
   const line=stdout.split(/\r?\n/).find(value=>value.startsWith('NODE_RESULT_JSON='));
   if(!line)return rejectClient(Error(`Docker multi-replica load client exited ${code}: ${stderr.slice(-1500)} ${stdout.slice(-500)}`));
   try{resolveClient(JSON.parse(line.slice('NODE_RESULT_JSON='.length)))}catch(error){rejectClient(error)}
  });
 });
}
async function runStage(level,keys,keyOffset){
 const client=await runDockerClient(level,keyOffset);
 const rows=await db.all('SELECT COUNT(*) AS count FROM recommendations WHERE store_id=?',[STORE]);
 const health=await Promise.all(apps.map(async app=>{try{return (await fetch(`http://127.0.0.1:${app.port}/api/v1/health`)).ok}catch{return false}}));
 const result={concurrency:level,status_counts:client.statuses,client_errors:client.errors,http_200_percentage:Number((((client.statuses['200']||0)/level)*100).toFixed(2)),p50_ms:client.latency_ms.p50,p95_ms:client.latency_ms.p95,p99_ms:client.latency_ms.p99,throughput_rps:client.throughput_rps,elapsed_seconds:client.elapsed_seconds,peak_client_sockets_per_replica:client.peak_sockets_per_replica,peak_generator_rss_bytes:client.peak_rss_bytes,free_memory_after_bytes:client.free_memory_after_bytes,recommendation_rows:Number(rows[0].count),replica_health:health};
 results.stages.push(result);
 return result;
}

try{
 await admin.query(`CREATE DATABASE "${database}"`);created=true;
 const seedEnv={...process.env,DATABASE_URL:databaseUrl.toString(),JWT_SECRET:'local-horizontal-qa-secret-2026-do-not-use',DEMO_PASSWORD:'LocalDemo!2026',DEMO_PUBLIC_KEY:'rp_loadtest_seed_public',DEMO_SERVER_KEY:'rp_loadtest_seed_server',DEMO_STORE_ID:STORE,DEMO_MERCHANT_ID:'loadtest-merchant',DEMO_OWNER_ID:'loadtest-owner',DEMO_DOMAIN:`http://127.0.0.1:${BASE_PORT}`,DEMO_MODE:'false',REDIS_REST_URL:REDIS_URL,REDIS_REST_TOKEN:REDIS_TOKEN,PORT:String(BASE_PORT)};
 const seed=spawn(process.execPath,['scripts/seed.mjs'],{cwd:ROOT,env:seedEnv,stdio:['ignore','pipe','pipe']});
 let seedOut='',seedErr='';seed.stdout.on('data',chunk=>seedOut+=chunk.toString());seed.stderr.on('data',chunk=>seedErr+=chunk.toString());
 const seedCode=await new Promise((resolve,reject)=>{seed.once('error',reject);seed.once('exit',resolve)});
 if(seedCode!==0)throw Error(`Seed failed (${seedCode}): ${seedErr.slice(-2000)}`);
 db=await connect(databaseUrl.toString());
 keys=Array.from({length:100},()=>`rp_${randomBytes(32).toString('hex')}`);
 keyDirectory=await mkdtemp(join(os.tmpdir(),'recopilot-horizontal-keys-'));
 keyFile=join(keyDirectory,'keys.json');
 await writeFile(keyFile,JSON.stringify({keys,sharedRateLimitKey:null}));
 await db.tx(async tx=>{for(const key of keys)await tx.run('INSERT INTO api_keys(id,store_id,key_hash,scope,created_at) VALUES (?,?,?,?,?)',[id(),STORE,hash(key),'public',now()])});
 results.seed=seedOut.trim().split(/\r?\n/).filter(Boolean).at(-1);
 for(let i=0;i<PORTS.length;i++){
  const app=startApp(PORTS[i],i);
  await waitHealthy(app);
 }
 for(const app of apps){
  const warmA=await request(app,'/api/v1/recommendations',{widget_id:WIDGET},'rp_loadtest_seed_public');
  const warmB=await request(app,'/api/v1/recommendations',{widget_id:WIDGET},'rp_loadtest_seed_public');
  if(warmA.status!==200||warmB.status!==200||warmB.json.data?.cache_hit!==true)throw Error(`Replica ${app.index} did not warm the shared recommendation context`);
 }
 let keyOffset=0;
 if(!SOAK_ONLY)for(const level of [100,1000,5000]){
  const stage=await runStage(level,keys,keyOffset);keyOffset+=level;
  if(stage.http_200_percentage!==100||Object.values(stage.client_errors).length||stage.replica_health.some(value=>!value))throw Error(`Replica stage failed: ${JSON.stringify(stage)}`);
 }
 if(!SOAK_ONLY&&REPLICA_COUNT>1){
  const sharedSecret=`rp_${randomBytes(32).toString('hex')}`;
  await db.run('INSERT INTO api_keys(id,store_id,key_hash,scope,created_at) VALUES (?,?,?,?,?)',[id(),STORE,hash(sharedSecret),'public',now()]);
  await writeFile(keyFile,JSON.stringify({keys,sharedRateLimitKey:sharedSecret}));
  const probe=await runDockerClient(601,0,'shared-rate-limit');
  results.shared_rate_limit={attempted:601,status_counts:probe.statuses,client_errors:probe.errors,passed:probe.statuses['200']===600&&probe.statuses['429']===1&&!Object.keys(probe.errors).length};
  if(!results.shared_rate_limit.passed)throw Error(`Rate limit was not shared consistently across replicas: ${JSON.stringify(results.shared_rate_limit)}`);
 }
 if(!SOAK_ONLY){
  const ramp=await runDockerClient(6000,keyOffset,'ramp',{RATE_START_RPS:100,RATE_END_RPS:500,RATE_DURATION_SECONDS:20});
  keyOffset+=6000;
  const rampRows=await db.all('SELECT COUNT(*) AS count FROM recommendations WHERE store_id=?',[STORE]);
  results.ramp={from_rps:100,to_rps:500,duration_seconds:20,planned_requests:ramp.planned_requests,completed:ramp.completed,status_counts:ramp.statuses,client_errors:ramp.errors,p95_ms:ramp.latency_ms.p95,throughput_rps:ramp.throughput_rps,recommendation_rows:Number(rampRows[0].count),peak_sockets_per_replica:ramp.peak_sockets_per_replica,peak_generator_rss_bytes:ramp.peak_rss_bytes};
  if(ramp.completed!==ramp.planned_requests||ramp.statuses['200']!==ramp.planned_requests||Object.keys(ramp.errors).length)throw Error(`Ramp did not complete cleanly: ${JSON.stringify(results.ramp)}`);
 }
 const soak=await runDockerClient(30000,keyOffset,'soak',{RATE_TARGET_RPS:500,RATE_DURATION_SECONDS:60});
 keyOffset+=30000;
 const soakRows=await db.all('SELECT COUNT(*) AS count FROM recommendations WHERE store_id=?',[STORE]);
 results.soak={target_rps:500,duration_seconds:60,planned_requests:soak.planned_requests,completed:soak.completed,status_counts:soak.statuses,client_errors:soak.errors,p95_ms:soak.latency_ms.p95,p99_ms:soak.latency_ms.p99,throughput_rps:soak.throughput_rps,recommendation_rows:Number(soakRows[0].count),peak_sockets_per_replica:soak.peak_sockets_per_replica,peak_generator_rss_bytes:soak.peak_rss_bytes,free_memory_after_bytes:soak.free_memory_after_bytes};
 if(soak.completed!==soak.planned_requests||soak.statuses['200']!==soak.planned_requests||Object.keys(soak.errors).length)throw Error(`Soak did not complete cleanly: ${JSON.stringify(results.soak)}`);
 const finalRows=await db.all('SELECT status,COUNT(*) AS count FROM jobs GROUP BY status ORDER BY status');
 results.jobs=finalRows;
}catch(error){results.error=String(error?.stack||error);results.limitations.push(`Local ${REPLICA_COUNT}-replica run failed; inspect the saved error before treating this profile as verified.`);}
finally{
 for(const app of apps){
  const closed=new Promise(resolve=>app.child.once('close',resolve));
  const stopper=spawn('docker',['stop','--time','3',app.container],{cwd:ROOT,stdio:'ignore'});
  await new Promise(resolve=>{stopper.once('error',resolve);stopper.once('exit',resolve)});
  await Promise.race([closed,new Promise(resolve=>setTimeout(resolve,5000))]);
  if(app.child.exitCode===null){const killer=spawn('docker',['kill',app.container],{cwd:ROOT,stdio:'ignore'});await new Promise(resolve=>{killer.once('error',resolve);killer.once('exit',resolve)});await closed;}
 }
 results.replica_diagnostics=apps.map(app=>{
  const prefixes=['LOAD_DEPENDENCY_SUMMARY ','LOAD_DEPENDENCY_FINAL ','LOAD_DEPENDENCY_SNAPSHOT '];
  const line=app.log.split(/\r?\n/).filter(x=>prefixes.some(prefix=>x.startsWith(prefix))).at(-1);
  const prefix=prefixes.find(value=>line?.startsWith(value));
  return {replica:app.index,port:app.port,metrics:line?JSON.parse(line.slice(prefix.length)):null,metrics_source:prefix?.trim()||null};
 });
 if(results.error)results.app_log_tails=apps.map(app=>({replica:app.index,lines:app.log.split(/\r?\n/).filter(Boolean).slice(-40)}));
 if(keyDirectory)await rm(keyDirectory,{recursive:true,force:true}).catch(error=>{results.key_file_cleanup_error=String(error)});
 if(db)await db.close().catch(()=>{});
 if(created){try{await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);results.database_dropped=true}catch(error){results.drop_error=String(error)}}
 await admin.end();
 await writeFile(REPORT,JSON.stringify(results,null,2));
}
console.log(JSON.stringify(results,null,2));
if(results.error||!results.database_dropped)process.exitCode=1;
