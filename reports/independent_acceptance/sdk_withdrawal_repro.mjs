import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const source = await readFile(new URL('../../sdk/tracking/recopilot.js', import.meta.url), 'utf8');
const local = new Map();
const session = new Map();
const storage = map => ({getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key)});
let failWithdrawals = 1;
let withdrawalRequests = 0;
const env = {
  window:{}, localStorage:storage(local), sessionStorage:storage(session),
  crypto:{randomUUID:()=> 'repro-visitor'}, clearTimeout, setTimeout,
  fetch:async(_url,options)=>{
    const body=JSON.parse(options.body);
    if(body.consent===false){withdrawalRequests++;if(failWithdrawals-- > 0)return {ok:false,json:async()=>({error:{message:'simulated outage'}})}}
    return {ok:true,json:async()=>({data:{consent:body.consent}})}
  }
};
runInNewContext(source,env);
const client=new env.window.RecoPilot({apiKey:'public',visitorId:'repro-visitor'});
await client.setConsent(true);
try{await client.setConsent(false)}catch{}
const afterFailure={visitor:client.visitor,storedVisitor:env.localStorage.getItem('rp:visitor:public'),consent:client.consent,withdrawalRequests};
try{await client.setConsent(false)}catch{}
const afterRetry={visitor:client.visitor,storedVisitor:env.localStorage.getItem('rp:visitor:public'),withdrawalRequests};
console.log(JSON.stringify({afterFailure,afterRetry}));
