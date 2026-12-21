import {Pool,Client} from 'pg';
import http from 'node:http';
import {writeSync} from 'node:fs';
import {monitorEventLoopDelay,performance} from 'node:perf_hooks';

const samples=new Map();
const eventLoopDelay=monitorEventLoopDelay({resolution:10});
eventLoopDelay.enable();
const httpSockets={accepted:0,closed:0,open:0,peak_open:0};
const poolWaiters={peak:0,observations:0};
function samplePoolWaiters(pool){
  poolWaiters.peak=Math.max(poolWaiters.peak,pool.waitingCount||0);
  poolWaiters.observations++;
}
function record(dependency,operation,ms,pool=null){
  const key=`${dependency}.${operation}`;
  let stat=samples.get(key);
  if(!stat)samples.set(key,stat={ms:[],max_pool_waiting:0});
  stat.ms.push(Number(ms.toFixed(3)));
  if(pool)stat.max_pool_waiting=Math.max(stat.max_pool_waiting,pool.waitingCount||0);
}
function queryOperation(value){
  const sql=typeof value==='string'?value:value?.text||'';
  return sql.trim().match(/^[a-z]+/i)?.[0]?.toUpperCase()||'OTHER';
}
function summary(){
  const output={};
  for(const [key,value] of samples){
    const sorted=[...value.ms].sort((a,b)=>a-b);
    const percentile=p=>sorted[Math.max(0,Math.ceil(sorted.length*p)-1)]??null;
    output[key]={count:sorted.length,total_ms:Number(sorted.reduce((a,b)=>a+b,0).toFixed(2)),mean_ms:Number((sorted.reduce((a,b)=>a+b,0)/sorted.length).toFixed(3)),p50_ms:percentile(.5),p95_ms:percentile(.95),p99_ms:percentile(.99),max_ms:sorted.at(-1)??null,max_pool_waiting:value.max_pool_waiting};
  }
  const toMs=value=>Number.isFinite(value)?Number((value/1e6).toFixed(3)):null;
  output.event_loop_delay_ms={mean:toMs(eventLoopDelay.mean),p50:toMs(eventLoopDelay.percentile(50)),p95:toMs(eventLoopDelay.percentile(95)),p99:toMs(eventLoopDelay.percentile(99)),max:toMs(eventLoopDelay.max)};
  output.process_rss_bytes=process.memoryUsage().rss;
  output.process_cpu_usage_us=process.cpuUsage();
  output.http_server_sockets={...httpSockets};
  output.postgres_pool_waiters={...poolWaiters};
  return output;
}

const originalServerEmit=http.Server.prototype.emit;
http.Server.prototype.emit=function(event,...args){
  if(event==='connection'&&args[0]){
    httpSockets.accepted++;
    httpSockets.open++;
    httpSockets.peak_open=Math.max(httpSockets.peak_open,httpSockets.open);
    args[0].once('close',()=>{httpSockets.closed++;httpSockets.open=Math.max(0,httpSockets.open-1)});
  }
  return originalServerEmit.call(this,event,...args);
};

const originalConnect=Pool.prototype.connect;
Pool.prototype.connect=function(callback){
  const started=performance.now();
  samplePoolWaiters(this);
  if(typeof callback==='function'){
   const result=originalConnect.call(this,(error,client,release)=>{
    samplePoolWaiters(this);
    record('postgres.pool_acquire','CONNECT',performance.now()-started,this);
    callback(error,client,release);
   });
   samplePoolWaiters(this);
   return result;
  }
  const result=originalConnect.apply(this,arguments);
  samplePoolWaiters(this);
  if(result&&typeof result.then==='function')return result.then(value=>{samplePoolWaiters(this);record('postgres.pool_acquire','CONNECT',performance.now()-started,this);return value},error=>{samplePoolWaiters(this);record('postgres.pool_acquire','CONNECT',performance.now()-started,this);throw error});
  return result;
};
const originalClientQuery=Client.prototype.query;
Client.prototype.query=function(...args){
  const operation=queryOperation(args[0]),started=performance.now();
  const callbackIndex=args.findLastIndex(value=>typeof value==='function');
  let recorded=false;
  const finish=()=>{if(recorded)return;recorded=true;record('postgres.client_query',operation,performance.now()-started)};
  if(callbackIndex>=0){
    const callback=args[callbackIndex];
    args[callbackIndex]=function(...callbackArgs){finish();return callback.apply(this,callbackArgs)};
  }
  let result;
  try{result=originalClientQuery.apply(this,args)}catch(error){finish();throw error}
  if(result&&typeof result.then==='function')return result.then(value=>{finish();return value},error=>{finish();throw error});
  if(callbackIndex<0&&result&&typeof result.once==='function'){
    result.once('end',finish);
    result.once('error',finish);
  }
  return result;
};

const originalFetch=globalThis.fetch.bind(globalThis);
globalThis.fetch=async(input,init)=>{
  let target,operation='OTHER';
  try{
    target=new URL(typeof input==='string'?input:input.url);
    if(target.port==='18080'||target.hostname==='redis-rest')operation=JSON.parse(init?.body||'[]')[0]||'OTHER';
  }catch{}
  const started=performance.now();
  try{
    const response=await originalFetch(input,init);
    if(target?.port==='18080'||target?.hostname==='redis-rest'){
      await response.clone().arrayBuffer();
      record('redis_rest',String(operation).toUpperCase(),performance.now()-started);
    }
    return response;
  }catch(error){
    if(target?.port==='18080'||target?.hostname==='redis-rest')record('redis_rest',String(operation).toUpperCase(),performance.now()-started);
    throw error;
  }
};

process.once('SIGTERM',()=>{
  writeSync(1,`LOAD_DEPENDENCY_SUMMARY ${JSON.stringify(summary())}\n`);
  process.exit(0);
});

const expectedRecommendationLogs=(process.env.LOAD_LEVELS||'100,1000,5000,10000,50000,100000').split(',').map(Number).reduce((a,b)=>a+(Number.isFinite(b)?b:0),0)+2;
const expectedHealthLogs=(process.env.LOAD_LEVELS||'100,1000,5000,10000,50000,100000').split(',').filter(Boolean).length+1;
let recommendationLogs=0,healthLogs=0,finalWritten=false;
const originalConsoleLog=console.log.bind(console);
console.log=(...args)=>{
  try{
    const row=JSON.parse(String(args[0]));
    if(row.path==='/api/v1/recommendations'){
      if(++recommendationLogs===expectedRecommendationLogs&&!finalWritten){finalWritten=true;writeSync(1,`LOAD_DEPENDENCY_FINAL ${JSON.stringify(summary())}\n`)}
      return;
    }
    if(row.path==='/api/v1/health'){
      if(++healthLogs===expectedHealthLogs&&!finalWritten){finalWritten=true;writeSync(1,`LOAD_DEPENDENCY_FINAL ${JSON.stringify(summary())}\n`)}
      return;
    }
  }catch{}
  originalConsoleLog(...args);
};

writeSync(1,'LOAD_DIAGNOSTICS_READY\n');
setInterval(()=>writeSync(1,`LOAD_DEPENDENCY_SNAPSHOT ${JSON.stringify(summary())}\n`),500).unref();
