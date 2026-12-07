-- 001_schema.sql
-- Core tables for a small coffee & tea retailer.
--
--   categories 1──* products 1──* order_items *──1 orders *──1 customers
--
-- Design notes (worth knowing for interviews):
-- * Money is NUMERIC(10,2), never FLOAT, so cents never drift from rounding.
-- * order_items stores unit_price at the time of sale. Changing a product's
--   price later must not rewrite historical revenue.
-- * Foreign keys use ON DELETE RESTRICT: you cannot delete a customer or
--   product that has orders. Products are deactivated (is_active = false)
--   instead. Deleting an order deletes its line items (CASCADE), because a
--   line item has no meaning without its order.
-- * CHECK constraints keep bad data out even if the app has a bug.

CREATE TABLE categories (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE CHECK (length(trim(name)) > 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku          TEXT NOT NULL UNIQUE CHECK (sku ~ '^[A-Z0-9-]{3,20}$'),
  name         TEXT NOT NULL CHECK (length(trim(name)) > 0),
  category_id  INTEGER NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
  price        NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  cost         NUMERIC(10, 2) NOT NULL CHECK (cost >= 0),
  is_active    BOOLEAN NOT NULL DEFAULT true,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE customers (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  first_name  TEXT NOT NULL CHECK (length(trim(first_name)) > 0),
  last_name   TEXT NOT NULL CHECK (length(trim(last_name)) > 0),
  email       TEXT NOT NULL CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  city        TEXT,
  state       CHAR(2),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Emails are unique regardless of case (Ann@x.com = ann@x.com).
CREATE UNIQUE INDEX customers_email_lower_key ON customers (lower(email));

CREATE TABLE orders (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id  INTEGER NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
  order_date   DATE NOT NULL,
  status       TEXT NOT NULL DEFAULT 'completed'
               CHECK (status IN ('pending', 'completed', 'refunded', 'cancelled')),
  channel      TEXT NOT NULL DEFAULT 'online'
               CHECK (channel IN ('online', 'in_store')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id    INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  quantity    INTEGER NOT NULL CHECK (quantity > 0),
  unit_price  NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  unit_cost   NUMERIC(10, 2) NOT NULL CHECK (unit_cost >= 0),
  UNIQUE (order_id, product_id)
);

-- Indexes for the queries the dashboard runs most: filter by date,
-- join items to orders/products, look up a customer's orders.
CREATE INDEX orders_order_date_idx      ON orders (order_date);
CREATE INDEX orders_customer_id_idx     ON orders (customer_id);
CREATE INDEX order_items_order_id_idx   ON order_items (order_id);
CREATE INDEX order_items_product_id_idx ON order_items (product_id);
CREATE INDEX products_category_id_idx   ON products (category_id);
