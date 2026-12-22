import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {connect,one} from '../src/infrastructure/db.mjs';
import {id} from '../src/domain/core.mjs';
import {createApi,isRecommendationRequest} from '../src/api.mjs';

let db,api,owner,first,second;
const stores=[id(),id()].sort(),products=[id(),id()];
const account=()=>({email:id()+'@example.test',name:'Tester',password:'Shopper-1234'});
const bearer=token=>({authorization:'Bearer '+token});
async function call(path,body,headers={},status=200,method=body?'POST':'GET'){
  const res=await api(new Request('http://localhost/api/v1/'+path,{method,headers,body:JSON.stringify(body)}));
  const result=await res.json();
  assert.equal(res.status,status,JSON.stringify(result));
  return result.data;
}
const publish=(n,published,status=200)=>call('publication',{published},{...owner,'x-store-id':stores[n]},status,'PATCH');
const cart=()=>({order_reference:id(),currency:'GBP',items:products.map(product_id=>({product_id,expected_minor:250,quantity:1}))});
const stock=async()=>Promise.all(products.map(async p=>(await one(db,'SELECT stock FROM products WHERE id=?',[p])).stock));
before(async()=>{
  process.env.JWT_SECRET='marketplace-test-only-secret-32-characters';
  process.env.NODE_ENV='development';
  process.env.DEMO_MODE='true';
  process.env.SQLITE_PATH=':memory:';
  const url=process.env.TEST_ORDERS_DATABASE_URL;
  if(url)assert.equal(new URL(url).pathname,'/recopilot_orders_test');
  db=await connect(url||'');
  await db.migrate();
  api=createApi(db);
  for(const [i,sid] of stores.entries()){
    const credentials={...account(),merchant:'Store '+i};
    await call('auth/register',credentials,{},201);
    const auth=bearer((await call('auth/login',credentials)).token);
    if(!i)owner=auth;
    const user=await call('auth/me',undefined,auth);
    await db.run('INSERT INTO stores(id,merchant_id,name,domain) VALUES(?,?,?,?)',[sid,user.merchant_id,'Store '+i,'http://localhost']);
    await db.run('INSERT INTO products(id,store_id,external_id,name,price,stock) VALUES(?,?,?,?,?,?)',[products[i],sid,'item','Item '+i,2.5,4]);
    if(i)await call('publication',{published:true},{...auth,'x-store-id':sid},200,'PATCH');
  }
  first=bearer((await call('market/register',account())).token);
  second=bearer((await call('market/register',account())).token);
});
after(async()=>db?.close());

test('only active, published stores are listed and only the owner can opt in',async()=>{
  await publish(1,true,403);
  const listed=async()=>(await call('market/catalog')).map(p=>p.id);
  assert.deepEqual(await listed(),[products[1]]);
  await call('market/store/'+stores[0]+'/recommendations',{},first,404);
  await call('market/checkout',cart(),first,409);
  assert.deepEqual(await stock(),[4,4]);
  await publish(0,true);
  assert.deepEqual(await listed(),products);
  await db.run("UPDATE products SET hidden=1 WHERE id=?",[products[1]]);
  assert.deepEqual(await listed(),[products[0]]);
  await db.run("UPDATE products SET hidden=0 WHERE id=?",[products[1]]);
  assert.ok(isRecommendationRequest('POST','/api/v1/market/store/'+stores[0]+'/recommendations'));
});
test('one seller failing validation rolls back inventory and orders for all sellers',async()=>{
  for(const change of [{expected_minor:200},{quantity:10}]){
    const body=cart();
    Object.assign(body.items[1],change);
    await call('market/checkout',body,first,409);
    assert.deepEqual(await stock(),[4,4]);
    assert.deepEqual(await call('market/receipts',{},first),[]);
    assert.equal((await call('orders',undefined,{...owner,'x-store-id':stores[0]})).orders.length,0);
  }
});
test('concurrent retries create one split checkout with private receipts',async()=>{
  const body=cart();
  const [a,b]=await Promise.all([call('market/checkout',body,first),call('market/checkout',body,first)]);
  assert.deepEqual(a,b);
  assert.equal(a.total,5);
  assert.equal(a.order_ids.length,2);
  assert.deepEqual(await stock(),[3,3]);
  await call('market/checkout',body,second,409);
  const refs={references:[body.order_reference]};
  assert.deepEqual(await call('market/receipts',refs),[]);
  assert.deepEqual(await call('market/receipts',refs,second),[]);
  const orders=await call('market/receipts',{},first);
  assert.equal(orders.length,2);
  const mine=await call('orders',undefined,{...owner,'x-store-id':stores[0]});
  assert.equal(mine.orders.length,1);
  assert.deepEqual(mine.orders[0].items.map(i=>i.product_id),[products[0]]);
  await publish(0,false);
  await db.migrate();
  assert.equal((await call('publication',undefined,{...owner,'x-store-id':stores[0]})).published,false);
  assert.equal((await call('market/receipts',refs,first)).length,2);
  await publish(0,true);
});
test('checkout requires a current buyer session and rejects seller credentials',async()=>{
  const body=cart();
  await call('market/checkout',body,{origin:'https://foreign.test'},403);
  await call('market/checkout',body,owner,401);
  const before=await stock();
  await call('market/checkout',body,{},401);
  await call('market/checkout',body,bearer('invalid'),401);
  assert.deepEqual(await stock(),before);
  assert.deepEqual(await call('market/receipts',{references:[body.order_reference]}),[]);
  await call('market/logout',{},first);
  await call('market/receipts',{},first,401);
  await call('market/checkout',cart(),first,401);
  process.env.NODE_ENV='production';
  try{await call('market/checkout',cart(),second,404)}
  finally{process.env.NODE_ENV='development'}
});

test('signed-in devices share cart edits without losing concurrent updates',async()=>{
  const credentials=account();
  const a=bearer((await call('market/register',credentials)).token);
  const b=bearer((await call('market/login',credentials)).token);
  const edit=(auth,action)=>call('market/shopping',action,auth);
  await call('market/shopping',undefined,{},401);
  await call('market/shopping',{action:'cart',product_id:products[0],delta:1},owner,401);
  const add={action:'cart',product_id:products[0],delta:1};
  await Promise.all([edit(a,add),edit(b,add)]);
  const state=await edit(b,{action:'save',product_id:products[1],saved:true});
  assert.deepEqual(state.cart,[[products[0],2]]);
  assert.deepEqual(state.saved,[products[1]]);
  assert.deepEqual(state.visitors,{});
  assert.deepEqual(await call('market/shopping',undefined,a),state);
  assert.deepEqual((await call('market/shopping',undefined,second)).cart,[]);
  const newer=await edit(a,{...add,delta:-1});
  const body={...cart(),items:cart().items.slice(0,1),revision:state.revision};
  const before=await stock();
  await call('market/checkout',body,b,409);
  assert.deepEqual(await stock(),before);
  await call('market/checkout',{...body,revision:newer.revision},b);
  await edit(a,add);
  await call('market/checkout',{...body,revision:newer.revision},b);
  assert.deepEqual((await call('market/shopping',undefined,b)).cart,[[products[0],1]]);
  const removed=await edit(b,{...add,delta:0});
  assert.deepEqual(removed.cart,[]);
  assert.deepEqual(removed.saved,[products[1]]);
});

test('cross-store recommendations use opted-in saves, views and purchases only',async()=>{
  const credentials=account();
  const shopper=bearer((await call('market/register',credentials)).token);
  const device=bearer((await call('market/login',credentials)).token);
  for(const sid of stores){
    await db.run('INSERT INTO widgets(id,store_id,name,configuration) VALUES(?,?,?,?)',
      [id(),sid,'Picks',JSON.stringify({strategy:'hybrid',limit:5})]);
  }
  const seed=id(),related=id(),other=id();
  for(const [key,sid,name] of [[seed,stores[0],'Porcelain teapot'],[related,stores[1],'Porcelain teapot set'],[other,stores[0],'Linen blanket']]){
    await db.run('INSERT INTO products(id,store_id,external_id,name,price,stock) VALUES(?,?,?,?,?,?)',[key,sid,key,name,1,10]);
  }
  const picks=(mode='personal',auth=device)=>call('market/discover',{mode},auth);
  const change=action=>call('market/shopping',action,shopper);
  await change({action:'save',product_id:seed,saved:true});
  assert.equal((await picks()).personalized,false);
  const state=await change({action:'consent',enabled:true});
  const result=await picks();
  assert.equal(result.personalized,true);
  assert.equal(result.products[0].id,related);
  assert.ok(!result.products.some(p=>p.id===seed));
  assert.equal((await picks('personal',second)).personalized,false);
  assert.equal((await picks('popular')).personalized,false);
  const visitor_id=state.visitors[stores[0]];
  assert.notEqual(visitor_id,state.visitors[stores[1]]);
  await change({action:'save',product_id:seed,saved:false});
  await call('market/store/'+stores[0]+'/events',{visitor_id,event_id:id(),event_type:'product_view',product_id:seed});
  assert.deepEqual((await picks('recent')).products,[{id:seed}]);
  assert.equal((await picks()).products[0].id,related);
  assert.deepEqual((await picks('recent',second)).products,[]);
  const context={store_id:stores[0],visitor_id};
  const pair=()=>call('market/checkout',{currency:'GBP',order_reference:id(),contexts:[context],
    items:[seed,other].map(product_id=>({product_id,quantity:1,expected_minor:100}))},shopper);
  const combos=()=>call('market/discover',{mode:'together',product_id:seed},device);
  await pair();
  assert.deepEqual((await combos()).products,[]);
  const order=await pair();
  assert.deepEqual((await combos()).products,[{id:other}]);
  assert.ok(!(await picks()).products.some(p=>p.id===seed||p.id===other));
  await call('orders/'+order.id,{status:'cancelled'},{...owner,'x-store-id':stores[0]},200,'PATCH');
  assert.deepEqual((await combos()).products,[]);
  await change({action:'consent',enabled:false});
  assert.equal((await picks()).personalized,false);
  assert.deepEqual((await picks('recent')).products,[]);
  assert.deepEqual((await call('market/shopping',undefined,device)).visitors,{});
  await call('market/store/'+stores[0]+'/events',{visitor_id,event_id:id(),event_type:'product_view',product_id:seed},{},403);
});
