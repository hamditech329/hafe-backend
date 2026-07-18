-- HAFE billing/tenant schema (MySQL 8+)
-- Run once against an empty database:
--   mysql -u root -p hafe < db/schema.sql

CREATE DATABASE IF NOT EXISTS hafe CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE hafe;

-- ---------------------------------------------------------------------------
-- Plans (seeded, editable only by a future admin tool — not exposed publicly)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS plans (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  plan_key      VARCHAR(32)  NOT NULL UNIQUE,   -- 'starter' | 'growth' | 'pro'
  name          VARCHAR(64)  NOT NULL,
  price_amount  DECIMAL(10,2) NOT NULL,
  currency      VARCHAR(8)   NOT NULL DEFAULT 'ETB',
  max_tables    INT          NOT NULL,
  sort_order    INT          NOT NULL DEFAULT 0,
  active        TINYINT(1)   NOT NULL DEFAULT 1,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT INTO plans (plan_key, name, price_amount, currency, max_tables, sort_order)
VALUES
  ('starter', 'Starter', 37.00, 'ETB', 6,  1),
  ('growth',  'Growth',  45.00, 'ETB', 10, 2),
  ('pro',     'Pro',     51.00, 'ETB', 15, 3)
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  price_amount = VALUES(price_amount),
  max_tables = VALUES(max_tables),
  sort_order = VALUES(sort_order);

-- ---------------------------------------------------------------------------
-- Restaurants (tenants)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS restaurants (
  id            CHAR(36)     NOT NULL PRIMARY KEY,
  name          VARCHAR(160) NOT NULL,
  slug          VARCHAR(180) NOT NULL UNIQUE,
  phone         VARCHAR(32)  NULL,
  theme         ENUM('light','dark') NOT NULL DEFAULT 'light',
  status        ENUM('pending_payment','trialing','active','past_due','suspended','cancelled')
                NOT NULL DEFAULT 'pending_payment',
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------------------
-- Users (owner + staff, scoped to one restaurant in this slice)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  restaurant_id  CHAR(36)     NOT NULL,
  full_name      VARCHAR(160) NOT NULL,
  email          VARCHAR(190) NOT NULL UNIQUE,
  phone          VARCHAR(32)  NULL,
  password_hash  VARCHAR(255) NOT NULL,
  role           ENUM('owner','staff') NOT NULL DEFAULT 'owner',
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- Subscriptions (one active row per restaurant)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subscriptions (
  id                  CHAR(36)  NOT NULL PRIMARY KEY,
  restaurant_id       CHAR(36)  NOT NULL,
  plan_id             INT       NOT NULL,
  status              ENUM('pending_payment','trialing','active','past_due','suspended','cancelled')
                      NOT NULL DEFAULT 'pending_payment',
  trial_ends_at       DATETIME  NULL,   -- informational 14-day money-back window
  current_period_end  DATETIME  NULL,   -- next renewal due date
  chapa_email         VARCHAR(190) NULL,
  last_tx_ref         VARCHAR(64)  NULL,
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_sub_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_plan FOREIGN KEY (plan_id) REFERENCES plans(id)
);

-- ---------------------------------------------------------------------------
-- Payments (every Chapa attempt, success or failure)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  restaurant_id  CHAR(36)     NOT NULL,
  subscription_id CHAR(36)    NOT NULL,
  tx_ref         VARCHAR(64)  NOT NULL UNIQUE,
  amount         DECIMAL(10,2) NOT NULL,
  currency       VARCHAR(8)   NOT NULL DEFAULT 'ETB',
  status         ENUM('pending','success','failed') NOT NULL DEFAULT 'pending',
  purpose        ENUM('signup','renewal') NOT NULL DEFAULT 'signup',
  raw_payload    JSON NULL,
  paid_at        DATETIME NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pay_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE,
  CONSTRAINT fk_pay_subscription FOREIGN KEY (subscription_id)
    REFERENCES subscriptions(id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- Tables (per restaurant, capped by plan.max_tables)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS restaurant_tables (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  restaurant_id  CHAR(36)     NOT NULL,
  name           VARCHAR(80)  NOT NULL,
  capacity       INT          NOT NULL DEFAULT 2,
  active         TINYINT(1)   NOT NULL DEFAULT 1,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_table_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE
);

CREATE INDEX idx_users_restaurant ON users(restaurant_id);
CREATE INDEX idx_subscriptions_restaurant ON subscriptions(restaurant_id);
CREATE INDEX idx_payments_restaurant ON payments(restaurant_id);
CREATE INDEX idx_tables_restaurant ON restaurant_tables(restaurant_id);

-- Menu categories and items (with an availability toggle per item)
CREATE TABLE IF NOT EXISTS categories (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  restaurant_id  CHAR(36)     NOT NULL,
  name           VARCHAR(120) NOT NULL,
  sort_order     INT          NOT NULL DEFAULT 0,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_cat_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS menu_items (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  restaurant_id  CHAR(36)     NOT NULL,
  category_id    CHAR(36)     NULL,
  name           VARCHAR(160) NOT NULL,
  description    TEXT         NULL,
  price          DECIMAL(10,2) NOT NULL,
  available      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_item_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE,
  CONSTRAINT fk_item_category FOREIGN KEY (category_id)
    REFERENCES categories(id) ON DELETE SET NULL
);

CREATE INDEX idx_categories_restaurant ON categories(restaurant_id);
CREATE INDEX idx_menu_items_restaurant ON menu_items(restaurant_id);

-- Menu categories and items (with an availability toggle per item)
CREATE TABLE IF NOT EXISTS categories (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  restaurant_id  CHAR(36)     NOT NULL,
  name           VARCHAR(120) NOT NULL,
  sort_order     INT          NOT NULL DEFAULT 0,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_cat_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS menu_items (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  restaurant_id  CHAR(36)     NOT NULL,
  category_id    CHAR(36)     NULL,
  name           VARCHAR(160) NOT NULL,
  description    TEXT         NULL,
  price          DECIMAL(10,2) NOT NULL,
  available      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_item_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE,
  CONSTRAINT fk_item_category FOREIGN KEY (category_id)
    REFERENCES categories(id) ON DELETE SET NULL
);

CREATE INDEX idx_categories_restaurant ON categories(restaurant_id);
CREATE INDEX idx_menu_items_restaurant ON menu_items(restaurant_id);

-- Menu categories and items (with an availability toggle per item)
CREATE TABLE IF NOT EXISTS categories (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  restaurant_id  CHAR(36)     NOT NULL,
  name           VARCHAR(120) NOT NULL,
  sort_order     INT          NOT NULL DEFAULT 0,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_cat_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS menu_items (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  restaurant_id  CHAR(36)     NOT NULL,
  category_id    CHAR(36)     NULL,
  name           VARCHAR(160) NOT NULL,
  description    TEXT         NULL,
  price          DECIMAL(10,2) NOT NULL,
  available      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_item_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE,
  CONSTRAINT fk_item_category FOREIGN KEY (category_id)
    REFERENCES categories(id) ON DELETE SET NULL
);

CREATE INDEX idx_categories_restaurant ON categories(restaurant_id);
CREATE INDEX idx_menu_items_restaurant ON menu_items(restaurant_id);

-- Menu categories and items (with an availability toggle per item)
CREATE TABLE IF NOT EXISTS categories (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  restaurant_id  CHAR(36)     NOT NULL,
  name           VARCHAR(120) NOT NULL,
  sort_order     INT          NOT NULL DEFAULT 0,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_cat_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS menu_items (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  restaurant_id  CHAR(36)     NOT NULL,
  category_id    CHAR(36)     NULL,
  name           VARCHAR(160) NOT NULL,
  description    TEXT         NULL,
  price          DECIMAL(10,2) NOT NULL,
  available      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_item_restaurant FOREIGN KEY (restaurant_id)
    REFERENCES restaurants(id) ON DELETE CASCADE,
  CONSTRAINT fk_item_category FOREIGN KEY (category_id)
    REFERENCES categories(id) ON DELETE SET NULL
);

CREATE INDEX idx_categories_restaurant ON categories(restaurant_id);
CREATE INDEX idx_menu_items_restaurant ON menu_items(restaurant_id);
