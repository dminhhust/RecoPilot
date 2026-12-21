import {artwork,icon} from './art.js';

const $=id=>document.getElementById(id);
const client=new RecoPilot({apiKey:'rp_local_demo_public_only'});
const key='shop:'+client.key+':';
const pageSize=20;
let products=[],settings={},collection='all',limit=pageSize,context=null;
let timer,searchTimer,requestId=0,observer,checkoutPending=false;
const catalog=new Map();
const read=name=>{
  try{return new Map(JSON.parse(localStorage.getItem(key+name)||'[]'))}catch{return new Map()}
};
const cart=read('cart'),saved=read('saved');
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
async function get(path){
  const response=await fetch('/api/v1/catalog'+path,{headers:{'x-api-key':client.key}});
  if(!response.ok)throw Error('Catalog unavailable');
  return (await response.json()).data;
}
function track(type,id,metadata){
  if(!client.consent)return Promise.resolve(null);
  return client.track(type,id,metadata).catch(()=>null);
}
function updateCart(){
  save('cart',cart);
  $('count').textContent=[...cart.values()].reduce((n,q)=>n+q,0);
}
function add(p,click){
  if(checkoutPending)return;
  if(!cart.has(p.id)&&cart.size>=50)return notify('Your cart holds up to 50 different items.');
  if((cart.get(p.id)||0)>=100)return notify('Maximum quantity reached.');
  cart.set(p.id,(cart.get(p.id)||0)+1);
  if(click&&client.consent)attribution.set(p.id,click);
  updateCart();
  track('add_to_cart',p.id);
  notify('Added to cart');
}
function drawCart(){
  const root=$('cart'),totals=new Map();
  root.replaceChildren();
  $('totals').replaceChildren();
  if(!cart.size)root.append(el('p','Your cart is empty.','subtle'));
  for(const [id,n] of cart){
    const p=catalog.get(id);
    const row=el('div',null,'line'),info=el('div');
    const change=delta=>{
      if(n+delta>0)cart.set(id,n+delta);
      else{cart.delete(id);attribution.delete(id)}
      if(delta>0)track('add_to_cart',id);
      updateCart();drawCart();
    };
    const qty=el('div',null,'quantity');
    const plus=button('Increase quantity',()=>change(1),'plus');
    plus.disabled=n>=100;
    qty.append(button('Decrease quantity',()=>change(-1),'minus'),el('span',n),plus,
      button('Remove',()=>change(-n),null,'remove'));
    info.append(el('strong',title(p)),qty);
    row.append(artwork(p),info,el('b',price(p,n)));
    root.append(row);
    totals.set(p.currency,(totals.get(p.currency)||0)+Math.round(p.price*100)*n);
  }
  for(const [currency,cents] of totals){
    const total=el('div',null,'total');
    total.append(el('span','Subtotal'),el('strong',price({currency,price:cents/100})));
    $('totals').append(total);
  }
  $('purchase').hidden=!cart.size||!settings.demo_checkout||totals.size!==1;
  $('checkout-info').textContent=!cart.size?'':!settings.demo_checkout?'Checkout is unavailable in this preview.':
    totals.size>1?'Simulated checkout requires one currency.':'Simulation only. No payment or delivery. '+(client.consent?'A purchase event will be saved.':'No purchase event will be saved.');
}
$('basket').onclick=()=>{
  $('order-state').textContent='';
  drawCart();$('drawer').showModal();
};
$('continue').onclick=()=>$('drawer').close();
$('purchase').onclick=async()=>{
  if(checkoutPending||!settings.demo_checkout||!cart.size)return;
  checkoutPending=true;
  $('cart').inert=true;
  $('purchase').disabled=true;
  try{
    const items=Array.from(cart,([product_id,quantity])=>({product_id,quantity}));
    const item=items.find(i=>attribution.has(i.product_id));
    const click=item?await attribution.get(item.product_id):null;
    const result=await client.demoCheckout('demo-'+crypto.randomUUID(),items,
      click?.click_id?{product_id:item.product_id,click_id:click.click_id}:null);
    cart.clear();attribution.clear();updateCart();drawCart();
    $('order-state').textContent=result?.attributed?'Simulated purchase attributed to a recommendation. No payment collected.':'Simulation complete. No payment collected.';
  }catch(error){$('order-state').textContent=error.message}
  finally{checkoutPending=false;$('cart').inert=false;$('purchase').disabled=false}
};
function details(p,click){
  track('product_view',p.id);
  const name=el('h2',title(p));
  name.id='product-title';
  const body=$('detail-content');
  body.replaceChildren(artwork(p),name,el('strong',price(p)));
  if(p.description&&p.description!==p.name)body.append(el('p',p.description));
  if(!p.image_url)body.append(el('p','Illustration only. No product photo available.','subtle'));
  body.append(button('Add to cart',()=>{$('product-detail').close();add(p,click)},null,'primary'));
  if(settings.widget_id)body.append(button('Find similar gifts',()=>{
    $('product-detail').close();choose('picks',p.id);
  },null,'secondary'));
  $('product-detail').showModal();
}
function card(p,rec){
  const item=el('article');
  let impression;
  const record=()=>impression??=track('recommendation_impression',p.id,{recommendation_id:rec.recommendation_id});
  const click=()=>rec&&client.consent?record().then(ok=>ok&&track('product_click',p.id,{recommendation_id:rec.recommendation_id})):null;
  const view=button('',()=>details(p,click()),null,'view');
  view.setAttribute('aria-label','View details for '+title(p));
  view.append(artwork(p),el('strong',title(p)));
  const heart=button('Save '+title(p),()=>{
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
  if(rec&&client.consent&&observer){item.record=record;observer.observe(item)}
  return item;
}
let selection;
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
  rows=rows.filter(p=>p.name.toLowerCase().includes(query));
  const order=$('sort').value;
  if(order==='name')rows.sort((a,b)=>a.name.localeCompare(b.name));
  else if(order)rows.sort((a,b)=>a.currency.localeCompare(b.currency)||(a.price-b.price)*(order==='asc'?1:-1));
  const picks=collection==='picks';
  $('products').hidden=picks;
  $('recommendations').hidden=!picks;
  const grid=$(picks?'recommendations':'products');
  grid.replaceChildren(...rows.slice(0,limit).map(p=>card(p,picks?selection:null)));
  $('catalog-state').textContent=rows.length?
    (picks&&context?'Similar to '+title(catalog.get(context))+' · ':'')+rows.length+(rows.length===1?' item':' items'):
    query?'No matching in-stock products.':picks?'No suggestions available right now.':collection==='saved'?'Use the heart to save a gift for later.':'No products available.';
  $('more').hidden=rows.length<=limit;
  $('reset').hidden=!!rows.length||(!query&&collection==='all');
}
async function choose(tab,productId=null){
  const current=++requestId;
  collection=tab;context=productId;limit=pageSize;
  $('search').value='';$('sort').value='';
  for(const id of ['all','saved','picks'])$(id).setAttribute('aria-pressed',id===tab);
  if(tab==='picks'){
    selection=null;
    render();
    $('catalog-state').textContent='Finding suggestions…';
    try{
      const result=await client.recommendations(settings.widget_id,productId?{product_id:productId}:{});
      if(current!==requestId)return;
      selection=result;
    }catch{
      if(current===requestId)$('catalog-state').textContent='Suggestions are unavailable. Try again later.';
      return;
    }
  }
  render();
}
for(const id of ['all','saved','picks'])$(id).onclick=()=>choose(id);
$('reset').onclick=()=>choose('all');
$('more').onclick=()=>{limit+=pageSize;render()};
$('search').oninput=()=>{
  limit=pageSize;render();
  clearTimeout(searchTimer);
  const query=$('search').value.trim();
  if(client.consent&&query)searchTimer=setTimeout(()=>client.search(query).catch(()=>{}),350);
};
$('sort').onchange=()=>{limit=pageSize;render()};
for(const holder of document.querySelectorAll('[data-icon]'))holder.append(icon(holder.dataset.icon));
for(const close of document.querySelectorAll('.close'))close.onclick=()=>close.closest('dialog').close();
$('preferences').onclick=()=>{$('state').textContent='';$('privacy').showModal()};
async function consent(on){
  $('allow').disabled=$('deny').disabled=true;
  try{
    if(!on){
      attribution.clear();clearTimeout(searchTimer);
      client.visitor??=localStorage.getItem('rp:visitor:'+client.key);
    }
    await client.setConsent(on);
    $('privacy').close();notify(on?'Personalization on':'Personalization off');
  }catch{$('state').textContent='Could not save this choice. Please retry.'}
  finally{
    $('allow').disabled=$('deny').disabled=false;
    $('consent-state').textContent=client.consent?'On':'Off';
    $('deny').textContent=client.visitor?'Turn off tracking':'Keep off';
    if(collection==='picks')choose('picks',context);
  }
}
$('allow').onclick=()=>consent(true);
$('deny').onclick=()=>consent(false);
$('basket').disabled=$('picks').disabled=true;
async function init(){
  const config=get('/settings').catch(()=>null);
  for(let offset=0;;offset+=100){
    const page=await get('?limit=100&offset='+offset);
    for(const p of page)catalog.set(p.id,p);
    if(page.length<100)break;
  }
  products=[...catalog.values()];
  const options=await config;
  settings=options&&!Array.isArray(options)?options:{};
  $('picks').hidden=!settings.widget_id;
  try{
    if(localStorage.getItem('rp:visitor:'+client.key))$('deny').textContent='Withdraw tracking consent';
  }catch{/* Browsing is available without storage. */}
  for(const [id,n] of cart)if(!catalog.has(id)||!Number.isInteger(n)||n<1||n>100)cart.delete(id);
  updateCart();
  $('basket').disabled=$('picks').disabled=false;
  render();
}
init().catch(()=>{
  $('catalog-state').textContent='The shop could not load. ';
  $('catalog-state').append(button('Try again',()=>location.reload(),null,'remove'));
});
