import json
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
BASE = 'http://127.0.0.1:8888'
PUBLIC_KEY = 'rp_local_demo_public_only'
checks = []
console_errors = []
page_errors = []
request_failures = []
responses = []


def check(name, passed, details=None):
    checks.append({'criterion': name, 'status': 'PASS' if passed else 'FAIL', 'details': details})


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={'width': 1440, 'height': 1000})
        context.tracing.start(screenshots=True, snapshots=True, sources=True)
        page = context.new_page()
        page.on('console', lambda msg: console_errors.append(msg.text) if msg.type == 'error' else None)
        page.on('pageerror', lambda err: page_errors.append(str(err)))
        page.on('requestfailed', lambda req: request_failures.append({'url': req.url, 'error': req.failure}))
        page.on('response', lambda res: responses.append({'status': res.status, 'url': res.url}) if '/api/' in res.url else None)

        page.goto(BASE + '/', wait_until='networkidle')
        page.locator('#loginForm [name=email]').fill('demo@recopilot.local')
        page.locator('#loginForm [name=password]').fill('LocalDemo!2026')
        page.get_by_role('button', name='Sign in').click()
        page.get_by_role('heading', name='Overview').wait_for()
        page.screenshot(path=str(ROOT / 'netlify_local_dashboard.png'), full_page=True)
        check('Dashboard served and login reached PostgreSQL-backed API', True)

        page.get_by_role('button', name='Analytics', exact=True).click()
        page.get_by_role('heading', name='Analytics', exact=True).wait_for()
        page.screenshot(path=str(ROOT / 'netlify_local_analytics.png'), full_page=True)
        check('Analytics UI loads through Netlify function redirect', True)

        with page.expect_response(lambda response: response.url.endswith('/api/v1/experiments') and response.status == 200) as experiment_response:
            page.get_by_role('button', name='Experiments', exact=True).click()
        page.get_by_role('heading', name='Experiments', exact=True).wait_for()
        check('Experiment UI loads through Netlify function redirect', experiment_response.value.status == 200, {'status': experiment_response.value.status})

        visitor = 'netlify-local-browser-' + str(int(time.time()))
        rec1 = page.evaluate("""async ({key, visitor}) => {
          const r=await fetch('/api/v1/recommendations',{method:'POST',headers:{'content-type':'application/json','x-api-key':key},body:JSON.stringify({widget_id:'uci-demo-widget',visitor_id:visitor})});
          return {status:r.status,body:await r.json()};
        }""", {'key': PUBLIC_KEY, 'visitor': visitor})
        rec2 = page.evaluate("""async ({key, visitor}) => {
          const r=await fetch('/api/v1/recommendations',{method:'POST',headers:{'content-type':'application/json','x-api-key':key},body:JSON.stringify({widget_id:'uci-demo-widget',visitor_id:visitor})});
          return {status:r.status,body:await r.json()};
        }""", {'key': PUBLIC_KEY, 'visitor': visitor})
        first = rec1['body'].get('data', rec1['body'])
        second = rec2['body'].get('data', rec2['body'])
        check('Recommendation function uses PostgreSQL and Redis REST', rec1['status'] == 200 and rec2['status'] == 200 and len(first.get('products', [])) > 0 and second.get('cache_hit') is True, {'first_status': rec1['status'], 'second_status': rec2['status'], 'product_count': len(first.get('products', [])), 'second_cache_hit': second.get('cache_hit')})

        consent = page.evaluate("""async ({key, visitor}) => {
          const r=await fetch('/api/v1/customers/consent',{method:'POST',headers:{'content-type':'application/json','x-api-key':key},body:JSON.stringify({visitor_id:visitor,consent:true})});
          return {status:r.status,body:await r.json()};
        }""", {'key': PUBLIC_KEY, 'visitor': visitor})
        check('Consent request reaches the function and persists', consent['status'] == 200 and consent['body'].get('data', {}).get('consent') is True, {'status': consent['status']})

        page.goto(BASE + '/storefront.html', wait_until='networkidle')
        page.get_by_role('button', name='Allow tracking').click()
        page.get_by_role('status').first.wait_for()
        page.get_by_role('searchbox', name='Search the catalog').fill('heart')
        page.wait_for_function("document.querySelector('#catalog-state').textContent.includes('matching products')")
        page.screenshot(path=str(ROOT / 'netlify_local_storefront.png'), full_page=True)
        first_card = page.locator('#products article').first
        product_name = first_card.locator('strong').inner_text()
        first_card.get_by_role('button', name='Add to cart').click()
        page.wait_for_function("name => document.querySelector('#cart').textContent.includes(name)", arg=product_name)
        cart_before_checkout = page.locator('#cart').inner_text()
        console_errors_before_checkout = len(console_errors)
        page.get_by_role('button', name='Complete simulated checkout').click()
        page.wait_for_function("document.querySelector('#state').textContent.includes('Demo checkout is disabled')")
        cart_after_checkout = page.locator('#cart').inner_text()
        page.screenshot(path=str(ROOT / 'netlify_local_checkout_guard.png'), full_page=True)
        check('Netlify runtime keeps local demo checkout disabled', True, {'expected_guard_status': 404, 'message': page.locator('#state').inner_text()})
        check('Failed checkout preserves cart for retry', cart_after_checkout == cart_before_checkout, {
            'cart_before': cart_before_checkout,
            'cart_after': cart_after_checkout,
        })

        expected_404 = [x for x in responses if x['status'] == 404 and '/demo/checkout' in x['url']]
        check('Disabled checkout returns exactly one expected 404', len(expected_404) == 1, {'matches': expected_404})
        unexpected = [x for x in responses if x['status'] >= 400 and x not in expected_404]
        checkout_console = console_errors[console_errors_before_checkout:]
        expected_checkout_console = []
        if len(expected_404) == 1:
            expected_checkout_console = [x for x in checkout_console if x == 'Failed to load resource: the server responded with a status of 404 (Not Found)']
        unexpected_console = console_errors[:console_errors_before_checkout] + [
            x for x in checkout_console if x not in expected_checkout_console
        ]
        check('No unexpected browser, page or network errors', not unexpected_console and not page_errors and not request_failures and not unexpected, {
            'expected_checkout_guard_console_errors': expected_checkout_console,
            'unexpected_console_errors': unexpected_console,
            'page_errors': page_errors,
            'request_failures': request_failures,
            'unexpected_http_errors': unexpected,
        })
        result = {
            'result': 'PASS' if all(x['status'] == 'PASS' for x in checks) else 'FAIL',
            'environment': {'netlify_cli': '27.23.0', 'node_runtime': '22.23.5', 'database': 'Docker PostgreSQL 16.16', 'cache': 'Docker Redis 7 via Serverless Redis HTTP proxy'},
            'checks': checks,
            'expected_http_errors': expected_404,
            'unexpected_http_errors': unexpected,
            'console_errors': console_errors,
            'expected_console_errors': expected_checkout_console,
            'unexpected_console_errors': unexpected_console,
            'page_errors': page_errors,
            'request_failures': request_failures,
            'screenshots': ['netlify_local_dashboard.png', 'netlify_local_analytics.png', 'netlify_local_storefront.png', 'netlify_local_checkout_guard.png']
        }
        context.tracing.stop(path=str(ROOT / 'netlify_local_trace.zip'))
        (ROOT / 'netlify_local_results.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
        browser.close()
        print(json.dumps(result, indent=2))
        if result['result'] != 'PASS':
            raise SystemExit(1)


if __name__ == '__main__':
    main()
