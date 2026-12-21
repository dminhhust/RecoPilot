import json
import os
import hmac
import hashlib
import re
import sqlite3
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
AUDIT_DB = Path(os.environ.get('AUDIT_DB_PATH', ROOT / 'audit.sqlite'))
BASE = 'http://127.0.0.1:3129'
checks = []
network = []
console_errors = []
expected_console_errors = []
page_errors = []
request_failures = []
screenshots = []
dialogs = []
api_timings = []
injected_failure = {'active': False}

def record(name, status, detail=None):
    checks.append({'criterion': name, 'status': status, 'detail': detail})

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={'width': 1440, 'height': 1000}, accept_downloads=True)
        context.tracing.start(screenshots=True, snapshots=True, sources=True)
        page = context.new_page()
        def collect_console(msg, prefix=''):
            if msg.type != 'error':
                return
            value = prefix + msg.text
            if injected_failure['active'] and '503 (Service Unavailable)' in value:
                expected_console_errors.append(value)
            else:
                console_errors.append(value)
        page.on('console', collect_console)
        page.on('pageerror', lambda error: page_errors.append(str(error)))
        page.on('requestfailed', lambda req: request_failures.append({'url': req.url, 'failure': req.failure}))
        page.on('response', lambda res: network.append({'status': res.status, 'method': res.request.method, 'url': res.url, 'expected_injected_failure': res.status == 503 and '/customers/consent' in res.url}) if '/api/' in res.url else None)

        page.goto(BASE + '/', wait_until='networkidle')
        page.get_by_role('button', name='Sign in').click()
        page.get_by_role('heading', name='Overview').wait_for()
        owner_token = page.evaluate("sessionStorage.getItem('rp-token')")
        store_id = page.evaluate("sessionStorage.getItem('rp-store')")
        owner = {'Authorization': 'Bearer ' + owner_token, 'x-store-id': store_id}
        no_scope = {'Authorization': 'Bearer ' + owner_token}
        page.screenshot(path=str(ROOT / 'merchant_overview.png'), full_page=True)
        screenshots.append('merchant_overview.png')
        record('Merchant login and dashboard', 'PASS', {'store_id': store_id})

        def api(method, path, headers=None, body=None):
            h = {'Content-Type': 'application/json', **(headers or {})}
            started = time.perf_counter()
            response = context.request.fetch(BASE + '/api/v1' + path, method=method, headers=h, data=json.dumps(body) if body is not None else None)
            api_timings.append({'method': method, 'path': path, 'status': response.status, 'duration_ms': round((time.perf_counter() - started) * 1000, 2)})
            try:
                data = response.json()
            except Exception:
                data = response.text()
            return response.status, data

        def body(data):
            return data.get('data', data) if isinstance(data, dict) else data

        page.get_by_role('button', name='Stores', exact=True).click()
        page.get_by_role('button', name='New store').click()
        store_form = page.locator('#dialog')
        store_form.locator('[name="name"]').fill('Audit UI Secondary Store')
        store_form.locator('[name="domain"]').fill(BASE)
        store_form.get_by_role('button', name='Save').click()
        page.locator('#dialog').wait_for(state='hidden')
        merchant_stores = body(api('GET', '/stores', no_scope)[1])
        secondary_store = next(s for s in merchant_stores if s['name'] == 'Audit UI Secondary Store')
        page.locator('#store').select_option(secondary_store['id'])
        switched = page.locator('#store').input_value() == secondary_store['id']
        page.locator('#store').select_option(store_id)
        restored = page.locator('#store').input_value() == store_id
        record('Merchant creates and switches stores in UI', 'PASS' if switched and restored else 'FAIL', {'secondary_store_id': secondary_store['id'], 'switch_ok': switched, 'return_ok': restored})
        page.screenshot(path=str(ROOT / 'merchant_stores.png'), full_page=True)
        screenshots.append('merchant_stores.png')

        # Exercise merchant CRUD through the actual dashboard.
        page.get_by_role('button', name='Categories', exact=True).click()
        page.get_by_role('button', name='New category').click()
        page.locator('#dialog [name="name"]').fill('Independent Audit Gifts')
        page.locator('#dialog').get_by_role('button', name='Save').click()
        cat_status, cat_data = api('GET', '/categories', owner)
        category_id = next(c['id'] for c in body(cat_data) if c['name'] == 'Independent Audit Gifts')

        def create_product(external_id, name, price, stock, hidden='0'):
            page.get_by_role('button', name='Products', exact=True).click()
            page.get_by_role('button', name='New product').click()
            form = page.locator('#dialog')
            form.locator('[name="external_id"]').fill(external_id)
            form.locator('[name="name"]').fill(name)
            form.locator('[name="category_id"]').select_option(category_id)
            form.locator('[name="price"]').fill(str(price))
            form.locator('[name="stock"]').fill(str(stock))
            form.locator('[name="currency"]').fill('GBP')
            form.locator('[name="status"]').select_option('active')
            form.locator('[name="hidden"]').select_option(hidden)
            form.get_by_role('button', name='Save').click()
            page.locator('#dialog').wait_for(state='hidden')

        create_product('audit-eligible-a', 'Audit Heart Candle', 12.5, 5)
        create_product('audit-eligible-b', 'Audit Heart Mug', 9.25, 4)
        create_product('audit-hidden', 'Audit Hidden Heart Item', 8, 5, '1')
        create_product('audit-oos', 'Audit Out of Stock Heart Item', 8, 0)
        status, products_data = api('GET', '/products?search=Audit', owner)
        products = body(products_data)
        eligible = [p for p in products if p['external_id'].startswith('audit-')]
        by_external = {p['external_id']: p for p in eligible}
        record('Merchant category and product CRUD', 'PASS' if len(by_external) == 4 else 'FAIL', {'created': sorted(by_external)})
        page.screenshot(path=str(ROOT / 'merchant_products.png'), full_page=True)
        screenshots.append('merchant_products.png')

        # Widget and active experiment configuration via dashboard controls.
        page.get_by_role('button', name='Widgets', exact=True).click()
        page.get_by_role('button', name='New widget').click()
        form = page.locator('#dialog')
        form.locator('[name="name"]').fill('Audit Heart Widget')
        form.locator('[name="strategy"]').select_option('hybrid')
        form.locator('[name="limit"]').fill('10')
        form.locator('[name="category_id"]').select_option(category_id)
        form.locator('[name="weights"]').fill('[0.2,0.35,0.45]')
        form.locator('[name="title"]').fill('Audit Recommendations')
        form.locator('[name="theme"]').select_option('light')
        form.locator('[name="status"]').select_option('active')
        form.get_by_role('button', name='Save').click()
        page.locator('#dialog').wait_for(state='hidden')
        widget_data = body(api('GET', '/widgets', owner)[1])
        audit_widget = next(w for w in widget_data if w['name'] == 'Audit Heart Widget')
        page.get_by_role('button', name='Experiments', exact=True).click()
        page.get_by_role('button', name='New experiment').click()
        form = page.locator('#dialog')
        form.locator('[name="name"]').fill('Audit Stable Assignment')
        form.locator('[name="widget_id"]').select_option(audit_widget['id'])
        form.locator('[name="strategy_a"]').select_option('popularity')
        form.locator('[name="strategy_b"]').select_option('hybrid')
        form.locator('[name="allocation"]').fill('50')
        form.locator('[name="status"]').select_option('active')
        form.get_by_role('button', name='Save').click()
        page.locator('#dialog').wait_for(state='hidden')
        experiments = body(api('GET', '/experiments', owner)[1])
        audit_exp = next(x for x in experiments if x['name'] == 'Audit Stable Assignment')
        record('Widget and experiment setup', 'PASS', {'widget_id': audit_widget['id'], 'experiment_id': audit_exp['id']})
        page.screenshot(path=str(ROOT / 'merchant_experiments.png'), full_page=True)
        screenshots.append('merchant_experiments.png')

        # Create the public key using the actual integration screen.
        page.get_by_role('button', name='API Keys', exact=True).click()
        page.get_by_role('button', name='Create key').click()
        page.locator('#dialog [name="scope"]').select_option('public')
        with page.expect_event('dialog', timeout=5000) as key_dialog_event:
            page.locator('#dialog').get_by_role('button', name='Save').click()
        key_dialog = key_dialog_event.value.message
        dialogs.append(key_dialog)
        key_dialog_event.value.accept()
        public_key_match = re.search(r'Copy this key now: (rp_[a-f0-9]+)', key_dialog)
        public_key = public_key_match.group(1) if public_key_match else None
        if not public_key:
            modal_state = page.locator('#dialog').evaluate("d => ({open:d.open, valid:d.querySelector('form').checkValidity(), fields:[...d.querySelectorAll('input,select')].map(x=>({name:x.name,value:x.value,valid:x.checkValidity()}))})")
            raise RuntimeError('Could not capture newly created public API key from dashboard alert; dialogs=' + repr(dialogs) + '; modal=' + repr(modal_state) + '; notice=' + page.locator('#notice').inner_text() + '; page_errors=' + repr(page_errors) + '; console=' + repr(console_errors) + '; network=' + repr(network[-8:]))
        public = {'x-api-key': public_key, 'x-store-id': store_id}
        page.screenshot(path=str(ROOT / 'merchant_api_keys.png'), full_page=True)
        screenshots.append('merchant_api_keys.png')
        status, _ = api('GET', '/products', public)
        server_key = {'x-api-key': 'rp_local_demo_server_only', 'x-store-id': store_id}
        server_products_status, server_products = api('GET', '/products', server_key)
        record('Public/server API key read scope', 'PASS' if status == 403 and server_products_status == 200 else 'FAIL', {'public_products_status': status, 'server_products_status': server_products_status, 'server_product_count': len(body(server_products))})

        # Recommendation filtering and deterministic experiment assignment.
        visitor = 'audit-recommender-visitor'
        _, consent_result = api('POST', '/customers/consent', public, {'visitor_id': visitor, 'consent': True})
        status, rec_data = api('POST', '/recommendations', public, {'widget_id': audit_widget['id'], 'visitor_id': visitor})
        rec = body(rec_data)
        ids = {p['id'] for p in rec.get('products', [])}
        allowed_ids = {p['id'] for p in eligible if p['external_id'] in ('audit-eligible-a', 'audit-eligible-b')}
        filtering_ok = status == 200 and ids <= allowed_ids and len(ids) > 0
        _, rec2_data = api('POST', '/recommendations', public, {'widget_id': audit_widget['id'], 'visitor_id': visitor})
        rec2 = body(rec2_data)
        stable = rec.get('variant') == rec2.get('variant') and rec.get('variant') in ('A', 'B')
        api('PATCH', '/products/' + by_external['audit-eligible-b']['id'], owner, {'stock': 0})
        _, rec3_data = api('POST', '/recommendations', public, {'widget_id': audit_widget['id'], 'visitor_id': visitor})
        rec3_ids = {p['id'] for p in body(rec3_data).get('products', [])}
        invalidated = by_external['audit-eligible-b']['id'] not in rec3_ids
        api('PATCH', '/products/' + by_external['audit-eligible-b']['id'], owner, {'stock': 4})
        warm_start = len(api_timings)
        for _ in range(30):
            api('POST', '/recommendations', public, {'widget_id': audit_widget['id'], 'visitor_id': visitor})
        warm_durations = sorted(x['duration_ms'] for x in api_timings[warm_start:])
        p95 = warm_durations[min(len(warm_durations) - 1, int(len(warm_durations) * .95))]
        record('Recommendation category, stock, hidden, cache invalidation, and experiment filters', 'PASS' if filtering_ok and stable and invalidated and rec2.get('cache_hit') else 'FAIL', {'returned_ids': sorted(ids), 'allowed_ids': sorted(allowed_ids), 'variant_1': rec.get('variant'), 'variant_2': rec2.get('variant'), 'stable': stable, 'cache_hit_second': rec2.get('cache_hit'), 'stock_change_invalidated_cache': invalidated})
        record('Warm recommendation latency sample (30 local requests)', 'PASS' if p95 < 500 else 'FAIL', {'p50_ms': warm_durations[len(warm_durations)//2], 'p95_ms': p95, 'max_ms': max(warm_durations), 'note': 'Single-process local SQLite sample; not production load testing'})

        # Reproduce the owner consent authorization flaw and public purchase flaw.
        forged_visitor = 'audit-owner-forged-consent'
        forged_status, forged_data = api('POST', '/customers/consent', owner, {'visitor_id': forged_visitor, 'consent': True})
        owner_consent_repro = forged_status == 200 and body(forged_data).get('consent') is True
        purchase_visitor = 'audit-public-no-click-purchase'
        api('POST', '/customers/consent', public, {'visitor_id': purchase_visitor, 'consent': True})
        purchase_status, purchase_data = api('POST', '/events', public, {'event_id': 'audit-public-purchase-no-click', 'visitor_id': purchase_visitor, 'product_id': by_external['audit-eligible-a']['id'], 'event_type': 'purchase', 'metadata': {'order_reference': 'forged-order', 'conversion_value': 12.5}})
        purchase_repro = purchase_status == 201
        trusted_visitor = 'audit-server-trusted-purchase'
        api('POST', '/customers/consent', public, {'visitor_id': trusted_visitor, 'consent': True})
        trusted_purchase_status, trusted_purchase_data = api('POST', '/events', server_key, {'event_id': 'audit-server-trusted-purchase', 'visitor_id': trusted_visitor, 'product_id': by_external['audit-eligible-a']['id'], 'event_type': 'purchase', 'metadata': {'order_reference': 'trusted-order', 'conversion_value': 12.5}})
        record('Consent actor authorization', 'PASS' if forged_status == 403 and not owner_consent_repro else 'FAIL', {'owner_consent_status': forged_status, 'owner_consent_was_accepted': owner_consent_repro})
        record('Purchase event requires trusted server or merchant actor', 'PASS' if purchase_status == 403 and trusted_purchase_status == 201 else 'FAIL', {'public_purchase_without_click_status': purchase_status, 'trusted_server_purchase_status': trusted_purchase_status, 'public_response': body(purchase_data), 'server_response': body(trusted_purchase_data)})

        # Analytics page and CSV endpoint.
        page.get_by_role('button', name='Analytics', exact=True).click()
        page.get_by_role('button', name='Export CSV').wait_for()
        with page.expect_download() as download_info:
            page.get_by_role('button', name='Export CSV').click()
        download = download_info.value
        download.save_as(str(ROOT / 'analytics_export.csv'))
        page.screenshot(path=str(ROOT / 'merchant_analytics.png'), full_page=True)
        screenshots.append('merchant_analytics.png')
        record('Analytics dashboard and CSV export', 'PASS', {'download': download.suggested_filename})

        # Full storefront search, detail, cart, consent and checkout workflow.
        shop = context.new_page()
        shop.on('console', lambda msg: collect_console(msg, 'storefront: '))
        shop.on('pageerror', lambda error: page_errors.append('storefront: ' + str(error)))
        shop.on('requestfailed', lambda req: request_failures.append({'url': req.url, 'failure': req.failure}))
        shop.on('response', lambda res: network.append({'status': res.status, 'method': res.request.method, 'url': res.url, 'expected_injected_failure': res.status == 503 and '/customers/consent' in res.url}) if '/api/' in res.url else None)
        shop.goto(BASE + '/storefront.html', wait_until='networkidle')
        db = sqlite3.connect(AUDIT_DB)
        no_consent_event_count = db.execute("SELECT COUNT(*) FROM interaction_events WHERE store_id='uci-demo-store'").fetchone()[0]
        db.close()
        no_consent_search = shop.get_by_role('searchbox', name='Search the catalog')
        no_consent_search.fill('heart')
        shop.wait_for_timeout(450)
        shop.locator('#products article').first.get_by_role('button', name='View details').click()
        shop.locator('#product-detail h3').wait_for()
        db = sqlite3.connect(AUDIT_DB)
        no_consent_events_after = db.execute("SELECT COUNT(*) FROM interaction_events WHERE store_id='uci-demo-store'").fetchone()[0]
        db.close()
        record('Customer can browse without consent and tracking remains off', 'PASS' if no_consent_events_after == no_consent_event_count else 'FAIL', {'events_before': no_consent_event_count, 'events_after': no_consent_events_after, 'details_visible': shop.locator('#product-detail h3').is_visible()})
        shop.get_by_role('button', name='Allow tracking').click()
        shop.get_by_role('status').first.wait_for()
        search = shop.get_by_role('searchbox', name='Search the catalog')
        search.fill('heart')
        shop.wait_for_timeout(450)
        first_card = shop.locator('#products article').first
        product_name = first_card.locator('strong').inner_text()
        db = sqlite3.connect(AUDIT_DB)
        detail_product_id = db.execute("SELECT id FROM products WHERE store_id='uci-demo-store' AND name=?", (product_name,)).fetchone()[0]
        db.close()
        first_card.get_by_role('button', name='View details').click()
        shop.locator('#product-detail h3').wait_for()
        shop.wait_for_function("id => { const cards=[...document.querySelectorAll('#recommendations article')]; return cards.length > 0 && !cards.some(card => card.dataset.product === id) }", arg=detail_product_id)
        shop.locator('#detail-content').get_by_role('button', name='Add to cart').click()
        shop.locator('#cart').get_by_text(product_name, exact=False).wait_for()
        shop.screenshot(path=str(ROOT / 'customer_search_detail_cart.png'), full_page=True)
        screenshots.append('customer_search_detail_cart.png')
        rec_btn = shop.locator('#recommendations button', has_text='View product').first
        rec_product_name = shop.locator('#recommendations article').first.locator('strong').inner_text()
        rec_btn.click()
        shop.locator('#cart').get_by_text(rec_product_name, exact=False).wait_for()
        shop.get_by_role('button', name='Complete simulated checkout').click()
        shop.wait_for_function("document.querySelector('#state').textContent.includes('Simulated order')")
        shop.screenshot(path=str(ROOT / 'customer_checkout.png'), full_page=True)
        screenshots.append('customer_checkout.png')
        checkout_text = shop.locator('#state').inner_text()
        db = sqlite3.connect(AUDIT_DB)
        attributed_order_count = db.execute("SELECT COUNT(*) FROM order_attributions WHERE store_id='uci-demo-store'").fetchone()[0]
        db.close()
        record('Customer consent, search, detail, current-product exclusion, cart, recommendation click, and checkout', 'PASS' if 'purchase attributed to a recommendation' in checkout_text and attributed_order_count > 0 and rec_product_name != product_name else 'FAIL', {'checkout_status': checkout_text, 'order_attributions': attributed_order_count, 'detail_product': product_name, 'recommended_click_product': rec_product_name, 'current_product_excluded': rec_product_name != product_name})

        page.get_by_role('button', name='Analytics', exact=True).click()
        analytics_api = body(api('GET', '/analytics', owner)[1])
        analytics_overview = analytics_api.get('overview', analytics_api)
        page.get_by_role('heading', name='Analytics', exact=True).wait_for()
        page.get_by_text(f"{analytics_overview['revenue']:.2f}", exact=True).first.wait_for()
        analytics_ui_text = page.locator('#content').inner_text()
        analytics_ok = analytics_overview.get('orders', 0) >= 1 and analytics_overview.get('revenue', 0) > 0 and f"{analytics_overview['revenue']:.2f}" in analytics_ui_text
        with page.expect_download() as download_info:
            page.get_by_role('button', name='Export CSV').click()
        download = download_info.value
        download.save_as(str(ROOT / 'analytics_export_after_checkout.csv'))
        page.screenshot(path=str(ROOT / 'merchant_analytics_after_checkout.png'), full_page=True)
        screenshots.append('merchant_analytics_after_checkout.png')
        record('Analytics reflects the attributed browser checkout', 'PASS' if analytics_ok else 'FAIL', {'overview': analytics_overview, 'ui_contains_revenue': f"{analytics_overview.get('revenue', 0):.2f}" in analytics_ui_text, 'download': download.suggested_filename})

        page.get_by_role('button', name='Experiments', exact=True).click()
        experiment_row = page.locator('tr').filter(has_text='Audit Stable Assignment')
        experiment_row.get_by_role('button', name='Results').click()
        page.get_by_role('heading', name='Experiment: Audit Stable Assignment').wait_for()
        page.screenshot(path=str(ROOT / 'merchant_experiment_results.png'), full_page=True)
        screenshots.append('merchant_experiment_results.png')
        record('Experiment results control', 'PASS', {'panel_visible': True})

        # Verify the consent withdrawal message against persisted event state.
        event_count_before = body(api('GET', '/customers', owner)[1])
        visitor_id = shop.evaluate("localStorage.getItem('rp:visitor:rp_local_demo_public_only')")
        visitor_ref = hmac.new(b'independent-audit-secret-2026-12-05-long', ('uci-demo-store\0' + visitor_id).encode(), hashlib.sha256).hexdigest()
        db = sqlite3.connect(AUDIT_DB)
        saved_event_count_before = db.execute("SELECT COUNT(*) FROM interaction_events WHERE store_id='uci-demo-store'").fetchone()[0]
        db.close()
        failed_withdrawal = {'remaining': 1}
        def fail_one_withdrawal(route):
            payload = json.loads(route.request.post_data or '{}')
            if payload.get('consent') is False and failed_withdrawal['remaining']:
                failed_withdrawal['remaining'] -= 1
                injected_failure['active'] = True
                route.fulfill(status=503, content_type='application/json', body=json.dumps({'error': {'message': 'Simulated transient failure'}}))
            else:
                route.continue_()
        shop.route('**/api/v1/customers/consent', fail_one_withdrawal)
        shop.get_by_role('button', name='Decline / withdraw').click()
        shop.wait_for_function("document.querySelector('#state').textContent.includes('Simulated transient failure')")
        shop.wait_for_timeout(50)
        injected_failure['active'] = False
        failed_withdrawal_text = shop.locator('#state').inner_text()
        visitor_after_failure = shop.evaluate("localStorage.getItem('rp:visitor:rp_local_demo_public_only')")
        record('Consent withdrawal recovers from transient API failure', 'PASS' if 'Simulated transient failure' in failed_withdrawal_text and visitor_after_failure == visitor_id else 'FAIL', {'error_message': failed_withdrawal_text, 'visitor_id_retained': visitor_after_failure == visitor_id})
        shop.unroute('**/api/v1/customers/consent', fail_one_withdrawal)
        shop.get_by_role('button', name='Decline / withdraw').click()
        shop.wait_for_function("document.querySelector('#state').textContent.toLowerCase().includes('tracking disabled')")
        withdrawal_text = shop.locator('#state').inner_text()
        db = sqlite3.connect(AUDIT_DB)
        saved_event_count = db.execute("SELECT COUNT(*) FROM interaction_events WHERE store_id='uci-demo-store'").fetchone()[0]
        withdrawal_consent = db.execute("SELECT consent FROM customer_profiles WHERE store_id='uci-demo-store' AND visitor_reference=?", (visitor_ref,)).fetchone()
        withdrawn_customer_id = db.execute("SELECT id FROM customer_profiles WHERE store_id='uci-demo-store' AND visitor_reference=?", (visitor_ref,)).fetchone()
        retained_activity = db.execute("SELECT COUNT(*) FROM interaction_events WHERE store_id='uci-demo-store' AND customer_id=?", (withdrawn_customer_id[0],)).fetchone()[0] if withdrawn_customer_id else 0
        db.close()
        withdrawal_ok = 'tracking disabled' in withdrawal_text.lower() and 'remains' in withdrawal_text.lower() and saved_event_count >= saved_event_count_before and withdrawal_consent == (0,) and retained_activity > 0
        record('Consent withdrawal copy and event retention', 'PASS' if withdrawal_ok else 'FAIL', {'storefront_message': withdrawal_text, 'event_count_before_decline': saved_event_count_before, 'event_count_after_decline': saved_event_count, 'customer_consent_after_decline': withdrawal_consent[0] if withdrawal_consent else None, 'retained_activity': retained_activity, 'customers_visible': len(event_count_before)})

        # Erase the storefront profile through the merchant privacy UI and verify cascades.
        customer_row = next(c for c in event_count_before if c['id'] == withdrawn_customer_id[0])
        page.get_by_role('button', name='Customers', exact=True).click()
        page.screenshot(path=str(ROOT / 'merchant_privacy.png'), full_page=True)
        screenshots.append('merchant_privacy.png')
        row = page.locator('tr').filter(has_text=customer_row['id'])
        delete_confirmations = []
        page.once('dialog', lambda d: (delete_confirmations.append(d.message), d.accept()))
        row.get_by_role('button', name='Delete data').click()
        page.wait_for_timeout(100)
        db = sqlite3.connect(AUDIT_DB)
        deleted_profile = db.execute("SELECT COUNT(*) FROM customer_profiles WHERE store_id='uci-demo-store' AND visitor_reference=?", (visitor_ref,)).fetchone()[0]
        deleted_events = db.execute("SELECT COUNT(*) FROM interaction_events WHERE store_id='uci-demo-store' AND customer_id=?", (withdrawn_customer_id[0],)).fetchone()[0]
        db.close()
        record('Customer data erasure through merchant UI', 'PASS' if deleted_profile == 0 and deleted_events == 0 and delete_confirmations else 'FAIL', {'profile_rows_remaining': deleted_profile, 'event_rows_remaining': deleted_events, 'confirmation': delete_confirmations})

        # A regular catalog add followed by checkout must not be described as recommendation-attributed.
        shop.get_by_role('button', name='Allow tracking').click()
        shop.get_by_role('searchbox', name='Search the catalog').fill('heart')
        shop.wait_for_timeout(450)
        direct_card = shop.locator('#products article').first
        direct_product_name = direct_card.locator('strong').inner_text()
        direct_card.get_by_role('button', name='Add to cart').click()
        shop.locator('#cart').get_by_text(direct_product_name, exact=False).wait_for()
        shop.get_by_role('button', name='Complete simulated checkout').click()
        shop.wait_for_function("document.querySelector('#state').textContent.includes('Simulated order accepted')")
        no_attribution_text = shop.locator('#state').inner_text()
        shop.screenshot(path=str(ROOT / 'customer_checkout_unattributed.png'), full_page=True)
        screenshots.append('customer_checkout_unattributed.png')
        record('Unattributed customer checkout wording', 'PASS' if 'without recommendation attribution' in no_attribution_text else 'FAIL', {'checkout_status': no_attribution_text})

        # Second tenant and cross-tenant API authorization.
        email = 'audit-tenant-two@example.test'
        reg_status, reg_data = api('POST', '/auth/register', {}, {'name': 'Audit Tenant Two', 'merchant': 'Tenant Two', 'email': email, 'password': 'AuditTenant!2026'})
        login_status, login_data = api('POST', '/auth/login', {}, {'email': email, 'password': 'AuditTenant!2026'})
        second_token = body(login_data)['token']
        second_owner = {'Authorization': 'Bearer ' + second_token}
        store_status, second_store_data = api('POST', '/stores', second_owner, {'name': 'Tenant Two Store', 'domain': BASE})
        second_store_id = body(second_store_data)['id']
        cross_status, cross_data = api('GET', '/products', {**no_scope, 'x-store-id': second_store_id})
        cross_key_status, cross_key_data = api('GET', '/catalog', {**public, 'x-store-id': second_store_id})
        owner_two_cross, _ = api('GET', '/products', {**second_owner, 'x-store-id': store_id})
        record('Two test accounts and cross-tenant isolation', 'PASS' if reg_status == 201 and login_status == 200 and store_status == 201 and cross_status == 403 and cross_key_status == 403 and owner_two_cross == 403 else 'FAIL', {'register': reg_status, 'login': login_status, 'create_store': store_status, 'owner_one_to_two': cross_status, 'key_one_to_two': cross_key_status, 'owner_two_to_one': owner_two_cross})

        # Persistent state and referential integrity evidence.
        db = sqlite3.connect(AUDIT_DB)
        fk = db.execute('PRAGMA foreign_key_check').fetchall()
        counts = {table: db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0] for table in ['merchants','users','stores','products','customer_profiles','interaction_events','recommendations','impressions','clicks','order_attributions','experiments']}
        event_types = db.execute('SELECT event_type,COUNT(*) FROM interaction_events GROUP BY event_type ORDER BY event_type').fetchall()
        db.close()
        record('Database integrity', 'PASS' if not fk else 'FAIL', {'foreign_key_check': fk, 'table_counts': counts, 'event_types': event_types, 'forged_consent_repro': owner_consent_repro, 'untrusted_purchase_repro': purchase_repro})

        context.tracing.stop(path=str(ROOT / 'trace.zip'))
        unexpected_network_errors = [x for x in network if x['status'] >= 400 and not x.get('expected_injected_failure')]
        (ROOT / 'live_results.json').write_text(json.dumps({'checks': checks, 'api_timings': api_timings, 'network': network, 'unexpected_network_errors': unexpected_network_errors, 'console_errors': console_errors, 'expected_console_errors': expected_console_errors, 'page_errors': page_errors, 'request_failures': request_failures, 'screenshots': screenshots}, indent=2), encoding='utf-8')
        browser.close()

if __name__ == '__main__':
    main()
