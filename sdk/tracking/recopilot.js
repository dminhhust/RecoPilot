(function (global) {
  class RecoPilot {
    constructor({ apiBase = '/api/v1', apiKey, visitorId, consent = false } = {}) {
      this.api = apiBase.replace(/\/$/, '');
      this.key = apiKey;
      this.visitor = visitorId || null;
      this.session = null;
      this.consent = false;
      this.queue = [];
      this.timer = null;
      this.ready = Promise.resolve();
      if (consent) this.ready = this.setConsent(true);
    }

    async request(path, data, buyerToken) {
      const response = await fetch(this.api + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': this.key, ...(buyerToken ? {authorization: 'Bearer ' + buyerToken} : {}) },
        body: JSON.stringify(data)
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error?.message || 'Request failed');
      return result.data;
    }

    setConsent(value) {
      const next = this.ready.catch(() => {}).then(() => this.applyConsent(value));
      this.ready = next;
      return next;
    }

    async applyConsent(value) {
      if (value) {
        this.visitor = this.visitor || localStorage.getItem('rp:visitor:' + this.key) || crypto.randomUUID();
        this.session = sessionStorage.getItem('rp:session:' + this.key) || crypto.randomUUID();
        await this.request('/customers/consent', { visitor_id: this.visitor, consent: true });
        localStorage.setItem('rp:visitor:' + this.key, this.visitor);
        sessionStorage.setItem('rp:session:' + this.key, this.session);
        this.consent = true;
        return;
      }
      this.consent = false;
      clearTimeout(this.timer);
      this.queue = [];
      if (this.visitor) await this.request('/customers/consent', { visitor_id: this.visitor, consent: false });
      localStorage.removeItem('rp:visitor:' + this.key);
      sessionStorage.removeItem('rp:session:' + this.key);
      this.visitor = null;
      this.session = null;
    }

    async track(event_type, product_id, metadata = {}) {
      await this.ready;
      if (!this.consent) return null;
      return this.request('/events', {
        event_id: crypto.randomUUID(), visitor_id: this.visitor, session_id: this.session,
        event_type, product_id, metadata
      });
    }

    async enqueue(event_type, product_id, metadata = {}) {
      await this.ready;
      if (!this.consent) return;
      if (this.queue.length >= 500) this.queue.shift();
      this.queue.push({
        event_id: crypto.randomUUID(), visitor_id: this.visitor, session_id: this.session,
        event_type, product_id, metadata, attempts: 0
      });
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush().catch(console.warn), 500);
    }

    async flush() {
      if (!this.consent || !this.queue.length) return;
      const batch = this.queue.splice(0, 100);
      let results;
      try {
        results = await this.request('/events/batch', { events: batch.map(({ attempts, ...event }) => event) });
      } catch (error) {
        results = batch.map(() => ({ error: error.message }));
      }
      const retry = [];
      batch.forEach((event, index) => {
        if (results?.[index]?.error && event.attempts < 2) retry.push({ ...event, attempts: event.attempts + 1 });
      });
      if (this.consent && retry.length) this.queue.unshift(...retry);
      if (this.consent && this.queue.length) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.flush().catch(console.warn), retry.length ? 1000 : 500);
      }
    }

    async recommendations(widget_id, context = {}) {
      await this.ready;
      return this.request('/recommendations', { widget_id, ...context, ...(this.consent ? { visitor_id: this.visitor } : {}) });
    }

    async demoCheckout(order_reference, items, attribution = null, currency, buyerToken) {
      await this.ready.catch(() => {});
      return this.request('/demo/checkout', {
        order_reference, items, currency,
        ...(this.consent ? { attribution, visitor_id: this.visitor, session_id: this.session } : {})
      }, buyerToken);
    }

    view(product_id) { return this.enqueue('product_view', product_id); }
    cart(product_id) { return this.enqueue('add_to_cart', product_id); }
    search(query) { return this.enqueue('search', null, { query }); }
    purchase(product_id, metadata) { return this.track('purchase', product_id, metadata); }
  }
  global.RecoPilot = RecoPilot;
})(window);
