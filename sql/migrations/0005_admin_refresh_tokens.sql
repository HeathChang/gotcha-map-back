-- ================================================================
-- Migration 0005: 어드민 전용 refresh 토큰 테이블
--   refresh_tokens 는 users(user_id) FK 로 묶여있어 admin_users.admin_id 를 받지 못한다.
--   user/admin 세션 격리 + 무효화 정책 분리를 위해 별도 테이블을 둔다.
-- ================================================================

CREATE TABLE IF NOT EXISTS admin_refresh_tokens (
    token_id   VARCHAR(36)  PRIMARY KEY,
    admin_id   VARCHAR(36)  NOT NULL REFERENCES admin_users (admin_id) ON DELETE CASCADE,
    token_hash CHAR(64)     NOT NULL,
    family_id  VARCHAR(36)  NOT NULL,
    parent_id  VARCHAR(36)  DEFAULT NULL,
    user_agent VARCHAR(512) DEFAULT NULL,
    ip         VARCHAR(64)  DEFAULT NULL,
    expires_at TIMESTAMPTZ  NOT NULL,
    used_at    TIMESTAMPTZ  DEFAULT NULL,
    revoked_at TIMESTAMPTZ  DEFAULT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_admin_refresh_token_hash UNIQUE (token_hash)
);
COMMENT ON COLUMN admin_refresh_tokens.token_hash IS 'SHA-256(hex)';
CREATE INDEX IF NOT EXISTS idx_admin_refresh_admin ON admin_refresh_tokens (admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_refresh_family ON admin_refresh_tokens (family_id);
CREATE INDEX IF NOT EXISTS idx_admin_refresh_expires ON admin_refresh_tokens (expires_at);
