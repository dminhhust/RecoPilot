import {readFile} from 'node:fs/promises';

export const eventWeights={product_view:1,product_click:2,add_to_cart:3,purchase:5,search:0,recommendation_impression:0};
const normalize=m=>{const max=Math.max(0,...Object.values(m));return Object.fromEntries(Object.entries(m).map(([k,v])=>[k,max?v/max:0]))};
const tokens=p=>new Set(`${p.name} ${p.description} ${p.brand}`.toLowerCase().match(/\w+/g)||[]);

export function prepareEventSnapshot(events=[]){
  const popularity=new Map(),usersByProduct=new Map(),productsByUser=new Map();
  for(const e of events){
    if(!e.product_id)continue;
    const weight=eventWeights[e.event_type]||0;
    if(!weight)continue;
    popularity.set(e.product_id,(popularity.get(e.product_id)||0)+weight);
    if(!e.customer_id)continue;
    if(!usersByProduct.has(e.product_id))usersByProduct.set(e.product_id,new Set());
    if(!productsByUser.has(e.customer_id))productsByUser.set(e.customer_id,new Set());
    usersByProduct.get(e.product_id).add(e.customer_id);
    productsByUser.get(e.customer_id).add(e.product_id);
  }
  return {popularity,usersByProduct,productsByUser};
}

export function prepareCatalogSnapshot(products=[]){
  const byId=new Map(products.map(p=>[p.id,p])),tokenSets=new Map(),itemsByToken=new Map();
  for(const p of products){const set=tokens(p);tokenSets.set(p.id,set);for(const token of set){if(!itemsByToken.has(token))itemsByToken.set(token,[]);itemsByToken.get(token).push(p.id)}}
  return {products,byId,tokenSets,itemsByToken};
}

export class PopularityStrategy{
  score(c){
    if(c.eventSnapshot?.popularity.size){const m={};for(const p of c.products)m[p.id]=c.eventSnapshot.popularity.get(p.id)||0;return normalize(m)}
    const m={};for(const e of c.events||[])if(e.product_id)m[e.product_id]=(m[e.product_id]||0)+(eventWeights[e.event_type]||0);
    return Object.keys(m).length?normalize(m):Object.fromEntries(c.products.map(p=>[p.id,c.model?.popularity?.[p.external_id]||0]));
  }
}
export class ContentBasedStrategy{
  score(c){if(!c.history.length)return new PopularityStrategy().score(c);const snapshot=c.catalogSnapshot,byId=snapshot?.byId||new Map(c.products.map(p=>[p.id,p])),tokenSets=snapshot?.tokenSets,out={};const history=c.history.map(h=>{const product=byId.get(h);return product?{product,tokenSet:tokenSets?.get(h)||tokens(product),model:c.model?.content?.[product.external_id]}:null}).filter(Boolean);if(snapshot?.itemsByToken){const totals=new Map(c.products.map(p=>[p.id,0]));for(const h of history){if(h.model){for(const p of c.products)totals.set(p.id,totals.get(p.id)+(h.model[p.external_id]||0));continue}const overlaps=new Map();for(const token of h.tokenSet)for(const id of snapshot.itemsByToken.get(token)||[])overlaps.set(id,(overlaps.get(id)||0)+1);for(const [id,count] of overlaps){const candidateTokens=tokenSets.get(id);totals.set(id,totals.get(id)+count/Math.sqrt(Math.max(1,h.tokenSet.size*candidateTokens.size)))}}for(const p of c.products)out[p.id]=history.length?totals.get(p.id)/history.length:0;return normalize(out)}for(const p of c.products){let total=0,n=0;const targetTokens=tokenSets?.get(p.id)||tokens(p);for(const h of history){n++;if(h.model){total+=h.model[p.external_id]||0;continue}let intersection=0;for(const token of h.tokenSet)if(targetTokens.has(token))intersection++;total+=intersection/Math.sqrt(Math.max(1,h.tokenSet.size*targetTokens.size))}out[p.id]=n?total/n:0}return normalize(out)}
}
export class CollaborativeStrategy{
  score(c){
    if(!c.history.length)return new PopularityStrategy().score(c);
    const snapshot=c.eventSnapshot||prepareEventSnapshot(c.events||[]),{usersByProduct,productsByUser}=snapshot,byId=new Map(c.products.map(p=>[p.id,p]),),coByHistory=new Map();
    for(const h of c.history){const counts=new Map();for(const user of usersByProduct.get(h)||[])for(const product of productsByUser.get(user)||[])counts.set(product,(counts.get(product)||0)+1);coByHistory.set(h,counts)}
    const out={};
    for(const p of c.products){let n=0,v=0;for(const h of c.history){const a=byId.get(h);if(!a)continue;n++;const model=c.model?.collaborative?.[a.external_id];if(model){v+=model[p.external_id]||0;continue}const ha=usersByProduct.get(h)?.size||0,pa=usersByProduct.get(p.id)?.size||0,both=coByHistory.get(h)?.get(p.id)||0;v+=both/Math.sqrt(Math.max(1,ha*pa))}out[p.id]=n?v/n:0}
    return out;
  }
}
export class HybridStrategy{score(c){const s=[new PopularityStrategy(),new ContentBasedStrategy(),new CollaborativeStrategy()].map(x=>x.score(c)),w=c.weights||c.model?.weights||[.2,.35,.45];const t=w.reduce((a,b)=>a+b,0)||1;return Object.fromEntries(c.products.map(p=>[p.id,s.reduce((a,x,i)=>a+(x[p.id]||0)*w[i]/t,0)]))}}
export class RecommendationStrategyFactory{static create(name){return new ({popularity:PopularityStrategy,content:ContentBasedStrategy,collaborative:CollaborativeStrategy,hybrid:HybridStrategy}[name]||PopularityStrategy)()}}
export class RankingService{rank(c,strategy,k,category,exclude){const scores=RecommendationStrategyFactory.create(strategy).score(c);return c.products.filter(p=>p.status==='active'&&p.stock>0&&!p.hidden&&(!category||p.category_id===category)&&p.id!==exclude).map(p=>({...p,score:scores[p.id]||0})).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,k)}}
let model;
export async function loadModel(version){if(version!=='uci-v1')return null;try{return model??=JSON.parse(await readFile(new URL('../../python_engine/artifacts/uci-v1.json',import.meta.url),'utf8'))}catch{return null}}
