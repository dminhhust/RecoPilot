const $=id=>document.getElementById(id);
const sessionKey='rp-buyer';
export const guestKey='shop:rp_local_demo_public_only:';
export const shopperKey=id=>'shop:buyer:'+id+':';
export let buyer=null;
const resumeKey='rp-after-sign-in';
const expiredKey='rp-session-expired';
let intent=null;

export function promptSignIn(action){
  intent=action;
  $('drawer').close();
  $('sign-in-reason').textContent=action?.product
    ?'Sign in or create an account to add this product to your cart.'
    :action?.cart?'Sign in to review your cart and check out.'
    :'Sign in to add products to your cart, check out and see your orders.';
  $('account-error').textContent='';
  $('customer').showModal();
}

export function afterSignIn(){
  try{
    const action=JSON.parse(sessionStorage.getItem(resumeKey)||'null');
    sessionStorage.removeItem(resumeKey);
    if(!buyer&&sessionStorage.getItem(expiredKey)){
      sessionStorage.removeItem(expiredKey);
      promptSignIn(action);
      $('account-error').textContent='Your session expired. Please sign in again.';
    }
    return buyer?action:null;
  }catch{return null}
}
let token;
try{token=sessionStorage.getItem(sessionKey)}catch{}

export async function market(path,body,resume){
  const headers={'content-type':'application/json'};
  if(token)headers.authorization='Bearer '+token;
  const res=await fetch('/api/v1/market/'+path,{headers,method:body?'POST':'GET',body:JSON.stringify(body)});
  const result=await res.json();
  if(!res.ok){
    if(res.status===401&&token){
      sessionStorage.removeItem(sessionKey);
      sessionStorage.setItem(expiredKey,'1');
      if(resume)sessionStorage.setItem(resumeKey,JSON.stringify(resume));
      location.reload();
    }
    throw Error(result.error?.message||'Request failed. Try again.');
  }
  return result.data;
}

function carryOver(id){
  for(const name of ['cart','saved']){
    const src=guestKey+name,dst=shopperKey(id)+name;
    const data=new Map(JSON.parse(localStorage.getItem(dst)||'[]'));
    const remaining=new Map();
    for(const [key,value] of JSON.parse(localStorage.getItem(src)||'[]')){
      if(name==='cart'&&!data.has(key)&&data.size>=50){remaining.set(key,value);continue}
      data.set(key,name==='cart'?Math.max(data.get(key)||0,value):true);
    }
    localStorage.setItem(dst,JSON.stringify([...data]));
    if(remaining.size)localStorage.setItem(src,JSON.stringify([...remaining]));
    else localStorage.removeItem(src);
  }
}

export async function initAccount(demo){
  if(token)buyer=await market('me');
  const form=$('customer-form'),dialog=$('customer'),error=$('account-error');
  const name=form.elements.namedItem('name');
  const toggle=$('switch-mode');
  let register=false;
  $('account').disabled=false;
  $('account').onclick=()=>buyer?dialog.showModal():promptSignIn(null);
  dialog.onclose=()=>{form.reset();intent=null};
  if(buyer){
    $('account').textContent='Account';
    $('account-title').textContent='My account';
    $('identity').textContent=buyer.name+' ('+buyer.email+')';
    $('profile').hidden=false;
    form.hidden=true;
    $('history-info').textContent='Your last 50 demo orders across all stores.';
    $('account-orders').hidden=!demo;
    $('account-orders').onclick=()=>{dialog.close();$('history').click()};
    $('logout').onclick=async()=>{
      try{
        await market('logout',{});
        sessionStorage.removeItem(sessionKey);
        location.reload();
      }catch(e){error.textContent=e.message}
    };
    return;
  }
  toggle.onclick=()=>{
    register=!register;
    name.disabled=name.parentElement.hidden=!register;
    form.elements.namedItem('password').autocomplete=register?'new-password':'current-password';
    $('account-title').textContent=register?'Create a shopping account':'Shopper sign in';
    $('sign-in').textContent=register?'Create account':'Sign in';
    toggle.textContent=register?'Already registered? Sign in':'Create a shopping account';
    error.textContent='';
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    $('sign-in').disabled=toggle.disabled=true;
    try{
      const session=await market(register?'register':'login',Object.fromEntries(new FormData(form)));
      sessionStorage.setItem(sessionKey,session.token);
      if(intent)sessionStorage.setItem(resumeKey,JSON.stringify(intent));
      try{carryOver(session.buyer.id)}catch{}
      location.reload();
    }catch(e){error.textContent=e.message}
    finally{$('sign-in').disabled=toggle.disabled=false}
  };
}
