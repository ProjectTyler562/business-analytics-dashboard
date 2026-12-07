-- 003_ai_usage.sql
-- One row per call to the AI, used for rate limits and the daily cost cap.
--
-- Design notes:
-- * A row is written *before* the AI is called (a reservation), then updated
--   with the real token counts and cost when the call finishes. Counting
--   reservations means a burst of requests can't slip past the limit while
--   earlier calls are still running.
-- * client_key is a shortened SHA-256 of the visitor's IP address, never the
--   address itself. It is only used to count requests per visitor.
-- * Cached insights don't call the AI, so they never get a row and never count
--   toward a limit.
-- * cost_usd is worked out on the server from the token counts and the
--   model's list price. It's an estimate for the cap, not an invoice.

CREATE TABLE ai_usage (
  id                 SERIAL PRIMARY KEY,
  kind               TEXT          NOT NULL CHECK (kind IN ('insights', 'ask')),
  client_key         TEXT          NOT NULL,
  model              TEXT          NOT NULL,
  input_tokens       INTEGER       NOT NULL DEFAULT 0,
  output_tokens      INTEGER       NOT NULL DEFAULT 0,
  cache_write_tokens INTEGER       NOT NULL DEFAULT 0,
  cache_read_tokens  INTEGER       NOT NULL DEFAULT 0,
  cost_usd           NUMERIC(10,6) NOT NULL DEFAULT 0,
  created_at         TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- Per-visitor counts over the last few minutes / today.
CREATE INDEX ai_usage_client_created_idx ON ai_usage (client_key, created_at);
-- Today's total spend across everyone.
CREATE INDEX ai_usage_created_idx ON ai_usage (created_at);
