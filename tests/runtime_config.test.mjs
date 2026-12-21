import {test} from 'node:test';
import assert from 'node:assert/strict';
import {httpListenBacklog,postgresPoolMax,recommendationMaxInFlight,recommendationMaxWaiting,recommendationQueueTimeoutMs} from '../src/infrastructure/runtime-config.mjs';
import {createAdmissionControl} from '../src/infrastructure/admission-control.mjs';

test('PostgreSQL pool size is bounded and configurable for the runtime',()=>{
  assert.equal(postgresPoolMax(undefined),5);
  assert.equal(postgresPoolMax('20'),20);
  for(const value of ['0','101','1.5','invalid']) assert.throws(()=>postgresPoolMax(value),/PG_POOL_MAX/);
});

test('HTTP listen backlog is bounded and configurable',()=>{
  assert.equal(httpListenBacklog(undefined),8192);
  assert.equal(httpListenBacklog('16384'),16384);
  for(const value of ['0','65536','1.5','invalid']) assert.throws(()=>httpListenBacklog(value),/HTTP_LISTEN_BACKLOG/);
});

test('recommendation admission limit is bounded and configurable',()=>{
  assert.equal(recommendationMaxInFlight(undefined),5,'default follows PG_POOL_MAX to avoid excess database waiters');
  assert.equal(recommendationMaxInFlight(undefined,20),20);
  assert.equal(recommendationMaxInFlight(undefined,100),50,'default caps a larger pool at 50 active recommendations');
  assert.equal(recommendationMaxInFlight('250',5),250,'an explicit operator setting overrides the pool-aligned default');
  for(const value of ['0','10001','1.5','invalid']) assert.throws(()=>recommendationMaxInFlight(value),/RECOMMENDATION_MAX_IN_FLIGHT/);
});

test('recommendation wait queue is bounded and has a bounded timeout',()=>{
  assert.equal(recommendationMaxWaiting(undefined),5000);
  assert.equal(recommendationMaxWaiting('0'),0);
  assert.equal(recommendationQueueTimeoutMs(undefined),30000);
  for(const value of ['-1','50001','1.5','invalid']) assert.throws(()=>recommendationMaxWaiting(value),/RECOMMENDATION_MAX_WAITING/);
  for(const value of ['-1','120001','1.5','invalid']) assert.throws(()=>recommendationQueueTimeoutMs(value),/RECOMMENDATION_QUEUE_TIMEOUT_MS/);
});

test('admission control enforces capacity and release is idempotent',()=>{
  const gate=createAdmissionControl(2),releaseOne=gate.tryAcquire(),releaseTwo=gate.tryAcquire();
  assert.equal(gate.inFlight,2);
  assert.equal(gate.tryAcquire(),null);
  releaseOne();releaseOne();
  assert.equal(gate.inFlight,1);
  const releaseThree=gate.tryAcquire();
  assert.equal(typeof releaseThree,'function');
  releaseThree();
  releaseTwo();
  assert.equal(gate.inFlight,0);
});

test('admission control queues FIFO, bounds waiters and removes aborted or timed-out waiters',async()=>{
  const gate=createAdmissionControl(1,{maxWaiting:2,timeoutMs:1000});
  const first=gate.tryAcquire(),order=[];
  const waitingOne=gate.acquire().then(release=>{order.push('one');return release});
  const waitingTwo=gate.acquire().then(release=>{order.push('two');return release});
  assert.equal(gate.waitingCount,2);
  assert.equal(await gate.acquire(),null,'the queue rejects above its configured bound');

  first();
  const releaseOne=await waitingOne;
  assert.equal(gate.inFlight,1);
  assert.equal(gate.waitingCount,1);
  releaseOne();
  const releaseTwo=await waitingTwo;
  assert.deepEqual(order,['one','two'],'queued requests are released FIFO');
  releaseTwo();
  assert.equal(gate.inFlight,0);

  const held=gate.tryAcquire(),controller=new AbortController();
  const aborted=gate.acquire({signal:controller.signal});
  controller.abort();
  assert.equal(await aborted,null);
  assert.equal(gate.waitingCount,0,'aborted waiters are removed');
  const timedOut=await gate.acquire({timeoutMs:5});
  assert.equal(timedOut,null,'queue timeout releases the waiting slot');
  held();
});
