import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Cache} from '../src/infrastructure/cache.mjs';

test('unreachable TCP Redis keeps local recommendations and limits requests',async t=>{
  const previous=process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_URL;
  t.after(()=>{if(previous!==undefined)process.env.REDIS_REST_URL=previous;});
  const cache=new Cache({redisUrl:'redis://127.0.0.1:0'});
  t.after(()=>cache.close());
  await cache.set('recommendations:offline:test',['p1']);
  assert.deepEqual(await cache.get('recommendations:offline:test'),['p1']);
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  assert.equal(await cache.rate('offline',1),true);
  assert.equal(await cache.rate('offline',1),false);
});

test('TCP Redis shares expiring results and atomic rate limits across clients',
  {skip:!process.env.TEST_REDIS_URL},async t=>{
    assert.ok(!process.env.REDIS_REST_URL,'Unset REDIS_REST_URL to test TCP directly');
    const first=new Cache({redisUrl:process.env.TEST_REDIS_URL});
    const second=new Cache({redisUrl:process.env.TEST_REDIS_URL});
    t.after(()=>Promise.all([first.close(),second.close()]));
    const id=randomUUID(),key='recommendations:'+id+':anonymous';
    assert.equal(await first.command(['PING']),'PONG');
    assert.equal(await first.set(key,['p1'],30),'OK');
    assert.deepEqual(await second.get(key),['p1']);
    const ttl=await second.command(['TTL',key]);
    assert.ok(ttl>0&&ttl<=30);
    // Keep both increments in the same minute even at a clock boundary.
    t.mock.timers.enable({apis:['Date'],now:Date.now()});
    assert.equal(await first.rate(id,1),true);
    assert.equal(await second.rate(id,1),false);
    const rateTtl=await first.command(['TTL','rate:'+id+':'+Math.floor(Date.now()/60000)]);
    assert.ok(rateTtl>0&&rateTtl<=65);
  });
