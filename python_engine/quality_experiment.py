"""Offline quality experiments. Original split preserved; test comparisons exploratory.
Basket-context task simulates one observed item, not observed click chronology.
"""
import argparse, json, hashlib, time
from pathlib import Path
import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize
from train import read_data, clean, split, fit, signals, evaluate
ROOT=Path(__file__).resolve().parents[1]

def unit(x):
    return x/max(float(np.max(x)),1e-12)

def build(d):
    # Same original selected parameters; all new signals fit only on past data.
    m=fit(d,1,20,0); ids=m['ids']; n=len(ids); ix=m['ix']; ii=d.item.map(ix).to_numpy()
    def incidence(key):
        _,r=np.unique(key,return_inverse=True); a=csr_matrix((np.ones(len(d)),(r,ii)),shape=(r.max()+1,n)); a.data[:]=1; return a
    u=incidence(d.user); b=incidence(d.invoice)
    counts=np.asarray(b.sum(axis=0)).ravel(); uc=np.asarray(u.sum(axis=0)).ravel()
    co=(b.T@b).toarray(); denom=np.sqrt(counts[:,None]*counts[None,:]); assoc=co/np.maximum(denom,1)*co/(co+2); np.fill_diagonal(assoc,0)
    # Character n-grams complement exact words; they learn only from the fitted catalog.
    names=d.drop_duplicates('item',keep='last').set_index('item').loc[ids,'name']; cv=TfidfVectorizer(analyzer='char_wb',ngram_range=(3,5)); text=cv.fit_transform(names); wv=TfidfVectorizer(ngram_range=(1,2),token_pattern=r'(?u)\b\w+\b'); words=wv.fit_transform(names); char=(text@text.T).toarray(); np.fill_diagonal(char,0)
    age=(d.time.max()-d.time).dt.total_seconds().to_numpy()/3600
    recent=unit(np.bincount(ii,weights=np.exp(-np.log(2)*age/1),minlength=n))
    m.update(unique=unit(uc),recent=recent,assoc=assoc,char=char,users=u,normalized_users=normalize(u),count=counts,char_vectorizer=cv,char_text=text,word_vectorizer=wv,word_text=words)
    return m

METHODS=['original_hybrid','popularity','unique_customer_pop','recent_pop','coldstart_blend','char_content','basket_cosine_shrunk','user_knn','adaptive_hybrid','context_hybrid','metadata_context']

def score(m,history,method,anchor=None,anchor_name=None):
    p,c,f=signals(m,history); cold=.5*m['unique']+.5*m['recent']; ix=m['ix']; h=[ix[x] for x in sorted(history) if x in ix]; known_anchor=anchor in ix
    if method=='original_hybrid': return .5*c+.5*f
    if method=='popularity': return p
    if method=='unique_customer_pop': return m['unique']
    if method=='recent_pop': return m['recent']
    if method=='coldstart_blend': return cold
    if method=='metadata_context' and anchor_name is not None:
        # A product page can expose the current item's description even when the SKU is new.
        chq=unit((m['char_text']@m['char_vectorizer'].transform([anchor_name]).T).toarray().ravel()); wq=unit((m['word_text']@m['word_vectorizer'].transform([anchor_name]).T).toarray().ravel()); content=.5*chq+.5*wq
        if known_anchor:
            j=ix[anchor]; return .15*cold+.55*content+.30*unit(m['assoc'][j])
        return .15*cold+.85*content if content.max()>0 else cold
    if not h: return cold
    ch=unit(m['char'][h].mean(axis=0)); a=unit(m['assoc'][h].mean(axis=0))
    if method=='char_content': return .5*c+.5*ch if max(c.max(),ch.max())>0 else cold
    if method=='basket_cosine_shrunk': return a if a.max()>0 else cold
    if method=='user_knn':
        profile=np.zeros(len(p)); profile[h]=1/np.sqrt(len(h)); sim=np.asarray(m['normalized_users']@profile).ravel(); knn=unit(np.asarray(m['users'].T@sim).ravel()); return knn if knn.max()>0 else cold
    if method=='adaptive_hybrid':
        # fixed weights; use more content for sparse histories; retain global fallback.
        w=np.array([.2,.5,.3] if len(h)<=3 else [.2,.3,.5]); return w@np.stack([cold,.5*c+.5*ch,.5*f+.5*a])
    if method in ('context_hybrid','metadata_context'):
        if known_anchor:
            j=ix[anchor]; ac=unit(m['char'][j]); ab=unit(m['assoc'][j]); af=unit(m['cf'][j]); return .15*cold+.30*ac+.30*ab+.25*af
        return .2*cold+.4*(.5*c+.5*ch)+.4*(.5*f+.5*a)
    raise ValueError(method)

def metrics(ranked,truth,eligible,k):
    hits=np.array([i in truth for i in ranked[:k]],dtype=int); n=int(hits.sum()); denom=sum(1/np.log2(np.arange(min(k,len(truth)))+2)); avail=len(truth&eligible); pos=np.flatnonzero(hits)
    return {f'precision@{k}':n/k,f'recall@{k}':n/len(truth),f'ndcg@{k}':float((hits/np.log2(np.arange(len(hits))+2)).sum()/denom),f'hit@{k}':int(n>0),f'mrr@{k}':1/(pos[0]+1) if len(pos) else 0.,f'oracle_ndcg@{k}':float(sum(1/np.log2(np.arange(min(k,avail))+2))/denom)}

def run(m,d,task,methods=METHODS):
    hist={k:set(v) for k,v in m['hist'].items()}; ids=m['ids']; catalog=set(ids); output={name:[] for name in methods}; cover={name:set() for name in methods}; anchor_count=0
    for timestamp,block in d.groupby('time',sort=True):
      for invoice,g in block.groupby('invoice',sort=True):
        u=g.user.iloc[0]; truth=set(g.item); h=hist.get(u,set()); anchors=[None] if task=='next_basket' else sorted(truth) if len(truth)>1 else []
        if not anchors: continue
        anchor_count+=len(anchors)
        for method in methods:
          records=[]
          for anchor in anchors:
            target=truth-{anchor}; eligible=catalog-{anchor}; history=h|({anchor} if anchor is not None else set()); anchor_name=g.loc[g.item==anchor,'name'].iloc[0] if anchor is not None else None; s=score(m,history,method,anchor,anchor_name).copy()
            if anchor in m['ix']: s[m['ix'][anchor]]=-np.inf
            ranked=[ids[i] for i in np.argsort(-s,kind='stable') if ids[i] in eligible][:20]; cover[method].update(ranked[:10]); r={};
            for k in (5,10,20): r.update(metrics(ranked,target,eligible,k))
            r.update(available=len(target&eligible),total=len(target)); records.append(r)
          row=pd.DataFrame(records).mean().to_dict(); row.update(invoice=str(invoice),warm=bool(h),anchors=len(anchors)); output[method].append(row)
      # No cross-order same-timestamp leakage.
      for u,g in block.groupby('user'):hist.setdefault(u,set()).update(g.item)
    result={}
    for name,rows in output.items():
      f=pd.DataFrame(rows); result[name]={**{c:float(f[c].mean()) for c in f if '@' in c},'queries':len(f),'anchor_queries':anchor_count,'candidate_recall':float(f.available.sum()/f.total.sum()),'catalog_coverage':len(cover[name])/len(ids),'warm_orders':int(f.warm.sum()),'per_order':rows}
    return result

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--input',type=Path,default=ROOT/'data/raw/uci_web_extract.txt'); ap.add_argument('--output',type=Path,default=ROOT/'reports/quality_experiments.json'); args=ap.parse_args(); d=clean(read_data(args.input)); tr,va,te=split(d); dev=pd.concat([tr,va]); start=time.perf_counter(); mv=build(tr); mt=build(dev)
    # Exact original code and parameters, reproduced separately.
    original={'validation':evaluate(mv,va,(0,.5,.5)),'test':evaluate(mt,te,(0,.5,.5))}
    result={'input':str(args.input.name),'sha256':hashlib.sha256(args.input.read_bytes()).hexdigest(),'counts':{n:{'rows':len(x),'orders':x.invoice.nunique(),'users':x.user.nunique(),'items':x.item.nunique()} for n,x in [('train',tr),('validation',va),('test',te)]},'original_exact':original,'tasks':{}}
    for task in ('next_basket','basket_context'):
      val=run(mv,va,task); chosen=max(METHODS,key=lambda n:val[n]['ndcg@10']); test=run(mt,te,task)
      result['tasks'][task]={'validation':val,'selected_on_validation':chosen,'test':test}
    # Expanding-window development-only check, not another independent test.
    times=sorted(dev.time.unique()); folds=[]
    for a,b in [(0.35,.55),(.55,.75),(.75,1.)]:
      i=int(len(times)*a); j=int(len(times)*b); train=dev[dev.time<times[i]]; future=dev[(dev.time>=times[i])&(dev.time<=times[j-1])]; model=build(train)
      folds.append({'train_orders':train.invoice.nunique(),'eval_orders':future.invoice.nunique(),'next_basket':run(model,future,'next_basket'),'basket_context':run(model,future,'basket_context')})
    result['development_folds']=folds; result['elapsed_seconds']=time.perf_counter()-start; args.output.write_text(json.dumps(result,indent=2,allow_nan=False));
    for task,r in result['tasks'].items():
      print(task,'selected',r['selected_on_validation']); print('method val_ndcg test_ndcg test_recall test_hit')
      for n in METHODS: print(n,*[round(x,5) for x in (r['validation'][n]['ndcg@10'],r['test'][n]['ndcg@10'],r['test'][n]['recall@10'],r['test'][n]['hit@10'])])
      print('ceiling',r['test']['original_hybrid']['oracle_ndcg@10'],'candidate recall',r['test']['original_hybrid']['candidate_recall'])
    print('elapsed',result['elapsed_seconds'])
if __name__=='__main__':main()
