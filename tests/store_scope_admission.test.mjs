import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../src/api.mjs';
import {Cache} from '../src/infrastructure/cache.mjs';
import {createAdmissionControl} from '../src/infrastructure/admission-control.mjs';
import {hash} from '../src/domain/core.mjs';

function fixtureDb(){
  let active=true;
  const queries=[];
  const apiKey={
    id:'key-a',store_id:'store-a',scope:'public',domain:'https://shop.example',
    store_status:'active',merchant_status:'active',scoped_store_id:'store-a',
    scoped_store_merchant_id:'merchant-a',scoped_store_name:'Shop A',
    scoped_store_retention_days:365,scoped_store_version:0,scoped_store_model_version:'uci-v1'
  };
  const db={
    queries,
    async all(sql){
      queries.push(sql);
      if(sql.includes('FROM api_keys k JOIN stores s'))return [{...apiKey,store_status:active?'active':'inactive'}];
      if(sql.includes('FROM products WHERE store_id=? AND status=\'active\' AND stock>0 AND hidden=0'))return [{id:'product-a',name:'Lamp',description:'',price:10,currency:'GBP',image_url:null,product_url:null}];
      return [];
    },
    async run(){return 1;},
    setActive(value){active=value;}
  };
  return db;
}

const request=(path,key,options={})=>new Request(`http://localhost/api/v1${path}`,{
  method:options.method||'GET',
  headers:{'x-api-key':key,...(options.store?{'x-store-id':options.store}:{}),'content-type':'application/json'},
  body:options.body
});

test('API-key authentication reuses its validated store and preserves tenant/status checks',async()=>{
  const db=fixtureDb(),api=createApi(db,new Cache()),key='valid-public-key';
  const own=await api(request('/catalog',key));
  assert.equal(own.status,200,await own.text());
  assert.equal(db.queries.length,2,'one API-key/store join plus one catalog query');
  assert.ok(!db.queries.some(sql=>sql==='SELECT * FROM stores WHERE id=?'),'storeScope must reuse the joined store row');

  db.queries.length=0;
  const crossTenant=await api(request('/catalog',key,{store:'store-b'}));
  assert.equal(crossTenant.status,403);
  assert.equal(db.queries.length,1,'cross-tenant scope is rejected after authentication without a store lookup');

  db.setActive(false);
  const inactive=await api(request('/catalog',key));
  assert.equal(inactive.status,401,'inactive stores remain rejected by the authentication join');
});

test('recommendation admission rejects before database work and releases capacity after failures',async()=>{
  const db=fixtureDb(),gate=createAdmissionControl(1),api=createApi(db,new Cache(),{recommendationAdmission:gate});
  const held=gate.tryAcquire();
  const body=JSON.stringify({widget_id:'missing-widget'});
  const rejected=await api(request('/recommendations','valid-public-key',{method:'POST',body}));
  assert.equal(rejected.status,503);
  assert.equal(rejected.headers.get('retry-after'),'1');
  assert.equal((await rejected.json()).error.message,'Recommendation capacity reached');
  assert.equal(db.queries.length,0,'over-capacity requests must not reach PostgreSQL');

  held();
  const admitted=await api(request('/recommendations','valid-public-key',{method:'POST',body}));
  assert.equal(admitted.status,404,'the admitted request reaches normal widget validation');
  assert.equal(gate.inFlight,0,'capacity is released even when downstream handling returns an error');
  assert.ok(db.queries.length>0);
});

test('local server preflight reservations are reused by the API handler',async()=>{
  const db=fixtureDb(),gate=createAdmissionControl(1),api=createApi(db,new Cache(),{recommendationAdmission:gate});
  assert.equal(api.tryAcquireRecommendation('GET','/api/v1/recommendations'),undefined);
  const reservation=api.tryAcquireRecommendation('POST','/api/v1/recommendations');
  assert.equal(typeof reservation,'function');
  assert.equal(api.tryAcquireRecommendation('POST','/api/v1/recommendations'),null);

  const admitted=await api(request('/recommendations','valid-public-key',{method:'POST',body:JSON.stringify({widget_id:'missing-widget'})}),{admissionRelease:reservation});
  assert.equal(admitted.status,404);
  assert.equal(gate.inFlight,0,'the handler releases an early local-server reservation exactly once');
  assert.ok(db.queries.length>0);
});
