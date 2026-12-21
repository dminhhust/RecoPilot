import http from 'node:http';
import {readFileSync} from 'node:fs';
import os from 'node:os';
import {performance} from 'node:perf_hooks';

const vus=Number(process.env.VUS);
const keys=JSON.parse(readFileSync(process.env.TEST_KEYS_FILE,'utf8'));
const offset=Number(process.env.KEY_OFFSET||0);
const base=new URL(process.env.BASE_URL);
if(!Number.isInteger(vus)||vus<1||!keys.length)throw new Error('VUS and TEST_KEYS_FILE are required');

const agent=new http.Agent({keepAlive:true,maxSockets:vus,maxFreeSockets:vus,timeout:0});
const sockets=()=>Object.values(agent.sockets).reduce((sum,list)=>sum+list.length,0);
const queued=()=>Object.values(agent.requests).reduce((sum,list)=>sum+list.length,0);
const active=new Set();
const statuses={};
const errors={};
const durations=[];
const successful=[];
const started=performance.now();
let completed=0,peakSockets=0,peakQueued=0,peakRss=process.memoryUsage().rss,abortReason=null;

function request(index){
  const start=performance.now();
  return new Promise(resolve=>{
    let settled=false;
    const done=result=>{
      if(settled)return;
      settled=true;
      active.delete(req);
      const ms=performance.now()-start;
      durations.push(ms);
      if(result.status===200)successful.push(ms);
      if(result.status===null)errors[result.error]=(errors[result.error]||0)+1;
      else statuses[result.status]=(statuses[result.status]||0)+1;
      completed++;
      resolve(result);
    };
    const req=http.request({hostname:base.hostname,port:base.port||80,path:'/api/v1/recommendations',method:'POST',agent,headers:{'content-type':'application/json','content-length':Buffer.byteLength('{"widget_id":"uci-demo-widget"}'),'x-api-key':keys[(offset+index)%keys.length]}},res=>{
      res.resume();
      res.once('end',()=>done({status:res.statusCode}));
      res.once('aborted',()=>done({status:null,error:'RESPONSE_ABORTED'}));
      res.once('error',error=>done({status:null,error:error.code||error.name||'RESPONSE_ERROR'}));
    });
    active.add(req);
    req.once('error',error=>done({status:null,error:error.code||error.name||'REQUEST_ERROR'}));
    req.end('{"widget_id":"uci-demo-widget"}');
  });
}

const monitor=setInterval(()=>{
  peakSockets=Math.max(peakSockets,sockets());
  peakQueued=Math.max(peakQueued,queued());
  peakRss=Math.max(peakRss,process.memoryUsage().rss);
  if(process.memoryUsage().rss>1_500_000_000&&!abortReason){
    abortReason='generator RSS safety guard';
    for(const req of [...active])req.destroy(new Error('generator-rss-safety-guard'));
  }
},50).unref();
const deadline=setTimeout(()=>{
  abortReason='stage deadline';
  for(const req of [...active])req.destroy(new Error('load-stage-deadline'));
},180_000).unref();

await Promise.all(Array.from({length:vus},(_,index)=>request(index)));
clearInterval(monitor);clearTimeout(deadline);agent.destroy();

const percentile=(values,p)=>{
  if(!values.length)return null;
  const sorted=[...values].sort((a,b)=>a-b);
  return Number(sorted[Math.max(0,Math.ceil(sorted.length*p)-1)].toFixed(2));
};
const elapsed=(performance.now()-started)/1000;
const result={vus,completed,statuses,errors,durations_ms:durations,successful_durations_ms:successful,duration_ms:{p50:percentile(durations,.5),p95:percentile(durations,.95),p99:percentile(durations,.99),max:percentile(durations,1)},http_200_duration_ms:{p50:percentile(successful,.5),p95:percentile(successful,.95),p99:percentile(successful,.99),max:percentile(successful,1)},elapsed_seconds:Number(elapsed.toFixed(3)),throughput_rps:Number((completed/elapsed).toFixed(2)),peak_sockets:peakSockets,peak_queued:peakQueued,peak_rss_bytes:peakRss,free_memory_after_bytes:os.freemem(),abort_reason:abortReason};
process.stdout.write(`NODE_RESULT_JSON=${JSON.stringify(result)}\n`);
