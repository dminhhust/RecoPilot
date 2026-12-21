import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const execFileAsync=promisify(execFile);
const root=process.cwd();
const harness=resolve(root,'reports/independent_acceptance/local_horizontal_api_test.mjs');
const reports=resolve(root,'reports/independent_acceptance');
await mkdir(reports,{recursive:true});
const runs=[];
const parseStats=async()=>{
 const {stdout}=await execFileAsync('docker',['stats','--no-stream','--format','{{.Name}},{{.CPUPerc}},{{.MemUsage}}'],{windowsHide:true,maxBuffer:2*1024*1024});
 const samples=[];
 for(const line of stdout.split(/\r?\n/)){
  const [name,cpuText,memoryText]=line.split(',');
  if(!name||!(/recopilot-horizontal-|recopilot-local-qa-(postgres|redis)/.test(name)))continue;
  const cpu=Number.parseFloat(cpuText);
  const memory=memoryText?.match(/([\d.]+)\s*(KiB|MiB|GiB)/i);
  let memoryMiB=memory?Number(memory[1]):null;
  if(memory?.[2].toLowerCase()==='gib')memoryMiB*=1024;
  if(memory?.[2].toLowerCase()==='kib')memoryMiB/=1024;
  samples.push({name,cpu_percent:Number.isFinite(cpu)?cpu:null,memory_mib:memoryMiB});
 }
 return samples;
};

for(const replicas of [3,4,5,6,7,8]){
 const startedAt=new Date().toISOString();
 const stdoutParts=[],stderrParts=[],resourceSamples=[];
 let sampling=false;
 const sample=async()=>{
  if(sampling)return;
  sampling=true;
  try{resourceSamples.push({at:new Date().toISOString(),containers:await parseStats()})}catch(error){resourceSamples.push({at:new Date().toISOString(),error:String(error)})}
  finally{sampling=false}
 };
 await sample();
 const timer=setInterval(()=>{void sample()},1000);
 const child=spawn(process.execPath,[harness],{cwd:root,env:{...process.env,HORIZONTAL_TEST_REPLICAS:String(replicas),HORIZONTAL_TEST_PORT:'3220'},stdio:['ignore','pipe','pipe'],windowsHide:true});
 child.stdout.on('data',chunk=>stdoutParts.push(chunk));
 child.stderr.on('data',chunk=>stderrParts.push(chunk));
 const code=await new Promise((resolveCode,reject)=>{child.once('error',reject);child.once('exit',resolveCode)}).catch(error=>{stderrParts.push(Buffer.from(String(error)));return -1});
 clearInterval(timer);
 await sample();
 const stdout=Buffer.concat(stdoutParts).toString();
 const stderr=Buffer.concat(stderrParts).toString();
 const stem=`ordered_scalability_api_replicas_${replicas}`;
 await writeFile(resolve(reports,`${stem}_run.log`),`START ${startedAt}\nEXIT ${code}\n--- STDOUT ---\n${stdout}\n--- STDERR ---\n${stderr}`);
 let result=null;
 try{result=JSON.parse(await readFile(resolve(reports,`${stem}.json`),'utf8'))}catch(error){result={replicas,error:`No parseable harness report: ${String(error)}`,stdout_tail:stdout.slice(-3000),stderr_tail:stderr.slice(-3000)}}
 const peaks={};
 for(const {containers=[]} of resourceSamples)for(const c of containers){const p=peaks[c.name]||{max_cpu_percent:0,max_memory_mib:0};p.max_cpu_percent=Math.max(p.max_cpu_percent,c.cpu_percent||0);p.max_memory_mib=Math.max(p.max_memory_mib,c.memory_mib||0);peaks[c.name]=p}
 const resources={replicas,started_at:startedAt,finished_at:new Date().toISOString(),sample_interval_ms:1000,samples:resourceSamples,peaks_by_container:peaks};
 await writeFile(resolve(reports,`${stem}_resources.json`),JSON.stringify(resources,null,2));
 runs.push({replicas,exit_code:code,total_pool_budget:result.total_pool_budget,pool_distribution:result.pool_distribution,stage_results:(result.stages||[]).map(stage=>({concurrency:stage.concurrency,http_200_percentage:stage.http_200_percentage,p95_ms:stage.p95_ms,p99_ms:stage.p99_ms,throughput_rps:stage.throughput_rps,client_errors:stage.client_errors})),shared_rate_limit:result.shared_rate_limit,ramp:result.ramp?{http_200:result.ramp.status_counts?.['200'],planned:result.ramp.planned_requests,p95_ms:result.ramp.p95_ms,throughput_rps:result.ramp.throughput_rps}:null,soak:result.soak?{http_200:result.soak.status_counts?.['200'],planned:result.soak.planned_requests,p95_ms:result.soak.p95_ms,p99_ms:result.soak.p99_ms,throughput_rps:result.soak.throughput_rps}:null,database_dropped:result.database_dropped,error:result.error||null,resource_peaks:peaks});
 console.log(JSON.stringify({replicas,exit_code:code,pool_distribution:result.pool_distribution,stages:runs.at(-1).stage_results,ramp:runs.at(-1).ramp,soak:runs.at(-1).soak,shared_rate_limit:result.shared_rate_limit,database_dropped:result.database_dropped,error:result.error||null,resource_peaks:peaks}));
}
await writeFile(resolve(reports,'ordered_scalability_api_replicas_3_to_8_summary.json'),JSON.stringify({created_at:new Date().toISOString(),runs},null,2));
if(runs.some(run=>run.exit_code!==0||!run.database_dropped))process.exitCode=1;
