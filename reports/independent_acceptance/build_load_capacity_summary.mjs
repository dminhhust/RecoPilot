import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const dir=resolve('reports/independent_acceptance');
const read=async name=>JSON.parse(await readFile(resolve(dir,name),'utf8'));
const [coherent,high100k,backlog16384,pool20]=await Promise.all([
  read('load_capacity_after_backlog_100_to_50000.json'),
  read('load_capacity_after_backlog_100000.json'),
  read('load_capacity_backlog_16384_results.json'),
  read('load_capacity_pg_pool_20_results.json')
]);
const stages=[...coherent.stages,...high100k.stages].map(stage=>{
  let acceptance_status,acceptance_reason;
  if(stage.requested_concurrency>=50000){
    acceptance_status='BLOCKED';
    acceptance_reason=`Generator capped active sockets at ${stage.peak_client_sockets}; stage hit ${stage.abort_reason||'its deadline'}.`;
  }else if(stage.responses_2xx!==stage.requested_concurrency){
    acceptance_status='FAIL';
    acceptance_reason=`${stage.client_errors} transport errors and successful p95 ${stage.successful_latency_ms.p95} ms exceeds 500 ms.`;
  }else if(stage.successful_latency_ms.p95>=500){
    acceptance_status='FAIL';
    acceptance_reason=`All requests returned 2xx, but p95 ${stage.successful_latency_ms.p95} ms exceeds 500 ms.`;
  }else{
    acceptance_status='PASS';
    acceptance_reason='All requests returned 2xx and successful p95 was below 500 ms.';
  }
  return {...stage,acceptance_status,acceptance_reason};
});
const sAt=(list,n)=>list.find(s=>s.requested_concurrency===n);
const backlog8192=[5000,10000].map(n=>{const s=sAt(coherent.stages,n);return {concurrency:n,responses_2xx:s.responses_2xx,client_errors:s.client_errors,error_counts:s.client_error_counts,successful_p95_ms:s.successful_latency_ms.p95,successful_rps:s.successful_throughput_rps}});
const report={
  created_at:new Date().toISOString(),
  target:'Local POST /api/v1/recommendations latency and offered-load sweep against Docker PostgreSQL 16 and Redis 7 via the REST proxy.',
  environment:{...coherent.environment,server_port:'per-run',database:'fresh isolated PostgreSQL database per run; dropped after each run',redis:'Docker Redis 7 via Serverless Redis HTTP proxy',http_listen_backlog:8192,postgres_pool_max:5},
  load_model:{requested_concurrency_levels:[100,1000,5000,10000,50000,100000],requests_per_level:'one request per offered client',client_socket_cap:10000,stage_deadline_ms:60000,generator_rss_abort_bytes:838860800,limitation:'50,000 and 100,000 are queued offered-load stages with at most 10,000 simultaneous client sockets, not true 50,000/100,000 connection tests.'},
  stages,
  tuning:{
    listen_backlog:{selected_default:8192,comparison_8192:backlog8192,comparison_16384:backlog16384.stages.map(s=>({concurrency:s.requested_concurrency,responses_2xx:s.responses_2xx,client_errors:s.client_errors,error_counts:s.client_error_counts,successful_p95_ms:s.successful_latency_ms.p95,successful_rps:s.successful_throughput_rps})),decision:'Keep 8192. At 16384, 5000 had no errors but worse p95 (17659 vs 13272 ms); 10000 had more errors (503 vs 448) and worse p95 (28378 vs 26062 ms).'},
    postgres_pool:{selected_default:5,comparison_20:pool20.stages.map(s=>({concurrency:s.requested_concurrency,responses_2xx:s.responses_2xx,client_errors:s.client_errors,error_counts:s.client_error_counts,successful_p95_ms:s.successful_latency_ms.p95,successful_rps:s.successful_throughput_rps})),decision:'Keep 5 as default. Pool 20 did not improve latency and sharply increased transport errors at 5000 and 10000.'}
  },
  recovery:{application_health_after:[100,1000,5000,10000],all_pass:true,postgres_ready:true,redis_tcp_ping:'PONG',redis_rest_ping:'PONG',benchmark_databases_dropped:true},
  artifacts:{baseline_100_to_50000:'load_capacity_after_backlog_100_to_50000.json',baseline_100000:'load_capacity_after_backlog_100000.json',backlog_16384:'load_capacity_backlog_16384_results.json',postgres_pool_20:'load_capacity_pg_pool_20_results.json',recovery:'load_capacity_recovery.json',server_logs:['load_capacity_server_after_backlog_100_to_50000.log','load_capacity_server_after_backlog_100000.log','load_capacity_server_backlog_16384.log','load_capacity_server_pg_pool_20.log']},
  overall:'FAIL'
};
await writeFile(resolve(dir,'load_capacity_final_results.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({overall:report.overall,results:resolve(dir,'load_capacity_final_results.json'),stages:stages.map(s=>({concurrency:s.requested_concurrency,status:s.acceptance_status,success:s.responses_2xx,errors:s.client_errors,p95:s.successful_latency_ms.p95,rps:s.successful_throughput_rps}))},null,2));
