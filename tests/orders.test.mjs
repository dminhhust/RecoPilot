import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {connect,one} from '../src/infrastructure/db.mjs';
import {id,hash} from '../src/domain/core.mjs';
import {createApi} from '../src/api.mjs';

let db,api;
const store=id(),other=id(),publicKey=id(),otherKey=id();
const line=(product_id,quantity=1)=>({product_id,quantity});
const stock=async product=>(await one(db,'SELECT stock FROM products WHERE store_id=? AND id=?',[store,product])).stock;
const headers=key=>({'x-api-key':key});
let owner,staff,shopper;

async function request(path,method='GET',data,auth=headers(publicKey),expected=200){
  const response=await api(new Request('http://localhost/api/v1/'+path,{
    method,headers:{...auth,'content-type':'application/json'},body:JSON.stringify(data)
  }));
  const body=await response.json();
  assert.equal(response.status,expected,JSON.stringify(body));
  return body.data;
}
const place=(items,ref=id(),status=200,extra={})=>request('demo/checkout','POST',{items,order_reference:ref,...extra},shopper,status);
const receipt=(ref,key=publicKey)=>request('demo/receipts','POST',{references:[ref]},headers(key));
const change=(order,status,actor=owner,expected=200)=>request('orders/'+order.id,'PATCH',{status},actor,expected);
before(async()=>{
  process.env.JWT_SECRET='order-tests-only-secret-32-characters-long';
  process.env.NODE_ENV='development';
  process.env.DEMO_MODE='true';
  process.env.SQLITE_PATH=':memory:';
  const url=process.env.TEST_ORDERS_DATABASE_URL;
  if(url)assert.equal(new URL(url).pathname,'/recopilot_orders_test');
  db=await connect(url||'');
  await db.migrate();
  await db.migrate();
  api=createApi(db);
  const credentials={name:'Order tester',merchant:'Test merchant',email:id()+'@example.test',password:'Demo-test-only-123'};
  await request('auth/register','POST',credentials,{},201);
  const login=async auth=>({authorization:'Bearer '+(await request('auth/login','POST',auth,{})).token,'x-store-id':store});
  owner=await login(credentials);
  const {token}=await request('market/register','POST',credentials,{});
  shopper={...headers(publicKey),authorization:'Bearer '+token};
  const account=await request('auth/me','GET',undefined,owner);
  const employee={...credentials,email:id()+'@example.test'};
  await request('staff','POST',employee,owner,201);
  staff=await login(employee);
  for(const [sid,key] of [[store,publicKey],[other,otherKey]]){
    await db.run('INSERT INTO stores(id,merchant_id,name,domain) VALUES(?,?,?,?)',[sid,account.merchant_id,'Test shop','http://localhost']);
    await db.run('INSERT INTO api_keys(id,store_id,key_hash,scope,created_at) VALUES(?,?,?,?,?)',[id(),sid,hash(key),'public',new Date().toISOString()]);
  }
  for(const [sku,qty] of [['book',5],['cup',1],['last',1],['gift',6],['toy',3]]){
    await db.run('INSERT INTO products(id,store_id,external_id,name,price,stock) VALUES(?,?,?,?,?,?)',[sku,store,sku,sku,1.25,qty]);
  }
});
after(async()=>{await db?.close()});

test('a public key alone or with a seller session cannot check out',async()=>{
  const body={order_reference:id(),items:[line('book')]};
  await request('demo/checkout','POST',body,headers(publicKey),401);
  await request('demo/checkout','POST',body,{...headers(publicKey),authorization:owner.authorization},401);
  assert.equal(await stock('book'),5);
});
test('checkout reserves all lines once and snapshots prices without tracking',async()=>{
  const ref=id(),items=[line('book',2),line('cup')];
  const [a,b]=await Promise.all([place(items,ref),place([...items].reverse(),ref)]);
  assert.equal(a.id,b.id);
  assert.equal(a.total,3.75);
  assert.equal(a.tracked,false);
  assert.equal(await stock('book'),3);
  assert.equal(await stock('cup'),0);
  assert.equal((await request('catalog')).some(p=>p.id==='cup'),false);
  assert.equal((await db.all('SELECT id FROM interaction_events WHERE store_id=?',[store])).length,0);
  await place([line('book')],ref,409);
  await db.run('UPDATE products SET price=9 WHERE store_id=? AND id=?',[store,'book']);
  const [row]=await receipt(ref);
  assert.equal(row.items.find(p=>p.product_id==='book').unit_price,1.25);
  assert.equal(row.reference_hash,undefined);
  assert.deepEqual(await receipt(ref,otherKey),[]);
  assert.deepEqual(await receipt(id()),[]);
  await request('orders','GET',undefined,headers(publicKey),403);
  await change(a,'ready',staff,403);
  await change(a,'ready',{...owner,'x-store-id':other},404);
  await change(a,'completed',owner,409);
  await change(a,'ready');
  assert.equal((await receipt(ref))[0].status,'ready');
  await change(a,'completed');
  await change(a,'cancelled',owner,409);
});
test('invalid carts, unavailable stock and stale prices roll back fully',async()=>{
  await place([line('gift'),line('gift')],id(),400);
  await place([line('gift'),line('toy',5)],id(),409);
  await place([{...line('gift'),expected_minor:100}],id(),409);
  await place([line('gift')],id(),409,{currency:'EUR'});
  assert.equal(await stock('gift'),6);
});
test('two buyers cannot buy the last unit, and cancellation restocks exactly once',async()=>{
  const results=await Promise.all([id(),id()].map(ref=>api(new Request('http://localhost/api/v1/demo/checkout',{
    method:'POST',headers:shopper,body:JSON.stringify({order_reference:ref,items:[line('last')]})
  }))));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const order=(await results.find(r=>r.ok).json()).data;
  assert.equal(await stock('last'),0);
  await change(order,'cancelled');
  await change(order,'cancelled');
  assert.equal(await stock('last'),1);
  await change(order,'ready',owner,409);
});
test('cancelling an opted-in order reverses its purchase events',async()=>{
  const visitor_id=id();
  await request('customers/consent','POST',{visitor_id,consent:true});
  const order=await place([line('gift'),line('toy')],id(),200,{visitor_id});
  const events=()=>db.all("SELECT id FROM interaction_events WHERE store_id=? AND event_type='purchase'",[store]);
  assert.equal((await events()).length,2);
  await change(order,'cancelled');
  assert.equal((await events()).length,0);
  assert.equal(await stock('gift'),6);
  assert.equal(await stock('toy'),3);
});
test('production disables every local order endpoint',async()=>{
  process.env.NODE_ENV='production';
  try{
    await place([line('toy')],id(),404);
    await request('orders','GET',undefined,owner,404);
    await request('demo/receipts','POST',{references:[id()]},headers(publicKey),404);
    assert.equal((await request('catalog/settings')).demo_checkout,false);
  }finally{process.env.NODE_ENV='development'}
});
