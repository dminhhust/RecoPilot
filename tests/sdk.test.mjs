import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

test('consent withdrawal failure preserves visitor ID and retries after recovery', async () => {
  const source = await readFile(new URL('../frontend/recopilot.js', import.meta.url), 'utf8');
  const distributable = await readFile(new URL('../sdk/tracking/recopilot.js', import.meta.url), 'utf8');
  assert.equal(distributable, source, 'the storefront and distributable SDK copies must stay aligned');
  const local = new Map();
  const session = new Map();
  const storage = map => ({
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key)
  });
  let failNextWithdrawal = true;
  const env = {
    window: {},
    localStorage: storage(local),
    sessionStorage: storage(session),
    crypto: {randomUUID: () => 'test-visitor'},
    clearTimeout,
    setTimeout,
    fetch: async (_url, options) => {
      const body = JSON.parse(options.body);
      if (body.consent === false && failNextWithdrawal) {
        failNextWithdrawal = false;
        return {ok: false, json: async () => ({error: {message: 'temporary service failure'}})};
      }
      return {ok: true, json: async () => ({data: {consent: body.consent}})};
    }
  };
  runInNewContext(source, env);
  const client = new env.window.RecoPilot({apiKey: 'public', visitorId: 'test-visitor'});

  await client.setConsent(true);
  await assert.rejects(client.setConsent(false), /temporary service failure/);
  assert.equal(client.consent, false);
  assert.equal(client.visitor, 'test-visitor');
  assert.equal(env.localStorage.getItem('rp:visitor:public'), 'test-visitor');

  await client.setConsent(false);
  assert.equal(client.visitor, null);
  assert.equal(env.localStorage.getItem('rp:visitor:public'), null);
  await client.setConsent(true);
  assert.equal(client.consent, true);
});
