import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {connect,one} from '../src/infrastructure/db.mjs';
import {runJobs} from '../src/services/jobs.mjs';

process.env.SQLITE_PATH=':memory:';
delete process.env.DATABASE_URL;
let db;
const storeId='jobs-test-store';

before(async()=>{
 db=await connect();
 await db.migrate();
 await db.run('INSERT INTO merchants(id,name) VALUES (?,?)',['jobs-test-merchant','Jobs test']);
 await db.run('INSERT INTO stores(id,merchant_id,name,domain) VALUES (?,?,?,?)',[storeId,'jobs-test-merchant','Jobs test store','https://jobs.test']);
});

after(async()=>{await db.close()});

test('concurrent workers claim and execute a pending job once',async()=>{
 await db.run("INSERT INTO jobs(id,store_id,kind,payload,created_at) VALUES (?,?,?,?,?)",['parallel-job',storeId,'popularity','{}','2026-01-01T00:00:00.000Z']);
 const claimed=await Promise.all([runJobs(db,{workerId:'worker-a'}),runJobs(db,{workerId:'worker-b'})]);
 const job=await one(db,'SELECT status,attempts,lease_owner,lease_until FROM jobs WHERE id=?',['parallel-job']);
 assert.equal(claimed.reduce((sum,count)=>sum+count,0),1);
 assert.equal(job.status,'complete');
 assert.equal(job.attempts,1);
 assert.equal(job.lease_owner,null);
 assert.equal(job.lease_until,null);
});

test('expired worker leases are reclaimed and completed',async()=>{
 await db.run("INSERT INTO jobs(id,store_id,kind,payload,status,attempts,created_at,lease_owner,lease_until) VALUES (?,?,?,?,?,?,?,?,?)",['expired-job',storeId,'popularity','{}','running',1,'2026-01-01T00:00:00.000Z','crashed-worker','2000-01-01T00:00:00.000Z']);
 assert.equal(await runJobs(db,{workerId:'recovery-worker'}),1);
 const job=await one(db,'SELECT status,attempts,lease_owner,lease_until FROM jobs WHERE id=?',['expired-job']);
 assert.equal(job.status,'complete');
 assert.equal(job.attempts,2);
 assert.equal(job.lease_owner,null);
 assert.equal(job.lease_until,null);
});

test('expired jobs at the attempt limit are failed instead of reclaimed',async()=>{
 await db.run("INSERT INTO jobs(id,store_id,kind,payload,status,attempts,created_at,lease_owner,lease_until) VALUES (?,?,?,?,?,?,?,?,?)",['exhausted-job',storeId,'popularity','{}','running',3,'2026-01-01T00:00:00.000Z','crashed-worker','2000-01-01T00:00:00.000Z']);
 assert.equal(await runJobs(db,{workerId:'recovery-worker'}),0);
 const job=await one(db,'SELECT status,attempts,lease_owner,lease_until,error FROM jobs WHERE id=?',['exhausted-job']);
 assert.equal(job.status,'failed');
 assert.match(job.error,/lease expired/i);
 assert.equal(job.lease_owner,null);
 assert.equal(job.lease_until,null);
});
