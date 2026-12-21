"""Read-only EDA and preflight for RecoPilot. Place in python_engine/ or pass --project.
No model promotion, no random resplitting, no future catalog. Thresholds are policy examples.
"""
import argparse, json, pathlib, sys, math, hashlib
import numpy as np
import pandas as pd
from scipy.stats import hypergeom

def summary(x):
    pairs=x.drop_duplicates(['user','item']); buyers=pairs.groupby('item').user.nunique(); orders=x.groupby('user').invoice.nunique()
    return dict(rows=len(x),users=x.user.nunique(),items=x.item.nunique(),orders=x.invoice.nunique(),start=str(x.time.min()),end=str(x.time.max()),unique_pairs=len(pairs),density=len(pairs)/(x.user.nunique()*x.item.nunique()),single_buyer_items=int((buyers==1).sum()),single_order_users=int((orders==1).sum()),distinct_buyers_histogram={int(k):int(v) for k,v in buyers.value_counts().items()},orders_per_user_histogram={int(k):int(v) for k,v in orders.value_counts().items()},basket=x.groupby('invoice').item.nunique().describe().to_dict(),price=x.price.describe().to_dict(),quantity=x.quantity.describe().to_dict())

def audit(past,future,model=None,k=10):
    catalog=set(past.item); users=set(past.user); pairs=set(zip(past.user,past.item)); rows=[]
    hist=past.groupby('user').item.agg(set).to_dict(); top_prob=[]
    for t,block in future.groupby('time',sort=True):
        for inv,g in block.groupby('invoice',sort=True):
            u=g.user.iloc[0]; target=set(g.item); available=target&catalog; h=hist.get(u,set()); ideal=sum(1/math.log2(i+2) for i in range(min(k,len(target)))); oracle=sum(1/math.log2(i+2) for i in range(min(k,len(available))))/ideal
            r=dict(invoice=str(inv),time=str(t),training_warm=u in users,history_items=len(h),target_items=len(target),eligible_items=len(available),repeat_pairs=sum((u,i) in pairs for i in target),oracle_ndcg=oracle,available_recall=len(available)/len(target),random_no_hit_probability=float(hypergeom.pmf(0,len(catalog),len(available),min(k,len(catalog)))))
            top_prob.append(r['random_no_hit_probability'])
            if model is not None:
                from train import signals
                s=np.array([0,.5,.5])@signals(model,h); ranked=[model['ids'][i] for i in np.argsort(-s,kind='stable')]; ranks={i:j+1 for j,i in enumerate(ranked)}; hits=[int(i in target) for i in ranked[:k]]
                r.update(ndcg=sum(v/math.log2(j+2) for j,v in enumerate(hits))/ideal,hits=sum(hits),eligible_ranks=[dict(sku=i,name=str(g[g.item==i].name.iloc[0]),rank=ranks[i],score=float(s[model['ix'][i]]),prior_rows=int((past.item==i).sum())) for i in sorted(available)])
            rows.append(r)
        for u,g in block.groupby('user'):hist.setdefault(u,set()).update(g.item)
    target=sum(r['target_items'] for r in rows); elig=sum(r['eligible_items'] for r in rows); warm=[r for r in rows if r['training_warm']]; cold=[r for r in rows if not r['training_warm']]
    return dict(catalog=len(catalog),orders=len(rows),warm_orders=len(warm),cold_orders=len(cold),candidate_recall_micro=elig/target,candidate_recall_macro=float(np.mean([r['available_recall'] for r in rows])),oracle_ndcg=float(np.mean([r['oracle_ndcg'] for r in rows])),zero_candidate_orders=sum(r['eligible_items']==0 for r in rows),eligible_items=elig,target_items=target,random_all_zero_probability=float(np.prod(top_prob)),warm_ndcg=float(np.mean([r['ndcg'] for r in warm])) if model is not None and warm else None,cold_ndcg=float(np.mean([r['ndcg'] for r in cold])) if model is not None and cold else None,per_order=rows)

def gates(stats,audits,min_days,min_orders,min_warm,min_coverage,min_buyers):
    duration=(pd.Timestamp(stats['all']['end'])-pd.Timestamp(stats['all']['start'])).total_seconds()/86400
    failures=[]
    if duration<min_days: failures.append(f'Observation duration {duration:.3f} days < {min_days}')
    train=stats['train']; shared=1-train['single_buyer_items']/train['items']
    if shared<min_buyers: failures.append(f'Train SKUs with >=2 buyers {shared:.3f} < {min_buyers}')
    for label,a in audits.items():
        for key,limit in [('orders',min_orders),('warm_orders',min_warm),('candidate_recall_micro',min_coverage)]:
            if a[key]<limit: failures.append(f'{label}: {key} {a[key]:.3f} < {limit}')
    return failures

def main():
    p=argparse.ArgumentParser();p.add_argument('--project',type=pathlib.Path,default=pathlib.Path(__file__).resolve().parents[1]);p.add_argument('--input',type=pathlib.Path);p.add_argument('--output',type=pathlib.Path,default=pathlib.Path('eda_audit.json'));p.add_argument('--trace-ranks',action='store_true',help='Fit original dense hybrid only on a small sample');p.add_argument('--strict',action='store_true');p.add_argument('--min-days',type=float,default=30);p.add_argument('--min-orders',type=int,default=500);p.add_argument('--min-warm',type=int,default=100);p.add_argument('--min-coverage',type=float,default=.90);p.add_argument('--min-shared-items',type=float,default=.20);a=p.parse_args()
    sys.path.insert(0,str(a.project/'python_engine'));from train import read_data,clean,split,fit
    path=a.input or a.project/'data/raw/uci_web_extract.txt';raw=read_data(path);d=clean(raw);tr,va,te=split(d);dev=pd.concat([tr,va]);stats={n:summary(x) for n,x in [('all',d),('train',tr),('validation',va),('development',dev),('test',te)]}
    assert tr.time.max()<va.time.min() and va.time.max()<te.time.min()
    assert not (set(tr.invoice)&set(va.invoice) or set(tr.invoice)&set(te.invoice) or set(va.invoice)&set(te.invoice))
    if a.trace_ranks and dev.item.nunique()>2000: raise ValueError('Dense trace restricted to <=2000 SKUs; EDA works without --trace-ranks')
    audits={n:audit(x,y,fit(x,1,20,0) if a.trace_ranks else None) for n,x,y in [('validation',tr,va),('test',dev,te)]}
    failures=gates(stats,audits,a.min_days,a.min_orders,a.min_warm,a.min_coverage,a.min_shared_items)
    result=dict(source=str(path.name),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),raw_rows=len(raw),missing=raw.isna().sum().to_dict(),raw_duplicates=int(raw.duplicated().sum()),cleaned_rows=len(d),removed_rows=len(raw)-len(d),countries=raw.Country.value_counts().to_dict(),stats=stats,split_audit=audits,thresholds=dict(min_days=a.min_days,min_orders=a.min_orders,min_warm=a.min_warm,min_coverage=a.min_coverage,min_shared_items=a.min_shared_items),quality_gate='FAIL' if failures else 'PASS',failures=failures)
    a.output.write_text(json.dumps(result,indent=2,allow_nan=False));print('Quality gate:',result['quality_gate']);print('\n'.join(failures));print('Output:',a.output)
    if failures and a.strict: sys.exit(2)
if __name__=='__main__':main()
