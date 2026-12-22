import {requireBuyer} from './services/buyers.mjs';
import {marketplace} from './services/marketplace.mjs';
import {checkout,guestOrders,sellerOrders,changeStatus} from './services/orders.mjs';
import {parseCsv} from './adapters/csv.mjs';
import {id,now,hash,text,num,integer,requireThat,HttpError,strategy,json,password} from './domain/core.mjs';import {randomBytes} from 'node:crypto';import {one} from './infrastructure/db.mjs';import {Cache} from './infrastructure/cache.mjs';import {createAdmissionControl} from './infrastructure/admission-control.mjs';import {recommendationMaxInFlight,recommendationMaxWaiting,recommendationQueueTimeoutMs} from './infrastructure/runtime-config.mjs';import {authenticate,storeScope} from './middleware/auth.mjs';import {register,login,session,publicUser} from './services/accounts.mjs';import {ScopedRepository,ProductRepository} from './repositories/index.mjs';import {productFields} from './adapters/catalog.mjs';import {bump,validateCategory,importProducts} from './services/catalog.mjs';import {consent,customer,track,removeCustomer} from './services/events.mjs';import {recommend} from './services/recommendations.mjs';import {analytics,experimentResults} from './services/analytics.mjs';import {enqueue,runJobs} from './services/jobs.mjs';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type,x-api-key,x-store-id','Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const response=(data,status=200)=>new Response(json({data}),{status,headers:{...cors,'Content-Type':'application/json'}});const err=(message,status)=>new Response(json({error:{message,status}}),{status,headers:{...cors,'Content-Type':'application/json'}});
const merchant=a=>requireThat(a.role!=='client','Merchant only',403);const owner=a=>requireThat(['owner','admin'].includes(a.role),'Owner only',403);
function domain(v){let u;try{u=new URL(text(v,500))}catch{}requireThat(u&&['https:','http:'].includes(u.protocol),'Invalid store URL');return u.origin}
function widgetConfig(b){const config=b.configuration||{};const w=config.weights; if(w){requireThat(Array.isArray(w)&&w.length===3,'Invalid weights');w.forEach(x=>num(x,0,1));requireThat(w.some(x=>x>0),'Weights cannot all be zero')}return {name:text(b.name),configuration:json({strategy:strategy(config.strategy||'hybrid'),limit:integer(config.limit??10,1,50),category_id:config.category_id||null,weights:w,title:String(config.title||'Recommended for you').slice(0,100),theme:config.theme==='dark'?'dark':'light'}),status:b.status==='inactive'?'inactive':'active'}}
function createApiInternal(db,cache=new Cache()){return async req=>{const started=Date.now();const rid=id();try{if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});const url=new URL(req.url),path=url.pathname.replace(/^\/\.netlify\/functions\/api/,'/api/v1').replace(/^\/api\/v1\/?/,'').split('/').filter(Boolean),[r,k,sub]=path,m=req.method;const q=url.searchParams;
 if(r==='health')return response({ok:!!await one(db,'SELECT 1 AS ok'),version:'0.1.0'});let b={};if(['POST','PATCH'].includes(m)){const body=await req.text();requireThat(body.length<=2_000_000,'Request too large',413);try{b=JSON.parse(body||'{}')}catch{throw new HttpError(400,'Invalid JSON')}requireThat(b&&typeof b==='object'&&!Array.isArray(b),'Expected object')}
 if(r==='market')return response(await marketplace(db,cache,req,path,b,q,demoCheckoutEnabled()));
 if(r==='auth'&&['register','login'].includes(k)&&m==='POST'){requireThat(await cache.rate('auth:'+hash(req.headers.get('x-nf-client-connection-ip')||req.headers.get('x-forwarded-for')||'local'),20),'Rate limit',429);return response(k==='register'?await register(db,b):await login(db,b),k==='register'?201:200)}
 const a=await authenticate(db,req);requireThat(await cache.rate(a.id,600),'Rate limit',429);
 if(r==='auth'){merchant(a);if(k==='me'&&m==='GET')return response({...publicUser(a),demo_checkout:demoCheckoutEnabled()});if(k==='me'&&m==='PATCH'){await db.run('UPDATE users SET name=? WHERE id=?',[text(b.name),a.id]);return response({...publicUser(a),name:b.name})}if(k==='logout'&&m==='POST'){await db.run('DELETE FROM sessions WHERE id=?',[a.sid]);return response({ok:true})}if(k==='refresh'&&m==='POST'){const s=await session(db,a);await db.run('DELETE FROM sessions WHERE id=?',[a.sid]);return response(s)}}
 if(r==='admin'){requireThat(a.role==='admin','Admin only',403);if(k==='merchants'&&m==='GET')return response(await db.all('SELECT * FROM merchants ORDER BY name'));if(k==='merchants'&&sub&&m==='PATCH'){requireThat(['active','inactive'].includes(b.status),'Invalid status');await db.run('UPDATE merchants SET status=? WHERE id=?',[b.status,sub]);return response({ok:true})}}
 if(r==='staff'){merchant(a);owner(a);if(m==='GET')return response(await db.all('SELECT id,email,name,role,status FROM users WHERE merchant_id=?',[a.merchant_id]));if(m==='POST'){const u=id();await db.run('INSERT INTO users(id,merchant_id,email,name,role,password_hash) VALUES (?,?,?,?,?,?)',[u,a.merchant_id,text(b.email,254).toLowerCase(),text(b.name),'staff',password(b.password)]);return response({id:u},201)}if(m==='PATCH'&&k){requireThat(['active','inactive'].includes(b.status),'Invalid status');await db.run("UPDATE users SET status=? WHERE merchant_id=? AND id=? AND role='staff'",[b.status,a.merchant_id,k]);return response({ok:true})}}
 if(r==='stores'&&!sub){merchant(a);if(!k&&m==='GET')return response(a.role==='admin'?await db.all('SELECT * FROM stores'):await db.all('SELECT * FROM stores WHERE merchant_id=?',[a.merchant_id]));if(!k&&m==='POST'){owner(a);requireThat(a.merchant_id,'Merchant owner required');const s=id();await db.run('INSERT INTO stores(id,merchant_id,name,domain) VALUES (?,?,?,?)',[s,a.merchant_id,text(b.name),domain(b.domain)]);return response({id:s},201)}if(k){const s=await storeScope(db,a,k,m!=='GET');if(m==='GET')return response(s);if(m==='PATCH'){await db.run('UPDATE stores SET name=?,domain=?,retention_days=?,version=version+1 WHERE id=?',[text(b.name??s.name),domain(b.domain??s.domain),integer(b.retention_days??s.retention_days,1,3650),s.id]);return response({ok:true})}if(m==='DELETE'){await db.run("UPDATE stores SET status='inactive',version=version+1 WHERE id=?",[s.id]);return response({ok:true})}}}
 const requested=r==='stores'?k:req.headers.get('x-store-id')||q.get('store_id')||b.store_id;const write=!['GET','OPTIONS'].includes(m);const s=await storeScope(db,a,requested,false),sid=s.id;
 if(r==='demo'&&['checkout','receipts'].includes(k)&&m==='POST'&&!sub){
  requireThat(demoCheckoutEnabled(),'Demo checkout is disabled',404);
  requireThat(a.role==='client'&&a.scope==='public','Public demo key required',403);
  if(k==='checkout')await requireBuyer(db,req);
  return response(k==='checkout'?await checkout(db,sid,b):await guestOrders(db,sid,b.references));
 }
 if(r==='publication'&&!k){
  merchant(a);
  if(m==='PATCH'){
   owner(a);
   requireThat(typeof b.published==='boolean','Choose a publication status.');
   await db.run('INSERT INTO marketplace_stores(store_id,published) VALUES (?,?) ON CONFLICT(store_id) DO UPDATE SET published=excluded.published',[sid,Number(b.published)]);
  }else requireThat(m==='GET','Unknown action',404);
  return response({published:!!(await one(db,'SELECT published FROM marketplace_stores WHERE store_id=?',[sid]))?.published});
 }
 if(r==='orders'){
  merchant(a);
  requireThat(demoCheckoutEnabled(),'Demo orders are disabled',404);
  if(m==='GET'&&!k)return response(await sellerOrders(db,sid,integer(Number(q.get('offset')||0))));
  if(m==='PATCH'&&k&&!sub){
   owner(a);
   return response(await changeStatus(db,sid,k,b.status));
  }
  throw new HttpError(404,'Order route not found');
 }
 if(r==='stores'&&sub==='api-keys'||r==='api-keys'){merchant(a);owner(a);if(m==='GET')return response(await db.all('SELECT id,scope,status,created_at FROM api_keys WHERE store_id=?',[sid]));if(m==='POST'&&r==='api-keys'&&k&&sub==='rotate'){const existing=await one(db,"SELECT * FROM api_keys WHERE store_id=? AND id=? AND status='active'",[sid,k]);requireThat(existing,'Active key not found',404);const key='rp_'+randomBytes(32).toString('hex');await db.run('UPDATE api_keys SET key_hash=? WHERE store_id=? AND id=?',[hash(key),sid,k]);return response({id:k,key,scope:existing.scope})}if(m==='POST'){const key='rp_'+randomBytes(32).toString('hex'),scope=b.scope==='server'?'server':'public',kid=id();await db.run('INSERT INTO api_keys(id,store_id,key_hash,scope,created_at) VALUES (?,?,?,?,?)',[kid,sid,hash(key),scope,now()]);return response({id:kid,key,scope},201)}if(m==='DELETE'){await db.run("UPDATE api_keys SET status='revoked' WHERE store_id=? AND id=?",[sid,k]);return response({ok:true})}}
 if(r==='customers'&&k==='consent'&&m==='POST'){requireThat(a.role==='client'&&a.scope==='public','Public client key required for consent',403);return response(await consent(db,sid,b));}
 if(r==='events'&&m==='POST'){requireThat(a.role==='client'||a.role==='owner'||a.role==='admin','Event permission denied',403);if(k==='batch'){requireThat(Array.isArray(b.events)&&b.events.length<=100,'Invalid batch');const results=[];for(const e of b.events){try{results.push(await track(db,sid,e,a))}catch(x){results.push({error:x.message,status:x.status||500})}}return response(results)}return response(await track(db,sid,b,a),201)}
 if(r==='recommendations'&&m==='POST'){const c=await customer(db,sid,b.visitor_id);if(b.product_id)requireThat(await one(db,'SELECT id FROM products WHERE store_id=? AND id=?',[sid,b.product_id]),'Invalid context product');if(b.category_id)requireThat(await one(db,'SELECT id FROM categories WHERE store_id=? AND id=?',[sid,b.category_id]),'Invalid category');return response(await recommend(db,cache,s,b,c))}
 if(r==='products'&&k==='import'&&m==='POST'){await storeScope(db,a,sid,true);if(b.csv!=null){try{b.rows=parseCsv(b.csv)}catch(e){throw new HttpError(400,e.message)}}requireThat(Array.isArray(b.rows)&&b.rows.length<=10000,'Invalid import');return response(b.async===false?await importProducts(db,sid,b.rows,b.adapter):await enqueue(db,sid,'import',b),202)}
 if(a.role==='client'&&a.scope==='public'&&r==='catalog'&&m==='GET'){
  if(k==='settings'){
   const widget=await one(db,"SELECT id FROM widgets WHERE store_id=? AND status='active' ORDER BY id LIMIT 1",[sid]);
   return response({widget_id:widget?.id??null,demo_checkout:demoCheckoutEnabled()});
  }
  const limit=integer(Number(q.get('limit')||50),1,100),offset=integer(Number(q.get('offset')||0));
  const search=(q.get('search')||'').trim().slice(0,100).toLowerCase();
  const where=search?" AND LOWER(name) LIKE ?":"";
  const args=search?[sid,'%'+search+'%',limit,offset]:[sid,limit,offset];
  return response(await db.all("SELECT id,name,description,price,currency,image_url,product_url,stock FROM products WHERE store_id=? AND status='active' AND stock>0 AND hidden=0"+where+" ORDER BY id LIMIT ? OFFSET ?",args))
 }
 if(a.role==='client'){requireThat(a.scope==='server'&&r==='products','Client scope denied',403)}else if(write)owner(a);
 if(r==='imports'&&m==='GET'){const result=await new ScopedRepository(db,'jobs',sid).get(k);requireThat(result,'Job not found',404);return response(result)}
 if(r==='jobs'&&m==='POST'){owner(a);requireThat(['aggregate','popularity'].includes(k),'Invalid job');return response(await enqueue(db,sid,k,{}),202)}
 if(r==='customers'){merchant(a);if(m==='GET')return response(await db.all('SELECT id,consent,updated_at FROM customer_profiles WHERE store_id=? ORDER BY updated_at DESC LIMIT 100',[sid]));if(m==='DELETE'&&k)return response(await removeCustomer(db,sid,k))}
 if(r==='analytics'&&m==='GET'){merchant(a);const result=await analytics(db,sid,{from:q.get('from')||'0000',to:q.get('to')||'9999',widget:q.get('widget_id')});if(k==='export'){const lines=['day,impressions,clicks,orders,revenue',...result.timeseries.map(v=>[v.day,v.impressions,v.clicks,v.orders,v.revenue].join(','))];return new Response(lines.join('\n'),{headers:{...cors,'Content-Type':'text/csv','Content-Disposition':'attachment; filename=analytics.csv'}})}return response(result[k]??result)}
 if(r==='experiments'&&sub==='results'&&m==='GET'){requireThat(await one(db,'SELECT id FROM experiments WHERE store_id=? AND id=?',[sid,k]),'Experiment not found',404);return response(await experimentResults(db,sid,k))}
 if(['products','categories','widgets','experiments','recommendations'].includes(r)){const repo=r==='products'?new ProductRepository(db,sid):new ScopedRepository(db,r,sid);if(m==='GET'){if(k){const item=await repo.get(k);requireThat(item,'Not found',404);return response(item)}const limit=integer(Number(q.get('limit')||100),1,200),offset=integer(Number(q.get('offset')||0));if(r==='products'&&q.get('search'))return response(await db.all('SELECT * FROM products WHERE store_id=? AND LOWER(name) LIKE ? ORDER BY id LIMIT ? OFFSET ?',[sid,'%'+q.get('search').toLowerCase()+'%',limit,offset]));return response(await repo.list(limit,offset))}requireThat(r!=='recommendations','Read only',403);const old=k?await repo.get(k):null;if(k)requireThat(old,'Not found',404);if(m==='DELETE'){if(r==='products'||r==='widgets'||r==='experiments')await repo.update(k,{status:'inactive'});else {if(r==='categories')requireThat(!await one(db,'SELECT id FROM products WHERE store_id=? AND category_id=? LIMIT 1',[sid,k]),'Move the products in this category before deleting it.',409);await repo.remove(k);}await bump(db,sid);return response({ok:true})}
 if(m==='POST'||m==='PATCH'){let fields;const v={...old,...b};if(r==='products'){fields=productFields(v);await validateCategory(db,sid,fields)}if(r==='categories')fields={name:text(v.name)};if(r==='widgets'){if(typeof v.configuration==='string')v.configuration=JSON.parse(v.configuration);fields=widgetConfig(v);await validateCategory(db,sid,JSON.parse(fields.configuration))}if(r==='experiments'){requireThat(await one(db,'SELECT id FROM widgets WHERE store_id=? AND id=?',[sid,v.widget_id]),'Invalid widget');const status=v.status||'draft';requireThat(['draft','active','paused','complete','inactive'].includes(status),'Invalid status');fields={name:text(v.name),widget_id:v.widget_id,status,allocation:integer(v.allocation??50,0,100),strategy_a:strategy(v.strategy_a||'popularity'),strategy_b:strategy(v.strategy_b||'hybrid')};if(old&&old.status!=='draft')requireThat(['widget_id','allocation','strategy_a','strategy_b'].every(x=>fields[x]===old[x]),'Experiment configuration is locked after launch');if(status==='active')requireThat(!await one(db,"SELECT id FROM experiments WHERE store_id=? AND widget_id=? AND status='active' AND id<>?",[sid,fields.widget_id,k||'']),'Widget already has an active experiment',409)}const out=k?await repo.update(k,fields):await repo.insert(fields);await bump(db,sid);return response(out,k?200:201)}}
 throw new HttpError(404,'Route not found');}catch(e){if(!e.status)console.error(JSON.stringify({request_id:rid,error:e.message}));return err(e.status?e.message:'Internal error',e.status||500)}finally{if(process.env.LOG_REQUESTS==='1')console.log(JSON.stringify({request_id:rid,method:req.method,path:new URL(req.url).pathname,ms:Date.now()-started}))}}}

function demoCheckoutEnabled(){
 return process.env.DEMO_MODE==='true'&&!process.env.NETLIFY&&process.env.NODE_ENV!=='production';
}

export function isRecommendationRequest(method,pathname){
 const normalized=String(pathname).replace(/^\/\.netlify\/functions\/api/,'/api/v1');
 const parts=normalized.replace(/^\/api\/v1\/?/,'').split('/').filter(Boolean);
 return method==='POST'&&(parts[0]==='recommendations'||(parts[0]==='market'&&(parts[1]==='discover'||(parts[1]==='store'&&parts[3]==='recommendations'))));
}

export function recommendationCapacityResponse(){
 const rejected=err('Recommendation capacity reached',503);
 rejected.headers.set('Retry-After','1');
 rejected.headers.set('Access-Control-Expose-Headers','Retry-After');
 return rejected;
}

export function createApi(db,cache=new Cache(),options={}){
 const inner=createApiInternal(db,cache);
 const admission=options.recommendationAdmission??createAdmissionControl(recommendationMaxInFlight(),{maxWaiting:recommendationMaxWaiting(),timeoutMs:recommendationQueueTimeoutMs()});
 const handler=async(req,context={})=>{
  const url=new URL(req.url);
  if(!isRecommendationRequest(req.method,url.pathname))return inner(req);
  const release=context.admissionRelease??await admission.acquire({signal:req.signal});
  if(!release){
   if(process.env.LOG_REQUESTS==='1')console.log(JSON.stringify({request_id:id(),method:req.method,path:url.pathname,ms:0,admission_rejected:true}));
   return recommendationCapacityResponse();
  }
  try{return await inner(req)}finally{release()}
 }
 handler.tryAcquireRecommendation=(method,pathname)=>isRecommendationRequest(method,pathname)?admission.tryAcquire():undefined;
 handler.acquireRecommendation=(method,pathname,options)=>isRecommendationRequest(method,pathname)?admission.acquire(options):undefined;
 handler.recommendationCapacityResponse=recommendationCapacityResponse;
 return handler;
}
