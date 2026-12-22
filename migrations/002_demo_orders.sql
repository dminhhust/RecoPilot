CREATE TABLE IF NOT EXISTS demo_orders(
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  reference_hash TEXT NOT NULL,
  cart_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('placed','ready','completed','cancelled')),
  currency TEXT NOT NULL,
  total_minor BIGINT NOT NULL CHECK(total_minor >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  tracked INTEGER NOT NULL DEFAULT 0,
  attributed INTEGER NOT NULL DEFAULT 0,
  UNIQUE(store_id,id),
  UNIQUE(store_id,reference_hash)
);
CREATE INDEX IF NOT EXISTS demo_orders_by_store ON demo_orders(store_id,created_at,id);
CREATE TABLE IF NOT EXISTS demo_order_items(
  store_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  unit_minor BIGINT NOT NULL CHECK(unit_minor >= 0),
  quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 100),
  PRIMARY KEY(store_id,order_id,product_id),
  FOREIGN KEY(store_id,order_id) REFERENCES demo_orders(store_id,id),
  FOREIGN KEY(store_id,product_id) REFERENCES products(store_id,id)
);
