import {discover} from './discovery.mjs';
import {shopping,changeShopping,reserveCart} from './shopping.mjs';
import {hash,id,integer,requireThat,text,HttpError} from '../domain/core.mjs';
import {one} from '../infrastructure/db.mjs';
import {checkoutInTx,guestOrders,lineItems,withItems} from './orders.mjs';
import {buyerSession,requireBuyer,signIn} from './buyers.mjs';
import {customer,consent,track} from './events.mjs';
import {recommend} from './recommendations.mjs';

import {published,available,widget} from './listings.mjs';
const orders=`SELECT o.id,o.store_id,l.store_name,o.status,o.created_at,o.updated_at,o.currency,o.total_minor
  FROM market_checkouts c JOIN market_order_links l ON l.checkout_id=c.id
  JOIN demo_orders o ON o.id=l.order_id AND o.store_id=l.store_id`;

function receiptHash(ref){
  requireThat(typeof ref==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(ref),'Invalid receipt');
  return hash(ref);
}

async function purchase(db,b,buyerId){
  const key=receiptHash(b.order_reference),currency=text(b.currency,12);
  const lines=lineItems(b);
  requireThat(lines.every(l=>l.expected_minor!==null),'Check the price of each product.');
  const fingerprint=hash(JSON.stringify([currency,lines]));
  return db.tx(async t=>{
    const checkout=id();
    const claimed=await t.run(`INSERT INTO market_checkouts(id,reference_hash,buyer_id,cart_hash)
      VALUES (?,?,?,?) ON CONFLICT(reference_hash) DO NOTHING`,[checkout,key,buyerId,fingerprint]);
    if(!claimed){
      const prior=await one(t,'SELECT * FROM market_checkouts WHERE reference_hash=?',[key]);
      requireThat(prior.buyer_id===buyerId&&prior.cart_hash===fingerprint,'Checkout reference already used.',409);
    }else{
      const state=await reserveCart(t,buyerId,lines,b.revision);
      // Derive the seller from each product. Lock inventory in consistent store and product order.
      const products=await t.all(`SELECT p.id,p.store_id,shop.name ${available}
        AND p.id IN (${lines.map(()=>'?').join(',')}) ORDER BY p.store_id,p.id`,lines.map(l=>l.product_id));
      requireThat(products.length===lines.length,'A product is unavailable. Refresh your cart.',409);
      for(const [sid,group] of Map.groupBy(products,p=>p.store_id)){
        const items=lines.filter(l=>group.some(p=>p.id===l.product_id));
        const context=Array.isArray(b.contexts)?b.contexts.find(c=>c?.store_id===sid&&c.visitor_id===state.visitors[sid]):null;
        const order=await checkoutInTx(t,sid,{order_reference:id(),items,currency,
          visitor_id:state.visitors[sid],session_id:context?.session_id,attribution:context?.attribution});
        await t.run('INSERT INTO market_order_links(checkout_id,store_id,store_name,order_id) VALUES (?,?,?,?)',
          [checkout,sid,group[0].name,order.id]);
      }
    }
    const rows=await t.all(orders+' WHERE c.reference_hash=? ORDER BY o.store_id',[key]);
    return {id:rows[0].id,order_ids:rows.map(o=>o.id),currency,total:rows.reduce((sum,o)=>sum+Number(o.total_minor),0)/100};
  });
}

async function history(db,b,buyerId){
  const refs=b.references;
  let where=buyerId?'c.buyer_id=?':'c.buyer_id IS NULL';
  const params=buyerId?[buyerId]:[];
  if(!buyerId||refs!==undefined){
    requireThat(Array.isArray(refs)&&refs.length<=50,'Invalid receipt list');
    if(!refs.length)return [];
    where+=' AND c.reference_hash IN ('+refs.map(()=>'?').join(',')+')';
    params.push(...refs.map(receiptHash));
  }
  const rows=await db.all(orders+' WHERE '+where+' ORDER BY o.created_at DESC,o.id LIMIT 50',params);
  const result=[];
  for(const [sid,group] of Map.groupBy(rows,o=>o.store_id))result.push(...await withItems(db,sid,group));
  // Receipts issued by the original single-store shop still work on this browser.
  if(!buyerId)result.push(...await guestOrders(db,'uci-demo-store',refs));
  return result.sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,50);
}

async function storeAction(db,cache,sid,action,b){
  const s=await one(db,`SELECT s.*,${widget} AS widget_id ${published} AND s.id=?`,[sid]);
  requireThat(s,'Store unavailable',404);
  const actor={role:'client',scope:'public',store_id:sid};
  if(action==='customers/consent')return consent(db,sid,b);
  if(action==='events')return track(db,sid,b,actor);
  if(action==='events/batch'){
    requireThat(Array.isArray(b.events)&&b.events.length<=100,'Invalid batch');
    const results=[];
    for(const event of b.events)results.push(await track(db,sid,event,actor));
    return results;
  }
  if(action==='recommendations'){
    requireThat(s.widget_id&&s.widget_id===b.widget_id,'Recommendations unavailable',404);
    if(b.product_id)requireThat(await one(db,`SELECT p.id ${available} AND p.id=? AND p.store_id=?`,[b.product_id,sid]),'Invalid product');
    const profile=await customer(db,sid,b.visitor_id);
    const rec=await recommend(db,cache,s,{widget_id:s.widget_id,product_id:b.product_id},profile);
    return {recommendation_id:rec.recommendation_id,products:rec.products.map(p=>({id:p.id}))};
  }
  throw new HttpError(404,'Unknown store action');
}

export async function marketplace(db,cache,req,path,b,q,demo){
  const route=path.slice(1).join('/'),post=req.method==='POST';
  const origin=req.headers.get('origin');
  if(post&&origin){
    const url=new URL(req.url);
    const host=req.headers.get('host')||url.host;
    requireThat(origin===url.protocol+'//'+host,'Origin denied',403);
  }
  const auth=post&&['register','login'].includes(route);
  const ip=req.headers.get('x-nf-client-connection-ip')||req.headers.get('x-forwarded-for')||'local';
  requireThat(await cache.rate((auth?'buyer:':'market:')+hash(ip),auth?20:600),'Rate limit',429);
  if(auth)return signIn(db,b,route==='register');
  if(req.method==='GET'){
    if(route==='settings')return {demo_checkout:demo,stores:await db.all(
      `SELECT s.id,s.name,${widget} AS widget_id ${published} ORDER BY s.name,s.id`)};
    if(route==='catalog')return db.all(`SELECT p.id,p.store_id,shop.name AS store_name,p.name,p.description,p.price,
      p.currency,p.image_url,p.product_url,p.stock ${available}
      ORDER BY ROW_NUMBER() OVER (PARTITION BY p.store_id ORDER BY p.id),p.store_id LIMIT ? OFFSET ?`,
      [integer(Number(q.get('limit')||50),1,100),integer(Number(q.get('offset')||0))]);
    if(route==='me')return buyerSession(db,req);
  }
  if(post&&route==='discover')return discover(db,cache,await buyerSession(db,req),b);
  if(route==='shopping'&&(post||req.method==='GET')){
    const buyer=await requireBuyer(db,req);
    return post?changeShopping(db,buyer.id,b):shopping(db,buyer.id);
  }
  if(post&&path[1]==='store')return storeAction(db,cache,path[2],path.slice(3).join('/'),b);
  if(post&&route==='logout'){await buyerSession(db,req,true);return {ok:true}}
  if(post&&demo&&['checkout','receipts'].includes(route)){
    if(route==='checkout')return purchase(db,b,(await requireBuyer(db,req)).id);
    return history(db,b,(await buyerSession(db,req))?.id??null);
  }
  throw new HttpError(404,'Marketplace route unavailable');
}
