import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Cache} from '../src/infrastructure/cache.mjs';

test('Redis REST rate limits increment and expire atomically with one command',async()=>{
 const oldFetch=globalThis.fetch;
 const oldUrl=process.env.REDIS_REST_URL;
 const oldToken=process.env.REDIS_REST_TOKEN;
 const calls=[];
 process.env.REDIS_REST_URL='http://redis.test';
 process.env.REDIS_REST_TOKEN='test-token';
 globalThis.fetch=async(url,options)=>{
  calls.push({url,authorization:options.headers.Authorization,command:JSON.parse(options.body)});
  return new Response(JSON.stringify({result:calls.length}),{status:200,headers:{'Content-Type':'application/json'}});
 };
 try{
  const cache=new Cache();
  assert.equal(await cache.rate('merchant-key',2),true);
  assert.equal(await cache.rate('merchant-key',2),true);
  assert.equal(await cache.rate('merchant-key',2),false);
  assert.equal(calls.length,3);
  assert.ok(calls.every(call=>call.url==='http://redis.test'&&call.authorization==='Bearer test-token'));
  assert.ok(calls.every(call=>call.command[0]==='EVAL'));
  assert.ok(calls.every(call=>call.command[2]==='1'&&call.command[4]==='65'));
  assert.ok(calls.every(call=>call.command[1].includes("redis.call('INCR'")&&call.command[1].includes("redis.call('EXPIRE'")));
  assert.equal(new Set(calls.map(call=>call.command[3])).size,1);
 }finally{
  globalThis.fetch=oldFetch;
  if(oldUrl===undefined)delete process.env.REDIS_REST_URL;else process.env.REDIS_REST_URL=oldUrl;
  if(oldToken===undefined)delete process.env.REDIS_REST_TOKEN;else process.env.REDIS_REST_TOKEN=oldToken;
 }
});
