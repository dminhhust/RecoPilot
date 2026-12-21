import sys
from pathlib import Path
import numpy as np
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'python_engine'))
from train import read_data,clean,split,fit,evaluate,signals

def dataset():return clean(read_data(ROOT/'data/raw/uci_web_extract.txt'))
def test_clean_real_extract():
    d=dataset();assert len(d)==198;assert d.user.str.len().eq(24).all();assert (d.quantity>0).all();assert 'POST' not in set(d.item)
def test_chronological_split():
    tr,va,te=split(dataset());assert tr.time.max()<va.time.min()<te.time.min();assert va.time.max()<te.time.min();assert not set(tr.invoice)&set(va.invoice);assert not set(va.invoice)&set(te.invoice);assert len(tr)+len(va)+len(te)==198

def test_candidate_universe_and_cold_start():
    tr,va,te=split(dataset());m=fit(tr);assert set(m['ids'])==set(tr.item);assert not (set(va.item)-set(tr.item))&set(m['ids']);s=signals(m,set());assert np.allclose(s[0],s[1]);assert np.allclose(s[0],s[2]);assert np.allclose(np.diag(m['cs']),0)
def test_metrics_deterministic():
    tr,va,te=split(dataset());m=fit(tr);a=evaluate(m,va,[.2,.35,.45]);b=evaluate(m,va,[.2,.35,.45]);assert a['ndcg@10']==b['ndcg@10'];assert 0<=a['ndcg@10']<=1;assert a['queries']==va.invoice.nunique()
