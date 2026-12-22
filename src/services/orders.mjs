import {id,now,hash,integer,requireThat,text} from '../domain/core.mjs';
import {one} from '../infrastructure/db.mjs';
import {bump} from './catalog.mjs';
import {customer,recordEvent} from './events.mjs';

const eventId=(order,product)=>'demo-purchase-'+order+'-'+product;
const receiptKey=(store,reference)=>hash(store+':receipt:'+reference);
const fields='id,status,created_at,updated_at,currency,total_minor';

export function lineItems(body){
  requireThat(Array.isArray(body.items)&&body.items.length>0&&body.items.length<=50,'Choose 1 to 50 products.');
  const lines=body.items.map(item=>({
    product_id:text(item?.product_id),
    quantity:integer(item?.quantity,1,100),
    expected_minor:item?.expected_minor===undefined?null:integer(item.expected_minor,0,1e11)
  }));
  requireThat(new Set(lines.map(l=>l.product_id)).size===lines.length,'Combine duplicate items.');
  // All checkouts acquire inventory locks in the same order.
  return lines.sort((a,b)=>a.product_id<b.product_id?-1:1);
}

function confirmation(order,reference,count){
  return {accepted:true,order_reference:reference,id:order.id,status:order.status,
    currency:order.currency,total:Number(order.total_minor)/100,items:count,
    tracked:!!order.tracked,attributed:!!order.attributed};
}

export async function checkout(db,store,body){
  return db.tx(t=>checkoutInTx(t,store,body));
}

export async function checkoutInTx(t,store,body){
  const reference=text(body.order_reference,120);
  const key=receiptKey(store,reference);
  const lines=lineItems(body);
  const cartHash=hash(JSON.stringify([body.currency??null,lines]));
  const at=body.attribution;
  if(at)requireThat(lines.some(l=>l.product_id===at.product_id)&&typeof at.click_id==='string','Invalid attribution item');
  const orderId=id(),timestamp=now();
  // Claim the reference before reserving stock. A retry waits for the original transaction.
  const inserted=await t.run(`INSERT INTO demo_orders(id,store_id,reference_hash,cart_hash,status,currency,total_minor,created_at,updated_at)
    VALUES (?,?,?,?,'placed','',0,?,?) ON CONFLICT(store_id,reference_hash) DO NOTHING`,
    [orderId,store,key,cartHash,timestamp,timestamp]);
  if(!inserted){
    const existing=await one(t,'SELECT * FROM demo_orders WHERE store_id=? AND reference_hash=?',[store,key]);
    requireThat(existing.cart_hash===cartHash,'This checkout reference was already used for another cart.',409);
    return confirmation(existing,reference,lines.length);
  }
  let currency=body.currency,total=0;
  for(const line of lines){
    const p=await one(t,`UPDATE products SET stock=stock-?
      WHERE store_id=? AND id=? AND stock>=? AND status='active' AND hidden=0
      RETURNING name,price,currency`,[line.quantity,store,line.product_id,line.quantity]);
    requireThat(p,'An item is unavailable or has insufficient stock. Review your cart.',409);
    currency??=p.currency;
    requireThat(currency===p.currency,'The currency changed or this cart contains different currencies.',409);
    const unit=Math.round(p.price*100);
    requireThat(line.expected_minor===null||line.expected_minor===unit,'A price changed. Refresh the shop before placing your order.',409);
    total+=unit*line.quantity;
    await t.run(`INSERT INTO demo_order_items(store_id,order_id,product_id,name,unit_minor,quantity)
      VALUES (?,?,?,?,?,?)`,[store,orderId,line.product_id,p.name,unit,line.quantity]);
  }
  const profile=body.visitor_id?await customer(t,store,body.visitor_id):null;
  const tracked=!!profile?.consent;
  let attributed=false;
  if(tracked){
    for(const line of lines){
      const matched=at?.product_id===line.product_id;
      await recordEvent(t,store,{
        event_id:eventId(orderId,line.product_id),event_type:'purchase',product_id:line.product_id,
        visitor_id:body.visitor_id,session_id:body.session_id,
        metadata:{quantity:line.quantity,order_reference:orderId,...(matched?{click_id:at.click_id,conversion_value:total/100}:{})}
      },{scope:'server'});
    }
    if(at)attributed=!!await one(t,'SELECT id FROM order_attributions WHERE store_id=? AND order_reference=?',[store,hash(orderId)]);
  }else await bump(t,store);
  await t.run('UPDATE demo_orders SET currency=?,total_minor=?,tracked=?,attributed=? WHERE store_id=? AND id=?',
    [currency,total,Number(tracked),Number(attributed),store,orderId]);
  return confirmation({id:orderId,status:'placed',currency,total_minor:total,tracked,attributed},reference,lines.length);
}

export async function withItems(db,store,orders){
  if(!orders.length)return [];
  const rows=await db.all(`SELECT order_id,product_id,name,quantity,unit_minor FROM demo_order_items
    WHERE store_id=? AND order_id IN (${orders.map(()=>'?').join(',')}) ORDER BY name`,[store,...orders.map(o=>o.id)]);
  return orders.map(({total_minor,...o})=>({...o,total:Number(total_minor)/100,
    items:rows.filter(l=>l.order_id===o.id).map(l=>({product_id:l.product_id,name:l.name,quantity:l.quantity,unit_price:Number(l.unit_minor)/100}))}));
}

export async function sellerOrders(db,store,offset){
  const rows=await db.all(`SELECT ${fields} FROM demo_orders WHERE store_id=? ORDER BY created_at DESC,id LIMIT 21 OFFSET ?`,[store,offset]);
  return {orders:await withItems(db,store,rows.slice(0,20)),more:rows.length>20};
}

export async function guestOrders(db,store,refs){
  requireThat(Array.isArray(refs)&&refs.length<=50,'Invalid receipt list');
  if(!refs.length)return [];
  const keys=refs.map(ref=>{
    requireThat(typeof ref==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(ref),'Invalid receipt');
    return receiptKey(store,ref);
  });
  const rows=await db.all(`SELECT ${fields} FROM demo_orders WHERE store_id=? AND reference_hash IN
    (${keys.map(()=>'?').join(',')}) ORDER BY created_at DESC,id`,[store,...keys]);
  return withItems(db,store,rows);
}

export async function changeStatus(db,store,orderId,status){
  const transitions={placed:['ready','cancelled'],ready:['completed','cancelled'],completed:[],cancelled:[]};
  return db.tx(async t=>{
    const current=await one(t,'SELECT status,tracked FROM demo_orders WHERE store_id=? AND id=?',[store,orderId]);
    requireThat(current,'Order not found',404);
    if(current.status===status)return {id:orderId,status};
    requireThat(transitions[current.status].includes(status),'This order cannot move to that status.',409);
    const changed=await t.run('UPDATE demo_orders SET status=?,updated_at=? WHERE store_id=? AND id=? AND status=?',
      [status,now(),store,orderId,current.status]);
    requireThat(changed,'Order changed. Refresh and try again.',409);
    if(status==='cancelled'){
      const lines=await t.all('SELECT product_id,quantity FROM demo_order_items WHERE store_id=? AND order_id=? ORDER BY product_id',[store,orderId]);
      for(const line of lines){
        await t.run('UPDATE products SET stock=stock+? WHERE store_id=? AND id=?',[line.quantity,store,line.product_id]);
        if(current.tracked)await t.run("DELETE FROM interaction_events WHERE store_id=? AND id=? AND event_type='purchase'",
          [store,hash(store+':'+eventId(orderId,line.product_id))]);
      }
      await t.run('DELETE FROM order_attributions WHERE store_id=? AND order_reference=?',[store,hash(orderId)]);
      await bump(t,store);
    }
    return {id:orderId,status};
  });
}
