"""Smoke benchmark on previously inspected development data only. Never promotes."""
from pipeline_v2 import ROOT, MODELS, clean_v2, read_data, split, fit_v2, candidate_catalog, evaluate_v2, dump, audit

def main():
    d,_=clean_v2(read_data(ROOT/'data/raw/uci_web_extract.txt'));tr,va,_=split(d);c=candidate_catalog(tr);m=fit_v2(tr,c)
    results,seconds=evaluate_v2(m,va,{**MODELS,'random':None});dump(ROOT/'reports/pipeline_v2_diagnostic.json',{'status':'EXPLORATORY_ONLY','reason':'Failed data quality gates; previously observed validation; no held-out test evaluated','validation_audit':audit(tr,va,c),'validation':results,'seconds':seconds});print({k:round(v['ndcg@10'],6) for k,v in results.items()})
if __name__=='__main__':main()
