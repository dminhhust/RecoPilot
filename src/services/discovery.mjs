import {requireThat} from '../domain/core.mjs';
import {prepareCatalogSnapshot,eventWeights} from '../recommendation/strategies.mjs';
import {available,published,widget} from './listings.mjs';
import {shopping} from './shopping.mjs';
import {customer} from './events.mjs';
import {recommend} from './recommendations.mjs';

// Compare public catalog text across stores. A seller never receives another store's history.
export function affinities(snapshot,signals){
  const matches=new Map();
  for(const [source,weight] of signals){
    const tokens=snapshot.tokenSets.get(source);
    if(!tokens?.size)continue;
    for(const word of tokens){
      for(const target of snapshot.itemsByToken.get(word)){
        if(target===source)continue;
        const cosinePart=1/Math.sqrt(tokens.size*snapshot.tokenSets.get(target).size);
        matches.set(target,(matches.get(target)||0)+weight*cosinePart);
      }
    }
  }
  let max=1;
  for(const value of matches.values())max=Math.max(max,value);
  return new Map([...matches].map(([key,value])=>[key,value/max]));
}

async function together(db,store,product){
  // Historical session IDs are hashes of source invoices. Live sessions can span
  // several orders, so only use their explicit order references.
  const rows=await db.all(`SELECT e.product_id,e.session_id,e.source,e.metadata,e.customer_id
    FROM interaction_events e JOIN customer_profiles c ON c.store_id=e.store_id AND c.id=e.customer_id
    WHERE e.store_id=? AND e.event_type='purchase' AND (e.source='uci-historical' OR c.consent=1)
    AND e.customer_id IN (SELECT customer_id FROM interaction_events
      WHERE store_id=? AND product_id=? AND event_type='purchase')`,[store,store,product]);
  const baskets=new Map(),counts=new Map();
  for(const row of rows){
    const invoice=row.source==='uci-historical'?row.session_id:JSON.parse(row.metadata).order_reference;
    if(!invoice)continue;
    const key=JSON.stringify([row.source,row.customer_id,invoice]);
    if(!baskets.has(key))baskets.set(key,new Set());
    baskets.get(key).add(row.product_id);
  }
  for(const ids of baskets.values())if(ids.has(product)){
    for(const key of ids)if(key!==product)counts.set(key,(counts.get(key)||0)+1);
  }
  return new Map([...counts].filter(([,n])=>n>=2));
}

export async function discover(db,cache,buyer,b){
  const mode=b.mode||'personal';
  requireThat(['personal','popular','recent','similar','together'].includes(mode),'Unknown collection.');
  const context=['similar','together'].includes(mode);
  const state=buyer?await shopping(db,buyer.id):null;
  const stores=await db.all(`SELECT s.*,${widget} AS widget_id ${published} ORDER BY s.name,s.id`);
  const products=await db.all(`SELECT p.id,p.name,p.description,p.brand,p.store_id ${available}`);
  const catalog=prepareCatalogSnapshot(products);
  const source=context?catalog.byId.get(b.product_id):null;
  if(context)requireThat(source,'This item is unavailable.',404);
  const profiles=new Map(),signals=new Map(),views=[],exclude=new Set();
  const interest=(key,weight)=>{
    if(catalog.byId.has(key))signals.set(key,Math.max(weight,signals.get(key)||0));
  };
  for(const store of stores){
    const sid=store.id,visitor=state?state.visitors[sid]:b.visitors?.[sid];
    if(!visitor)continue;
    const profile=await customer(db,sid,visitor);
    if(!profile?.consent)continue;
    profiles.set(sid,profile);
    if(context||mode==='popular')continue;
    const events=await db.all(`SELECT product_id,event_type,occurred_at FROM interaction_events
      WHERE store_id=? AND customer_id=? AND product_id IS NOT NULL
      AND event_type IN ('product_view','product_click','add_to_cart','purchase')
      ORDER BY occurred_at DESC,id LIMIT 80`,[sid,profile.id]);
    for(const e of events){
      if(!catalog.byId.has(e.product_id))continue;
      if(e.event_type==='product_view')views.push(e);
      if(e.event_type==='purchase')exclude.add(e.product_id);
      interest(e.product_id,eventWeights[e.event_type]);
    }
  }
  if(mode==='recent'){
    const ids=new Set(views.sort((a,b)=>b.occurred_at.localeCompare(a.occurred_at)).map(e=>e.product_id));
    return {products:[...ids].slice(0,20).map(id=>({id})),records:[]};
  }
  if(mode==='personal'&&state){
    for(const key of state.saved)if(profiles.has(catalog.byId.get(key)?.store_id)){
      interest(key,4);exclude.add(key);
    }
    for(const [key] of state.cart)if(profiles.has(catalog.byId.get(key)?.store_id)){
      interest(key,3);exclude.add(key);
    }
  }
  const personal=mode==='personal'&&signals.size>0;
  const similarity=affinities(catalog,mode==='similar'?[[source.id,1]]:signals);
  const pairs=context?await together(db,source.store_id,source.id):new Map();
  const groups=[],records=[];
  let hasPairs=false;
  for(const store of stores){
    const sid=store.id;
    if(!store.widget_id||(mode==='together'&&sid!==source.store_id))continue;
    const history=[...signals.keys()].filter(key=>catalog.byId.get(key)?.store_id===sid).slice(0,50);
    const result=await recommend(db,cache,store,{
      widget_id:store.widget_id,product_id:source?.store_id===sid?source.id:undefined
    },profiles.get(sid),{
      history,
      strategy:context?'content':personal?null:'popularity',
      rank(rows,k){
        if(context&&rows.some(p=>pairs.has(p.id)))hasPairs=true;
        return rows.filter(p=>catalog.byId.has(p.id)&&!exclude.has(p.id)&&
          (mode!=='together'||pairs.has(p.id))&&
          (mode!=='similar'||p.store_id===source.store_id||similarity.has(p.id)))
          .map(p=>{
            const match=similarity.get(p.id)||0;
            let score=p.score;
            if(mode==='together')score=pairs.get(p.id);
            else if(mode==='similar')score=match+(p.store_id===source.store_id?p.score*.3:0);
            else if(personal){
              score=.45*p.score+.55*match;
              // Seen products are still accessible through Recently viewed.
              if(signals.has(p.id))score*=.25;
            }
            return {id:p.id,score};
          }).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,k);
      }
    });
    records.push({store_id:sid,recommendation_id:result.recommendation_id});
    groups.push(result.products);
  }
  // Popularity scores are normalized separately by store. Alternate stores on cold start.
  const ranked=groups.flatMap(group=>group.map((p,index)=>({...p,index})));
  ranked.sort((a,b)=>personal||context?b.score-a.score:a.index-b.index);
  return {products:ranked.map(({id})=>({id})),records,personalized:personal,
    has_pairs:hasPairs};
}
