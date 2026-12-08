-- ================================================================
-- Migration 0003: Refresh 토큰 (auth.md - 1회용 + Rotation + 재사용 감지)
-- ================================================================

CREATE TABLE IF NOT EXISTS refresh_tokens (
    token_id   VARCHAR(36)  PRIMARY KEY,
    user_id    VARCHAR(36)  NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    token_hash CHAR(64)     NOT NULL,
    -- 같은 디바이스의 토큰 체인을 묶는 식별자. 재사용 감지 시 체인 전체 무효화.
    family_id  VARCHAR(36)  NOT NULL,
    parent_id  VARCHAR(36)  DEFAULT NULL,
    user_agent VARCHAR(512) DEFAULT NULL,
    ip         VARCHAR(64)  DEFAULT NULL,
    expires_at TIMESTAMPTZ  NOT NULL,
    used_at    TIMESTAMPTZ  DEFAULT NULL,
    revoked_at TIMESTAMPTZ  DEFAULT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_refresh_token_hash UNIQUE (token_hash)
);
COMMENT ON COLUMN refresh_tokens.token_hash IS 'SHA-256(hex) of refresh token';
COMMENT ON COLUMN refresh_tokens.parent_id IS '직전 토큰(rotation 추적)';
COMMENT ON COLUMN refresh_tokens.used_at IS '회전(또는 철회)된 시각';
COMMENT ON COLUMN refresh_tokens.revoked_at IS '강제 철회된 시각';
CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_family ON refresh_tokens (family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_expires ON refresh_tokens (expires_at);
