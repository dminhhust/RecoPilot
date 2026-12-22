CREATE TABLE IF NOT EXISTS marketplace_stores(
  store_id TEXT PRIMARY KEY REFERENCES stores(id),
  published INTEGER NOT NULL CHECK(published IN (0,1))
);
INSERT INTO marketplace_stores(store_id,published)
  SELECT id,1 FROM stores WHERE id='uci-demo-store' ON CONFLICT(store_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS buyers(
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS buyer_sessions(
  token_hash TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES buyers(id),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS market_checkouts(
  id TEXT PRIMARY KEY,
  reference_hash TEXT NOT NULL UNIQUE,
  buyer_id TEXT REFERENCES buyers(id),
  cart_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS checkouts_by_buyer ON market_checkouts(buyer_id);
CREATE TABLE IF NOT EXISTS market_order_links(
  checkout_id TEXT NOT NULL REFERENCES market_checkouts(id),
  store_id TEXT NOT NULL,
  store_name TEXT NOT NULL,
  order_id TEXT NOT NULL UNIQUE,
  PRIMARY KEY(checkout_id,store_id),
  FOREIGN KEY(store_id,order_id) REFERENCES demo_orders(store_id,id)
);
