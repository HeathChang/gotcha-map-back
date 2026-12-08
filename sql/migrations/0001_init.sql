-- ================================================================
-- Migration 0001: 초기 스키마 (PostgreSQL 13+)
-- ================================================================

-- 이메일은 대소문자를 구분하지 않고 비교/UNIQUE 처리한다(기존 utf8mb4_unicode_ci 동작 유지).
CREATE EXTENSION IF NOT EXISTS citext;

-- MariaDB 의 `ON UPDATE CURRENT_TIMESTAMP` 대체: UPDATE 시 updated_at 자동 갱신.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS users (
    user_id           VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    email             CITEXT       NOT NULL UNIQUE,
    password          VARCHAR(255) NOT NULL,
    nickname          VARCHAR(50)  NOT NULL,
    gender            VARCHAR(1)   DEFAULT NULL CHECK (gender IN ('M', 'F')),
    profile_image_url VARCHAR(512) DEFAULT NULL,
    user_status       SMALLINT     NOT NULL DEFAULT 1,
    user_flag         INT          NOT NULL DEFAULT 0,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON COLUMN users.user_status IS '1=활성, 0=비활성, -1=탈퇴';

CREATE TABLE IF NOT EXISTS tags (
    tag_id        VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    name          VARCHAR(100) NOT NULL,
    relation_type VARCHAR(50)  DEFAULT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_tags_relation ON tags (relation_type);

CREATE TABLE IF NOT EXISTS products (
    product_id           VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    product_name         VARCHAR(255) NOT NULL,
    product_manufacturer VARCHAR(255) DEFAULT NULL,
    product_info         TEXT         DEFAULT NULL,
    category             VARCHAR(100) DEFAULT NULL,
    min_price            INT          NOT NULL DEFAULT 0,
    max_price            INT          NOT NULL DEFAULT 0,
    image_url            VARCHAR(512) DEFAULT NULL,
    view_count           INT          NOT NULL DEFAULT 0,
    is_new               BOOLEAN      NOT NULL DEFAULT FALSE,
    is_popular           BOOLEAN      NOT NULL DEFAULT FALSE,
    gender_target        VARCHAR(3)   NOT NULL DEFAULT 'ALL' CHECK (gender_target IN ('M', 'F', 'ALL')),
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);
CREATE INDEX IF NOT EXISTS idx_products_popular ON products (is_popular);
CREATE INDEX IF NOT EXISTS idx_products_new ON products (is_new);
CREATE INDEX IF NOT EXISTS idx_products_gender ON products (gender_target);

CREATE TABLE IF NOT EXISTS product_images (
    id         VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    product_id VARCHAR(36)  NOT NULL REFERENCES products (product_id) ON DELETE CASCADE,
    image_url  VARCHAR(512) NOT NULL,
    sort_order INT          NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_product_images_product ON product_images (product_id);

CREATE TABLE IF NOT EXISTS product_tags (
    id         VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    product_id VARCHAR(36) NOT NULL REFERENCES products (product_id) ON DELETE CASCADE,
    tag_id     VARCHAR(36) NOT NULL REFERENCES tags (tag_id) ON DELETE CASCADE,
    CONSTRAINT uk_product_tag UNIQUE (product_id, tag_id)
);

CREATE TABLE IF NOT EXISTS stores (
    store_id      VARCHAR(36)    PRIMARY KEY DEFAULT gen_random_uuid()::text,
    name          VARCHAR(255)   NOT NULL,
    address       VARCHAR(500)   NOT NULL,
    lat           NUMERIC(10, 7) NOT NULL,
    lon           NUMERIC(10, 7) NOT NULL,
    phone         VARCHAR(20)    DEFAULT NULL,
    description   TEXT           DEFAULT NULL,
    image_url     VARCHAR(512)   DEFAULT NULL,
    opening_hours VARCHAR(255)   DEFAULT NULL,
    rating        NUMERIC(2, 1)  DEFAULT 0.0,
    created_at    TIMESTAMPTZ    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    TIMESTAMPTZ    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_stores_location ON stores (lat, lon);

CREATE TABLE IF NOT EXISTS store_products (
    id         VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    store_id   VARCHAR(36) NOT NULL REFERENCES stores (store_id) ON DELETE CASCADE,
    product_id VARCHAR(36) NOT NULL REFERENCES products (product_id) ON DELETE CASCADE,
    price      INT         NOT NULL DEFAULT 0,
    stock      INT         DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_store_product UNIQUE (store_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_store_products_product ON store_products (product_id);

CREATE TABLE IF NOT EXISTS bookmarks (
    bookmark_id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id     VARCHAR(36) NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    target_id   VARCHAR(36) NOT NULL,
    type        VARCHAR(10) NOT NULL CHECK (type IN ('store', 'product')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_user_bookmark UNIQUE (user_id, target_id, type)
);
CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks (user_id);
CREATE INDEX IF NOT EXISTS idx_bookmarks_type ON bookmarks (type);

CREATE TABLE IF NOT EXISTS announcements (
    announce_id VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    title       VARCHAR(255) NOT NULL,
    content     TEXT         NOT NULL,
    is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS inquiries (
    inquiry_id  VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id     VARCHAR(36)  NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    title       VARCHAR(255) NOT NULL,
    content     TEXT         NOT NULL,
    category    VARCHAR(50)  DEFAULT NULL,
    email       VARCHAR(255) DEFAULT NULL,
    status      VARCHAR(20)  NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'processing', 'completed', 'rejected')),
    answer      TEXT         DEFAULT NULL,
    answered_at TIMESTAMPTZ  DEFAULT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_inquiries_user ON inquiries (user_id);
CREATE INDEX IF NOT EXISTS idx_inquiries_status ON inquiries (status);

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON products
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_stores_updated_at BEFORE UPDATE ON stores
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_store_products_updated_at BEFORE UPDATE ON store_products
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_announcements_updated_at BEFORE UPDATE ON announcements
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_inquiries_updated_at BEFORE UPDATE ON inquiries
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
