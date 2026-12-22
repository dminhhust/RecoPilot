import {artwork,icon} from './art.js';
import {orderCard,orderNumber} from './order-card.js';

const $=id=>document.getElementById(id);
import {market,buyer,initAccount,promptSignIn,afterSignIn,guestKey,shopperKey} from './shopper.js';

const clients=new Map(),widgets=new Map();
const clientFor=id=>clients.get(catalog.get(id)?.store_id);
let key,cart,saved,receipts,pending,tracking=false,revision=0,initialized=false;
let writes=Promise.resolve();
function applyShopping(state){
  if(initialized&&state.revision<revision)return;
  if(initialized&&state.revision===revision&&state.cart.length===cart.size&&state.saved.length===saved.size)return;
  revision=state.revision;
  cart=new Map(state.cart.filter(([id])=>catalog.has(id)));
  saved=new Map(state.saved.map(id=>[id,true]));
  const previouslyTracking=tracking;
  tracking=false;
  for(const [sid,client] of clients){
    const visitor=state.visitors[sid]||null;
    if(visitor!==client.visitor){
      clearTimeout(client.timer);
      client.queue=[];
      client.visitor=visitor;
      client.session=visitor?crypto.randomUUID():null;
    }
    client.consent=!!visitor;
    tracking||=client.consent;
  }
  if(!tracking)attribution.clear();
  $('consent-state').textContent=tracking?'On':'Off';
  $('deny').textContent=tracking?'Turn off tracking':'Keep off';
  updateCart();
  if(!initialized)return;
  if($('drawer').open&&!checkoutPending)drawCart();
  if(previouslyTracking!==tracking&&collection==='picks')choose('picks',context);
  else if(collection==='picks'&&mode==='personal')choose('picks');
  else render();
}
function syncShopping(body,resume){
  const next=writes.then(async()=>{
    const state=await market('shopping',body,resume);
    applyShopping(state);
  });
  writes=next.catch(()=>{});
  return next;
}
window.addEventListener('focus',()=>{
  if(initialized&&buyer&&!checkoutPending)syncShopping().catch(()=>notify('Could not refresh your cart.'));
});
const pageSize=20;
let products=[],settings={},collection='all',limit=pageSize,context=null;
let timer,searchTimer,requestId=0,observer,checkoutPending=false;
const catalog=new Map();
const read=name=>{
  try{return new Map(JSON.parse(localStorage.getItem(key+name)||'[]'))}catch{return new Map()}
};
const maximum=p=>Math.min(p.stock??100,100);
const attribution=new Map();
const title=p=>p.name===p.name.toUpperCase()?p.name.toLowerCase().replace(/(^|[\s/-])[a-z]/g,c=>c.toUpperCase()):p.name;
const price=(p,n=1)=>{
  try{return new Intl.NumberFormat('en-GB',{style:'currency',currency:p.currency}).format(n*p.price)}
  catch{return p.currency+' '+(p.price*n).toFixed(2)}
};
const el=(tag,text,cls)=>{
  const element=document.createElement(tag);
  if(text!=null)element.textContent=text;
  if(cls)element.className=cls;
  return element;
};
function button(label,action,symbol,cls){
  const b=el('button',symbol?null:label,cls);
  if(symbol){b.append(icon(symbol));b.setAttribute('aria-label',label);b.title=label}
  b.onclick=action;
  return b;
}
function notify(message){
  clearTimeout(timer);
  $('toast').textContent=message;
  timer=setTimeout(()=>{$('toast').textContent=''},2400);
}
function save(name,items){
  try{localStorage.setItem(key+name,JSON.stringify([...items]))}
  catch{notify('Changes are available only on this page.')}
}
function track(type,id,metadata){
  const client=clientFor(id);
  if(!tracking||!client?.consent)return Promise.resolve(null);
  return client.track(type,id,metadata).catch(()=>null);
}
function updateCart(){
  if(!buyer)save('cart',cart);
  $('count').textContent=[...cart.values()].reduce((n,q)=>n+q,0);
}
async function add(p,click){
  if(checkoutPending)return;
  const action={product:p.id};
  if(!buyer)return promptSignIn(action);
  try{await syncShopping({action:'cart',product_id:p.id,delta:1},action)}
  catch(e){return notify(e.message)}
  if(click&&tracking)attribution.set(p.id,click);
  track('add_to_cart',p.id);
  notify('Added to cart');
}
function drawCart(){
  const root=$('cart'),totals=new Map();
  root.replaceChildren();
  $('totals').replaceChildren();
  if(!cart.size&&!$('order-state').textContent)root.append(el('p','Your cart is empty.','subtle'));
  for(const [id,n] of cart){
    const p=catalog.get(id);
    const row=el('div',null,'line'),info=el('div');
    const change=delta=>{
      $('order-state').textContent='';
      if(delta>0)return add(p);
      if(buyer){
        if(n+delta<=0)attribution.delete(id);
        return syncShopping({action:'cart',product_id:id,delta:n+delta>0?-1:0},{cart:true})
          .catch(e=>{$('order-state').textContent=e.message});
      }
      if(n+delta>0)cart.set(id,n+delta);
      else{cart.delete(id);attribution.delete(id)}
      updateCart();drawCart();
    };
    const qty=el('div',null,'quantity');
    const plus=button('Increase quantity',()=>change(1),'plus');
    plus.disabled=n>=maximum(p);
    qty.append(button('Decrease quantity',()=>change(-1),'minus'),el('span',n),plus,
      button('Remove',()=>change(-n),null,'remove'));
    info.append(el('strong',title(p)),el('small',p.store_name,'store-name'),qty);
    if(n>maximum(p))info.append(el('small','Only '+maximum(p)+' available.'));
    row.append(artwork(p),info,el('b',price(p,n)));
    root.append(row);
    totals.set(p.currency,(totals.get(p.currency)||0)+Math.round(p.price*100)*n);
  }
  for(const [currency,cents] of totals){
    const total=el('div',null,'total');
    total.append(el('span','Subtotal'),el('strong',price({currency,price:cents/100})));
    $('totals').append(total);
  }
  $('purchase').textContent=buyer?'Place demo order':'Sign in to check out';
  $('purchase').hidden=!cart.size||!settings.demo_checkout||totals.size!==1;
  $('purchase').disabled=checkoutPending||[...cart].some(([id,n])=>n>maximum(catalog.get(id)));
  const storeCount=new Set([...cart.keys()].map(id=>catalog.get(id).store_id)).size;
  const pickup=storeCount>1?'This creates '+storeCount+' separate pickup orders, one per store. ':'Simulated pickup. ';
  $('checkout-info').textContent=!cart.size?'':!settings.demo_checkout?'Checkout is unavailable in this preview.':
    totals.size>1?'Simulated checkout requires one currency.':pickup+'Placing an order reserves demo stock. No payment or delivery.';
  $('history').hidden=!settings.demo_checkout||(!buyer&&!receipts.size);
}
$('basket').onclick=()=>{
  if(!buyer&&!cart.size&&!receipts.size)return promptSignIn({cart:true});
  $('order-state').textContent='';
  drawCart();$('drawer').showModal();
  if(buyer)syncShopping(undefined,{cart:true}).catch(e=>{$('order-state').textContent=e.message});
};
$('continue').onclick=()=>$('drawer').close();
$('drawer').addEventListener('cancel',e=>{if(checkoutPending)e.preventDefault()});
function rememberReceipt(reference,order){
  receipts.set(reference,order.id);
  while(receipts.size>50)receipts.delete(receipts.keys().next().value);
  save('receipts',receipts);
}
async function recoverCheckout(){
  // A reload can interrupt a successful response, even after the final unit sold.
  if(!settings.demo_checkout||!pending.size)return;
  const [[fingerprint,reference]]=pending;
  try{
    const [order]=await market('receipts',{references:[reference]});
    if(!order)return;
    rememberReceipt(reference,order);
    const [,items]=JSON.parse(fingerprint);
    if(cart.size===items.length&&items.every(i=>cart.get(i.product_id)===i.quantity))cart.clear();
    pending.clear();save('pending',pending);
    notify('Order '+orderNumber(order.id)+' saved. Check My orders in the cart.');
  }catch{notify('Could not check your last order. Retry with the same cart.')}
}
async function showReceipts(){
  const list=$('receipt-list');
  if(!buyer&&!receipts.size){list.textContent='No orders on this browser yet.';return}
  list.textContent='Loading orders…';
  $('reload-orders').disabled=true;
  try{
    const rows=await market('receipts',buyer?{}:{references:[...receipts.keys()].slice(-50)});
    list.replaceChildren(...rows.map(orderCard));
    if(!rows.length)list.textContent='No matching orders found.';
  }catch{list.textContent='Could not load your orders. Please try again.'}
  finally{$('reload-orders').disabled=false}
}
$('history').onclick=()=>{
  $('drawer').close();
  $('receipts').showModal();
  showReceipts();
};
$('reload-orders').onclick=showReceipts;
$('purchase').onclick=async()=>{
  if(checkoutPending||!settings.demo_checkout||!cart.size||$('purchase').disabled)return;
  if(!buyer)return promptSignIn({cart:true});
  checkoutPending=true;
  const drawer=$('drawer');
  drawer.inert=true;
  const message=$('order-state');
  message.className='';
  message.textContent='Placing order…';
  try{
    const reviewed=revision;
    await writes;
    if(reviewed!==revision)throw Error('Your cart changed. Review it before placing your order.');
    const items=Array.from(cart,([product_id,quantity])=>({
      product_id,quantity,expected_minor:Math.round(catalog.get(product_id).price*100)
    }));
    const currency=catalog.get(items[0].product_id).currency;
    const fingerprint=JSON.stringify([currency,items]);
    const reference=pending.get(fingerprint)||crypto.randomUUID();
    pending.clear();pending.set(fingerprint,reference);save('pending',pending);
    const contexts=[];
    if(tracking){
      for(const [store_id,group] of Map.groupBy(items,i=>catalog.get(i.product_id).store_id)){
        const client=clients.get(store_id);
        if(!client?.consent)continue;
        const item=group.find(i=>attribution.has(i.product_id));
        const click=item?await attribution.get(item.product_id):null;
        contexts.push({store_id,visitor_id:client.visitor,session_id:client.session,
          attribution:click?.click_id?{product_id:item.product_id,click_id:click.click_id}:null});
      }
    }
    const result=await market('checkout',{order_reference:reference,items,currency,contexts,revision},{cart:true});
    rememberReceipt(reference,result);
    cart.clear();attribution.clear();updateCart();
    revision++;
    pending.clear();save('pending',pending);
    message.textContent=(result.order_ids.length>1?result.order_ids.length+' demo orders':'Demo order '+orderNumber(result.id))+' confirmed · '+price({currency,price:result.total})+'. Check My orders for pickup status.';
    for(const {product_id,quantity} of items){
      const p=catalog.get(product_id);
      p.stock-=quantity;
      if(p.stock<=0)catalog.delete(product_id);
    }
    products=[...catalog.values()];
    if(context&&!catalog.has(context))context=null;
    if(collection==='picks')choose('picks',context);
    else render();
  }catch(error){message.className='error';message.textContent=error.message}
  finally{checkoutPending=false;drawer.inert=false;drawCart()}
};
function details(p,click){
  track('product_view',p.id);
  const name=el('h2',title(p));
  name.id='product-title';
  const body=$('detail-content');
  body.replaceChildren(artwork(p),name,el('p',p.store_name,'store-name'),el('strong',price(p)));
  if(p.description&&p.description!==p.name)body.append(el('p',p.description));
  if(!p.image_url)body.append(el('p','Illustration only. No product photo available.','subtle'));
  body.append(button('Add to cart',()=>{$('product-detail').close();add(p,click)},null,'primary'));
  if(widgets.has(p.store_id))body.append(button('Find similar gifts',()=>{
    $('product-detail').close();choose('picks',p.id);
  },null,'secondary'));
  $('product-detail').showModal();
}
function card(p,rec){
  const item=el('article');
  let impression;
  const record=()=>impression??=track('recommendation_impression',p.id,{recommendation_id:rec.recommendation_id});
  const click=()=>rec&&tracking?record().then(ok=>ok&&track('product_click',p.id,{recommendation_id:rec.recommendation_id})):null;
  const view=button('',()=>details(p,click()),null,'view');
  view.setAttribute('aria-label','View details for '+title(p));
  view.append(artwork(p),el('strong',title(p)));
  if(clients.size>1)view.append(el('small',p.store_name,'store-name'));
  const heart=button('Save '+title(p),()=>{
    if(buyer){
      heart.disabled=true;
      return syncShopping({action:'save',product_id:p.id,saved:!saved.has(p.id)})
        .catch(e=>{heart.disabled=false;notify(e.message)});
    }
    if(saved.has(p.id))saved.delete(p.id);else saved.set(p.id,true);
    save('saved',saved);sync();
    if(collection==='saved')render();
  },'heart','heart');
  function sync(){
    const on=saved.has(p.id);
    heart.setAttribute('aria-pressed',on);
    heart.title=on?'Remove from saved':'Save for later';
  }
  sync();
  item.append(view,heart,el('span',price(p),'price'),button('Add '+title(p)+' to cart',()=>add(p,click()),'plus','add'));
  if(rec&&tracking&&observer){item.record=record;observer.observe(item)}
  return item;
}
let selection,mode='personal';
function render(){
  observer?.disconnect();
  if('IntersectionObserver' in window)observer=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.intersectionRatio>=0.5){
      entry.target.record();observer.unobserve(entry.target);
    }
  },{threshold:0.5});
  const query=$('search').value.trim().toLowerCase();
  let rows=collection==='picks'?(selection?.products||[]).map(p=>catalog.get(p.id)).filter(Boolean):products;
  if(collection==='saved')rows=rows.filter(p=>saved.has(p.id));
  const seller=$('seller-filter').value;
  rows=rows.filter(p=>(!seller||p.store_id===seller)&&p.name.toLowerCase().includes(query));
  const order=$('sort').value;
  if(order==='name')rows.sort((a,b)=>a.name.localeCompare(b.name));
  else if(order)rows.sort((a,b)=>a.currency.localeCompare(b.currency)||(a.price-b.price)*(order==='asc'?1:-1));
  const picks=collection==='picks';
  $('products').hidden=picks;
  $('recommendations').hidden=!picks;
  const grid=$(picks?'recommendations':'products');
  grid.replaceChildren(...rows.slice(0,limit).map(p=>card(p,picks?selection?.byStore.get(p.store_id):null)));
  $('catalog-state').textContent=rows.length?
    (picks&&context?(mode==='together'?'Bought with ':'Similar to ')+title(catalog.get(context))+' · ':'')+rows.length+(rows.length===1?' item':' items'):
    query?'No matching in-stock products.':picks&&mode==='recent'?'View a product to see it here.':picks?'No suggestions available right now.':collection==='saved'?'Use the heart to save a gift for later.':'No products available.';
  $('more').hidden=rows.length<=limit;
  $('reset').hidden=!!rows.length||(!seller&&!query&&collection==='all');
}
async function choose(tab,productId=null,requested=null){
  mode=requested||(productId?'similar':tracking?'personal':'popular');
  $('discovery').hidden=tab!=='picks';
  $('personal').hidden=$('recent').hidden=!tracking;
  $('similar').hidden=!productId;
  $('together').hidden=true;
  for(const option of $('discovery').children)option.setAttribute('aria-pressed',option.id===mode);
  const current=++requestId;
  collection=tab;context=productId;limit=pageSize;
  $('search').value='';$('sort').value='';
  for(const id of ['all','saved','picks'])$(id).setAttribute('aria-pressed',id===tab);
  if(tab==='picks'){
    selection=null;
    render();
    $('catalog-state').textContent='Finding suggestions…';
    try{
      await writes;
      const visitors=buyer?undefined:Object.fromEntries([...clients].filter(([,c])=>c.consent).map(([sid,c])=>[sid,c.visitor]));
      const result=await market('discover',{mode,product_id:productId,visitors});
      if(current!==requestId)return;
      $('together').hidden=!productId||!result.has_pairs;
      selection={products:result.products,byStore:new Map(result.records.map(rec=>[rec.store_id,rec]))};
      if(mode==='personal'&&!result.personalized)notify('Showing popular products while we learn what you like.');
    }catch{
      if(current===requestId)$('catalog-state').textContent='Suggestions are unavailable. Try again later.';
      return;
    }
  }
  render();
}
for(const option of $('discovery').children)option.onclick=()=>choose('picks',['similar','together'].includes(option.id)?context:null,option.id);
for(const id of ['all','saved','picks'])$(id).onclick=()=>choose(id);
$('reset').onclick=()=>{$('seller-filter').value='';choose('all')};
$('seller-filter').onchange=()=>{
  limit=pageSize;
  if(collection==='picks'&&context)choose('picks');else render();
};
$('more').onclick=()=>{limit+=pageSize;render()};
$('search').oninput=()=>{
  limit=pageSize;render();
  clearTimeout(searchTimer);
  const query=$('search').value.trim();
  const client=clients.size===1?[...clients.values()][0]:clients.get($('seller-filter').value);
  if(tracking&&client?.consent&&query)searchTimer=setTimeout(()=>client.search(query).catch(()=>{}),350);
};
$('sort').onchange=()=>{limit=pageSize;render()};
for(const holder of document.querySelectorAll('[data-icon]'))holder.append(icon(holder.dataset.icon));
for(const close of document.querySelectorAll('.close'))close.onclick=()=>close.closest('dialog').close();
$('preferences').onclick=()=>{$('state').textContent='';$('privacy').showModal()};
async function consent(on){
  $('allow').disabled=$('deny').disabled=true;
  try{
    if(!buyer)tracking=false;
    if(!on){attribution.clear();clearTimeout(searchTimer)}
    if(buyer){
      await syncShopping({action:'consent',enabled:on});
      $('privacy').close();notify(on?'Personalization on':'Personalization off');
      return;
    }
    const changes=await Promise.allSettled([...clients.values()].map(client=>{
      if(!on)client.visitor??=localStorage.getItem('rp:visitor:'+client.key);
      return client.setConsent(on);
    }));
    if(changes.some(c=>c.status==='rejected')){
      if(on)await Promise.allSettled([...clients.values()].map(c=>c.setConsent(false)));
      throw Error('Consent failed');
    }
    tracking=on;
    $('privacy').close();notify(on?'Personalization on':'Personalization off');
  }catch{$('state').textContent='Could not save this choice. Please retry.'}
  finally{
    $('allow').disabled=$('deny').disabled=false;
    $('consent-state').textContent=tracking?'On':'Off';
    $('deny').textContent=tracking?'Turn off tracking':'Keep off';
    if(collection==='picks'&&!buyer)choose('picks',context);
  }
}
$('allow').onclick=()=>consent(true);
$('deny').onclick=()=>consent(false);
$('preferences').disabled=$('basket').disabled=$('picks').disabled=true;
async function init(){
  settings=await market('settings');
  await initAccount(settings.demo_checkout);
  key=buyer?shopperKey(buyer.id):guestKey;
  cart=read('cart');saved=read('saved');pending=read('pending');receipts=read('receipts');
  for(const store of settings.stores){
    const apiKey=store.id==='uci-demo-store'&&!buyer?'rp_local_demo_public_only':'market:'+store.id+':'+(buyer?.id||'guest');
    const client=new RecoPilot({apiKey,apiBase:'/api/v1/market/store/'+encodeURIComponent(store.id)});
    clients.set(store.id,client);
    if(store.widget_id)widgets.set(store.id,store.widget_id);
    $('seller-filter').append(new Option(store.name,store.id));
    try{
      if(localStorage.getItem('rp:visitor:'+apiKey))$('deny').textContent='Withdraw tracking consent';
    }catch{}
  }
  $('seller-filter').hidden=clients.size<2;
  $('preferences').disabled=!clients.size;
  for(let offset=0;;offset+=100){
    const page=await market('catalog?limit=100&offset='+offset);
    for(const p of page)catalog.set(p.id,p);
    if(page.length<100)break;
  }
  products=[...catalog.values()];
  await recoverCheckout();
  $('picks').hidden=!widgets.size;
  for(const [id,n] of cart)if(!catalog.has(id)||!Number.isInteger(n)||n<1||n>100)cart.delete(id);
  if(buyer){
    const imported=cart.size||saved.size;
    if(imported){
      try{
        await syncShopping({action:'import',cart:[...cart],saved:[...saved.keys()]});
        localStorage.removeItem(key+'saved');
        localStorage.removeItem(key+'cart');
      }catch{
        await syncShopping();
        notify('Some browser items could not be imported. They remain on this device.');
      }
    }else await syncShopping();
  }
  initialized=true;
  updateCart();
  $('basket').disabled=$('picks').disabled=false;
  render();
  const resume=afterSignIn();
  if(resume?.product){
    const product=catalog.get(resume.product);
    if(product)await add(product);
    else notify('This product is no longer available.');
  }else if(resume?.cart)$('basket').click();
}
init().catch(()=>{
  $('catalog-state').textContent='The shop could not load. ';
  $('catalog-state').append(button('Try again',()=>location.reload(),null,'remove'));
});
