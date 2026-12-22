import {orderCard,orderNumber} from './order-card.js';
const $=id=>document.getElementById(id);
let token=sessionStorage.getItem('rp-token'),storeId=sessionStorage.getItem('rp-store');
let user,stores=[],page='Products',revision=0;
const writable=()=>user.role!=='staff';

function node(tag,text,cls){
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
function report(error){
  const target=$('app').hidden?$('login-message'):$('notice');
  target.textContent=error.message;
  target.className='error';
}
function btn(text,run,cls='secondary'){
  const button=node('button',text,cls);
  button.type='button';
  button.onclick=()=>Promise.resolve().then(run).catch(report);
  return button;
}
async function api(path,method='GET',body,scoped=true){
  const res=await fetch('/api/v1'+path,{
    method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),
      ...(scoped&&storeId?{'x-store-id':storeId}:{})},
    body:body===undefined?undefined:JSON.stringify(body)
  });
  const result=await res.json();
  if(!res.ok)throw Error(result.error?.message||res.statusText);
  return result.data;
}
function field(name,value='',options,required=true){
  return {name,value,options,required};
}
function edit(title,fields,save){
  $('dialogTitle').textContent=title;
  $('edit-error').textContent='';
  $('fields').replaceChildren();
  for(const {name,value,options,required,label,type} of fields){
    const caption=label||name.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
    const wrap=node('label',caption);
    const input=node(options?'select':type==='textarea'?'textarea':'input');
    input.name=name;
    if(options){
      for(const row of options)input.append(new Option(row.label??row,row.value??row));
    }else if(input.tagName==='INPUT'){
      input.type=type||(['password','email'].includes(name)?name:'text');
      if(type==='number'){input.min=0;input.step=name==='price'?'0.01':'1'}
    }
    input.value=value??'';
    input.required=required;
    wrap.append(input);$('fields').append(wrap);
  }
  const submit=$('editForm').querySelector('[type=submit]');
  $('editForm').onsubmit=async e=>{
    e.preventDefault();
    submit.disabled=true;
    try{
      await save(Object.fromEntries(new FormData(e.target)));
      $('dialog').close();
      if(user)await render();
    }catch(error){$('edit-error').textContent=error.message}
    finally{submit.disabled=false}
  };
  $('dialog').showModal();
}
function table(root,rows,columns,actions){
  if(!rows.length){root.append(node('p','No records yet.','muted'));return}
  const grid=node('table'),header=grid.createTHead().insertRow(),body=grid.createTBody();
  for(const [label] of columns)header.append(node('th',label));
  if(actions)header.append(node('th','Actions'));
  for(const row of rows){
    const tr=body.insertRow();
    for(const [,val] of columns)tr.append(node('td',typeof val==='function'?val(row):row[val]??'—'));
    if(actions)tr.insertCell().append(...actions(row));
  }
  root.append(grid);
}
function remove(label,path){
  return btn(label,async()=>{
    if(confirm(label+' this item?')){await api(path,'DELETE');await render()}
  },'danger');
}
async function boot(){
  user=await api('/auth/me','GET',undefined,false);
  stores=await api('/stores','GET',undefined,false);
  const active=stores.filter(s=>s.status==='active');
  if(!active.some(s=>s.id===storeId))storeId=active[0]?.id||'';
  sessionStorage.setItem('rp-store',storeId);
  $('store').replaceChildren(...active.map(s=>new Option(s.name,s.id)));
  $('store').value=storeId;
  $('store').parentElement.hidden=!active.length;
  $('login').hidden=true;$('app').hidden=false;
  await render();
}
$('loginForm').onsubmit=async e=>{
  e.preventDefault();
  try{
    const result=await api('/auth/login','POST',Object.fromEntries(new FormData(e.target)),false);
    token=result.token;sessionStorage.setItem('rp-token',token);
    await boot();
  }catch(error){report(error)}
};
$('register').onclick=()=>edit('Create seller account',[field('name'),field('merchant'),field('email'),field('password')],async data=>{
  await api('/auth/register','POST',data,false);
  $('loginForm').elements.email.value=data.email;
  $('login-message').textContent='Account created. Sign in to set up your store.';
});
$('logout').onclick=async()=>{
  try{await api('/auth/logout','POST',{},false)}
  finally{sessionStorage.removeItem('rp-token');sessionStorage.removeItem('rp-store');location.reload()}
};
$('store').onchange=e=>{
  storeId=e.target.value;sessionStorage.setItem('rp-store',storeId);render();
};
$('refresh').onclick=()=>boot().catch(report);
$('cancel').onclick=()=>$('dialog').close();

const categories=async()=>[{value:'',label:'All products'},...(await api('/categories?limit=200')).map(c=>({value:c.id,label:c.name}))];
async function products(root){
  const options=await categories();
  options[0].label='None';
  const form=p=>edit(p?'Edit product':'New product',[
    {...field('external_id',p?.external_id),label:'SKU'},field('name',p?.name),
    {...field('price',p?.price??0),type:'number'},field('currency',p?.currency??'GBP'),
    {...field('stock',p?.stock??0),type:'number'},
    {...field('category_id',p?.category_id,options,false),label:'Category'},
    field('status',p?.status??'active',['active','inactive']),
    {...field('hidden',String(p?.hidden??0),[{value:'0',label:'Visible'},{value:'1',label:'Hidden'}]),label:'Visibility'},
    {...field('description',p?.description,null,false),type:'textarea'},
    field('brand',p?.brand,null,false),field('image_url',p?.image_url,null,false),field('product_url',p?.product_url,null,false)
  ],data=>api('/products'+(p?'/'+p.id:''),p?'PATCH':'POST',{...data,price:Number(data.price),stock:Number(data.stock),hidden:data.hidden==='1'}));
  const search=node('input'),toolbar=node('form',null,'toolbar'),rows=node('div');
  search.type='search';search.placeholder='Search products';search.setAttribute('aria-label',search.placeholder);
  let offset=0,seq=0;
  const load=async()=>{
    const id=++seq;
    const items=await api('/products?'+new URLSearchParams({limit:51,offset,search:search.value.trim()}));
    if(id!==seq)return;
    rows.replaceChildren();
    table(rows,items.slice(0,50),[['Product','name'],['SKU','external_id'],['Price',p=>p.currency+' '+Number(p.price).toFixed(2)],
      ['Stock','stock'],['Status',p=>p.status==='inactive'?'Inactive':p.hidden?'Hidden':p.stock?'Active':'Sold out']],
      writable()?p=>[btn('Edit',()=>form(p)),...(p.status==='active'?[remove('Archive','/products/'+p.id)]:[])]:null);
    back.disabled=!offset;next.disabled=items.length<=50;
  };
  const back=btn('Previous',()=>{offset-=50;return load()}),next=btn('Next',()=>{offset+=50;return load()});
  const submit=node('button','Search','secondary');
  toolbar.onsubmit=e=>{e.preventDefault();offset=0;load().catch(report)};
  toolbar.append(search,submit);
  if(writable())toolbar.append(btn('New product',()=>form(null),''),btn('Import CSV',()=>edit('Import products',[
    {...field('csv','external_id,name,price,stock\n'),type:'textarea',label:'CSV rows'}
  ],async data=>{
    const job=await api('/products/import','POST',data);
    for(let i=0;i<20;i++){
      await new Promise(resolve=>setTimeout(resolve,500));
      const result=await api('/imports/'+job.id);
      if(result.status==='complete')return;
      if(result.status==='failed')throw Error('Import failed. Check the CSV values.');
    }
    throw Error('Import is still queued. Close this window and refresh later.');
  })));
  const controls=node('div',null,'actions');controls.append(back,next);
  root.append(toolbar,rows,controls);await load();
}
async function recommendations(root){
  const [rules,options,stats]=await Promise.all([api('/widgets'),categories(),api('/analytics')]);
  const form=rule=>{
    const c=rule?JSON.parse(rule.configuration):{};
    edit('Recommendation settings',[
      field('name',rule?.name||'Shop picks'),
      {...field('category_id',c.category_id,options,false),label:'Recommend from'},
      {...field('limit',c.limit??6),label:'Number of products',type:'number'},
      field('status',rule?.status||'active',['active','inactive'])
    ],data=>api('/widgets'+(rule?'/'+rule.id:''),rule?'PATCH':'POST',{
      name:data.name,status:data.status,configuration:{strategy:'hybrid',...c,category_id:data.category_id||null,limit:Number(data.limit)}
    }));
  };
  const active=rules.find(r=>r.status==='active');
  if(writable()&&!rules.length)root.append(btn('Set up recommendations',()=>form(null),''));
  root.append(node('p',active?'Shop recommendations use “'+active.name+'”.':'Recommendations are off.'));
  table(root,rules,[['Name','name'],['Selection',r=>options.find(o=>o.value===(JSON.parse(r.configuration).category_id||''))?.label||'Missing category'],['Status','status']],
    writable()?r=>[btn('Edit',()=>form(r))]:null);
  if(active){
    const preview=await api('/recommendations','POST',{widget_id:active.id});
    root.append(node('h2','Preview'));
    if(!preview.products.length)root.append(node('p','No available products match this selection. Edit the rule to choose another category or all products.','muted'));
    else table(root,preview.products,[['Product','name'],['Price',p=>p.currency+' '+Number(p.price).toFixed(2)]]);
  }
  const d=stats.overview;
  root.append(node('h2','Recommendation activity'),node('p',d.impressions+' impressions · '+d.clicks+' clicks · '+d.orders+' attributed orders'));
}
async function orders(root){
  const list=node('div'),controls=node('div',null,'actions');
  const shop=storeId;
  let offset=0;
  const previous=btn('Previous',()=>{offset-=20;return load()});
  const next=btn('Next',()=>{offset+=20;return load()});
  controls.append(previous,next);
  root.append(node('p','Simulated pickup orders. Cancelling an order returns its items to stock.','muted'),list,controls);
  async function load(){
    if(shop!==storeId||!root.isConnected)return;
    previous.disabled=next.disabled=true;
    const result=await api('/orders?offset='+offset);
    list.replaceChildren();
    if(!result.orders.length)list.append(node('p','No demo orders yet.'));
    for(const order of result.orders){
      const card=orderCard(order);
      list.append(card);
      if(!writable()||!['placed','ready'].includes(order.status))continue;
      const actions=node('div',null,'actions');
      const change=async status=>{
        if(shop!==storeId||!root.isConnected)return;
        if(status==='cancelled'&&!confirm('Cancel '+orderNumber(order.id)+' and return all items to stock?'))return;
        actions.inert=true;
        try{
          await api('/orders/'+order.id,'PATCH',{status});
          await load();
        }finally{actions.inert=false}
      };
      actions.append(btn('Cancel order',()=>change('cancelled'),'danger'),
        order.status==='placed'?btn('Mark ready',()=>change('ready'),''):btn('Mark collected',()=>change('completed'),''));
      card.append(actions);
    }
    controls.hidden=!offset&&!result.more;
    previous.disabled=!offset;next.disabled=!result.more;
  }
  await load();
}
async function render(){
  const current=++revision;
  const pages=['Products','Categories','Recommendations','Stores','Customers'];
  if(user.demo_checkout)pages.splice(1,0,'Orders');
  if(user.role==='admin')pages.push('Merchants');
  $('nav').replaceChildren(...pages.map(name=>btn(name,()=>{page=name;return render()},page===name?'active':'')));
  $('heading').textContent=page;$('notice').textContent='';
  const root=node('div',null,'panel');
  $('content').replaceChildren(root);
  try{
    if(page==='Merchants'){
      table(root,await api('/admin/merchants','GET',undefined,false),[['Merchant','name'],['Status','status']],r=>[btn('Toggle status',async()=>{
        await api('/admin/merchants/'+r.id,'PATCH',{status:r.status==='active'?'inactive':'active'},false);await boot();
      })]);return;
    }
    if(page==='Stores'){
      const form=s=>edit(s?'Edit store':'New store',[field('name',s?.name),field('domain',s?.domain||location.origin)],async data=>{
        const result=await api('/stores'+(s?'/'+s.id:''),s?'PATCH':'POST',data,false);
        if(!s)storeId=result.id;
        await boot();
      });
      if(user.role==='owner')root.append(btn('New store',()=>form(null),''));
      const selected=stores.find(s=>s.id===storeId&&s.status==='active');
      if(selected){
        const {published}=await api('/publication');
        root.append(node('p',selected.name+(published?' is listed in the marketplace.':' is private. Only published stores appear in the marketplace.')));
        if(writable())root.append(btn(published?'Unpublish store':'Publish store',async()=>{
          await api('/publication','PATCH',{published:!published});
          await render();
        }));
      }
      table(root,stores,[['Name','name'],['Domain','domain'],['Status','status']],writable()?s=>s.status==='active'?[btn('Edit',()=>form(s))]:[]:null);
      return;
    }
    if(!storeId){root.append(node('h2','Create a store first'),btn('Go to stores',()=>{page='Stores';return render()}));return}
    if(page==='Products')await products(root);
    if(page==='Orders')await orders(root);
    if(page==='Categories'){
      const form=c=>edit('Category',[field('name',c?.name)],data=>api('/categories'+(c?'/'+c.id:''),c?'PATCH':'POST',data));
      if(writable())root.append(btn('New category',()=>form(null),''));
      table(root,await api('/categories?limit=200'),[['Name','name']],writable()?c=>[btn('Edit',()=>form(c)),remove('Delete','/categories/'+c.id)]:null);
    }
    if(page==='Recommendations')await recommendations(root);
    if(page==='Customers'){
      root.append(node('h2','Customer privacy'));
      table(root,await api('/customers'),[['Visitor ID','id'],['Tracking',r=>r.consent?'Allowed':'Off'],['Last updated','updated_at']],
        writable()?r=>[remove('Delete data','/customers/'+r.id)]:null);
    }
  }catch(error){if(current===revision)report(error)}
}
if(token)boot().catch(()=>{sessionStorage.removeItem('rp-token');token=null});
