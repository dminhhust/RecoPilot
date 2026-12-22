import {connect,one} from "../src/infrastructure/db.mjs";
import {hash,password,now,visitorRef} from "../src/domain/core.mjs";
import {readFile} from "node:fs/promises";

if(!process.env.JWT_SECRET){
  if(process.env.DATABASE_URL) throw Error("JWT_SECRET required");
  process.env.JWT_SECRET="local-development-only-change-this-secret";
}
const db=await connect();
await db.migrate();
const seedPath=process.env.SEED_PATH||new URL("../data/processed/seed.json",import.meta.url);
const data=JSON.parse(await readFile(seedPath,"utf8"));
const demoPassword=process.env.DEMO_PASSWORD||(!process.env.DATABASE_URL?"LocalDemo!2026":null);
if(!demoPassword) throw Error("DEMO_PASSWORD required for PostgreSQL");
const s=process.env.DEMO_STORE_ID||"uci-demo-store";
const merchant=process.env.DEMO_MERCHANT_ID||"uci-demo-merchant";
const owner=process.env.DEMO_OWNER_ID||"uci-demo-owner";
const modelVersion=process.env.DEMO_MODEL_VERSION==="none"?null:(process.env.DEMO_MODEL_VERSION||"uci-v1");
const key=process.env.DEMO_PUBLIC_KEY||(!process.env.DATABASE_URL?"rp_local_demo_public_only":null);
if(!key) throw Error("DEMO_PUBLIC_KEY required");
const serverKey=process.env.DEMO_SERVER_KEY||(!process.env.DATABASE_URL?"rp_local_demo_server_only":null);
if(!serverKey) throw Error("DEMO_SERVER_KEY required");

await db.tx(async t=>{
  await t.run("INSERT INTO merchants(id,name) VALUES (?,?) ON CONFLICT(id) DO NOTHING",[merchant,"UCI historical retail demo"]);
  await t.run("INSERT INTO users(id,merchant_id,email,name,role,password_hash) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",[owner,merchant,process.env.DEMO_EMAIL||"demo@recopilot.local",process.env.DEMO_NAME||"Demo owner","owner",password(demoPassword)]);
  await t.run("INSERT INTO stores(id,merchant_id,name,domain,retention_days,model_version) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",[s,merchant,process.env.DEMO_STORE_NAME||"UK gift retailer (historical sample)",process.env.DEMO_DOMAIN||"http://localhost:3000",3650,modelVersion]);
  await t.run('INSERT INTO marketplace_stores(store_id,published) VALUES (?,1) ON CONFLICT(store_id) DO NOTHING',[s]);
  for(const [kid,k,scope] of [["uci-demo-public",key,"public"],["uci-demo-server",serverKey,"server"]])
    await t.run("INSERT INTO api_keys(id,store_id,key_hash,scope,created_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING",[kid,s,hash(k),scope,now()]);
  await t.run("INSERT INTO categories(id,store_id,name) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING",["uci-uncategorized",s,"Uncategorized (source omitted category)"]);
  await t.run("INSERT INTO widgets(id,store_id,name,configuration) VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING",["uci-demo-widget",s,"You may also like",JSON.stringify({strategy:"hybrid",limit:6,title:"You may also like"})]);
  for(const p of data.products)
    await t.run("INSERT INTO products(id,store_id,external_id,name,description,category_id,price,stock) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",["uci-"+p.item,s,p.item,p.name,p.name,"uci-uncategorized",p.price,100]);
  for(const e of data.events){
    const cid="uci-user-"+e.user;
    await t.run("INSERT INTO customer_profiles(id,store_id,visitor_reference,consent,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING",[cid,s,visitorRef(s,e.user),0,e.time]);
    await t.run("INSERT INTO interaction_events(id,store_id,customer_id,product_id,event_type,occurred_at,session_id,metadata,source) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",[e.id,s,cid,"uci-"+e.item,"purchase",e.time,hash(e.invoice),JSON.stringify({quantity:e.quantity,unit_price:e.price,source_order:hash(e.invoice)}),"uci-historical"]);
  }
});
const counts={
  store:s,
  products:(await one(db,"SELECT COUNT(*) AS n FROM products WHERE store_id=?",[s])).n,
  events:(await one(db,"SELECT COUNT(*) AS n FROM interaction_events WHERE store_id=?",[s])).n,
  profiles:(await one(db,"SELECT COUNT(*) AS n FROM customer_profiles WHERE store_id=?",[s])).n,
  model_version:modelVersion
};
console.log(JSON.stringify(counts));
await db.close();
