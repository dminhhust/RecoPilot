import {id,now,json} from '../domain/core.mjs';
import {importProducts,bump} from './catalog.mjs';
import {analytics} from './analytics.mjs';

const MAX_ATTEMPTS=3;
const DEFAULT_BATCH_SIZE=10;
const DEFAULT_LEASE_MS=60_000;

export async function enqueue(db,s,kind,payload){
 const key=id();
 await db.run('INSERT INTO jobs(id,store_id,kind,payload,created_at) VALUES (?,?,?,?,?)',[key,s,kind,json(payload),now()]);
 return {id:key,status:'pending'};
}

async function claimJobs(db,workerId,batchSize,leaseMs){
 const at=now();
 await db.run("UPDATE jobs SET status=CASE WHEN attempts>=? THEN 'failed' ELSE 'pending' END,error=CASE WHEN attempts>=? THEN COALESCE(error,'Worker lease expired after maximum attempts') ELSE error END,lease_owner=NULL,lease_until=NULL WHERE status='running' AND (lease_until IS NULL OR lease_until<=?)",[MAX_ATTEMPTS,MAX_ATTEMPTS,at]);
 const leaseUntil=new Date(Date.now()+leaseMs).toISOString();
 if(db.dialect==='postgres'){
  return db.tx(t=>t.all("WITH candidates AS (SELECT id FROM jobs WHERE status='pending' AND attempts<? ORDER BY created_at LIMIT ? FOR UPDATE SKIP LOCKED) UPDATE jobs AS j SET status='running',attempts=j.attempts+1,lease_owner=?,lease_until=? FROM candidates WHERE j.id=candidates.id RETURNING j.*",[MAX_ATTEMPTS,batchSize,workerId,leaseUntil]));
 }
 return db.tx(t=>t.all("UPDATE jobs SET status='running',attempts=attempts+1,lease_owner=?,lease_until=? WHERE id IN (SELECT id FROM jobs WHERE status='pending' AND attempts<? ORDER BY created_at LIMIT ?) AND status='pending' RETURNING *",[workerId,leaseUntil,MAX_ATTEMPTS,batchSize]));
}

async function applyJob(db,job){
 const payload=JSON.parse(job.payload);
 if(job.kind==='import')return importProducts(db,job.store_id,payload.rows,payload.adapter);
 if(job.kind==='aggregate'){
  const widgets=await db.all('SELECT id FROM widgets WHERE store_id=?',[job.store_id]);
  for(const widget of widgets){
   const result=await analytics(db,job.store_id,{widget:widget.id});
   for(const day of result.timeseries)await db.run('INSERT INTO analytics_daily(store_id,day,widget_id,impressions,clicks,orders,revenue) VALUES (?,?,?,?,?,?,?) ON CONFLICT(store_id,day,widget_id) DO UPDATE SET impressions=excluded.impressions,clicks=excluded.clicks,orders=excluded.orders,revenue=excluded.revenue',[job.store_id,day.day,widget.id,day.impressions,day.clicks,day.orders,day.revenue]);
  }
  return;
 }
 if(job.kind==='popularity')return bump(db,job.store_id);
 throw Error('Unknown job');
}

async function processJob(db,job,workerId,leaseMs){
 let heartbeatFailure=null;
 let heartbeatWork=Promise.resolve();
 const heartbeat=setInterval(()=>{
  heartbeatWork=heartbeatWork.then(async()=>{
   const until=new Date(Date.now()+leaseMs).toISOString();
   const renewed=await db.run("UPDATE jobs SET lease_until=? WHERE id=? AND status='running' AND lease_owner=?",[until,job.id,workerId]);
   if(!renewed)throw Error('Job lease lost');
  }).catch(error=>{heartbeatFailure??=error});
 },Math.max(1000,Math.floor(leaseMs/3)));
 heartbeat.unref?.();
 try{
  await applyJob(db,job);
  clearInterval(heartbeat);
  await heartbeatWork;
  if(heartbeatFailure)throw heartbeatFailure;
  const completed=await db.run("UPDATE jobs SET status='complete',error=NULL,lease_owner=NULL,lease_until=NULL WHERE id=? AND status='running' AND lease_owner=?",[job.id,workerId]);
  if(!completed)throw Error('Job lease lost before completion');
 }catch(error){
  clearInterval(heartbeat);
  await heartbeatWork;
  const status=job.attempts>=MAX_ATTEMPTS?'failed':'pending';
  await db.run("UPDATE jobs SET status=?,error=?,lease_owner=NULL,lease_until=NULL WHERE id=? AND status='running' AND lease_owner=?",[status,String(error.message).slice(0,500),job.id,workerId]);
 }
}

export async function runJobs(db,{workerId=id(),batchSize=DEFAULT_BATCH_SIZE,leaseMs=DEFAULT_LEASE_MS}={}){
 if(typeof workerId!=='string'||!workerId)throw Error('Worker ID is required');
 if(!Number.isInteger(batchSize)||batchSize<1||batchSize>100)throw Error('Job batch size must be from 1 to 100');
 if(!Number.isInteger(leaseMs)||leaseMs<1000)throw Error('Job lease must be at least 1000 ms');
 const jobs=await claimJobs(db,workerId,batchSize,leaseMs);
 for(const job of jobs)await processJob(db,job,workerId,leaseMs);
 return jobs.length;
}

export async function retention(db){
 for(const store of await db.all('SELECT id,retention_days FROM stores')){
  const cutoff=new Date(Date.now()-store.retention_days*86400000).toISOString();
  await db.tx(async t=>{
   await t.run('DELETE FROM interaction_events WHERE store_id=? AND occurred_at<?',[store.id,cutoff]);
   await t.run('DELETE FROM recommendations WHERE store_id=? AND generated_at<?',[store.id,cutoff]);
   await t.run('DELETE FROM analytics_daily WHERE store_id=? AND day<?',[store.id,cutoff.slice(0,10)]);
   await bump(t,store.id);
  });
 }
}
