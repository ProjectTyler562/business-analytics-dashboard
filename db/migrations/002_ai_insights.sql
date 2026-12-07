-- 002_ai_insights.sql
-- Cache and audit trail for AI-generated insights.
--
-- Design notes:
-- * facts_hash is a SHA-256 of the exact verified numbers sent to the model.
--   The same filters on unchanged data produce the same hash, so a cached
--   answer is reused. Any edit to an order or product changes the numbers,
--   changes the hash, and forces a fresh analysis, so the cache can't go stale.
-- * Every response is kept with the facts it was based on, so any insight
--   shown to a user can be traced back to its inputs later.
-- * This table is written only by the server. The AI itself has no write
--   access to anything.

CREATE TABLE ai_insights (
  id              SERIAL PRIMARY KEY,
  facts_hash      TEXT        NOT NULL,
  model           TEXT        NOT NULL,
  filter_snapshot JSONB       NOT NULL,
  facts_json      JSONB       NOT NULL,
  response_json   JSONB       NOT NULL,
  input_tokens    INTEGER,
  output_tokens   INTEGER,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ai_insights_lookup ON ai_insights (facts_hash, model, created_at DESC);
