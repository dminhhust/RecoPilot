import http from 'node:http';
import {readFileSync} from 'node:fs';
import os from 'node:os';
import {performance} from 'node:perf_hooks';

const config=JSON.parse(readFileSync(process.env.TEST_KEYS_FILE,'utf8'));
const keys=config.keys||[];
const urls=JSON.parse(process.env.BASE_URLS||'[]').map(value=>new URL(value));
const mode=process.env.LOAD_MODE||'recommendations';
const total=mode==='shared-rate-limit'?601:mode==='ramp'?Math.floor((Number(process.env.RATE_START_RPS)+Number(process.env.RATE_END_RPS))*Number(process.env.RATE_DURATION_SECONDS)/2):mode==='soak'?Number(process.env.RATE_TARGET_RPS)*Number(process.env.RATE_DURATION_SECONDS):Number(process.env.VUS);
const offset=Number(process.env.KEY_OFFSET||0);
if(!Number.isInteger(total)||total<1||!urls.length||(mode==='recommendations'&&!keys.length)|| (mode==='shared-rate-limit'&&!config.sharedRateLimitKey))throw new Error('Invalid load-client configuration');

const counts=urls.map(()=>Math.floor((total+urls.length-1)/urls.length));
const agents=urls.map((url,index)=>new http.Agent({keepAlive:true,maxSockets:counts[index]+1,maxFreeSockets:counts[index]+1,timeout:0}));
const statuses={},errors={},durations=[];
const active=new Set();
let completed=0,peakSockets=urls.map(()=>0),peakRss=process.memoryUsage().rss,abortReason=null;
const sockets=agent=>Object.values(agent.sockets).reduce((n,list)=>n+list.length,0);

function request(index){
 const replica=index%urls.length,url=urls[replica],agent=agents[replica],start=performance.now();
 const key=mode==='shared-rate-limit'?config.sharedRateLimitKey:keys[(offset+index)%keys.length];
 return new Promise(resolve=>{
  let finished=false;
  const finish=result=>{
   if(finished)return;finished=true;active.delete(req);durations.push(performance.now()-start);
   if(result.status===null)errors[result.error]=(errors[result.error]||0)+1;else statuses[result.status]=(statuses[result.status]||0)+1;
   completed++;resolve();
  };
  const data='{"widget_id":"uci-demo-widget"}';
  const req=http.request({hostname:url.hostname,port:url.port||80,path:'/api/v1/recommendations',method:'POST',agent,headers:{'content-type':'application/json','content-length':Buffer.byteLength(data),'x-api-key':key}},response=>{
   response.resume();response.once('end',()=>finish({status:response.statusCode}));response.once('aborted',()=>finish({status:null,error:'RESPONSE_ABORTED'}));response.once('error',error=>finish({status:null,error:error.code||error.name}));
  });
  active.add(req);req.once('error',error=>finish({status:null,error:error.code||error.name}));req.end(data);
 });
}

const monitor=setInterval(()=>{
 for(let i=0;i<agents.length;i++)peakSockets[i]=Math.max(peakSockets[i],sockets(agents[i]));
 peakRss=Math.max(peakRss,process.memoryUsage().rss);
 if(peakRss>800*1024*1024&&!abortReason){abortReason='generator RSS safety guard';for(const req of [...active])req.destroy(new Error('generator-rss-safety-guard'))}
},25).unref();
const deadline=setTimeout(()=>{abortReason='stage deadline';for(const req of [...active])req.destroy(new Error('load-stage-deadline'))},180_000).unref();
const started=performance.now();
if(mode==='ramp'||mode==='soak'){
 const durationMs=Number(process.env.RATE_DURATION_SECONDS)*1000;
 const startRps=Number(process.env.RATE_START_RPS||process.env.RATE_TARGET_RPS);
 const endRps=Number(process.env.RATE_END_RPS||process.env.RATE_TARGET_RPS);
 if(!Number.isFinite(durationMs)||durationMs<1000||![startRps,endRps].every(value=>Number.isFinite(value)&&value>0))throw new Error('Invalid ramp or soak rate configuration');
 const tasks=[];
 while(performance.now()-started<durationMs){
  const elapsedMs=performance.now()-started;
  const fraction=Math.min(1,elapsedMs/durationMs);
  const currentRps=startRps+(endRps-startRps)*fraction;
  const target=Math.min(total,Math.floor(((startRps+currentRps)/2)*(elapsedMs/1000)));
  while(tasks.length<target)tasks.push(request(tasks.length));
  await new Promise(resolve=>setTimeout(resolve,2));
 }
 while(tasks.length<total)tasks.push(request(tasks.length));
 await Promise.all(tasks);
}else await Promise.all(Array.from({length:total},(_,index)=>request(index)));
clearInterval(monitor);clearTimeout(deadline);for(const agent of agents)agent.destroy();
const elapsed=(performance.now()-started)/1000;
const percentile=p=>{const sorted=[...durations].sort((a,b)=>a-b);return sorted.length?Number(sorted[Math.max(0,Math.ceil(sorted.length*p)-1)].toFixed(2)):null};
process.stdout.write(`NODE_RESULT_JSON=${JSON.stringify({mode,planned_requests:total,completed,statuses,errors,elapsed_seconds:Number(elapsed.toFixed(3)),throughput_rps:Number((completed/elapsed).toFixed(2)),latency_ms:{p50:percentile(.5),p95:percentile(.95),p99:percentile(.99),max:percentile(1)},peak_sockets_per_replica:peakSockets,peak_rss_bytes:peakRss,free_memory_after_bytes:os.freemem(),abort_reason:abortReason})}\n`);
