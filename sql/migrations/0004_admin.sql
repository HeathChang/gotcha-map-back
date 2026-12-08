-- ================================================================
-- Migration 0004: 어드민(백오피스) — admin_users, audit_logs, inquiries.answered_by_admin_id
-- 관련 비전 (gachamap-admin/.ruler/vision.md §4 v1 In Scope, §6, §7 보안)
-- ================================================================

CREATE TABLE IF NOT EXISTS admin_users (
    admin_id     VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    email        CITEXT       NOT NULL,
    password     VARCHAR(255) NOT NULL,
    name         VARCHAR(50)  NOT NULL,
    role         VARCHAR(20)  NOT NULL,
    admin_status SMALLINT     NOT NULL DEFAULT 1,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_admin_users_email UNIQUE (email),
    CONSTRAINT chk_admin_users_role CHECK (role IN ('super_admin', 'content_manager', 'support_staff'))
);
COMMENT ON COLUMN admin_users.password IS 'bcrypt hash';
COMMENT ON COLUMN admin_users.admin_status IS '1=활성, 0=비활성';
CREATE INDEX IF NOT EXISTS idx_admin_users_status ON admin_users (admin_status);
CREATE TRIGGER trg_admin_users_updated_at BEFORE UPDATE ON admin_users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 어드민 쓰기 작업 감사 로그 (vision §3 성공기준: mutation 100% 기록)
CREATE TABLE IF NOT EXISTS admin_audit_logs (
    audit_id    VARCHAR(36)  PRIMARY KEY DEFAULT gen_random_uuid()::text,
    admin_id    VARCHAR(36)  NOT NULL REFERENCES admin_users (admin_id) ON DELETE RESTRICT,
    action      VARCHAR(64)  NOT NULL,
    target_type VARCHAR(32)  NOT NULL,
    target_id   VARCHAR(36)  NOT NULL,
    diff        JSONB        DEFAULT NULL,
    ip          VARCHAR(64)  DEFAULT NULL,
    user_agent  VARCHAR(512) DEFAULT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON COLUMN admin_audit_logs.action IS '예: inquiry.answer';
COMMENT ON COLUMN admin_audit_logs.target_type IS '예: inquiry, product, store';
COMMENT ON COLUMN admin_audit_logs.diff IS '{ before: {...}, after: {...} }';
CREATE INDEX IF NOT EXISTS idx_audit_admin ON admin_audit_logs (admin_id);
CREATE INDEX IF NOT EXISTS idx_audit_target ON admin_audit_logs (target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_audit_logs (created_at);

-- 문의 답변자 추적: inquiries 에 admin FK 추가
ALTER TABLE inquiries
    ADD COLUMN answered_by_admin_id VARCHAR(36) DEFAULT NULL;

ALTER TABLE inquiries
    ADD CONSTRAINT fk_inquiries_admin
    FOREIGN KEY (answered_by_admin_id) REFERENCES admin_users (admin_id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_inquiries_admin ON inquiries (answered_by_admin_id);
