"""Chronological basket evaluation; no future catalog, no sampled negatives."""
import argparse, hashlib, json, time, pathlib, zipfile, urllib.request
import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize
ROOT=pathlib.Path(__file__).resolve().parents[1]
SOURCE='https://archive.ics.uci.edu/static/public/352/online+retail.zip'
MIRROR='https://raw.githubusercontent.com/rkharwar-nv/dataset_analysis/main/samples/uci-online-retail-sample.csv'
def read_data(path):
    if path.suffix=='.txt':
        rows=[]
        for line in path.read_text().splitlines():
            if not line or line.startswith('#'): continue
            a,b,c,d=line.split('|',3)
            if ':' in b: invoice,clock,user,country=a,b,c,d
            else: rows.append([invoice,a,d,int(b),'2010-12-01 '+clock+':00',float(c),user,country])
        return pd.DataFrame(rows,columns=['InvoiceNo','StockCode','Description','Quantity','InvoiceDate','UnitPrice','CustomerID','Country'])
    if path.suffix=='.zip':
        with zipfile.ZipFile(path) as z:
            with z.open(next(n for n in z.namelist() if n.endswith('.xlsx'))) as f: return pd.read_excel(f)
    if path.suffix=='.xlsx': return pd.read_excel(path)
    return pd.read_csv(path,encoding='utf-8-sig')
def clean(d):
    d=d.dropna(subset=['CustomerID','Description','StockCode','InvoiceDate']).copy()
    d['time']=pd.to_datetime(d.InvoiceDate,format='mixed'); d['item']=d.StockCode.astype(str); d['invoice']=d.InvoiceNo.astype(str)
    d=d[(d.Quantity>0)&(d.UnitPrice>0)&~d.invoice.str.upper().str.startswith('C')&d.item.str.match(r'^\d{5}[A-Za-z]*$')].copy()
    d['user']=d.CustomerID.astype(str).str.replace(r'\.0$','',regex=True).map(lambda x:hashlib.sha256(('uci-retail-demo:'+x).encode()).hexdigest()[:24])
    d['name']=d.Description.str.strip(); d['price']=d.UnitPrice; d['quantity']=d.Quantity
    return d[['time','item','invoice','user','name','price','quantity']].sort_values(['time','invoice','item']).reset_index(drop=True)
def split(d):
    counts=d.groupby('time').size().cumsum(); cuts=counts.index.to_list(); n=len(d)
    if len(cuts)<3: raise ValueError('Need >=3 distinct timestamps')
    a=min(range(len(cuts)-2),key=lambda i:abs(counts.iloc[i]-.70*n)); b=min(range(a+1,len(cuts)-1),key=lambda i:abs(counts.iloc[i]-.85*n))
    return d[d.time<=cuts[a]],d[(d.time>cuts[a])&(d.time<=cuts[b])],d[d.time>cuts[b]]
def fit(d,ngram=2,neighbors=80,decay=0):
    start=time.perf_counter(); catalog=d.drop_duplicates('item',keep='last').set_index('item').sort_index(); ids=list(catalog.index); ix={s:i for i,s in enumerate(ids)}
    u,ui=np.unique(d.user,return_inverse=True); ii=d.item.map(ix).to_numpy(); age=(d.time.max()-d.time).dt.total_seconds().to_numpy()/86400
    w=np.exp(-decay*age); mat=csr_matrix((np.ones(len(d)),(ui,ii)),shape=(len(u),len(ids))); mat.data[:]=1
    pop=np.bincount(ii,weights=w,minlength=len(ids)); pop=pop/max(pop.max(),1)
    tf=TfidfVectorizer(ngram_range=(1,ngram),token_pattern=r'(?u)\b\w+\b').fit_transform(catalog.name)
    col=normalize(mat.T.tocsr()); cs=(tf@tf.T).toarray(); cf=(col@col.T).toarray(); np.fill_diagonal(cs,0); np.fill_diagonal(cf,0)
    for arr in (cs,cf):
        if neighbors<len(ids):
            mask=np.argpartition(arr,-neighbors,axis=1)[:,:-neighbors]; np.put_along_axis(arr,mask,0,axis=1)
    hist={k:set(d.loc[d.user==k,'item']) for k in u} if len(u)<100 else d.groupby('user').item.agg(set).to_dict()
    return dict(ids=ids,ix=ix,pop=pop,cs=cs,cf=cf,hist=hist,seconds=time.perf_counter()-start)
def signals(model, history):
    h=[model['ix'][i] for i in history if i in model['ix']]; p=model['pop']; z=np.zeros(len(p))
    if not h:return np.stack([p,p,p])
    c=model['cs'][h].mean(axis=0); f=model['cf'][h].mean(axis=0)
    return np.stack([p,c/max(c.max(),1e-12),f/max(f.max(),1e-12)])
def evaluate(model,d,weights,random=False):
    rows=[]; seen={k:set(v) for k,v in model['hist'].items()}; recommended=set(); timings=[]; rng=np.random.default_rng(42)
    for (_,invoice),g in d.groupby(['time','invoice'],sort=True):
        user=g.user.iloc[0]; history=seen.get(user,set()); truth=set(g.item); available=truth & set(model['ids']); t=time.perf_counter()
        scores=rng.random(len(model['ids'])) if random else np.asarray(weights)@signals(model,history)
        rank=np.argsort(-scores,kind='stable')[:20]; timings.append((time.perf_counter()-t)*1000); ranked=[model['ids'][i] for i in rank]; recommended.update(ranked[:10]); r={'warm':bool(history),'training_warm':user in model['hist'],'sparse':len(history)<=3,'available':len(available),'total':len(truth)}
        for k in (5,10,20):
            hits=np.array([i in truth for i in ranked[:k]],dtype=int); n=hits.sum(); dcg=(hits/np.log2(np.arange(len(hits))+2)).sum(); ideal=(1/np.log2(np.arange(min(k,len(truth)))+2)).sum(); pos=np.flatnonzero(hits)
            r.update({f'precision@{k}':float(n/k),f'recall@{k}':float(n/len(truth)),f'ndcg@{k}':float(dcg/ideal),f'hit@{k}':float(n>0),f'mrr@{k}':float(1/(pos[0]+1)) if len(pos) else 0.})
        rows.append(r); seen.setdefault(user,set()).update(truth)
    frame=pd.DataFrame(rows); metrics={c:float(frame[c].mean()) for c in frame if '@' in c}; metrics.update(queries=len(frame),catalog_coverage=len(recommended)/len(model['ids']),candidate_recall=float(frame.available.sum()/frame.total.sum()),latency_ms={str(q):float(np.percentile(timings,q)) for q in (50,95,99)},segments={n:{'queries':int(mask.sum()),'ndcg@10':float(frame.loc[mask,'ndcg@10'].mean()) if mask.any() else None} for n,mask in [('warm',frame.training_warm),('cold',~frame.training_warm),('sparse',frame['sparse'])]})
    return metrics

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--input',type=pathlib.Path,default=ROOT/'data/raw/uci_web_extract.txt'); ap.add_argument('--download',action='store_true'); args=ap.parse_args()
    if args.download:
        args.input=ROOT/'data/raw/online_retail.zip'; urllib.request.urlretrieve(SOURCE,args.input)
    raw=read_data(args.input); d=clean(raw); tr,va,te=split(d)
    for name,part in [('train',tr),('validation',va),('test',te)]:part.to_csv(ROOT/f'data/splits/{name}.csv',index=False)
    d.to_csv(ROOT/'data/processed/interactions.csv',index=False); d.drop_duplicates('item',keep='last')[['item','name','price']].to_csv(ROOT/'data/processed/products.csv',index=False)
    grid=[(p/4,c/4,(4-p-c)/4) for p in range(5) for c in range(5-p)]
    trials=[]; best=None
    for ng in (1,2):
      for nn in (20,80):
       for decay in (0,.05):
        m=fit(tr,ng,nn,decay)
        for w in grid:
            score=evaluate(m,va,w)['ndcg@10']; trial=dict(ngram=ng,neighbors=nn,decay=decay,weights=w,ndcg10=score); trials.append(trial)
            if best is None or score>best['ndcg10']:best=trial
    models={'random':(1,0,0),'popularity':(1,0,0),'content':(0,1,0),'collaborative':(0,0,1),'hybrid_fixed':(.2,.35,.45),'hybrid_tuned':best['weights']}
    m=fit(tr,best['ngram'],best['neighbors'],best['decay']); validation={k:evaluate(m,va,w,k=='random') for k,w in models.items()}
    selected=max(validation,key=lambda k:validation[k]['ndcg@10']); final=fit(pd.concat([tr,va]),best['ngram'],best['neighbors'],best['decay']); test={k:evaluate(final,te,w,k=='random') for k,w in models.items()}
    def sparse(a):return {i:{final['ids'][j]:round(float(x),7) for j,x in enumerate(row) if x>0} for i,row in zip(final['ids'],a)}
    artifact=dict(version='uci-v1',dataset='uci-online-retail',weights=list(best['weights']),selected=selected,popularity=dict(zip(final['ids'],final['pop'].tolist())),content=sparse(final['cs']),collaborative=sparse(final['cf']))
    out=ROOT/'python_engine/artifacts/uci-v1.json';out.write_text(json.dumps(artifact,separators=(',',':')))
    provenance=dict(source_page='https://archive.ics.uci.edu/dataset/352/online-retail',download_url=SOURCE,mirror=MIRROR if args.input.suffix=='.txt' else None,license='CC BY 4.0',citation='Chen, D. (2015). Online Retail. UCI Machine Learning Repository. https://doi.org/10.24432/C5BW33',retrieval='2026-12-05 (Asia/Bangkok), web extract' if args.input.suffix=='.txt' else 'local input; acquisition date not asserted',sha256=hashlib.sha256(args.input.read_bytes()).hexdigest(),raw_rows=len(raw),clean_rows=len(d),extract=args.input.suffix=='.txt')
    (ROOT/'data/provenance.json').write_text(json.dumps(provenance,indent=2)); report=dict(provenance=provenance,counts={n:dict(rows=len(x),customers=x.user.nunique(),items=x.item.nunique(),orders=x.invoice.nunique(),start=str(x.time.min()),end=str(x.time.max())) for n,x in [('train',tr),('validation',va),('test',te)]},best=best,selected=selected,validation=validation,test=test,trials=trials,fit_seconds=final['seconds'],artifact_bytes=out.stat().st_size)
    (ROOT/'reports/ml_metrics.json').write_text(json.dumps(report,indent=2)); print(json.dumps({'counts':report['counts'],'best':best,'selected':selected,'test_ndcg':{k:v['ndcg@10'] for k,v in test.items()}},indent=2))
    lines=['# Executed offline evaluation','',f"Source: {provenance['citation']}",f"Input: {args.input.name}; {len(raw)} raw rows, {len(d)} valid rows.",'','Time-block split; full fitted catalog ranked; repeat purchases allowed; test items not known before test count as misses. Earlier held-out baskets update history but not parameters. No future metadata in fit.','',f'Validation-selected model: {selected}; tuned weights {best["weights"]}.','', '| Model | Precision@10 | Recall@10 | NDCG@10 | Hit@10 | MRR@10 |','|---|---:|---:|---:|---:|---:|']
    for k,v in test.items():lines.append('| '+k+' | '+' | '.join(f'{v[x+"@10"]:.4f}' for x in ['precision','recall','ndcg','hit','mrr'])+' |')
    lines+=['','The supplied extract is incomplete, selected web-visible lines from one morning; not representative of full UCI. Tiny query counts and unknown catalog items make metrics illustrative only. No online CTR or conversion estimates. See ml_metrics.json for validation, segments, latency, coverage and trials.']
    (ROOT/'reports/ML_REPORT.md').write_text('\n'.join(lines)+'\n')
if __name__=='__main__':
    from pipeline_v2 import main as quality_main
    raise SystemExit(quality_main())
