import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import os from 'node:os';
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {Pool} from 'pg';
import {connect,one} from '../../src/infrastructure/db.mjs';
import {hash,id,now} from '../../src/domain/core.mjs';
import {randomBytes} from 'node:crypto';

const ROOT=process.cwd();
const REPORT_STEM=process.env.LOAD_REPORT_STEM||'load_capacity';
if(!/^[a-z0-9_-]+$/i.test(REPORT_STEM))throw new Error('LOAD_REPORT_STEM may contain only letters, numbers, underscore and dash');
const RESULTS=resolve(ROOT,`reports/independent_acceptance/${REPORT_STEM}_results.json`);
const MARKDOWN=resolve(ROOT,`reports/independent_acceptance/${REPORT_STEM}.md`);
const LOG=resolve(ROOT,`reports/independent_acceptance/${REPORT_STEM}_server.log`);
const LEVELS=(process.env.LOAD_LEVELS||'100,1000,5000,10000,50000,100000').split(',').map(Number).filter(Number.isFinite);
const TOTAL=LEVELS.reduce((a,b)=>a+b,0);
const SOCKET_CAP=Number(process.env.LOAD_CLIENT_SOCKET_CAP||10000);
if(!Number.isInteger(SOCKET_CAP)||SOCKET_CAP<1)throw new Error('LOAD_CLIENT_SOCKET_CAP must be a positive integer');
const DEADLINE_MS=60000;
const GENERATOR_RSS_LIMIT=800*1024*1024;
const PORT=Number(process.env.LOAD_SERVER_PORT||3117);
const DOCKER_SERVER=process.env.LOAD_SERVER_DRIVER==='docker';
const DOCKER_NETWORK=process.env.LOAD_DOCKER_NETWORK||'recopilot-local-qa_default';
const DOCKER_BACKLOG_TUNE=process.env.LOAD_DOCKER_TUNE_BACKLOG==='1';
const SERVER_CONTAINER=`recopilot-load-app-${process.pid}`;
const STORE='loadtest-store';
const WIDGET='uci-demo-widget';
const ADMIN_URL=process.env.LOAD_ADMIN_DATABASE_URL||'postgresql://recopilot:recopilot_local_qa@127.0.0.1:55432/recopilot';
const REDIS_URL=process.env.REDIS_REST_URL||'http://127.0.0.1:18080';
const REDIS_TOKEN=process.env.REDIS_REST_TOKEN||'recopilot-local-qa-token';
const testDb='recopilot_load_'+Date.now().toString();
const testUrl=new URL(ADMIN_URL);testUrl.pathname='/'+testDb;
const keyCount=Math.ceil(TOTAL/600);
const results={
  created_at:new Date().toISOString(),
  target:'POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage',
  environment:{node:process.version,platform:process.platform,cpu_count:os.availableParallelism?.()??os.cpus().length,total_memory_bytes:os.totalmem(),free_memory_before_bytes:os.freemem(),postgres:'Docker PostgreSQL 16',redis:'Docker Redis 7 via Serverless Redis HTTP proxy',server_driver:DOCKER_SERVER?'Docker Node app on shared QA bridge network':'Native Node app',docker_network:DOCKER_SERVER?DOCKER_NETWORK:null,docker_backlog_sysctl_tuned:DOCKER_BACKLOG_TUNE,k6_source_port_range:process.env.LOAD_DRIVER==='docker-k6'?'1024-65535':null,server_port:PORT,http_listen_backlog:Number(process.env.HTTP_LISTEN_BACKLOG||8192),postgres_pool_max:Number(process.env.PG_POOL_MAX||5),recommendation_max_in_flight:Number(process.env.RECOMMENDATION_MAX_IN_FLIGHT||Math.min(50,Number(process.env.PG_POOL_MAX||5))),recommendation_max_waiting:Number(process.env.RECOMMENDATION_MAX_WAITING||5000),recommendation_queue_timeout_ms:Number(process.env.RECOMMENDATION_QUEUE_TIMEOUT_MS||30000),request_logging:process.env.LOG_REQUESTS==='1',diagnostic_log_interception:DOCKER_SERVER&&Boolean(process.env.LOAD_DIAGNOSTIC_PRELOAD),rate_limit:'600 requests/minute per API key; rotated across test-only keys'},
  load_model:{driver:process.env.LOAD_DRIVER==='docker-k6'?'Docker k6':process.env.LOAD_DRIVER==='docker-node'?'Docker Node HTTP':'Node http.Agent',server_driver:DOCKER_SERVER?'Docker Node app on shared QA bridge network':'Native Node app',requested_concurrency_levels:LEVELS,requests_per_level:'equal to requested concurrency; one request per offered client',client_socket_cap:process.env.LOAD_DRIVER==='docker-k6'?null:SOCKET_CAP,client_socket_cap_reason:process.env.LOAD_DRIVER==='docker-k6'?'k6 virtual users issue one request each; application is addressed directly on the shared Docker bridge network':`Configured load-generator maxSockets=${SOCKET_CAP}; levels above this are queued in the client and are not simultaneous server sockets`,stage_deadline_ms:process.env.LOAD_DRIVER==='docker-k6'||process.env.LOAD_DRIVER==='docker-node'?180000:DEADLINE_MS,generator_rss_abort_bytes:GENERATOR_RSS_LIMIT},
  database:{name:testDb,seed:null,rows_after_stages:[],dropped_after_test:false},
  warmup:null,
  stages:[],
  recovery_checks:[],
  server_log:`${REPORT_STEM}_server.log`,
  limitations:[]
};

let admin,db,server,agent,serverLog='',createdDb=false,keyDirectory=null,keyFile=null;
const env={...process.env,DATABASE_URL:testUrl.toString(),JWT_SECRET:'local-load-qa-secret-2026-do-not-use-outside-qa',DEMO_PASSWORD:'LocalDemo!2026',DEMO_PUBLIC_KEY:'rp_loadtest_seed_public',DEMO_SERVER_KEY:'rp_loadtest_seed_server',DEMO_STORE_ID:STORE,DEMO_MERCHANT_ID:'loadtest-merchant',DEMO_OWNER_ID:'loadtest-owner',DEMO_DOMAIN:`http://127.0.0.1:${PORT}`,PORT:String(PORT),REDIS_REST_URL:REDIS_URL,REDIS_REST_TOKEN:REDIS_TOKEN,DEMO_MODE:'false'};

async function saveEvidence(){
  await writeFile(RESULTS,JSON.stringify(results,null,2));
  const rows=results.stages.map(x=>`| ${x.requested_concurrency} | ${x.requests_attempted} | ${x.responses_200} | ${x.http_200_percentage}% | ${x.other_http_responses} | ${x.client_errors} | ${x.successful_latency_ms.p50??'—'} | ${x.successful_latency_ms.p95??'—'} | ${x.latency_ms.p95??'—'} | ${x.successful_throughput_rps??'—'} | ${x.throughput_rps??'—'} | ${x.peak_client_sockets} | ${x.peak_queued_requests} | ${x.status} |`).join('\n');
  const diagnostics=results.dependency_metrics?`\n## Dependency and socket diagnostics\n\n\`\`\`json\n${JSON.stringify(results.dependency_metrics,null,2)}\n\`\`\`\n`:'';
  const driverNote=process.env.LOAD_DRIVER==='docker-k6'?`Docker k6 ran ${LEVELS.join(', ')} virtual users on the ${DOCKER_SERVER?`shared ${DOCKER_NETWORK} Docker network`:'host-gateway route'}. Each VU issued one request. The API ran ${DOCKER_SERVER?'in a Node container on the same bridge':'as a native Node process'}.`: `The Node HTTP load generator was capped at ${SOCKET_CAP.toLocaleString()} sockets; requests above this cap queue in the client and are not simultaneous server connections.`;
  const md=`# Local Docker-backed load and latency test\n\nExecuted ${results.created_at} with host Node ${process.version}. Endpoint: ${results.target}. The benchmark database is isolated and dropped after the run.\n\nEach stage schedules one recommendation request per requested client. ${driverNote} Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.\n\n| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |\n|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|\n${rows}\n\nA stage passes the HTTP 200 objective when at least 99% of offered requests receive HTTP 200, no transport errors occur, and any non-200 response is the documented admission 503. Latency percentiles are recorded independently and have no arbitrary pass threshold. Successful-response percentiles include only HTTP 200 responses. All-attempt percentiles include failures where measured. This is a single-host stress test, not a hosted capacity or production SLA result.\n${diagnostics}\n## Safety and recovery\n\n- Generator RSS guard: ${GENERATOR_RSS_LIMIT.toLocaleString()} bytes; stage deadline: ${results.load_model.stage_deadline_ms} ms.\n- Database seed: ${JSON.stringify(results.database.seed)}.\n- Database row counts after each stage: ${JSON.stringify(results.database.rows_after_stages)}.\n- Isolated database dropped: ${results.database.dropped_after_test}.\n- Docker service recovery checks: ${JSON.stringify(results.recovery_checks||[])}.\n- Limitations: ${results.limitations.join(' ')}\n`;
  await writeFile(MARKDOWN,md);
  if(serverLog)await writeFile(LOG,serverLog);
}

function runChild(script,childEnv){
  return new Promise((resolveChild,reject)=>{
    const p=spawn(process.execPath,[resolve(ROOT,script)],{cwd:ROOT,env:childEnv,stdio:['ignore','pipe','pipe']});
    let stdout='',stderr='';p.stdout.on('data',d=>stdout+=d);p.stderr.on('data',d=>stderr+=d);
    p.once('error',reject);p.once('exit',code=>code===0?resolveChild({stdout,stderr}):reject(Error(`${script} exited ${code}: ${stderr.slice(-2000)}`)));
  });
}

function startServer(){
  const serverEnv={...env};
  if(process.env.LOAD_DIAGNOSTIC_PRELOAD)serverEnv.NODE_OPTIONS=[serverEnv.NODE_OPTIONS,`--import=${pathToFileURL(resolve(ROOT,process.env.LOAD_DIAGNOSTIC_PRELOAD)).href}`].filter(Boolean).join(' ');
  if(DOCKER_SERVER){
    const databaseUrl=new URL(testUrl.toString());databaseUrl.hostname='postgres';databaseUrl.port='5432';
    const poolMax=Number(process.env.PG_POOL_MAX||50);
    const dockerEnv={DATABASE_URL:databaseUrl.toString(),PORT:String(PORT),JWT_SECRET:serverEnv.JWT_SECRET,DEMO_PASSWORD:serverEnv.DEMO_PASSWORD,DEMO_PUBLIC_KEY:serverEnv.DEMO_PUBLIC_KEY,DEMO_SERVER_KEY:serverEnv.DEMO_SERVER_KEY,DEMO_STORE_ID:serverEnv.DEMO_STORE_ID,DEMO_MERCHANT_ID:serverEnv.DEMO_MERCHANT_ID,DEMO_OWNER_ID:serverEnv.DEMO_OWNER_ID,DEMO_DOMAIN:serverEnv.DEMO_DOMAIN,DEMO_MODE:'false',REDIS_REST_URL:'http://redis-rest:80',REDIS_REST_TOKEN:REDIS_TOKEN,PG_POOL_MAX:String(poolMax),HTTP_LISTEN_BACKLOG:String(process.env.HTTP_LISTEN_BACKLOG||8192),RECOMMENDATION_MAX_IN_FLIGHT:String(process.env.RECOMMENDATION_MAX_IN_FLIGHT||Math.min(50,poolMax)),RECOMMENDATION_MAX_WAITING:String(process.env.RECOMMENDATION_MAX_WAITING||5000),RECOMMENDATION_QUEUE_TIMEOUT_MS:String(process.env.RECOMMENDATION_QUEUE_TIMEOUT_MS||30000)};
    if(process.env.LOAD_DIAGNOSTIC_PRELOAD){dockerEnv.NODE_OPTIONS=`--import=/app/${process.env.LOAD_DIAGNOSTIC_PRELOAD.replaceAll('\\','/')}`;dockerEnv.LOG_REQUESTS='1'}
    const args=['run','--rm','--name',SERVER_CONTAINER];
    if(DOCKER_BACKLOG_TUNE){const backlog=String(process.env.HTTP_LISTEN_BACKLOG||8192);args.push('--sysctl',`net.core.somaxconn=${backlog}`,'--sysctl',`net.ipv4.tcp_max_syn_backlog=${backlog}`)}
    args.push('--network',DOCKER_NETWORK,'--publish',`127.0.0.1:${PORT}:${PORT}`,'--volume',`${ROOT}:/app:ro`,'--workdir','/app');
    for(const [name,value] of Object.entries(dockerEnv))args.push('-e',`${name}=${value}`);
    args.push(process.env.LOAD_SERVER_IMAGE||'node:22','node','scripts/server.mjs');
    server=spawn('docker',args,{cwd:ROOT,stdio:['ignore','pipe','pipe']});
  }else server=spawn(process.execPath,[resolve(ROOT,'scripts/server.mjs')],{cwd:ROOT,env:serverEnv,stdio:['ignore','pipe','pipe']});
  server.stdout.on('data',d=>{serverLog+=d.toString();if(serverLog.length>500000)serverLog=serverLog.slice(-500000)});
  server.stderr.on('data',d=>{serverLog+=d.toString();if(serverLog.length>500000)serverLog=serverLog.slice(-500000)});
  return new Promise(async(resolveServer,reject)=>{
    let attempts=0;const check=async()=>{
      if(server.exitCode!==null)return reject(Error(`API server exited ${server.exitCode}`));
      try{const r=await fetch(`http://127.0.0.1:${PORT}/api/v1/health`);if(r.ok)return resolveServer();}catch{}
      if(++attempts>100)return reject(Error('API server health did not become ready'));
      setTimeout(check,100);
    };check();
  });
}

async function stopServer(){
  if(!server||server.exitCode!==null)return;
  if(DOCKER_SERVER){
    await new Promise(resolveStop=>{const stopper=spawn('docker',['stop','--time','3',SERVER_CONTAINER],{cwd:ROOT,stdio:'ignore'});stopper.once('error',resolveStop);stopper.once('exit',resolveStop)});
    await Promise.race([new Promise(r=>server.once('exit',r)),new Promise(r=>setTimeout(r,5000))]);
    return;
  }
  server.kill();
  await Promise.race([new Promise(r=>server.once('exit',r)),new Promise(r=>setTimeout(r,5000))]);
}

async function postFetch(path,body,key){
  const r=await fetch(`http://127.0.0.1:${PORT}${path}`,{method:'POST',headers:{'content-type':'application/json','x-api-key':key},body:JSON.stringify(body)});
  const payload=await r.json();return {status:r.status,data:payload.data??payload.error};
}

function sockets(agent){return Object.values(agent.sockets).reduce((n,x)=>n+x.length,0)}
function queued(agent){return Object.values(agent.requests).reduce((n,x)=>n+x.length,0)}

function runOne(body,key){
  const started=performance.now();
  return new Promise(resolveRequest=>{
    let settled=false;let responseBody='';let status=null;
    const done=result=>{if(settled)return;settled=true;inFlight.delete(req);result.ms=performance.now()-started;resolveRequest(result)};
    const req=http.request({hostname:'127.0.0.1',port:PORT,path:'/api/v1/recommendations',method:'POST',agent,headers:{'content-type':'application/json','x-api-key':key,'content-length':Buffer.byteLength(body)}},res=>{
      status=res.statusCode;res.on('data',chunk=>{if(responseBody.length<8192)responseBody+=chunk.toString()});
      res.on('end',()=>{let json={};try{json=JSON.parse(responseBody)}catch{};done({status,cache_hit:json.data?.cache_hit??false,admission_rejected:json.error?.message==='Recommendation capacity reached',retry_after:res.headers['retry-after']||null})});
    });
    inFlight.add(req);req.on('error',e=>done({status:null,error:e.code||e.name||'UNKNOWN'}));req.end(body);
  });
}

const inFlight=new Set();
function percentile(sorted,p){return sorted.length?Number(sorted[Math.max(0,Math.ceil(sorted.length*p)-1)].toFixed(2)):null}

function runDockerK6Stage(level,keyList,keyOffset){
  const script=resolve(ROOT,'reports/independent_acceptance/k6_recommendation_load.js');
  const keys=JSON.stringify(keyList);
  const baseUrl=DOCKER_SERVER?`http://${SERVER_CONTAINER}:${PORT}`:`http://host.docker.internal:${PORT}`;
  const args=['run','--rm','--ulimit','nofile=200000:200000'];
  args.push('--sysctl','net.ipv4.ip_local_port_range=1024 65535');
  if(DOCKER_SERVER)args.push('--network',DOCKER_NETWORK);else args.push('--add-host','host.docker.internal:host-gateway');
  args.push('-e',`BASE_URL=${baseUrl}`,'-e',`VUS=${level}`,'-e','TEST_KEYS_FILE=/scripts/keys.json','-e',`KEY_OFFSET=${keyOffset}`,'-e','MAX_DURATION=180s','-e','REQUEST_TIMEOUT=180s','-v',`${script}:/scripts/recommendation.js:ro`,'-v',`${keyFile}:/scripts/keys.json:ro`,'grafana/k6:latest','run','/scripts/recommendation.js');
  return new Promise((resolveStage,rejectStage)=>{
    const child=spawn('docker',args,{cwd:ROOT,stdio:['ignore','pipe','pipe']});
    let stdout='',stderr='';
    child.stdout.on('data',chunk=>{stdout+=chunk.toString()});
    child.stderr.on('data',chunk=>{stderr+=chunk.toString()});
    child.once('error',error=>rejectStage(new Error(`Unable to start Docker k6 (code=${error.code||'unknown'}, path=${error.path||'unknown'}, args_length=${args.join(' ').length}, VUs=${level})`)));
    child.once('exit',code=>{
      const resultLine=stdout.split(/\r?\n/).find(line=>line.startsWith('K6_RESULT_JSON='));
      if(!resultLine)return rejectStage(Error(`Docker k6 did not produce its summary (exit ${code}): ${stderr.slice(-2000)} ${stdout.slice(-1000)}`));
      let summary;
      try{summary=JSON.parse(resultLine.slice('K6_RESULT_JSON='.length))}catch(error){return rejectStage(Error(`Could not parse Docker k6 summary: ${error.message}`))}
      const http200=Number(summary.http_200||0),http503=Number(summary.http_503||0),http4xx=Number(summary.http_4xx||0),http5xx=Number(summary.http_5xx||0),clientErrors=Number(summary.transport_errors||0);
      const otherHttp=Number(summary.other_http||0);
      const elapsed=Math.max(Number(summary.elapsed_seconds||0),0.001);
      const statusCounts={};
      if(http200)statusCounts[200]=http200;
      if(http503)statusCounts[503]=http503;
      if(http4xx>http503)statusCounts['other_4xx']=http4xx-http503;
      if(http5xx>http503)statusCounts['other_5xx']=http5xx-http503;
      const completed=http200+otherHttp+clientErrors;
      const p50=summary.http_200_p50_ms??null,p95=summary.http_200_p95_ms??null,p99=summary.http_200_p99_ms??null;
      const allP95=summary.http_req_p95_ms??null;
      const expectedResponses=http200+otherHttp+clientErrors===level;
      const cleanResponses=clientErrors===0&&otherHttp===http503&&expectedResponses;
      const abortReason=code===0?null:`Docker k6 exited ${code}`;
      const offeredStatus=abortReason?'BLOCKED':cleanResponses&&http200/level>=0.99?'PASS':'FAIL';
      return resolveStage({requested_concurrency:level,requests_attempted:level,requests_completed:completed,responses_2xx:http200,responses_4xx:http4xx,responses_5xx:http5xx,admission_rejections:http503,bad_admission_responses:0,admission_policy_status:http503?'PASS_WITH_SHEDDING':'NOT_TRIGGERED',accepted_request_percent:Number((http200/level*100).toFixed(2)),http_status_counts:statusCounts,client_errors:clientErrors,client_error_counts:clientErrors?{DOCKER_K6_TRANSPORT_ERROR:clientErrors}:{},cache_hits:null,elapsed_seconds:elapsed,throughput_rps:Number((completed/elapsed).toFixed(2)),successful_throughput_rps:Number((http200/elapsed).toFixed(2)),latency_ms:{p50:null,p95:allP95,p99:null,max:null},successful_latency_ms:{p50,p95,p99,max:null},peak_client_sockets:null,client_socket_cap:null,peak_queued_requests:0,peak_generator_rss_bytes:null,free_memory_after_bytes:os.freemem(),cache_mode:'warm recommendation result with bounded server-side admission queue',true_simultaneous_socket_stage:true,offered_load_status:offeredStatus,status:offeredStatus,abort_reason:abortReason,all_scheduled_calls_settled:completed===level,k6_vus:level,k6_stderr_tail:stderr.slice(-2000)});
    });
  });
}

function runDockerNodeStage(level,keyList,keyOffset){
  const script=resolve(ROOT,'reports/independent_acceptance/node_recommendation_load.mjs');
  const maxPerGenerator=Number(process.env.LOAD_NODE_VUS_PER_CONTAINER||50000);
  if(!Number.isInteger(maxPerGenerator)||maxPerGenerator<1)throw new Error('LOAD_NODE_VUS_PER_CONTAINER must be a positive integer');
  const shards=[];
  for(let remaining=level,offset=0,index=0;remaining>0;index++){
    const vus=Math.min(maxPerGenerator,remaining);
    shards.push({vus,keyOffset:keyOffset+offset,index});
    remaining-=vus;offset+=vus;
  }
  const scriptVolume=`${script}:/load.mjs:ro`;
  const baseUrl=DOCKER_SERVER?`http://${SERVER_CONTAINER}:${PORT}`:`http://host.docker.internal:${PORT}`;
  const started=performance.now();
  return Promise.all(shards.map(shard=>new Promise((resolveShard,rejectShard)=>{
    const name=`recopilot-load-node-${process.pid}-${level}-${shard.index}`;
    const args=['run','--rm','--name',name,'--ulimit','nofile=200000:200000','--sysctl','net.ipv4.ip_local_port_range=1024 65535'];
    if(DOCKER_SERVER)args.push('--network',DOCKER_NETWORK);else args.push('--add-host','host.docker.internal:host-gateway');
    args.push('-e',`BASE_URL=${baseUrl}`,'-e',`VUS=${shard.vus}`,'-e','TEST_KEYS_FILE=/keys.json','-e',`KEY_OFFSET=${shard.keyOffset}`,'-v',scriptVolume,'-v',`${keyFile}:/keys.json:ro`,'node:22','node','/load.mjs');
    const child=spawn('docker',args,{cwd:ROOT,stdio:['ignore','pipe','pipe']});
    let stdout='',stderr='';
    child.stdout.on('data',chunk=>{stdout+=chunk.toString()});
    child.stderr.on('data',chunk=>{stderr+=chunk.toString()});
    child.once('error',error=>rejectShard(new Error(`Unable to start Docker Node load client (code=${error.code||'unknown'}, path=${error.path||'unknown'}, args_length=${args.join(' ').length}, VUs=${shard.vus})`)));
    child.once('exit',code=>{
      const line=stdout.split(/\r?\n/).find(value=>value.startsWith('NODE_RESULT_JSON='));
      if(!line)return rejectShard(Error(`Docker Node load client exited ${code} without summary: ${stderr.slice(-1200)} ${stdout.slice(-500)}`));
      let result;
      try{result=JSON.parse(line.slice('NODE_RESULT_JSON='.length))}catch(error){return rejectShard(Error(`Could not parse Docker Node summary: ${error.message}`))}
      result.exit_code=code;
      resolveShard(result);
    });
  }))).then(results=>{
    const statuses={},errors={},durations=[],successful=[];
    let completed=0,peakSockets=0,peakQueued=0,peakRss=0,abortReason=null;
    for(const result of results){
      completed+=result.completed;
      for(const [status,count] of Object.entries(result.statuses))statuses[status]=(statuses[status]||0)+count;
      for(const [error,count] of Object.entries(result.errors))errors[error]=(errors[error]||0)+count;
      durations.push(...result.durations_ms);
      successful.push(...result.successful_durations_ms);
      peakSockets+=result.peak_sockets;peakQueued+=result.peak_queued;peakRss+=result.peak_rss_bytes;
      if(result.abort_reason)abortReason=result.abort_reason;
    }
    const percentile=(values,p)=>{if(!values.length)return null;const sorted=[...values].sort((a,b)=>a-b);return Number(sorted[Math.max(0,Math.ceil(sorted.length*p)-1)].toFixed(2))};
    const http200=Number(statuses[200]||0),http4xx=Object.entries(statuses).filter(([status])=>Number(status)>=400&&Number(status)<500).reduce((sum,[,count])=>sum+count,0),http5xx=Object.entries(statuses).filter(([status])=>Number(status)>=500).reduce((sum,[,count])=>sum+count,0),http503=Number(statuses[503]||0),clientErrors=Object.values(errors).reduce((sum,count)=>sum+count,0),elapsed=(performance.now()-started)/1000;
    const expected=http200+Object.values(statuses).reduce((sum,count)=>sum+count,0)-http200+clientErrors===level;
    const clean=clientErrors===0&&http4xx===0&&http5xx===http503&&expected;
    const offered=abortReason?'BLOCKED':clean&&http200/level>=0.99?'PASS':'FAIL';
    return {requested_concurrency:level,requests_attempted:level,requests_completed:completed,responses_2xx:http200,responses_4xx:http4xx,responses_5xx:http5xx,admission_rejections:http503,bad_admission_responses:0,admission_policy_status:http503?'PASS_WITH_SHEDDING':'NOT_TRIGGERED',accepted_request_percent:Number((http200/level*100).toFixed(2)),http_status_counts:statuses,client_errors:clientErrors,client_error_counts:errors,cache_hits:null,elapsed_seconds:Number(elapsed.toFixed(3)),throughput_rps:Number((completed/elapsed).toFixed(2)),successful_throughput_rps:Number((http200/elapsed).toFixed(2)),latency_ms:{p50:percentile(durations,.5),p95:percentile(durations,.95),p99:percentile(durations,.99),max:percentile(durations,1)},successful_latency_ms:{p50:percentile(successful,.5),p95:percentile(successful,.95),p99:percentile(successful,.99),max:percentile(successful,1)},peak_client_sockets:peakSockets,client_socket_cap:null,peak_queued_requests:peakQueued,peak_generator_rss_bytes:peakRss,free_memory_after_bytes:os.freemem(),cache_mode:'warm recommendation result with bounded server-side admission queue',true_simultaneous_socket_stage:true,offered_load_status:offered,status:offered,abort_reason:abortReason,all_scheduled_calls_settled:completed===level,generator_shards:shards.length,generator_vus_per_shard:shards.map(shard=>shard.vus)};
  });
}

async function runStage(level,keyList,keyOffset){
  if(process.env.LOAD_DRIVER==='docker-k6')return runDockerK6Stage(level,keyList,keyOffset);
  if(process.env.LOAD_DRIVER==='docker-node')return runDockerNodeStage(level,keyList,keyOffset);
  const cap=Math.min(level,SOCKET_CAP);agent.maxSockets=cap;agent.maxFreeSockets=SOCKET_CAP;
  const body=JSON.stringify({widget_id:WIDGET});
  const latencies=[],successfulLatencies=[],statusCounts={},errorCounts={},metrics={peak_client_sockets:0,peak_queued_requests:0,peak_rss_bytes:0,requests_attempted:level,client_socket_cap:cap,requests_queued_by_client:Math.max(0,level-cap)};
  let cacheHits=0,completed=0,admissionRejections=0,badAdmissionResponses=0,abortReason=null;
  const started=performance.now();
  const monitor=setInterval(()=>{
    const rss=process.memoryUsage().rss;metrics.peak_rss_bytes=Math.max(metrics.peak_rss_bytes,rss);
    metrics.peak_client_sockets=Math.max(metrics.peak_client_sockets,sockets(agent));
    metrics.peak_queued_requests=Math.max(metrics.peak_queued_requests,queued(agent));
    if(rss>GENERATOR_RSS_LIMIT&&!abortReason)abortReason='generator RSS safety guard';
  },25);
  const deadline=setTimeout(()=>{abortReason='stage deadline';for(const req of [...inFlight])req.destroy(new Error('load-stage-deadline'))},DEADLINE_MS);
  const tasks=Array.from({length:level},(_,i)=>runOne(body,keyList[(keyOffset+i)%keyList.length]).then(x=>{
    completed++;latencies.push(x.ms);if(x.status>=200&&x.status<300)successfulLatencies.push(x.ms);
    if(x.status===null)errorCounts[x.error]=(errorCounts[x.error]||0)+1;
    else statusCounts[x.status]=(statusCounts[x.status]||0)+1;
    if(x.admission_rejected){admissionRejections++;if(x.retry_after!=='1')badAdmissionResponses++}
    if(x.cache_hit)cacheHits++;
    return x;
  }));
  const all=await Promise.all(tasks);
  clearInterval(monitor);clearTimeout(deadline);
  const elapsed=(performance.now()-started)/1000;const sorted=[...latencies].sort((a,b)=>a-b),successSorted=[...successfulLatencies].sort((a,b)=>a-b);
  const twox=Object.entries(statusCounts).filter(([s])=>Number(s)>=200&&Number(s)<300).reduce((n,[,c])=>n+c,0);
  const fourxx=Object.entries(statusCounts).filter(([s])=>Number(s)>=400&&Number(s)<500).reduce((n,[,c])=>n+c,0);
  const fivexx=Object.entries(statusCounts).filter(([s])=>Number(s)>=500).reduce((n,[,c])=>n+c,0);
  const clientErrors=Object.values(errorCounts).reduce((a,b)=>a+b,0);
  const fullyConcurrent=level<=SOCKET_CAP;
  const successP95=percentile(successSorted,.95),expectedResponses=twox+admissionRejections+clientErrors===level,cleanResponses=clientErrors===0&&fourxx===0&&fivexx===admissionRejections&&badAdmissionResponses===0&&expectedResponses;
  const offeredStatus=abortReason?'BLOCKED':cleanResponses&&twox/level>=0.99?'PASS':'FAIL';
  return {requested_concurrency:level,requests_attempted:level,requests_completed:completed,responses_2xx:twox,responses_4xx:fourxx,responses_5xx:fivexx,admission_rejections:admissionRejections,bad_admission_responses:badAdmissionResponses,admission_policy_status:admissionRejections?'PASS_WITH_SHEDDING':'NOT_TRIGGERED',accepted_request_percent:Number((twox/level*100).toFixed(2)),http_status_counts:statusCounts,client_errors:clientErrors,client_error_counts:errorCounts,cache_hits:cacheHits,elapsed_seconds:Number(elapsed.toFixed(3)),throughput_rps:Number((completed/elapsed).toFixed(2)),successful_throughput_rps:Number((twox/elapsed).toFixed(2)),latency_ms:{p50:percentile(sorted,.5),p95:percentile(sorted,.95),p99:percentile(sorted,.99),max:sorted.length?Number(sorted[sorted.length-1].toFixed(2)):null},successful_latency_ms:{p50:percentile(successSorted,.5),p95:successP95,p99:percentile(successSorted,.99),max:successSorted.length?Number(successSorted[successSorted.length-1].toFixed(2)):null},peak_client_sockets:metrics.peak_client_sockets,client_socket_cap:cap,peak_queued_requests:metrics.peak_queued_requests,peak_generator_rss_bytes:metrics.peak_rss_bytes,free_memory_after_bytes:os.freemem(),cache_mode:'warm recommendation result; each successful response also persists a recommendation row',true_simultaneous_socket_stage:fullyConcurrent,offered_load_status:offeredStatus,status:fullyConcurrent?offeredStatus:abortReason?'BLOCKED':'BLOCKED_LOCAL_SOCKET_CAP',abort_reason:abortReason,all_scheduled_calls_settled:all.length===level};
}

try{
  admin=new Pool({connectionString:ADMIN_URL,max:1});
  await admin.query(`CREATE DATABASE "${testDb}"`);createdDb=true;
  const seed=await runChild('scripts/seed.mjs',env);results.database.seed=JSON.parse(seed.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1));
  db=await connect(testUrl.toString());
  const keys=[];
  await db.tx(async t=>{for(let i=0;i<keyCount;i++){const secret='rp_'+randomBytes(32).toString('hex');await t.run('INSERT INTO api_keys(id,store_id,key_hash,scope,created_at) VALUES (?,?,?,?,?)',[id(),STORE,hash(secret),'public',now()]);keys.push(secret)}});
  keyDirectory=await mkdtemp(join(os.tmpdir(),'recopilot-load-keys-'));
  keyFile=join(keyDirectory,'keys.json');
  await writeFile(keyFile,JSON.stringify(keys));
  await db.close();db=null;
  await startServer();

  const warm1=await postFetch('/api/v1/recommendations',{widget_id:WIDGET},env.DEMO_PUBLIC_KEY);
  const warm2=await postFetch('/api/v1/recommendations',{widget_id:WIDGET},env.DEMO_PUBLIC_KEY);
  results.warmup={first_status:warm1.status,first_cache_hit:warm1.data?.cache_hit,second_status:warm2.status,second_cache_hit:warm2.data?.cache_hit};
  if(warm1.status!==200||warm2.status!==200||warm2.data?.cache_hit!==true)throw Error('Recommendation warmup/cache precondition failed');

  agent=new http.Agent({keepAlive:true,maxSockets:100,maxFreeSockets:SOCKET_CAP,timeout:0});
  let keyOffset=0;
  for(const level of LEVELS){
    const stage=await runStage(level,keys,keyOffset);keyOffset+=level;
    stage.responses_200=stage.http_status_counts['200']||0;
    stage.other_http_responses=Object.entries(stage.http_status_counts).filter(([status])=>status!=='200').reduce((total,[,count])=>total+count,0);
    stage.http_200_percentage=Number((stage.responses_200/level*100).toFixed(2));
    results.stages.push(stage);
    const countPool=new Pool({connectionString:testUrl.toString(),max:1});
    try{const row=await countPool.query('SELECT COUNT(*)::int AS n FROM recommendations');results.database.rows_after_stages.push({concurrency:level,recommendations:Number(row.rows[0].n)})}finally{await countPool.end()}
    await saveEvidence();
    console.log(JSON.stringify({concurrency:level,status:stage.status,completed:stage.requests_completed,successes:stage.responses_2xx,admission_rejections:stage.admission_rejections,client_errors:stage.client_errors,http_status_counts:stage.http_status_counts,successful_p95_ms:stage.successful_latency_ms.p95,all_attempt_p95_ms:stage.latency_ms.p95,success_rps:stage.successful_throughput_rps,attempts_rps:stage.throughput_rps,peak_sockets:stage.peak_client_sockets,peak_rss_mb:Number((stage.peak_generator_rss_bytes/1048576).toFixed(1)),abort_reason:stage.abort_reason}));
    if(stage.abort_reason){results.limitations.push(`Stopped higher stages after ${level} concurrency hit ${stage.abort_reason}.`);break}
    const health=await fetch(`http://127.0.0.1:${PORT}/api/v1/health`).then(r=>r.ok).catch(()=>false);
    results.recovery_checks.push({after_concurrency:level,api_health:health});
    if(!health){results.limitations.push(`API health failed after ${level} concurrency; higher stages were not attempted.`);break}
  }
}catch(error){
  results.error=String(error?.stack||error);
  results.limitations.push('Load harness setup or execution raised an error; inspect the error and server log before treating later stages as tested.');
}finally{
  if(agent)agent.destroy();
  await stopServer();
  const finalDiagnostic=serverLog.split(/\r?\n/).filter(line=>line.startsWith('LOAD_DEPENDENCY_FINAL ')).at(-1);
  const snapshotDiagnostic=serverLog.split(/\r?\n/).filter(line=>line.startsWith('LOAD_DEPENDENCY_SNAPSHOT ')).at(-1);
  const diagnosticLine=finalDiagnostic||snapshotDiagnostic;
  if(diagnosticLine){const prefix=finalDiagnostic?'LOAD_DEPENDENCY_FINAL ':'LOAD_DEPENDENCY_SNAPSHOT ';try{results.dependency_metrics=JSON.parse(diagnosticLine.slice(prefix.length));results.dependency_metrics_source=finalDiagnostic?'final':'last_periodic_snapshot'}catch(error){results.dependency_metrics_error=String(error)}}
  if(db)await db.close().catch(()=>{});
  if(admin&&createdDb){
    try{await admin.query(`DROP DATABASE IF EXISTS "${testDb}" WITH (FORCE)`);results.database.dropped_after_test=true}catch(error){results.database.drop_error=String(error)}
  }
  if(keyDirectory)await rm(keyDirectory,{recursive:true,force:true}).catch(error=>{results.key_file_cleanup_error=String(error)});
  if(admin)await admin.end();
  results.environment.free_memory_after_bytes=os.freemem();
  results.overall=results.error?'FAIL':results.stages.some(x=>x.offered_load_status==='FAIL')?'FAIL':results.stages.length<LEVELS.length||results.stages.some(x=>x.status==='BLOCKED')?'BLOCKED':'PASS';
  await saveEvidence();
}
console.log(JSON.stringify({overall:results.overall,results:RESULTS,report:MARKDOWN,stages:results.stages.map(x=>({concurrency:x.requested_concurrency,status:x.status,successes:x.responses_2xx,client_errors:x.client_errors,p95_ms:x.latency_ms.p95,throughput_rps:x.throughput_rps,peak_sockets:x.peak_client_sockets}))},null,2));
if(results.overall==='FAIL')process.exitCode=1;
