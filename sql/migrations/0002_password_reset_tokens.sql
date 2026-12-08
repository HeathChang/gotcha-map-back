-- ================================================================
-- Migration 0002: 비밀번호 재설정 토큰
-- auth.md: Refresh/Reset 토큰은 1회용 + rotation. 평문 저장 금지(해시).
-- ================================================================

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token_id   VARCHAR(36) PRIMARY KEY,
    user_id    VARCHAR(36) NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    token_hash CHAR(64)    NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_password_reset_token_hash UNIQUE (token_hash)
);
COMMENT ON COLUMN password_reset_tokens.token_hash IS 'SHA-256(hex) of one-time token';
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires ON password_reset_tokens (expires_at);
