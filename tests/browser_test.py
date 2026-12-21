import json, os, subprocess, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = ROOT / "reports" / "live-testing" / "shopping"
BASE = "http://127.0.0.1:3099"

def main():
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        env = {**os.environ, "DATABASE_URL": "", "REDIS_URL": "", "REDIS_REST_URL": "", "NODE_ENV": "development", "DEMO_MODE": "true", "SQLITE_PATH": str(Path(tmp) / "browser.db"), "PORT": "3099", "DEMO_DOMAIN": "http://localhost:3099"}
        subprocess.run(["node", "scripts/seed.mjs"], cwd=ROOT, env=env, check=True, capture_output=True, text=True)
        srv = subprocess.Popen(["node", "scripts/server.mjs"], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(100):
                try:
                    urllib.request.urlopen(BASE + "/api/v1/health", timeout=1)
                    break
                except Exception:
                    time.sleep(.1)
            else:
                raise AssertionError("local server did not become healthy")
            with sync_playwright() as p:
                browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None, headless=True, args=["--no-sandbox"])
                errors, failed_requests, bad_responses = [], [], []
                evidence = {"result": "PASS", "scenarios": {}, "page_errors": errors, "failed_requests": failed_requests, "http_errors": bad_responses}

                # Merchant onboarding in a new tenant.
                onboarding = browser.new_page(viewport={"width": 1440, "height": 900})
                onboarding.set_default_timeout(7000)
                onboarding.on("pageerror", lambda e: errors.append(str(e)))
                onboarding.on("requestfailed", lambda r: failed_requests.append({"url": r.url, "error": r.failure}))
                onboarding.on("response", lambda r: bad_responses.append({"url": r.url, "status": r.status}) if r.status >= 400 else None)
                onboarding.goto(BASE + "/seller.html", wait_until="networkidle")
                registered = onboarding.evaluate("""async () => { const r=await fetch('/api/v1/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Browser Owner',merchant:'Browser Test Merchant',email:'browser-owner@example.test',password:'BrowserTest!2026'})}); return {status:r.status,body:await r.json()}; }""")
                assert registered["status"] == 201, registered
                onboarding.locator("#loginForm [name=email]").fill("browser-owner@example.test")
                onboarding.locator("#loginForm [name=password]").fill("BrowserTest!2026")
                onboarding.get_by_role("button", name="Sign in").click()
                onboarding.wait_for_function("sessionStorage.getItem('rp-token')", timeout=5000)
                debug_user = onboarding.evaluate("""async () => { const token=sessionStorage.getItem('rp-token'); const r=await fetch('/api/v1/auth/me',{headers:{authorization:'Bearer '+token}}); return {status:r.status,body:await r.json()}; }""")
                assert debug_user["status"] == 200 and debug_user["body"]["data"]["email"] == "browser-owner@example.test", debug_user
                expect(onboarding.get_by_text("Create a store first")).to_be_visible()
                onboarding.get_by_role("button", name="Stores", exact=True).click()
                onboarding.get_by_role("button", name="New store").click()
                onboarding.locator("[name=name]").fill("Browser Gift Store")
                onboarding.locator("[name=domain]").fill(BASE)
                onboarding.get_by_role("button", name="Save").click()
                expect(onboarding.get_by_role("heading", name="Stores")).to_be_visible()
                expect(onboarding.get_by_role("cell", name="Browser Gift Store")).to_be_visible()
                key_result = onboarding.evaluate("""async () => { const token=sessionStorage.getItem('rp-token'),store=sessionStorage.getItem('rp-store'); const r=await fetch('/api/v1/stores/'+store+'/api-keys',{method:'POST',headers:{authorization:'Bearer '+token,'x-store-id':store,'content-type':'application/json'},body:JSON.stringify({scope:'public'})}); return {status:r.status,body:await r.json()}; }""")
                assert key_result["status"] == 201, key_result
                public_key = key_result["body"]["data"]["key"]
                evidence["scenarios"]["merchant onboarding and store setup"] = {"status":"PASS","details":"Seller login and store setup in UI, integration key created through API."}
                onboarding.get_by_role("button", name="Products", exact=True).click()
                onboarding.get_by_role("button", name="New product").click()
                onboarding.locator("[name=external_id]").fill("browser-journey")
                onboarding.locator("[name=name]").fill("Browser journey lantern")
                onboarding.locator("[name=price]").fill("12")
                onboarding.locator("[name=stock]").fill("3")
                onboarding.get_by_role("button", name="Save").click()
                onboarding.get_by_placeholder("Search products").fill("Browser journey lantern")
                onboarding.get_by_role("button", name="Search", exact=True).click()
                expect(onboarding.get_by_text("Browser journey lantern", exact=True)).to_be_visible()
                onboarding.screenshot(path=str(EVIDENCE / "catalog.png"), full_page=True)
                evidence["scenarios"]["catalog create and search"] = {"status":"PASS","evidence":"catalog.png"}
                onboarding.get_by_role("button", name="Recommendations", exact=True).click()
                onboarding.get_by_role("button", name="Set up recommendations").click()
                onboarding.locator("[name=name]").fill("Browser Recommendations")
                onboarding.get_by_role("button", name="Save").click()
                expect(onboarding.get_by_text("Preview", exact=True)).to_be_visible()
                experiment = onboarding.evaluate("""async () => {
                  const headers={'content-type':'application/json',authorization:'Bearer '+sessionStorage.getItem('rp-token'),'x-store-id':sessionStorage.getItem('rp-store')};
                  const widget=(await (await fetch('/api/v1/widgets',{headers})).json()).data[0];
                  return (await fetch('/api/v1/experiments',{method:'POST',headers,body:JSON.stringify({name:'Browser A/B',widget_id:widget.id,status:'active'})})).status;
                }""")
                assert experiment == 201
                stable = onboarding.evaluate("""async (key) => {
                  const store=sessionStorage.getItem('rp-store'), token=sessionStorage.getItem('rp-token');
                  const h={'content-type':'application/json','x-api-key':key};
                  const consent=await fetch('/api/v1/customers/consent',{method:'POST',headers:h,body:JSON.stringify({visitor_id:'browser-stable-visitor',consent:true})});
                  const widgets=await (await fetch('/api/v1/widgets',{headers:{authorization:'Bearer '+token,'x-store-id':store}})).json();
                  const widget=widgets.data[0];
                  const experiments=await (await fetch('/api/v1/experiments',{headers:{authorization:'Bearer '+token,'x-store-id':store}})).json();
                  const body=JSON.stringify({widget_id:widget.id,visitor_id:'browser-stable-visitor'});
                  const a=await (await fetch('/api/v1/recommendations',{method:'POST',headers:h,body})).json();
                  const b=await (await fetch('/api/v1/recommendations',{method:'POST',headers:h,body})).json();
                  return {consent:consent.status,first:a.data.variant,second:b.data.variant,widget:widget.id,recommendationCount:a.data.products?.length||0,experimentActive:experiments.data.some(x=>x.status==='active')};
                }""", public_key)
                assert stable["consent"] == 200 and stable["first"] is not None and stable["first"] == stable["second"] and stable["recommendationCount"] > 0, stable
                evidence["scenarios"]["widget setup and recommendations"] = {"status":"PASS","widget_id":stable["widget"],"recommendation_count":stable["recommendationCount"]}
                assert stable["experimentActive"], stable
                evidence["scenarios"]["experiment lifecycle and stable assignment"] = {"status":"PASS","variant":stable["first"],"same_variant_on_repeat":stable["first"] == stable["second"]}
                isolation = onboarding.evaluate("""async () => { const token=sessionStorage.getItem('rp-token'),store=sessionStorage.getItem('rp-store'); const own=await fetch('/api/v1/products',{headers:{authorization:'Bearer '+token,'x-store-id':store}}); const foreign=await fetch('/api/v1/products',{headers:{authorization:'Bearer '+token,'x-store-id':'uci-demo-store'}}); return {own:own.status,foreign:foreign.status}; }""")
                assert isolation["own"] == 200 and isolation["foreign"] == 403, isolation
                evidence["scenarios"]["tenant isolation"] = {"status":"PASS","result":isolation}
                onboarding.screenshot(path=str(EVIDENCE / "merchant-onboarding.png"), full_page=True)

                # Real SDK and widget customer journey in the packaged demo store.
                shop = browser.new_page(viewport={"width": 1440, "height": 900})
                shop.set_default_timeout(7000)
                shop.on("pageerror", lambda e: errors.append(str(e)))
                shop.on("requestfailed", lambda r: failed_requests.append({"url": r.url, "error": r.failure}))
                shop.on("response", lambda r: bad_responses.append({"url": r.url, "status": r.status}) if r.status >= 400 else None)
                shop.goto(BASE, wait_until="networkidle")
                expect(shop.get_by_role("heading", name="Gift shop")).to_be_visible()
                shop.screenshot(path=str(EVIDENCE / "shop-home.png"))
                shop.set_viewport_size({"width":375,"height":812})
                assert shop.evaluate("document.documentElement.scrollWidth <= innerWidth")
                shop.screenshot(path=str(EVIDENCE / "shop-mobile.png"))
                shop.set_viewport_size({"width":1440,"height":900})
                shop.locator("#more").click()
                expect(shop.locator("#products article")).to_have_count(40)
                shop.locator("#sort").select_option("asc")
                prices=shop.locator("#products .price").all_text_contents()
                values=[float(x[1:].replace(",","")) for x in prices]
                assert values == sorted(values)
                shop.locator("#products .heart").first.click()
                shop.locator("#saved").click()
                expect(shop.locator("#products article")).to_have_count(1)
                shop.locator("#products .add").click()
                shop.reload(wait_until="networkidle")
                expect(shop.locator("#count")).to_have_text("1")
                shop.locator("#basket").click()
                shop.get_by_role("button", name="Increase quantity").click()
                expect(shop.locator("#count")).to_have_text("2")
                shop.get_by_role("button", name="Remove", exact=True).click()
                shop.locator("#continue").click()
                shop.locator("#saved").click()
                expect(shop.locator("#products article")).to_have_count(1)
                shop.locator("#all").click()
                evidence["scenarios"]["mobile layout, paging, sorting, saved items and cart persistence"]={"status":"PASS"}
                shop.get_by_label("Search the catalog").fill("HEART")
                expect(shop.locator("#products article").first).to_be_visible()
                shop.get_by_label("Search the catalog").fill("no-such-demo-product")
                expect(shop.get_by_text("No matching in-stock products.")).to_be_visible()
                shop.get_by_label("Search the catalog").fill("HEART")
                expect(shop.locator("#products article").first).to_be_visible()
                shop.locator("#preferences").click()
                shop.get_by_role("button", name="Allow tracking").click()
                expect(shop.locator("#consent-state")).to_have_text("On")
                shop.locator("#products .view").first.click()
                expect(shop.locator("#product-title")).to_be_visible()
                shop.screenshot(path=str(EVIDENCE / "product-detail.png"))
                shop.get_by_role("button",name="Find similar gifts").click()
                shop.locator("#recommendations .view").first.click()
                expect(shop.locator("#count")).to_have_text("0")
                shop.locator("#product-detail").get_by_role("button",name="Add to cart").click()
                expect(shop.locator("#count")).to_have_text("1")
                shop.locator("#basket").click()
                shop.get_by_role("button", name="Complete simulated checkout").click()
                expect(shop.get_by_text("purchase attributed to a recommendation")).to_be_visible()
                shop.screenshot(path=str(EVIDENCE / "simulated-checkout.png"), full_page=True)
                evidence["scenarios"]["storefront search, details, click, cart and simulated checkout"] = {"status":"PASS","evidence":"product-detail.png, simulated-checkout.png"}
                metrics = shop.evaluate("""async () => { const auth=await (await fetch('/api/v1/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'demo@recopilot.local',password:'LocalDemo!2026'})})).json(); const stores=await (await fetch('/api/v1/stores',{headers:{authorization:'Bearer '+auth.data.token}})).json(); const h={authorization:'Bearer '+auth.data.token,'x-store-id':stores.data[0].id}; return {overview:(await (await fetch('/api/v1/analytics?from=0000&to=9999',{headers:h})).json()).data.overview,customers:(await (await fetch('/api/v1/customers',{headers:h})).json()).data}; }""")
                assert metrics["overview"]["impressions"] >= 1 and metrics["overview"]["clicks"] >= 1 and metrics["overview"]["orders"] == 1
                browser_customer = max(metrics["customers"], key=lambda c:c["updated_at"])
                shop.locator("#continue").click()
                shop.locator("#preferences").click()
                shop.get_by_role("button", name="Turn off tracking").click()
                expect(shop.locator("#consent-state")).to_have_text("Off")
                shop.get_by_role("link",name="Seller area").click()
                shop.locator("#loginForm [name=email]").fill("demo@recopilot.local")
                shop.locator("#loginForm [name=password]").fill("LocalDemo!2026")
                shop.get_by_role("button", name="Sign in").click()
                expect(shop.get_by_role("heading", name="Products")).to_be_visible()
                shop.get_by_role("button", name="Recommendations", exact=True).click()
                expect(shop.get_by_text("Recommendation activity")).to_be_visible()
                shop.screenshot(path=str(EVIDENCE / "analytics.png"), full_page=True)
                evidence["scenarios"]["persisted analytics and dashboard"] = {"status":"PASS","analytics":metrics["overview"],"evidence":"analytics.png"}
                shop.get_by_role("button", name="Customers", exact=True).click()
                expect(shop.get_by_text(browser_customer["id"])).to_be_visible()
                shop.once("dialog", lambda dialog: dialog.accept())
                shop.get_by_role("button", name="Delete data").first.click()
                expect(shop.get_by_text(browser_customer["id"])).not_to_be_visible()
                deleted = shop.evaluate("""async (customerId) => { const auth=await (await fetch('/api/v1/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'demo@recopilot.local',password:'LocalDemo!2026'})})).json(); const stores=await (await fetch('/api/v1/stores',{headers:{authorization:'Bearer '+auth.data.token}})).json(); const h={authorization:'Bearer '+auth.data.token,'x-store-id':stores.data[0].id}; const customers=(await (await fetch('/api/v1/customers',{headers:h})).json()).data; const stats=(await (await fetch('/api/v1/analytics?from=0000&to=9999',{headers:h})).json()).data.overview; return {customer_present:customers.some(c=>c.id===customerId),orders:stats.orders}; }""", browser_customer["id"])
                assert deleted == {"customer_present":False,"orders":0}, deleted
                shop.screenshot(path=str(EVIDENCE / "privacy-deletion.png"), full_page=True)
                evidence["scenarios"]["consent withdrawal and customer deletion"] = {"status":"PASS","result":deleted}
                evidence["scenarios"]["failure and recovery"] = {"status":"PASS","result":"Catalog no-match state recovered after clearing the search."}
                expected = [item for item in bad_responses if item["status"] == 403 and "/api/v1/products" in item["url"]]
                bad_responses[:] = [item for item in bad_responses if item not in expected]
                evidence["expected_rejections"] = expected
                browser.close()
                if errors or failed_requests or bad_responses:
                    evidence["result"] = "FAIL"
                (EVIDENCE / "browser-smoke.json").write_text(json.dumps(evidence, indent=2), encoding="utf-8")
                print(json.dumps(evidence, indent=2))
                if evidence["result"] != "PASS":
                    raise AssertionError("browser console or network errors captured")
        finally:
            srv.terminate()
            srv.wait(timeout=5)

if __name__ == "__main__":
    main()
