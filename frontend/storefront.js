const $=id=>document.getElementById(id);
const client=new RecoPilot({apiKey:'rp_local_demo_public_only'});
const widget='uci-demo-widget';
let cart=[];
let searchTimer;
const status=t=>{$('state').textContent=t};
const safe=fn=>async()=>{try{await fn()}catch(e){status(e.message)}};
async function catalog(search=''){
  const params=new URLSearchParams({limit:'50'});if(search)params.set('search',search);
  const response=await fetch('/api/v1/catalog?'+params,{headers:{'x-api-key':client.key}});
  const data=await response.json();if(!response.ok)throw Error(data.error?.message||'Catalog unavailable');return data.data;
}
function addToCart(product,clickId=null){
  let line=cart.find(item=>item.product.id===product.id);
  if(line){line.quantity+=1;if(clickId)line.attribution={product_id:product.id,click_id:clickId}}
  else cart.push({product,quantity:1,attribution:clickId?{product_id:product.id,click_id:clickId}:null});
  cartView();
}
function cartView(){
  const root=$('cart');root.replaceChildren();
  if(!cart.length){root.append(Object.assign(document.createElement('p'),{textContent:'Your cart is empty. Add a product to start.'}));return}
  for(const line of cart){const row=document.createElement('div');row.className='toolbar';const label=document.createElement('span');label.textContent=`${line.product.name} · ${line.quantity} × ${line.product.currency} ${Number(line.product.price).toFixed(2)}`;const remove=document.createElement('button');remove.className='secondary';remove.textContent='Remove';remove.onclick=()=>{cart=cart.filter(x=>x!==line);cartView()};row.append(label,remove);root.append(row)}
}
function showDetails(product){
  const section=$('product-detail'),content=$('detail-content');section.hidden=false;content.replaceChildren();
  const name=document.createElement('h3');name.textContent=product.name;
  if(product.image_url){const image=document.createElement('img');image.src=product.image_url;image.alt=product.name;image.loading='lazy';image.style.cssText='max-width:100%;max-height:260px;object-fit:contain';content.append(image)}
  const price=document.createElement('p');price.textContent=`${product.currency} ${Number(product.price).toFixed(2)}`;
  const description=document.createElement('p');description.className='muted';description.textContent=product.description||'Historical catalog record. The source data does not include a product description.';
  const add=document.createElement('button');add.textContent='Add to cart';add.onclick=()=>addToCart(product);
  content.append(name,price,description,add);
  section.scrollIntoView({behavior:'smooth',block:'nearest'});
}
async function renderCatalog(query=''){
  $('catalog-state').textContent='Loading products…';
  const products=await catalog(query);const root=$('products');root.replaceChildren();
  if(!products.length){$('catalog-state').textContent='No matching in-stock products.';return}
  $('catalog-state').textContent=`Showing ${products.length} ${query?'matching ':''}products.`;
  for(const product of products){
    const card=document.createElement('article');const name=document.createElement('strong');name.textContent=product.name;
    const price=document.createElement('p');price.textContent=`${product.currency} ${Number(product.price).toFixed(2)}`;
    const view=document.createElement('button');view.className='secondary';view.textContent='View details';view.onclick=safe(async()=>{await client.track('product_view',product.id);showDetails(product);await display({product_id:product.id})});
    const add=document.createElement('button');add.textContent='Add to cart';add.onclick=safe(async()=>{await client.track('add_to_cart',product.id);addToCart(product)});
    card.append(name,price,view,add);root.append(card);
  }
}
async function display(context={}){const root=$('recommendations');root.replaceChildren();root.setAttribute('aria-busy','true');try{await renderRecoPilotWidget(client,root,widget,context)}finally{root.removeAttribute('aria-busy')}}
$('search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{const query=$('search').value.trim();client.search(query).catch(()=>{});renderCatalog(query).catch(e=>{$('catalog-state').textContent=e.message})},200)});
$('allow').onclick=safe(async()=>{await client.setConsent(true);status('Tracking consent granted.');await display()});
$('deny').onclick=safe(async()=>{await client.setConsent(false);cart=cart.map(line=>({...line,attribution:null}));cartView();status('Tracking disabled. Previously saved activity remains until deleted in Customer privacy.');await display()});
$('recommendations').addEventListener('recopilot:click',e=>{addToCart(e.detail.product,e.detail.click_id||null);showDetails(e.detail.product)});
$('purchase').onclick=safe(async()=>{
  if(!cart.length){status('Add a product before checkout.');return}
  const order='demo-'+crypto.randomUUID();let result=null;
  if(client.consent){const attribution=[...cart].reverse().find(line=>line.attribution)?.attribution||null;result=await client.demoCheckout(order,cart.map(line=>({product_id:line.product.id,quantity:line.quantity})),attribution)}
  cart=[];cartView();status(result?.attributed?`Simulated order accepted · ${result.total.toFixed(2)} GBP · purchase attributed to a recommendation.`:result?.tracked?`Simulated order accepted · ${result.total.toFixed(2)} GBP · purchase recorded without recommendation attribution.`:'Simulated order completed. No purchase event was saved without tracking consent. No payment was collected.');
});
cartView();Promise.all([renderCatalog(),display()]).catch(e=>status(e.message));
