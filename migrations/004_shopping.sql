CREATE TABLE IF NOT EXISTS buyer_shopping (
  buyer_id TEXT PRIMARY KEY REFERENCES buyers(id),
  cart TEXT NOT NULL DEFAULT '[]',
  saved TEXT NOT NULL DEFAULT '[]',
  visitors TEXT NOT NULL DEFAULT '{}',
  revision INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS events_by_shopper ON interaction_events(store_id,customer_id,occurred_at);
