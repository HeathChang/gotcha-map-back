import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { query, withTransaction, type DbConnection } from '../config/database';
import { env } from '../config/env';
import { UserRow, JwtPayload } from '../types';
import { hashPassword, comparePassword } from '../utils/password';
import { logger } from '../utils/logger';
import { maskEmail } from '../utils/mask';
import { isDuplicateEntryError } from '../utils/dbErrors';
import { sendPasswordResetEmail } from '../utils/mailer';
import { issueTokensForLogin, IssuedTokens } from './tokens.service';
import {
    AuthenticationError,
    ConflictError,
    NotFoundError,
    ValidationError,
} from '../utils/errors';

const RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15분

function hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
}

const PUBLIC_USER_COLUMNS =
    'user_id, email, nickname, gender, profile_image_url, user_status, user_flag, created_at, updated_at';

type PublicUserRow = Omit<UserRow, 'password'>;

function toUserResponse(row: PublicUserRow) {
    return {
        userId: row.user_id,
        email: row.email,
        nickName: row.nickname,
        gender: row.gender,
        profileImageUrl: row.profile_image_url,
        userStatus: row.user_status,
        userFlag: row.user_flag,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

async function findActivePublicById(userId: string): Promise<PublicUserRow | null> {
    const rows = await query<PublicUserRow[]>(
        `SELECT ${PUBLIC_USER_COLUMNS} FROM users WHERE user_id = ? AND user_status = 1`,
        [userId],
    );
    return rows[0] ?? null;
}

export async function signup(email: string, password: string, nickname: string, gender?: string) {
    const hashed = await hashPassword(password);
    const userId = uuidv4();

    try {
        return await withTransaction(async (conn) => {
            await conn.query(
                `INSERT INTO users (user_id, email, password, nickname, gender) VALUES (?, ?, ?, ?, ?)`,
                [userId, email, hashed, nickname, gender ?? null],
            );
            const rows = (await conn.query(
                `SELECT ${PUBLIC_USER_COLUMNS} FROM users WHERE user_id = ?`,
                [userId],
            )) as PublicUserRow[];
            return toUserResponse(rows[0]);
        });
    } catch (err) {
        if (isDuplicateEntryError(err)) {
            throw new ConflictError('이미 사용 중인 이메일입니다.', 'EMAIL_ALREADY_EXISTS');
        }
        throw err;
    }
}

export async function login(
    email: string,
    password: string,
    ctx: { userAgent?: string; ip?: string } = {},
): Promise<{
    token: string;
    accessToken: string;
    accessExpiresInSec: number;
    refreshToken: string;
    refreshExpiresAt: Date;
    user: ReturnType<typeof toUserResponse>;
}> {
    const rows = await query<Array<PublicUserRow & { password: string }>>(
        `SELECT ${PUBLIC_USER_COLUMNS}, password FROM users WHERE email = ? AND user_status = 1`,
        [email],
    );
    if (rows.length === 0) {
        throw new AuthenticationError(
            '이메일 또는 비밀번호가 올바르지 않습니다.',
            'INVALID_CREDENTIALS',
        );
    }

    const user = rows[0];
    const isMatch = await comparePassword(password, user.password);
    if (!isMatch) {
        throw new AuthenticationError(
            '이메일 또는 비밀번호가 올바르지 않습니다.',
            'INVALID_CREDENTIALS',
        );
    }

    const tokens: IssuedTokens = await issueTokensForLogin(
        { userId: user.user_id, email: user.email },
        ctx,
    );
    const { password: _pw, ...publicRow } = user;
    return {
        // 하위 호환: 기존 클라이언트는 `token` 필드를 사용한다.
        token: tokens.accessToken,
        accessToken: tokens.accessToken,
        accessExpiresInSec: tokens.accessExpiresInSec,
        refreshToken: tokens.refreshToken,
        refreshExpiresAt: tokens.refreshExpiresAt,
        user: toUserResponse(publicRow),
    };
}

export async function getUser(userId: string) {
    const row = await findActivePublicById(userId);
    if (!row) throw new NotFoundError('사용자를 찾을 수 없습니다.', 'USER_NOT_FOUND');
    return toUserResponse(row);
}

const WITHDRAWN_NICKNAME = '탈퇴한 회원';
// 업로드 라우트가 저장하는 주소 형식(default.controller.ts). 이 형식일 때만 파일을 지운다.
const UPLOADED_IMAGE_URL = /^\/uploads\/([0-9a-f-]+\.(?:jpg|jpeg|png|gif|webp))$/i;
// profileImageUrl 은 회원이 직접 보내는 값이라 남의 사진이나 배너 주소일 수 있다.
// 이미지 주소를 담는 모든 컬럼을 보고, 다른 곳에서 쓰는 파일은 지우지 않는다. 이미지 컬럼을 추가하면 여기에도 넣는다.
const IMAGE_IN_USE_SQL = `
    SELECT 1 FROM users WHERE strpos(profile_image_url, ?) > 0
    UNION ALL SELECT 1 FROM products WHERE strpos(image_url, ?) > 0
    UNION ALL SELECT 1 FROM product_images WHERE strpos(image_url, ?) > 0
    UNION ALL SELECT 1 FROM stores WHERE strpos(image_url, ?) > 0
    UNION ALL SELECT 1 FROM banners WHERE strpos(image_url, ?) > 0
    UNION ALL SELECT 1 FROM store_product_overrides WHERE strpos(image_url, ?) > 0
    LIMIT 1`;

/**
 * 회원이 더는 쓰지 않는 사진의 파일 이름. 업로드 파일이 아니거나 다른 곳에서 쓰면 null.
 * users 행을 바꾼 뒤 같은 트랜잭션에서 부른다. 바꾸기 전이면 본인 행 때문에 항상 "사용 중"이 된다.
 */
async function findUnusedImage(conn: DbConnection, url: string | null): Promise<string | null> {
    const file = UPLOADED_IMAGE_URL.exec(url ?? '')?.[1];
    if (!file) return null;
    const inUse = await conn.query<unknown[]>(IMAGE_IN_USE_SQL, Array(6).fill(file));
    return inUse.length === 0 ? file : null;
}

/** 파일은 되돌릴 수 없으므로 커밋 뒤에 부른다. 실패해도 요청은 성공으로 둔다. */
async function removeUploadedImage(file: string, userId: string) {
    try {
        await fs.unlink(path.join('uploads', file));
    } catch (err) {
        logger.warn('user.image_unlink_failed', { userId, error: (err as Error).message });
    }
}

/**
 * 회원탈퇴 — 즉시 익명화(개인정보 처리방침 제4조: 탈퇴 시 지체 없이 파기).
 * users 행은 user_id 와 user_status=-1 만 의미 있게 남긴다. 관리자 감사 로그가 user_id 를 가리키기 때문이다.
 *  - 이메일은 user_id 기반 값으로 바꿔 원래 이메일로 다시 가입할 수 있게 한다.
 *  - 비밀번호는 아무도 모르는 값의 해시로 바꾼다(로그인은 user_status=1 조건으로도 이미 막힌다).
 *  - 찜·문의·비밀번호 재설정 토큰·refresh 토큰은 삭제한다.
 *  - 업로드한 프로필 사진 파일은 다른 곳에서 쓰지 않을 때만 커밋 뒤 지운다. 실패해도 탈퇴는 성공으로 둔다.
 */
export async function withdrawUser(userId: string) {
    // bcrypt 는 느리므로 트랜잭션(행 잠금) 밖에서 만든다.
    const unusablePassword = await hashPassword(randomBytes(32).toString('hex'));
    const imageFile = await withTransaction(async (conn) => {
        const rows = (await conn.query(
            `SELECT profile_image_url FROM users WHERE user_id = ? AND user_status = 1 FOR UPDATE`,
            [userId],
        )) as Array<{ profile_image_url: string | null }>;
        if (rows.length === 0) {
            throw new NotFoundError('사용자를 찾을 수 없습니다.', 'USER_NOT_FOUND');
        }
        await conn.query(
            `UPDATE users
                SET user_status = -1,
                    email = ?,
                    password = ?,
                    nickname = ?,
                    gender = NULL,
                    profile_image_url = NULL,
                    updated_at = CURRENT_TIMESTAMP
              WHERE user_id = ?`,
            [`withdrawn-${userId}@deleted.invalid`, unusablePassword, WITHDRAWN_NICKNAME, userId],
        );
        await conn.query(`DELETE FROM bookmarks WHERE user_id = ?`, [userId]);
        await conn.query(`DELETE FROM inquiries WHERE user_id = ?`, [userId]);
        await conn.query(`DELETE FROM password_reset_tokens WHERE user_id = ?`, [userId]);
        await conn.query(`DELETE FROM refresh_tokens WHERE user_id = ?`, [userId]);
        return findUnusedImage(conn, rows[0].profile_image_url);
    });
    if (imageFile) await removeUploadedImage(imageFile, userId);
    logger.warn('user.withdrawn', { userId });
}

/**
 * 회원 정보 수정. 사진을 바꾸거나 지우면(빈 문자열) 이전 사진 파일도 지운다.
 * 남겨 두면 users 행이 가리키지 않아 탈퇴할 때도 지울 수 없다.
 */
export async function updateUser(
    userId: string,
    data: { email?: string; nickname?: string; gender?: string; profileImageUrl?: string },
) {
    let oldImageFile: string | null;
    try {
        oldImageFile = await withTransaction(async (conn) => {
            const rows = await conn.query<Array<{ profile_image_url: string | null }>>(
                `SELECT profile_image_url FROM users WHERE user_id = ? AND user_status = 1 FOR UPDATE`,
                [userId],
            );
            if (rows.length === 0) {
                throw new NotFoundError('사용자를 찾을 수 없습니다.', 'USER_NOT_FOUND');
            }
            await conn.query(
                `UPDATE users SET email = COALESCE(?, email), nickname = COALESCE(?, nickname),
                 gender = COALESCE(?, gender), profile_image_url = COALESCE(?, profile_image_url)
                 WHERE user_id = ?`,
                [data.email, data.nickname, data.gender, data.profileImageUrl, userId],
            );
            if (data.profileImageUrl === undefined) return null;
            // 같은 주소를 다시 보낸 경우는 본인 행이 "사용 중"으로 잡혀 지우지 않는다.
            return findUnusedImage(conn, rows[0].profile_image_url);
        });
    } catch (err) {
        // email 은 UNIQUE — 다른 회원 이메일로 변경 시도 시 UNIQUE 위반(23505). signup 과 동일하게 409 로 변환(500 방지).
        if (isDuplicateEntryError(err)) {
            throw new ConflictError('이미 사용 중인 이메일입니다.', 'EMAIL_ALREADY_EXISTS');
        }
        throw err;
    }
    if (oldImageFile) await removeUploadedImage(oldImageFile, userId);
    return getUser(userId);
}

export async function changePassword(userId: string, oldPassword: string, newPassword: string) {
    const rows = await query<Array<{ password: string }>>(
        'SELECT password FROM users WHERE user_id = ? AND user_status = 1',
        [userId],
    );
    if (rows.length === 0) {
        throw new NotFoundError('사용자를 찾을 수 없습니다.', 'USER_NOT_FOUND');
    }

    const isMatch = await comparePassword(oldPassword, rows[0].password);
    if (!isMatch) {
        throw new ValidationError('기존 비밀번호가 올바르지 않습니다.', 'INVALID_OLD_PASSWORD');
    }

    const hashed = await hashPassword(newPassword);
    await withTransaction(async (conn) => {
        await conn.query('UPDATE users SET password = ? WHERE user_id = ?', [hashed, userId]);
        // X13: 비밀번호가 바뀌면 기존 세션(refresh 체인)을 전부 끊는다.
        // 그러지 않으면 계정 침해 후 비번을 바꿔도 공격자의 refresh 가 최대 14일 살아남는다.
        // (탈퇴·밴은 이미 철회하는데 비번 변경만 빠져 있던 비대칭을 맞춘다.)
        await conn.query(
            'UPDATE refresh_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL',
            [userId],
        );
    });
    logger.info('password.changed.sessions_revoked', { userId });
}

/**
 * 비밀번호 재설정 토큰 발급.
 * 보안: 계정 존재 여부를 응답으로 노출하지 않는다(auth.md). 따라서 호출자 입장에서는
 * 항상 동일한 결과로 보이도록 처리하고, 실제 토큰은 이메일 채널을 통해서만 전달한다.
 */
export async function requestPasswordReset(email: string): Promise<void> {
    const rows = await query<Array<{ user_id: string }>>(
        'SELECT user_id FROM users WHERE email = ? AND user_status = 1',
        [email],
    );
    if (rows.length === 0) {
        // 존재하지 않는 계정 — 응답은 동일하게 처리하되, 운영자는 로그로 식별 가능.
        logger.info('password_reset.request.no_account', { emailMasked: maskEmail(email) });
        return;
    }

    const userId = rows[0].user_id;
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

    await withTransaction(async (conn) => {
        // 동일 사용자의 미사용 토큰을 무효화 — 1회용 + rotation
        await conn.query(
            'UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE user_id = ? AND used_at IS NULL',
            [userId],
        );
        await conn.query(
            `INSERT INTO password_reset_tokens (token_id, user_id, token_hash, expires_at)
             VALUES (?, ?, ?, ?)`,
            [uuidv4(), userId, tokenHash, expiresAt],
        );
    });

    // 이메일로 재설정 코드(=토큰 원문) 발송. SMTP 미설정 시 no-op(로컬/테스트), 실패해도 throw 안 함.
    // 발송을 await 하면 "계정 있음"만 SMTP 왕복(수백 ms)만큼 늦게 응답해 타이밍으로 계정 존재가
    // 새어나간다 → 응답과 분리하고 결과는 비동기로 로깅한다(sendMail 은 절대 throw 하지 않음).
    void sendPasswordResetEmail(email, rawToken, RESET_TOKEN_TTL_MS / 60000).then((sent) => {
        logger.info('password_reset.token.issued', {
            userId,
            emailMasked: maskEmail(email),
            expiresAt: expiresAt.toISOString(),
            mailSent: sent,
            // 평문 토큰은 운영 로그에 남기지 않는다. SMTP 미설정 개발환경에서만 로컬 테스트용으로 노출.
            ...(env.NODE_ENV !== 'production' && !sent ? { devToken: rawToken } : {}),
        });
    }).catch((err: unknown) => {
        // mailer 는 throw 하지 않는 계약이지만, 깨져도 unhandledRejection 으로 새지 않게 막는다.
        logger.error('password_reset.mail_dispatch_failed', {
            userId,
            error: err instanceof Error ? err.message : String(err),
        });
    });
}

export async function confirmPasswordReset(token: string, newPassword: string): Promise<void> {
    const tokenHash = hashToken(token);

    const rows = await query<Array<{ token_id: string; user_id: string; expires_at: Date; used_at: Date | null }>>(
        `SELECT token_id, user_id, expires_at, used_at
         FROM password_reset_tokens
         WHERE token_hash = ?`,
        [tokenHash],
    );

    const record = rows[0];
    const now = Date.now();
    const isInvalid =
        !record ||
        record.used_at !== null ||
        new Date(record.expires_at).getTime() < now;

    if (isInvalid) {
        throw new ValidationError(
            '유효하지 않거나 만료된 토큰입니다.',
            'INVALID_RESET_TOKEN',
        );
    }

    const hashed = await hashPassword(newPassword);

    await withTransaction(async (conn) => {
        const result = (await conn.query(
            `UPDATE password_reset_tokens
             SET used_at = CURRENT_TIMESTAMP
             WHERE token_id = ? AND used_at IS NULL`,
            [record.token_id],
        )) as { affectedRows: number };

        // 1회용 보장: 토큰 사용 처리에 실패하면(동시성 등) 비밀번호 변경도 중단.
        if (Number(result.affectedRows) === 0) {
            throw new ValidationError(
                '유효하지 않거나 만료된 토큰입니다.',
                'INVALID_RESET_TOKEN',
            );
        }

        await conn.query(
            'UPDATE users SET password = ? WHERE user_id = ? AND user_status = 1',
            [hashed, record.user_id],
        );
        // X13: 재설정은 "계정을 잃어버린 상황"의 복구 경로다 — 기존 세션을 반드시 끊는다.
        await conn.query(
            'UPDATE refresh_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL',
            [record.user_id],
        );
    });

    logger.info('password_reset.confirmed', { userId: record.user_id });
}
