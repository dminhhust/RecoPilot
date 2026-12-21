"""Synthetic data here is solely a test fixture, never model-quality evidence."""
import sys,json,hashlib
from pathlib import Path
import numpy as np,pandas as pd,pytest
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'python_engine'))
import pipeline_v2 as p
from train import read_data,split
@pytest.fixture(scope='module')
def sample():return p.clean_v2(read_data(ROOT/'data/raw/uci_web_extract.txt'))[0]

def test_cleaning_and_split(sample):
    assert len(sample)==198
    tr,va,te=split(sample);assert tr.time.max()<va.time.min()<=va.time.max()<te.time.min();assert not set(tr.invoice)&set(va.invoice);assert not set(pd.concat([tr,va]).invoice)&set(te.invoice)

def test_gate_rejects_sample_and_keeps_artifact(sample,tmp_path):
    original=p.checksum(ROOT/'python_engine/artifacts/uci-v1.json');r=p.run_snapshot(ROOT/'data/raw/uci_web_extract.txt',tmp_path,{'tests':[]},diagnostic=True)
    assert r['status']=='DATA_GATE_FAILED' and len(r['data_gate_failures'])==7
    assert r['previously_inspected_test_audit']['oracle_ndcg@10']==pytest.approx(.3568075229879142)
    assert r['previously_inspected_test_audit']['candidate_recall']==pytest.approx(3/22)
    assert not list(tmp_path.rglob('candidate.json'));assert p.checksum(ROOT/'python_engine/artifacts/uci-v1.json')==original

def test_sparse_and_cold_start(sample):
    tr,va,_=split(sample);m=p.fit_v2(tr,p.candidate_catalog(tr),k=15);assert set(m['ids'])==set(tr.item)
    for key in ('content','cf','basket'):
        assert np.max(np.diff(m[key].indptr))<=15;assert not m[key].diagonal().any()
    s=p.signals(m,set());assert not s[1:].any();assert np.allclose(p.rank_scores(s,p.MODELS['cf_content_hybrid']),s[0])

def test_catalog_asof_and_unseen_products(sample,tmp_path):
    tr,va,_=split(sample);path=tmp_path/'catalog.csv';pd.DataFrame([['A','Red lantern','2010-11-01',''],['B','Blue lantern','2010-12-31',''],['C','Old lamp','2010-10-01','2010-11-01']],columns=['item','name','available_from','available_until']).to_csv(path,index=False)
    c=p.catalog_at(path,tr.time.max());assert list(c.item)==['A'];m=p.fit_v2(tr,c);assert m['ids']==['A'];assert not m['pop'].any()

def test_evaluation_metrics_and_bounds(sample):
    tr,va,_=split(sample);m=p.fit_v2(tr,p.candidate_catalog(tr));a,_=p.evaluate_v2(m,va,p.MODELS);b,_=p.evaluate_v2(m,va,p.MODELS);assert a==b
    ceiling=p.audit(tr,va,p.candidate_catalog(tr))['oracle_ndcg@10'];assert all(0<=x['ndcg@10']<=ceiling+1e-12 for x in a.values());assert a['repeat']['orders']==3
    assert all(f'{metric}@{k}' in a['popularity'] for metric in ('precision','recall','ndcg','hit','mrr') for k in (5,10,20))
    assert 0<=a['popularity']['catalog_coverage@10']<=1
    assert 'repeat_orders' in a['popularity']['segments'] and 'orders_with_new_items' in a['popularity']['segments']

def test_timestamp_block_isolation():
    t=pd.Timestamp('2020-01-01');past=pd.DataFrame([['A','u0','x',t,'red'],['B','u0','x',t,'blue']],columns=['item','user','invoice','time','name']);m=p.fit_v2(past,p.candidate_catalog(past));q=pd.DataFrame([['A','u1','q1',t+pd.Timedelta(days=1),'red'],['A','u1','q2',t+pd.Timedelta(days=1),'red']],columns=past.columns);r,_=p.evaluate_v2(m,q,{'repeat':p.MODELS['repeat']});assert r['repeat']['segments']['cold']['orders']==2

def test_warm_cold_segments_are_relative_to_training_history():
    t=pd.Timestamp('2020-01-01')
    past=pd.DataFrame([['A','known','train',t,'red']],columns=['item','user','invoice','time','name'])
    future=pd.DataFrame([['A','new','first',t+pd.Timedelta(days=1),'red'],['A','new','second',t+pd.Timedelta(days=2),'red']],columns=past.columns)
    model=p.fit_v2(past,p.candidate_catalog(past))
    metrics,_=p.evaluate_v2(model,future,{'popularity':p.MODELS['popularity']})
    assert metrics['popularity']['segments']['cold']['orders']==2
    assert metrics['popularity']['segments']['warm']['orders']==0

def test_rolling_windows(sample):
    tr,va,te=split(sample);dev=pd.concat([tr,va]);windows=p.rolling_windows(dev);assert len(windows)>=2;assert all(a.time.max()<b.time.min() and b.time.max()<te.time.min() for a,b in windows)

def test_success_branch_and_reuse_refusal(tmp_path,monkeypatch):
    # Deliberately trivial repeated basket fixture validates control flow, not accuracy.
    rows=[]
    for day in range(100):
        for user in range(3):
            for sku in ('12345','12346'):
                rows.append([f'{day}-{user}',sku,'test item '+sku,1,str(pd.Timestamp('2021-01-01')+pd.Timedelta(days=day)),1,str(user+100),'UK'])
    path=tmp_path/'synthetic.csv';pd.DataFrame(rows,columns=['InvoiceNo','StockCode','Description','Quantity','InvoiceDate','UnitPrice','CustomerID','Country']).to_csv(path,index=False)
    monkeypatch.setattr(p,'POLICY',{'min_days':1,'min_orders':2,'min_warm_orders':1,'min_users':1,'min_shared_fraction':0,'min_candidate_recall':.9})
    # failures default must resolve policy at runtime; inject relaxed policy in fixture only.
    original=p.failures;monkeypatch.setattr(p,'failures',lambda a,b,c:original(a,b,c,p.POLICY))
    ledger={'tests':[]};r=p.run_snapshot(path,tmp_path,ledger);assert r['status'].startswith('FRESH_TEST_COMPLETED');assert 'test_metrics' in r;assert r['fresh_test_used_for_selection'] is False;assert len(ledger['tests'])==1
    r2=p.run_snapshot(path,tmp_path,ledger);assert r2['status']=='FRESH_TEST_REQUIRED';assert 'test_metrics' not in r2

def test_low_ndcg_is_not_a_data_gate_or_test_gate(tmp_path,monkeypatch):
    rows=[]
    for day in range(100):
        for user in range(3):
            for sku in ('12345','12346'):
                rows.append([f'{day}-{user}',sku,'test item '+sku,1,str(pd.Timestamp('2021-01-01')+pd.Timedelta(days=day)),1,str(user+100),'UK'])
    path=tmp_path/'low-score.csv';pd.DataFrame(rows,columns=['InvoiceNo','StockCode','Description','Quantity','InvoiceDate','UnitPrice','CustomerID','Country']).to_csv(path,index=False)
    monkeypatch.setattr(p,'POLICY',{'min_days':1,'min_orders':2,'min_warm_orders':1,'min_users':1,'min_shared_fraction':0,'min_candidate_recall':.9})
    original=p.failures;monkeypatch.setattr(p,'failures',lambda data,train,a:original(data,train,a,p.POLICY))
    def deliberately_low_metrics(model,future,models):
        users={u:{'sum':.05*len(g.invoice.unique()),'count':len(g.invoice.unique())} for u,g in future.groupby('user')}
        metrics={name:{'ndcg@5':.05,'ndcg@10':.05,'ndcg@20':.05,'orders':future.invoice.nunique(),'user_scores':users,'segments':{}} for name in models}
        return metrics,0.001
    monkeypatch.setattr(p,'evaluate_v2',deliberately_low_metrics)
    result=p.run_snapshot(path,tmp_path,{'tests':[]})
    assert result['status']=='FRESH_TEST_COMPLETED_BASELINE_RETAINED'
    assert result['test_metrics'][result['selected']]['ndcg@10']==.05
    assert result['fresh_test_used_for_selection'] is False

def test_low_oracle_ceiling_is_not_a_data_quality_failure():
    data={'days':365};train={'shared_fraction':.5};future={'orders':1000,'warm_orders':500,'users':300,'candidate_recall':.95,'oracle_ndcg@10':.02}
    assert p.failures(data,train,future)==[]

def test_source_allowlist(tmp_path):
    with pytest.raises(ValueError):p.acquire('https://example.com/data.zip',tmp_path)
