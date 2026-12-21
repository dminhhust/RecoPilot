"""Bounded, leakage-aware acquisition -> EDA -> gates -> optimization -> fresh test.
A failed gate never changes the production model. Real source snapshots are not merged
across stores. The previously inspected extract is never a fresh promotion test.
"""
import argparse, hashlib, json, math, os, pathlib, shutil, subprocess, time, urllib.request, zipfile
from datetime import datetime, timezone
import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize
from train import ROOT, read_data, split

SOURCE='https://archive.ics.uci.edu/dataset/352/online-retail'
CITATION='Chen, D. (2015). Online Retail [Dataset]. UCI Machine Learning Repository. https://doi.org/10.24432/C5BW33 (CC BY 4.0).'
URLS=['https://archive.ics.uci.edu/static/public/352/online+retail.zip','https://archive.ics.uci.edu/ml/machine-learning-databases/00352/Online%20Retail.xlsx','https://raw.githubusercontent.com/dbdmg/data-science-lab/master/datasets/online_retail.csv']
PRIOR_TEST_END=pd.Timestamp('2010-12-01 11:45:00')
POLICY={'min_days':30,'min_orders':500,'min_warm_orders':100,'min_users':100,'min_shared_fraction':.20,'min_candidate_recall':.90}
# Predeclared models, no tuning against final test. Signals: popularity, content, CF, baskets, repeats.
BASE_MODELS={'popularity':(1,0,0,0,0),'content':(0,1,0,0,0),'collaborative':(0,0,1,0,0),'basket':(0,0,0,1,0),'repeat':(0,0,0,0,1),'cf_content_hybrid':(0,.5,.5,0,0),'hybrid_balanced':(.15,.25,.30,.15,.15),'hybrid_repeat':(.10,.15,.20,.10,.45),'hybrid_discovery':(.20,.40,.25,.15,0),'hybrid_behavior':(.10,.10,.40,.25,.15),'hybrid_content':(.10,.60,.15,.10,.05),'hybrid_repeat_60':(.05,.05,.15,.15,.60),'hybrid_repeat_70':(.02,.03,.10,.15,.70),'hybrid_repeat_80':(0,0,.05,.15,.80),'hybrid_repeat_90':(0,0,.05,.05,.90),'hybrid_repeat_cf':(0,0,.35,.15,.50),'hybrid_repeat_basket':(0,0,.15,.35,.50)}
MODELS={name:tuple(weights)+(0,0,0) for name,weights in BASE_MODELS.items()}
MODELS.update({'repeat_recent':(0,0,0,0,0,1,0,0),'hybrid_recent_70':(.02,.03,.10,.15,0,.70,0,0),'hybrid_repeat_recent':(.02,.03,.10,.15,.30,.30,.10,0),'user_knn':(0,0,0,0,0,0,1,0),'hybrid_user_knn':(.02,.03,.20,.15,.40,0,.20,0),'recent_context':(0,0,0,0,0,0,0,1),'hybrid_recent_context':(.02,.03,.10,.10,.35,0,.05,.35),'hybrid_context_repeat':(.02,.03,.15,.15,.40,0,.05,.20)})
MODELS.update({'adaptive_repeat_3':{'kind':'history_length_gate','max_history':3,'sparse_weights':(.02,.03,.20,.35,.40,0,0,0),'dense_weights':(0,0,0,0,1,0,0,0)},'adaptive_repeat_7':{'kind':'history_length_gate','max_history':7,'sparse_weights':(.02,.03,.20,.35,.40,0,0,0),'dense_weights':(0,0,0,0,1,0,0,0)}})

def now(): return datetime.now(timezone.utc).isoformat()
def dump(path,obj):
    path=pathlib.Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix(path.suffix+'.tmp');tmp.write_text(json.dumps(obj,indent=2,allow_nan=False));os.replace(tmp,path)
def checksum(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()

def validate_download(path):
    if path.stat().st_size>100*1024*1024:raise ValueError('Download exceeds 100 MiB limit')
    if path.suffix=='.csv':
        with open(path,'rb') as f:header=f.readline(16384).decode('utf-8-sig')
        if not all(k in header for k in ('InvoiceNo','StockCode','CustomerID','InvoiceDate')):raise ValueError('Unexpected CSV header')
        return
    with zipfile.ZipFile(path) as z:
        if path.suffix=='.zip' and not any(n.lower().endswith('.xlsx') for n in z.namelist()):raise ValueError('No workbook in archive')
        if path.suffix=='.xlsx' and '[Content_Types].xml' not in z.namelist():raise ValueError('Not an XLSX workbook')
        if sum(n.file_size for n in z.infolist())>512*1024*1024:raise ValueError('Uncompressed archive too large')

def acquire(url,folder,timeout=20):
    """Official sources only; use bounded curl retries when available."""
    if url not in URLS: raise ValueError('Source not allowlisted')
    folder.mkdir(parents=True,exist_ok=True); dest=folder/('online_retail.zip' if url.endswith('.zip') else 'online_retail.xlsx' if url.endswith('.xlsx') else 'online_retail.csv'); tmp=dest.with_suffix('.part')
    if dest.exists():
        try:validate_download(dest);return dest
        except (OSError,ValueError,UnicodeError,zipfile.BadZipFile):dest.unlink(missing_ok=True)
    try:
        curl=shutil.which('curl.exe') or shutil.which('curl')
        if curl:
            command=[curl,'--fail','--location','--silent','--show-error','--retry','2','--retry-delay','1','--retry-max-time',str(timeout),'--connect-timeout',str(timeout),'--max-time',str(timeout),'--user-agent','RecoPilot academic dataset downloader/2.0','--output',str(tmp),url]
            try:subprocess.run(command,check=True,capture_output=True,text=True,timeout=timeout+3)
            except subprocess.TimeoutExpired as e:raise TimeoutError(f'Download exceeded {timeout}s bound') from e
            except subprocess.CalledProcessError as e:raise RuntimeError((e.stderr or 'curl download failed').strip()) from e
        else:
            with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'RecoPilot academic dataset downloader/2.0'}),timeout=timeout) as resp,open(tmp,'wb') as out:
                total=0
                while True:
                    chunk=resp.read(1024*1024)
                    if not chunk:break
                    total+=len(chunk)
                    if total>100*1024*1024:raise ValueError('Download exceeds 100 MiB limit')
                    out.write(chunk)
        validate_download(tmp)
        os.replace(tmp,dest)
        return dest
    finally:tmp.unlink(missing_ok=True)

def pid_alive(pid):
    if not isinstance(pid,int) or pid<1:return False
    if os.name=='nt':
        try:r=subprocess.run(['tasklist','/FI',f'PID eq {pid}','/FO','CSV','/NH'],capture_output=True,text=True,timeout=5,check=False)
        except (OSError,subprocess.TimeoutExpired):return True
        return f'"{pid}"' in r.stdout
    try:os.kill(pid,0);return True
    except ProcessLookupError:return False
    except PermissionError:return True

def acquire_run_lock(path):
    """Create a PID lock; reclaim interrupted runs after confirming their process ended."""
    for _ in range(2):
        try:
            fd=os.open(path,os.O_CREAT|os.O_EXCL|os.O_WRONLY)
            with os.fdopen(fd,'w',encoding='utf-8') as f:json.dump({'pid':os.getpid(),'started':now()},f)
            return
        except FileExistsError:
            try:
                details=json.loads(path.read_text(encoding='utf-8'));pid=details.get('pid')
                if pid_alive(pid):raise RuntimeError(f'Pipeline already running with PID {pid}')
            except RuntimeError:raise
            except (OSError,ValueError,json.JSONDecodeError):
                try:
                    if time.time()-path.stat().st_mtime<5:raise RuntimeError('Pipeline lock is being initialized; retry shortly')
                except FileNotFoundError:continue
            path.unlink(missing_ok=True)
    raise RuntimeError('Could not acquire pipeline lock')

def clean_v2(raw):
    required=['InvoiceNo','StockCode','Description','Quantity','InvoiceDate','UnitPrice','CustomerID']
    if not set(required)<=set(raw):raise ValueError('Invalid source schema; missing '+str(set(required)-set(raw)))
    d=raw.copy();d['time']=pd.to_datetime(d.InvoiceDate,errors='coerce',format='mixed');d['price']=pd.to_numeric(d.UnitPrice,errors='coerce');d['quantity']=pd.to_numeric(d.Quantity,errors='coerce');d['item']=d.StockCode.astype('string').str.strip().str.upper();d['invoice']=d.InvoiceNo.astype('string').str.strip();d['name']=d.Description.astype('string').str.strip();d['customer']=d.CustomerID.astype('string').str.strip().str.replace(r'\.0$','',regex=True)
    valid=d[['time','price','quantity','item','invoice','name','customer']].notna().all(axis=1)&(d.price>0)&(d.quantity>0)&d.item.str.fullmatch(r'\d{5}[A-Z]*',na=False)&~d.invoice.str.startswith('C',na=False)&d.name.ne('')&d.customer.ne('')&d.invoice.ne('')&np.isfinite(d.price)&np.isfinite(d.quantity)
    d=d[valid].copy(); before=len(d);d=d.drop_duplicates(['time','item','invoice','name','customer','price','quantity']);duplicates=before-len(d)
    # Reject ambiguous orders instead of allowing one order across timestamps/users.
    inv=d.groupby('invoice').agg(t=('time','nunique'),u=('customer','nunique'));bad=inv[(inv.t!=1)|(inv.u!=1)].index;bad_rows=int(d.invoice.isin(bad).sum());d=d[~d.invoice.isin(bad)].copy()
    d['user']=d.customer.map(lambda x:hashlib.sha256(('uci-retail-demo:'+x).encode()).hexdigest()[:24]);d=d[['time','item','invoice','user','name','price','quantity']].sort_values(['time','invoice','item']).reset_index(drop=True)
    return d,{'raw_rows':len(raw),'invalid_rows':len(raw)-before,'duplicate_rows':duplicates,'ambiguous_order_rows':bad_rows,'clean_rows':len(d),'missing':{k:int(v) for k,v in raw[required].isna().sum().items()}}

def eda(d):
    pairs=d.drop_duplicates(['user','item']);support=pairs.groupby('item').user.nunique();orders=d.groupby('user').invoice.nunique();pair_counts=d.groupby(['user','item']).size();popularity=d.item.value_counts()
    density=len(pairs)/max(1,d.user.nunique()*d.item.nunique())
    describe=lambda values:{k:float(v) for k,v in pd.Series(values,dtype='float64').describe().items() if np.isfinite(v)}
    return {'rows':len(d),'users':int(d.user.nunique()),'items':int(d.item.nunique()),'orders':int(d.invoice.nunique()),'start':str(d.time.min()),'end':str(d.time.max()),'days':float((d.time.max()-d.time.min()).total_seconds()/86400),'unique_pairs':len(pairs),'density':density,'sparsity':1-density,'shared_fraction':float((support>=2).mean()) if len(support) else 0.,'repeat_user_fraction':float((orders>=2).mean()) if len(orders) else 0.,'repeat_user_item_pair_fraction':float((pair_counts>1).mean()) if len(pair_counts) else 0.,'customer_order_activity':describe(orders),'product_purchase_popularity':describe(popularity),'basket_sizes':describe(d.groupby('invoice').item.nunique()),'price':describe(d.price),'quantity':describe(d.quantity)}

def catalog_at(path,cutoff):
    """Independent immutable catalog snapshot, not reconstructed from future purchases.
    CSV: item,name,available_from,available_until(optional). One row per SKU; name
    must be the metadata known at available_from. Availability changes require a new snapshot.
    """
    if path is None:return None
    c=pd.read_csv(path,dtype={'item':str});required={'item','name','available_from'}
    if not required<=set(c):raise ValueError('Catalog missing required fields')
    c['available_from']=pd.to_datetime(c.available_from,errors='raise',format='mixed');end=pd.to_datetime(c['available_until'],errors='raise',format='mixed') if 'available_until' in c else pd.Series(pd.NaT,index=c.index)
    if c.item.duplicated().any() or c[['item','name','available_from']].isna().any().any():raise ValueError('Invalid catalog snapshot')
    return c[(c.available_from<=cutoff)&(end.isna()|(end>cutoff))][['item','name']]

def candidate_catalog(past,independent=None):
    base=past.drop_duplicates('item',keep='last')[['item','name']]
    return (base if independent is None else independent).sort_values('item').reset_index(drop=True)

def audit(past,future,catalog):
    ids=set(catalog.item);users=set(past.user);eligible=total=warm=0;oracle=[];zero=0
    for (_,inv),g in future.groupby(['time','invoice'],sort=True):
        truth=set(g.item);n=len(truth&ids);eligible+=n;total+=len(truth);warm+=int(g.user.iloc[0] in users);zero+=int(n==0);oracle.append(discount(n)/discount(len(truth)))
    return {'orders':len(oracle),'users':int(future.user.nunique()),'warm_orders':warm,'cold_orders':len(oracle)-warm,'candidate_recall':eligible/max(1,total),'oracle_ndcg@10':float(np.mean(oracle)) if oracle else 0.,'zero_candidate_orders':zero,'catalog_items':len(ids),'eligible_targets':eligible,'targets':total}

def discount(n):return sum(1/math.log2(j+2) for j in range(min(10,n)))
def failures(data,train,a,policy=POLICY):
    checks={'duration_days':(data['days'],policy['min_days']),'shared_buyer_fraction':(train['shared_fraction'],policy['min_shared_fraction']),'orders':(a['orders'],policy['min_orders']),'warm_orders':(a['warm_orders'],policy['min_warm_orders']),'distinct_evaluation_users':(a['users'],policy['min_users']),'candidate_recall':(a['candidate_recall'],policy['min_candidate_recall'])}
    return [f'{k}: {v:.6g} < {t}' for k,(v,t) in checks.items() if v<t]

def maxnorm(x):
    x=np.asarray(x,dtype=float).ravel();return x/max(float(x.max(initial=0)),1e-12)
def topk_similarity(x,k=100,shrink=None):
    """Block sparse similarities; retain at most k positive neighbors per row."""
    x=normalize(x.tocsr());n=x.shape[0];rows=[];cols=[];vals=[]
    for start in range(0,n,128):
        block=(x[start:start+128]@x.T).tocsr()
        support=(shrink[start:start+128]@shrink.T).tocsr() if shrink is not None else None
        if support is not None:
            support.data=support.data/(support.data+10.);block=block.multiply(support).tocsr()
        for r in range(block.shape[0]):
            lo,hi=block.indptr[r:r+2];ix=block.indices[lo:hi];v=block.data[lo:hi];ok=(ix!=start+r)&(v>0);ix=ix[ok];v=v[ok];order=np.lexsort((ix,-v))[:k];rows.extend([start+r]*len(order));cols.extend(ix[order]);vals.extend(v[order])
    return csr_matrix((vals,(rows,cols)),shape=(n,n))

def binary_matrix(d,entity,ix):
    sub=d[d.item.isin(ix)];_,r=np.unique(sub[entity],return_inverse=True);c=sub.item.map(ix).to_numpy(dtype=int);m=csr_matrix((np.ones(len(sub)),(c,r)),shape=(len(ix),int(r.max()+1) if len(r) else 1));m.data[:]=1;return m

def fit_v2(past,catalog,k=100):
    ids=catalog.item.tolist();ix={i:j for j,i in enumerate(ids)}
    if not ids:raise ValueError('Empty eligible catalog')
    x=binary_matrix(past,'user',ix);basket=binary_matrix(past,'invoice',ix);counts=np.asarray(x.sum(axis=1)).ravel();sub=past[past.item.isin(ix)];age=(past.time.max()-sub.time).dt.total_seconds().to_numpy()/86400;recent=np.bincount(sub.item.map(ix).to_numpy(dtype=int),weights=np.exp(-age*np.log(2)/30),minlength=len(ids));pop=.7*maxnorm(np.log1p(counts))+.3*maxnorm(np.log1p(recent))
    texts=catalog.name.fillna('').astype(str).tolist();from scipy.sparse import hstack
    parts=[]
    for options in ({'ngram_range':(1,2),'token_pattern':r'(?u)\b\w+\b'},{'analyzer':'char_wb','ngram_range':(3,5)}):
        try:parts.append(TfidfVectorizer(**options).fit_transform(texts))
        except ValueError:pass
    content=topk_similarity(hstack(parts).tocsr(),k) if parts else csr_matrix((len(ids),len(ids)))
    user_ids=np.unique(past[past.item.isin(ix)].user)
    return {'ids':ids,'ix':ix,'pop':maxnorm(pop),'content':content,'cf':topk_similarity(x,k,x),'basket':topk_similarity(basket,k,basket),'user_items':x,'user_profiles':normalize(x,axis=0),'user_ix':{u:j for j,u in enumerate(user_ids)},'history':past.groupby('user').item.agg(set).to_dict(),'history_counts':{u:g.item.value_counts().to_dict() for u,g in past.groupby('user')},'history_last':{u:g.groupby('item').time.max().to_dict() for u,g in past.groupby('user')}}

def signals(m,h,counts=None,last=None,at=None,user=None):
    item_ix=sorted(m['ix'][i] for i in h if i in m['ix']);p=m['pop'];z=np.zeros(len(p));repeat=z.copy();recent_repeat=z.copy();user_knn=z.copy();recent_context=z.copy()
    if not item_ix:return np.stack([p,z,z,z,z,z,z,z])
    counts=counts or {};last=last or {};repeat[item_ix]=[math.log1p(counts.get(m['ids'][j],1)) for j in item_ix];repeat=maxnorm(repeat)
    if at is not None:
        ages=np.array([max(0.,(at-last.get(m['ids'][j],at)).total_seconds()/86400) for j in item_ix]);decay=np.exp(-ages*np.log(2)/90);recent_repeat[item_ix]=np.log1p([counts.get(m['ids'][j],1) for j in item_ix])*decay;recent_repeat=maxnorm(recent_repeat)
    else:decay=np.ones(len(item_ix))
    components=[maxnorm(np.asarray(m[key][item_ix].T@decay).ravel()) for key in ('content','cf','basket')];recent_context=maxnorm(sum(components)/len(components))
    profile=np.zeros(len(p));profile[item_ix]=1/math.sqrt(len(item_ix));neighbors=np.asarray(m['user_profiles'].T@profile).ravel()
    if user in m['user_ix']:neighbors[m['user_ix'][user]]=0.
    user_knn=maxnorm(np.asarray(m['user_items']@neighbors).ravel())
    return np.stack([p,*[maxnorm(m[key][item_ix].sum(axis=0)) for key in ('content','cf','basket')],repeat,recent_repeat,user_knn,recent_context])
def rank_scores(s,weights):
    # Never silently replace distinct signals with identical popularity. Redistribute
    # unavailable weights over usable channels, falling back to popularity if necessary.
    w=np.array(weights,dtype=float);w=w*(s.max(axis=1)>0)
    return (w@s/w.sum()) if w.sum()>0 else s[0]

def evaluate_v2(m,future,models):
    h={u:set(v) for u,v in m['history'].items()};counts={u:dict(v) for u,v in m['history_counts'].items()};lasts={u:dict(v) for u,v in m['history_last'].items()};rows={n:[] for n in models};recommended={n:set() for n in models};ids=np.array(m['ids']);rng=np.random.default_rng(42);t0=time.perf_counter()
    for timestamp,block in future.groupby('time',sort=True):
        for _,g in block.groupby('invoice',sort=True):
            user=g.user.iloc[0];history=h.get(user,set());training_warm=user in m['history'];truth=set(g.item);s=signals(m,history,counts.get(user,{}),lasts.get(user,{}),timestamp,user);ideal=discount(len(truth));repeat=truth&history;novel=truth-history
            for name,w in models.items():
                weights=(w['sparse_weights'] if len(history)<=w['max_history'] else w['dense_weights']) if isinstance(w,dict) else w
                score=rng.random(len(ids)) if w is None else rank_scores(s,weights);rank=ids[np.lexsort((ids,-m['pop'],-score))[:20]].tolist();recommended[name].update(rank[:10]);row={'user':user,'warm':training_warm,'has_repeat':bool(repeat),'has_novel':bool(novel),'has_known_target':bool(truth&set(m['ids'])),'has_new_target':bool(truth-set(m['ids'])),'repeat_recall':len(set(rank)&repeat)/len(repeat) if repeat else None,'novel_recall':len(set(rank)&novel)/len(novel) if novel else None}
                for k in (5,10,20):
                    hit=[i in truth for i in rank[:k]];n=sum(hit);ideal_k=discount(min(k,len(truth)))
                    row.update({f'ndcg@{k}':sum(v/math.log2(j+2) for j,v in enumerate(hit))/ideal_k,f'recall@{k}':n/len(truth),f'precision@{k}':n/k,f'hit@{k}':float(n>0),f'mrr@{k}':next((1/(j+1) for j,v in enumerate(hit) if v),0.)})
                rows[name].append(row)
        # All orders at a timestamp are evaluated before any are made visible.
        for u,g in block.groupby('user'):
            h.setdefault(u,set()).update(g.item);user_counts=counts.setdefault(u,{})
            for item,n in g.item.value_counts().items():user_counts[item]=user_counts.get(item,0)+int(n)
            user_last=lasts.setdefault(u,{})
            for item in g.item.unique():user_last[item]=timestamp
    out={}
    for name,r in rows.items():
        df=pd.DataFrame(r);metric_names=[f'{metric}@{k}' for k in (5,10,20) for metric in ('precision','recall','ndcg','hit','mrr')];agg={k:float(df[k].mean()) for k in metric_names};agg.update({k:float(df[k].mean()) for k in ('repeat_recall','novel_recall') if df[k].notna().any()});agg['orders']=len(df);agg['catalog_coverage@10']=len(recommended[name])/max(1,len(ids));agg['segments']={k:{'orders':int(mask.sum()),'ndcg@10':float(df.loc[mask,'ndcg@10'].mean()) if mask.any() else None} for k,mask in [('warm',df.warm),('cold',~df.warm),('repeat_orders',df.has_repeat),('novel_orders',df.has_novel),('orders_with_known_items',df.has_known_target),('orders_with_new_items',df.has_new_target)]};agg['user_scores']=df.groupby('user')['ndcg@10'].agg(['sum','count']).to_dict('index');out[name]=agg
    return out,time.perf_counter()-t0

def benchmark_inference(m,future,weights):
    h={u:set(v) for u,v in m['history'].items()};counts={u:dict(v) for u,v in m['history_counts'].items()};lasts={u:dict(v) for u,v in m['history_last'].items()};ids=np.array(m['ids']);timings=[]
    for timestamp,block in future.groupby('time',sort=True):
        for _,g in block.groupby('invoice',sort=True):
            user=g.user.iloc[0];s=signals(m,h.get(user,set()),counts.get(user,{}),lasts.get(user,{}),timestamp,user);started=time.perf_counter_ns();score=rank_scores(s,weights);ids[np.lexsort((ids,-m['pop'],-score))[:10]];timings.append((time.perf_counter_ns()-started)/1e6)
        for user,g in block.groupby('user'):
            h.setdefault(user,set()).update(g.item);c=counts.setdefault(user,{})
            for item,n in g.item.value_counts().items():c[item]=c.get(item,0)+int(n)
            last=lasts.setdefault(user,{})
            for item in g.item.unique():last[item]=timestamp
    return {'queries':len(timings),'p50_ms':float(np.percentile(timings,50)),'p95_ms':float(np.percentile(timings,95)),'p99_ms':float(np.percentile(timings,99))}

def paired_ci(a,b,seed=42):
    # Cluster bootstrap at customer level, preserving order weighting.
    users=sorted(a['user_scores']);x=np.array([[a['user_scores'][u]['sum'],b['user_scores'][u]['sum'],a['user_scores'][u]['count']] for u in users]);rng=np.random.default_rng(seed);diff=[];scores=[]
    for _ in range(500):
        v=x[rng.integers(len(x),size=len(x))].sum(axis=0);diff.append((v[0]-v[1])/v[2]);scores.append(v[0]/v[2])
    return {'paired_delta_95ci':np.quantile(diff,[.025,.975]).tolist(),'candidate_ndcg_95ci':np.quantile(scores,[.025,.975]).tolist(),'bootstrap_clusters':len(users)}

def rolling_windows(dev):
    times=dev.groupby('time').size().cumsum();n=len(times)
    if n<4:raise ValueError('Insufficient timestamps for rolling windows')
    bounds=[min(range(n-1),key=lambda i:abs(times.iloc[i]-len(dev)*p)) for p in (.55,.70,.85)];bounds=sorted(set(bounds));out=[]
    for a,b in zip(bounds,bounds[1:]+[n-1]):
        if a<b:out.append((dev[dev.time<=times.index[a]],dev[(dev.time>times.index[a])&(dev.time<=times.index[b])]))
    return out

def artifact(m,weights,digest):
    def sparse(x):return {i:{m['ids'][j]:float(v) for j,v in zip(x.indices[x.indptr[r]:x.indptr[r+1]],x.data[x.indptr[r]:x.indptr[r+1]])} for r,i in enumerate(m['ids'])}
    return {'schema':'recopilot-quality-v2','dataset':'uci-online-retail','sha256':digest,'weights':weights if isinstance(weights,dict) else list(weights),'ids':m['ids'],'popularity':dict(zip(m['ids'],m['pop'].tolist())),'content':sparse(m['content']),'collaborative':sparse(m['cf']),'basket':sparse(m['basket']),'status':'offline_candidate_not_deployed'}

def run_snapshot(path,out,ledger,catalog_file=None,source_url=None,diagnostic=False):
    digest=checksum(path);r={'path':path.name,'sha256':digest,'source_page':SOURCE,'source_url':source_url,'citation':CITATION,'acquisition_time':datetime.fromtimestamp(path.stat().st_mtime,tz=timezone.utc).isoformat() if source_url else None,'processed_at':now(),'quality_policy':POLICY,'catalog_mode':'independent_as_of_snapshot' if catalog_file else 'historical_purchase_proxy','status':'STARTED','catalog_sha256':checksum(catalog_file) if catalog_file else None}
    dest=out/digest[:16];dest.mkdir(parents=True,exist_ok=True)
    def finish(status):r['status']=status;dump(dest/'report.json',r);return r
    raw=read_data(path);d,cleaning=clean_v2(raw);r['cleaning']=cleaning
    if d.empty:return finish('INVALID_EMPTY_DATA')
    r['dataset_extent']={'rows':len(d),'start':str(d.time.min()),'end':str(d.time.max())};r['full_data_eda']=eda(d)
    if path.suffix=='.txt':r['source_url']='https://raw.githubusercontent.com/rkharwar-nv/dataset_analysis/main/samples/uci-online-retail-sample.csv';r['acquisition_note']='Previously collected non-contiguous web extract; not newly downloaded'
    elif source_url and 'githubusercontent.com' in source_url:r['acquisition_note']='Politecnico di Torino Data Science Lab CSV mirror; https://dbdmg.polito.it/dbdmg_web/wp-content/uploads/2025/11/solution_lab7.html'
    elif not source_url:r['acquisition_note']='User-provided input; source identity not independently verified'
    try:tr,va,te=split(d)
    except ValueError as e:r['error']=str(e);return finish('DATA_GATE_FAILED')
    dev=pd.concat([tr,va]);r['eda']=eda(dev);r['eda_scope']='development only; final test labels not inspected before model selection';r['splits']={n:eda(x) for n,x in [('train',tr),('validation',va)]};r['splits']['test']={'rows':len(te),'start':str(te.time.min()),'end':str(te.time.max())}
    if set(tr.invoice)&set(va.invoice) or set(dev.invoice)&set(te.invoice):raise ValueError('Order leakage across split')
    c=candidate_catalog(tr,catalog_at(catalog_file,tr.time.max()));a=audit(tr,va,c);r['validation_audit']=a;r['data_gate_failures']=failures(r['eda'],r['splits']['train'],a)
    # This exact small extract and earlier target period are already inspected. Never a fresh test.
    if path.suffix=='.txt' or te.time.min()<=PRIOR_TEST_END:r['data_gate_failures'].append('Previously inspected test period; not independent evidence')
    if r['data_gate_failures']:
        if diagnostic:
            # Only report previously inspected sample test coverage; do not optimize or score it again.
            if te.time.max()<=PRIOR_TEST_END:
                r['previously_inspected_test_audit']=audit(dev,te,candidate_catalog(dev,catalog_at(catalog_file,dev.time.max())));r['diagnostic_full_eda']=eda(d)
        return finish('DATA_GATE_FAILED')
    # No final-test outcomes used in model selection. Each development fold must meet gates.
    folds=[];models={**MODELS,'random':None};development_training_seconds=0.;development_evaluation_seconds=0.
    for i,(p,f) in enumerate(rolling_windows(dev)):
        c=candidate_catalog(p,catalog_at(catalog_file,p.time.max()));a=audit(p,f,c);bad=failures(eda(dev),eda(p),a);fold={'index':i,'audit':a,'failures':bad,'fit_end':str(p.time.max()),'eval_start':str(f.time.min()),'eval_end':str(f.time.max())};folds.append(fold)
        if not bad:
            fit_start=time.perf_counter();fold_model=fit_v2(p,c);fold['training_seconds']=time.perf_counter()-fit_start;fold['metrics'],fold['evaluation_seconds']=evaluate_v2(fold_model,f,models);development_training_seconds+=fold['training_seconds'];development_evaluation_seconds+=fold['evaluation_seconds']
    r['development_folds']=folds
    if len(folds)<2 or any(f['failures'] for f in folds):return finish('DEVELOPMENT_GATE_FAILED')
    means={n:sum(f['metrics'][n]['ndcg@10']*f['metrics'][n]['orders'] for f in folds)/sum(f['metrics'][n]['orders'] for f in folds) for n in models};selected=max(MODELS,key=lambda n:means[n]);baseline=max(['popularity','cf_content_hybrid','repeat'],key=lambda n:means[n]);r.update(development_ndcg=means,selected=selected,baseline=baseline,development_training_seconds=development_training_seconds,development_evaluation_seconds=development_evaluation_seconds,development_delta_vs_baseline=means[selected]-means[baseline],selection_policy='best predeclared model on rolling development windows; final test is not used for selection')
    # Reserve the test time interval before looking at any test outcomes. Never re-use
    # the same period, including across differently formatted/expanded snapshots.
    start,end=str(te.time.min()),str(te.time.max());entries=ledger['tests']
    if any(pd.Timestamp(start)<=pd.Timestamp(e['end']) for e in entries):return finish('FRESH_TEST_REQUIRED')
    entries.append({'sha256':digest,'start':start,'end':end,'reserved_at':now()});dump(out/'test_ledger.json',ledger)
    c=candidate_catalog(dev,catalog_at(catalog_file,dev.time.max()));a=audit(dev,te,c);r['splits']['test']=eda(te);r['test_audit']=a;r['test_gate_failures']=failures(r['eda'],eda(dev),a)
    if r['test_gate_failures']:return finish('TEST_DATA_GATE_FAILED')
    fit_start=time.perf_counter();m=fit_v2(dev,c);r['final_training_seconds']=time.perf_counter()-fit_start
    test,elapsed=evaluate_v2(m,te,{selected:MODELS[selected],baseline:MODELS[baseline]});r['test_metrics']=test;r['test_seconds']=elapsed;r['inference_latency_ms']=benchmark_inference(m,te,MODELS[selected]);r['confidence']=paired_ci(test[selected],test[baseline]);r['test_delta_vs_baseline']=test[selected]['ndcg@10']-test[baseline]['ndcg@10'];r['fresh_test_used_for_selection']=False;r['promotion_requires_runtime_parity_and_online_review']=True
    candidate_registered=means[selected]>means[baseline] and selected!=baseline
    r['candidate_registered']=candidate_registered
    if candidate_registered:
        candidate=artifact(m,MODELS[selected],digest);candidate['development_selection']={'selected':selected,'baseline':baseline,'selected_ndcg@10':means[selected],'baseline_ndcg@10':means[baseline]};candidate['fresh_test']={'metrics':test[selected],'baseline_metrics':test[baseline],'used_for_selection':False,'promotion_requires_runtime_parity_and_online_review':True};dump(dest/'candidate.json',candidate);r['candidate_path']=str((dest/'candidate.json').relative_to(out))
    return finish('FRESH_TEST_COMPLETED_CANDIDATE_REGISTERED' if candidate_registered else 'FRESH_TEST_COMPLETED_BASELINE_RETAINED')

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--input',type=pathlib.Path,action='append',default=[]);p.add_argument('--source-url',choices=URLS,help='Record provenance for a previously acquired input file');p.add_argument('--catalog',type=pathlib.Path);p.add_argument('--download',action='store_true',help='Attempt official acquisition endpoints');p.add_argument('--max-rounds',type=int,default=4);p.add_argument('--timeout',type=int,default=180,help='Maximum seconds per source download');p.add_argument('--output',type=pathlib.Path,default=ROOT/'reports/pipeline_v2');p.add_argument('--diagnostic',action='store_true',help='Report known sample ceiling, never fit failed data');a=p.parse_args()
    if a.source_url and not a.input:p.error('--source-url requires --input')
    if a.max_rounds<1:p.error('--max-rounds must be positive')
    if a.timeout<1:p.error('--timeout must be positive')
    out=a.output;out.mkdir(parents=True,exist_ok=True);lp=out/'test_ledger.json'
    # Serial execution: acquire lock before reading/writing the ledger.
    lock=out/'.run.lock';acquire_run_lock(lock)
    try:
        ledger=json.loads(lp.read_text()) if lp.exists() else {'tests':[{'sha256':'historical-extract','start':'2010-12-01 11:41:00','end':str(PRIOR_TEST_END),'reason':'Previously inspected test'}]};dump(lp,ledger)
        results=[];attempts=[];seen=set();jobs=[(a.source_url,path) for path in a.input] + ([(url,None) for url in URLS] if a.download or not a.input else [])
        if not a.input:jobs.append((None,ROOT/'data/raw/uci_web_extract.txt'))
        for url,path in jobs[:a.max_rounds]:
            attempt={'source':url or str(path),'started':now()};attempts.append(attempt)
            try:
                if url:path=acquire(url,out/'downloads',a.timeout)
                digest=checksum(path)
                if digest in seen:attempt['status']='DUPLICATE_SNAPSHOT';continue
                seen.add(digest);r=run_snapshot(path,out,ledger,a.catalog,url,a.diagnostic);results.append(r);attempt['status']=r['status'];attempt['sha256']=digest
                print(f'{path.name}: {r["status"]}',flush=True)
                if r['status'].startswith('FRESH_TEST_COMPLETED'):break
            except Exception as e:attempt['status']='ACQUISITION_OR_PIPELINE_ERROR';attempt['error']=f'{type(e).__name__}: {e}';print(attempt['error'],flush=True)
        completed=any(r['status'].startswith('FRESH_TEST_COMPLETED') for r in results)
        status='FRESH_TEST_COMPLETED' if completed else 'PIPELINE_NOT_COMPLETED'
        dump(out/'loop_report.json',{'status':status,'quality_threshold':None,'attempts':attempts,'snapshots':[{k:r.get(k) for k in ('path','sha256','status','data_gate_failures','development_ndcg','selected','baseline','test_metrics','candidate_registered')} for r in results],'production_model_changed':False,'finished':now()});print(status,flush=True);return 0 if completed else 2
    finally:lock.unlink(missing_ok=True)
if __name__=='__main__':raise SystemExit(main())
