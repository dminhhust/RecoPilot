import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Cache} from '../src/infrastructure/cache.mjs';

test('warm versioned recommendation results use a bounded local L1 before Redis',async()=>{
  const oldUrl=process.env.REDIS_REST_URL,oldToken=process.env.REDIS_REST_TOKEN,originalFetch=globalThis.fetch;
  const remote=new Map(),commands=[];
  process.env.REDIS_REST_URL='http://redis-rest.test';
  process.env.REDIS_REST_TOKEN='test-token';
  globalThis.fetch=async(_url,options)=>{
    const [operation,key,value]=JSON.parse(options.body);
    commands.push(operation);
    if(operation==='SET'){remote.set(key,value);return new Response(JSON.stringify({result:'OK'}),{status:200});}
    if(operation==='GET')return new Response(JSON.stringify({result:remote.get(key)||null}),{status:200});
    throw new Error(`Unexpected Redis command: ${operation}`);
  };

  try{
    const cache=new Cache({recommendationL1MaxEntries:1});
    const keyV1='recommendations:store-a:anonymous:version-1';
    const keyV2='recommendations:store-a:anonymous:version-2';
    const productsV1=[{id:'product-v1'}];
    await cache.set(keyV1,productsV1,60);
    assert.deepEqual(commands,['SET']);
    assert.deepEqual(await cache.get(keyV1),productsV1);
    assert.deepEqual(commands,['SET'],'a warm local hit avoids a Redis REST GET');

    const secondInstance=new Cache({recommendationL1MaxEntries:1});
    assert.deepEqual(await secondInstance.get(keyV1),productsV1);
    assert.deepEqual(commands,['SET','GET'],'a separate instance can hydrate its L1 from Redis');
    assert.deepEqual(await secondInstance.get(keyV1),productsV1);
    assert.deepEqual(commands,['SET','GET'],'the hydrated value is reused locally');

    await secondInstance.set('recommendations:store-a:anonymous:other',[],60);
    assert.equal(secondInstance.recommendationL1.size,1,'local entries are bounded by the configured LRU size');
    assert.deepEqual(await secondInstance.get(keyV2),null,'a new store-version key cannot reuse an old result');
    assert.equal(commands.at(-1),'GET');
  }finally{
    globalThis.fetch=originalFetch;
    if(oldUrl===undefined)delete process.env.REDIS_REST_URL;else process.env.REDIS_REST_URL=oldUrl;
    if(oldToken===undefined)delete process.env.REDIS_REST_TOKEN;else process.env.REDIS_REST_TOKEN=oldToken;
  }
});
