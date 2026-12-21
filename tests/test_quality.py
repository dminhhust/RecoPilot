import sys
from pathlib import Path
import numpy as np
import pytest
ROOT=Path(__file__).resolve().parents[1]; sys.path.insert(0,str(ROOT/'python_engine'))
from quality_experiment import build,score,run,metrics,METHODS
from train import clean,read_data,split,evaluate
@pytest.fixture(scope='module')
def data(): return split(clean(read_data(ROOT/'data/raw/uci_web_extract.txt')))

def test_training_only_catalog(data):
    tr,va,te=data; m=build(tr); assert set(m['ids'])==set(tr.item); assert not set(va.item).difference(tr.item).intersection(m['ids']); assert tr.time.max()<va.time.min()
    assert np.allclose(np.diag(m['assoc']),0); assert np.allclose(np.diag(m['char']),0)

def test_cold_start_scores_finite(data):
    m=build(data[0]);
    for method in METHODS:
        assert np.isfinite(score(m,set(),method)).all(); assert len(score(m,set(),method))==len(m['ids'])

def test_baseline_reproduces_original(data):
    tr,va,_=data; m=build(tr); assert run(m,va,'next_basket',['original_hybrid'])['original_hybrid']['ndcg@10']==pytest.approx(evaluate(m,va,(0,.5,.5))['ndcg@10'])

def test_anchor_removed_and_macro_aggregation(data):
    tr,va,_=data; m=build(tr); r=run(m,va,'basket_context',['original_hybrid'])['original_hybrid']; assert r['queries']==sum(g.item.nunique()>1 for _,g in va.groupby('invoice')); assert r['anchor_queries']==sum(g.item.nunique() for _,g in va.groupby('invoice') if g.item.nunique()>1); assert all(x['total']>=1 for x in r['per_order']); assert r['ndcg@10']<=r['oracle_ndcg@10']+1e-12

def test_new_sku_metadata_does_not_expand_catalog(data):
    m=build(data[0]); before=list(m['ids']); a=score(m,{'new-sku'},'metadata_context','new-sku','WHITE HEART LANTERN'); assert np.isfinite(a).all(); assert list(m['ids'])==before; assert len(a)==len(before)

def test_missing_candidates_count_as_misses():
    r=metrics(['a','b'],{'a','unknown'},{'a','b'},2); assert r['recall@2']==.5; assert r['ndcg@2']<=r['oracle_ndcg@2']; assert r['oracle_ndcg@2']<1

def test_deterministic(data):
    tr,va,_=data; m=build(tr); assert run(m,va,'basket_context')==run(m,va,'basket_context')
