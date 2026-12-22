import {id,integer,requireThat,text} from '../domain/core.mjs';
import {one} from '../infrastructure/db.mjs';
import {consent} from './events.mjs';
import {available,published} from './listings.mjs';

export async function shopping(db,buyer,lock=false){
  if(lock){
    // Serialize edits from different devices on this buyer's row.
    await db.run(`INSERT INTO buyer_shopping(buyer_id) VALUES (?)
      ON CONFLICT(buyer_id) DO UPDATE SET buyer_id=excluded.buyer_id`,[buyer]);
  }
  const row=await one(db,'SELECT * FROM buyer_shopping WHERE buyer_id=?',[buyer]);
  const cart=new Map(JSON.parse(row?.cart||'[]')),saved=new Set(JSON.parse(row?.saved||'[]'));
  const visitors=JSON.parse(row?.visitors||'{}');
  const ids=[...new Set([...cart.keys(),...saved])];
  if(ids.length){
    const visible=new Set((await db.all(`SELECT p.id ${available} AND p.id IN (${ids.map(()=>'?').join(',')})`,ids)).map(p=>p.id));
    for(const key of ids)if(!visible.has(key)){cart.delete(key);saved.delete(key)}
  }
  return {revision:row?.revision||0,cart:[...cart],saved:[...saved],visitors};
}

export async function changeShopping(db,buyer,b){
  return db.tx(async t=>{
    const state=await shopping(t,buyer,true);
    const cart=new Map(state.cart),saved=new Set(state.saved);
    if(b.action==='consent'){
      requireThat(typeof b.enabled==='boolean','Choose a personalization setting.');
      const visitors={};
      if(b.enabled){
        for(const {id:sid} of await t.all('SELECT s.id '+published+' ORDER BY s.id')){
          visitors[sid]=state.visitors[sid]||id();
        }
      }
      for(const sid of [...new Set([...Object.keys(state.visitors),...Object.keys(visitors)])].sort()){
        await consent(t,sid,{visitor_id:visitors[sid]||state.visitors[sid],consent:!!visitors[sid]});
      }
      state.visitors=visitors;
    }else if(b.action==='import'){
      // Browser-only carts from the previous release merge once, without doubling quantities on retry.
      requireThat(Array.isArray(b.cart)&&b.cart.length<=50&&Array.isArray(b.saved)&&b.saved.length<=500,'Invalid shopping list.');
      for(const entry of b.cart){
        requireThat(Array.isArray(entry),'Invalid cart entry.');
        const key=text(entry[0]),n=integer(entry[1],1,100);
        cart.set(key,Math.max(n,cart.get(key)||0));
      }
      for(const key of b.saved)saved.add(text(key));
    }else{
      const key=text(b.product_id);
      const product=await one(t,`SELECT p.stock ${available} AND p.id=?`,[key]);
      if(b.action==='save'){
        requireThat(typeof b.saved==='boolean','Choose whether to save this product.');
        if(b.saved){requireThat(product,'Product unavailable.',409);saved.add(key)}
        else saved.delete(key);
      }else if(b.action==='cart'){
        requireThat([-1,0,1].includes(b.delta),'Invalid quantity change.');
        const n=b.delta?(cart.get(key)||0)+b.delta:0;
        if(b.delta>0)requireThat(product&&n<=Math.min(100,product.stock),'Maximum available quantity reached.',409);
        if(n>0)cart.set(key,n);else cart.delete(key);
      }else requireThat(false,'Unknown shopping action.');
    }
    requireThat(cart.size<=50&&saved.size<=500,'Your account holds up to 50 cart items and 500 favorites.');
    await t.run(`UPDATE buyer_shopping SET cart=?,saved=?,visitors=?,revision=revision+1 WHERE buyer_id=?`,
      [JSON.stringify([...cart]),JSON.stringify([...saved]),JSON.stringify(state.visitors),buyer]);
    return shopping(t,buyer);
  });
}

export async function reserveCart(t,buyer,lines,revision){
  const state=await shopping(t,buyer,true);
  const cart=new Map(state.cart);
  if(revision!==undefined||cart.size){
    requireThat(state.revision===revision&&cart.size===lines.length&&lines.every(i=>cart.get(i.product_id)===i.quantity),
      'Your cart changed. Reopen it and review the items before checking out.',409);
  }
  await t.run("UPDATE buyer_shopping SET cart='[]',revision=revision+1 WHERE buyer_id=?",[buyer]);
  return state;
}
