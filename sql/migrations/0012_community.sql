-- ================================================================
-- Migration 0012: 매장 제보, 리뷰, 입고 소식, 신고, 차단
--   사진은 업로드 주소(/uploads/<파일>) 배열을 JSONB 로 둔다.
--   사진 컬럼을 추가하면 src/services/uploadedImage.service.ts 의 사용 중 검사에도 넣는다.
-- ================================================================

-- 문을 닫은 매장은 지우지 않고 숨긴다. 지우면 그 매장의 리뷰와 입고 소식까지 사라진다.
ALTER TABLE stores ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ DEFAULT NULL;
-- 공공데이터의 상가업소번호. 같은 자료를 다시 올려도 중복 등록되지 않게 한다.
ALTER TABLE stores ADD COLUMN IF NOT EXISTS external_id VARCHAR(50) DEFAULT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uk_stores_external_id ON stores (external_id);

CREATE TABLE IF NOT EXISTS store_reports (
    report_id        VARCHAR(36)    PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id          VARCHAR(36)    NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    type             VARCHAR(20)    NOT NULL CHECK (type IN ('new_store', 'correction')),
    store_id         VARCHAR(36)    DEFAULT NULL REFERENCES stores (store_id) ON DELETE SET NULL,
    store_name       VARCHAR(255)   NOT NULL,
    lat              NUMERIC(10, 7) DEFAULT NULL,
    lon              NUMERIC(10, 7) DEFAULT NULL,
    location_hint    VARCHAR(255)   DEFAULT NULL,
    opening_hours    VARCHAR(255)   DEFAULT NULL,
    reason           VARCHAR(20)    DEFAULT NULL
                     CHECK (reason IN ('closed', 'moved', 'hours', 'no_gacha', 'etc')),
    content          VARCHAR(500)   DEFAULT NULL,
    image_urls       JSONB          NOT NULL DEFAULT '[]',
    status           VARCHAR(20)    NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'approved', 'rejected')),
    admin_memo       VARCHAR(255)   DEFAULT NULL,
    resolved_by      VARCHAR(36)    DEFAULT NULL REFERENCES admin_users (admin_id) ON DELETE SET NULL,
    resolved_at      TIMESTAMPTZ    DEFAULT NULL,
    created_at       TIMESTAMPTZ    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON COLUMN store_reports.admin_memo IS '제보한 회원에게 보이는 처리 이유';
CREATE INDEX IF NOT EXISTS idx_store_reports_status ON store_reports (status, created_at);
CREATE INDEX IF NOT EXISTS idx_store_reports_user ON store_reports (user_id);
CREATE INDEX IF NOT EXISTS idx_store_reports_store ON store_reports (store_id);

CREATE TABLE IF NOT EXISTS store_reviews (
    review_id  VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    store_id   VARCHAR(36)  NOT NULL REFERENCES stores (store_id) ON DELETE CASCADE,
    user_id    VARCHAR(36)  NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    rating     SMALLINT     NOT NULL CHECK (rating BETWEEN 1 AND 5),
    content    VARCHAR(500) NOT NULL,
    image_urls JSONB        NOT NULL DEFAULT '[]',
    hidden_at  TIMESTAMPTZ  DEFAULT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_store_review UNIQUE (store_id, user_id)
);
COMMENT ON COLUMN store_reviews.hidden_at IS '신고 처리로 숨긴 시각. NULL=공개';
CREATE INDEX IF NOT EXISTS idx_store_reviews_store ON store_reviews (store_id, created_at);
CREATE INDEX IF NOT EXISTS idx_store_reviews_user ON store_reviews (user_id);
CREATE TRIGGER trg_store_reviews_updated_at BEFORE UPDATE ON store_reviews
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS stock_posts (
    post_id      VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    store_id     VARCHAR(36)  NOT NULL REFERENCES stores (store_id) ON DELETE CASCADE,
    user_id      VARCHAR(36)  NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    product_id   VARCHAR(36)  DEFAULT NULL REFERENCES products (product_id) ON DELETE SET NULL,
    product_name VARCHAR(255) NOT NULL,
    price        INT          DEFAULT NULL CHECK (price > 0),
    seen_on      DATE         NOT NULL,
    image_urls   JSONB        NOT NULL DEFAULT '[]',
    hidden_at    TIMESTAMPTZ  DEFAULT NULL,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON COLUMN stock_posts.product_id IS 'NULL=목록에 없는 상품. 이름만 적은 경우';
CREATE INDEX IF NOT EXISTS idx_stock_posts_store ON stock_posts (store_id, seen_on);
CREATE INDEX IF NOT EXISTS idx_stock_posts_product ON stock_posts (product_id, seen_on);
CREATE INDEX IF NOT EXISTS idx_stock_posts_user ON stock_posts (user_id);

CREATE TABLE IF NOT EXISTS content_reports (
    report_id   VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    reporter_id VARCHAR(36)  NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    target_type VARCHAR(20)  NOT NULL CHECK (target_type IN ('review', 'stock_post')),
    target_id   VARCHAR(36)  NOT NULL,
    reason      VARCHAR(20)  NOT NULL
                CHECK (reason IN ('abuse', 'spam', 'false_info', 'privacy', 'etc')),
    status      VARCHAR(20)  NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'hidden', 'dismissed')),
    resolved_by VARCHAR(36)  DEFAULT NULL REFERENCES admin_users (admin_id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ  DEFAULT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_content_report UNIQUE (reporter_id, target_type, target_id)
);
CREATE INDEX IF NOT EXISTS idx_content_reports_status ON content_reports (status, created_at);
CREATE INDEX IF NOT EXISTS idx_content_reports_target ON content_reports (target_type, target_id);

CREATE TABLE IF NOT EXISTS user_blocks (
    blocker_id VARCHAR(36) NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    blocked_id VARCHAR(36) NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (blocker_id, blocked_id),
    CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks (blocked_id);

-- 매장 관리자(점주) 계정 신청. 로그인 없이 받는다. 연락처가 있으므로 처리하고 30일이 지나면 지운다.
CREATE TABLE IF NOT EXISTS store_owner_applications (
    application_id  VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    store_id        VARCHAR(36)  DEFAULT NULL REFERENCES stores (store_id) ON DELETE SET NULL,
    store_name      VARCHAR(255) NOT NULL,
    applicant_name  VARCHAR(50)  NOT NULL,
    phone           VARCHAR(20)  NOT NULL,
    email           VARCHAR(255) NOT NULL,
    business_number VARCHAR(10)  DEFAULT NULL,
    message         VARCHAR(500) DEFAULT NULL,
    status          VARCHAR(20)  NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'approved', 'rejected')),
    admin_memo      VARCHAR(255) DEFAULT NULL,
    resolved_by     VARCHAR(36)  DEFAULT NULL REFERENCES admin_users (admin_id) ON DELETE SET NULL,
    resolved_at     TIMESTAMPTZ  DEFAULT NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON COLUMN store_owner_applications.store_id IS 'NULL=등록되지 않은 매장. 이름만 적은 경우';
CREATE INDEX IF NOT EXISTS idx_owner_applications_status ON store_owner_applications (status, created_at);
