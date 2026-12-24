import { query, withTransaction } from '../config/database';
import { NotFoundError, ValidationError } from '../utils/errors';
import type {
    AdminContentReportListQuery,
    AdminResolveContentReportInput,
    CreateContentReportInput,
} from '../validators/community.schema';
import { writeAuditLog } from './admin.service';
import type { AuditActor } from './adminTag.service';

type TargetType = CreateContentReportInput['targetType'];
const TARGETS: Record<TargetType, { table: string; id: string }> = {
    review: { table: 'store_reviews', id: 'review_id' },
    stock_post: { table: 'stock_posts', id: 'post_id' },
};

export async function reportContent(userId: string, input: CreateContentReportInput) {
    const { table, id } = TARGETS[input.targetType];
    const rows = await query<Array<{ user_id: string }>>(
        `SELECT user_id FROM ${table} WHERE ${id} = ? AND hidden_at IS NULL`,
        [input.targetId],
    );
    if (rows.length === 0) throw new NotFoundError('글을 찾을 수 없습니다.', 'CONTENT_NOT_FOUND');
    if (rows[0].user_id === userId) {
        throw new ValidationError('내가 쓴 글은 신고할 수 없습니다.', 'CANNOT_REPORT_OWN_CONTENT');
    }
    // 같은 글을 다시 신고해도 성공으로 답한다. 처리 여부는 신고한 사람에게 드러나지 않는다.
    await query(
        `INSERT INTO content_reports (reporter_id, target_type, target_id, reason) VALUES (?, ?, ?, ?)
         ON CONFLICT (reporter_id, target_type, target_id) DO NOTHING`,
        [userId, input.targetType, input.targetId, input.reason],
    );
}

export async function blockUser(userId: string, blockedId: string) {
    if (userId === blockedId) {
        throw new ValidationError('나를 숨길 수 없습니다.', 'CANNOT_BLOCK_SELF');
    }
    const result = await query<{ affectedRows: number }>(
        `INSERT INTO user_blocks (blocker_id, blocked_id)
         SELECT ?, user_id FROM users WHERE user_id = ?
         ON CONFLICT (blocker_id, blocked_id) DO UPDATE SET blocker_id = EXCLUDED.blocker_id`,
        [userId, blockedId],
    );
    if (Number(result.affectedRows) === 0) {
        throw new NotFoundError('사용자를 찾을 수 없습니다.', 'USER_NOT_FOUND');
    }
}

export async function unblockUser(userId: string, blockedId: string) {
    await query('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?', [userId, blockedId]);
}

export async function listBlockedUsers(userId: string) {
    const rows = await query<Array<{ user_id: string; nickname: string; created_at: Date }>>(
        `SELECT u.user_id, u.nickname, b.created_at
           FROM user_blocks b JOIN users u ON u.user_id = b.blocked_id
          WHERE b.blocker_id = ? ORDER BY b.created_at DESC`,
        [userId],
    );
    return rows.map((row) => ({ userId: row.user_id, nickname: row.nickname, blockedAt: row.created_at }));
}

// 관리자 ———————————————————————————————————————————————————————

interface ContentReportRow {
    target_type: TargetType;
    target_id: string;
    report_count: number;
    reasons: string[];
    first_reported_at: Date;
    author_id: string;
    author_nickname: string;
    store_name: string;
    content: string;
    image_urls: string[];
}

/** 신고는 글 단위로 묶어 보여 준다. 여러 명이 신고한 글이 먼저 온다. */
export async function listContentReportsForAdmin(params: AdminContentReportListQuery) {
    const grouped = `
        SELECT target_type, target_id, COUNT(*) AS report_count,
               array_agg(DISTINCT reason::text) AS reasons, MIN(created_at) AS first_reported_at
        FROM content_reports WHERE status = ? GROUP BY target_type, target_id`;
    const joined = `
        FROM (${grouped}) g
        LEFT JOIN store_reviews r ON g.target_type = 'review' AND r.review_id = g.target_id
        LEFT JOIN stock_posts p ON g.target_type = 'stock_post' AND p.post_id = g.target_id
        JOIN users u ON u.user_id = COALESCE(r.user_id, p.user_id)
        JOIN stores s ON s.store_id = COALESCE(r.store_id, p.store_id)`;
    const [counts, rows] = await Promise.all([
        query<Array<{ total: number }>>(`SELECT COUNT(*) AS total ${joined}`, [params.status]),
        query<ContentReportRow[]>(
            `SELECT g.*, u.user_id AS author_id, u.nickname AS author_nickname, s.name AS store_name,
                    COALESCE(r.content, p.product_name) AS content,
                    COALESCE(r.image_urls, p.image_urls) AS image_urls
             ${joined}
             ORDER BY g.report_count DESC, g.first_reported_at ASC LIMIT ? OFFSET ?`,
            [params.status, params.limit, (params.page - 1) * params.limit],
        ),
    ]);
    const total = Number(counts[0]?.total ?? 0);
    return {
        items: rows.map((row) => ({
            targetType: row.target_type,
            targetId: row.target_id,
            reportCount: Number(row.report_count),
            reasons: row.reasons,
            firstReportedAt: row.first_reported_at,
            author: { userId: row.author_id, nickname: row.author_nickname },
            storeName: row.store_name,
            content: row.content,
            imageUrls: row.image_urls,
        })),
        pagination: {
            page: params.page,
            limit: params.limit,
            total,
            totalPages: Math.ceil(total / params.limit),
        },
    };
}

export async function resolveContentReport(input: AdminResolveContentReportInput, actor: AuditActor) {
    const { table, id } = TARGETS[input.targetType];
    const hide = input.action === 'hide';
    await withTransaction(async (conn) => {
        const result = await conn.query<{ affectedRows: number }>(
            `UPDATE content_reports SET status = ?, resolved_by = ?, resolved_at = CURRENT_TIMESTAMP
              WHERE target_type = ? AND target_id = ? AND status = 'pending'`,
            [hide ? 'hidden' : 'dismissed', actor.adminId, input.targetType, input.targetId],
        );
        if (Number(result.affectedRows) === 0) {
            throw new NotFoundError('처리할 신고가 없습니다.', 'CONTENT_REPORT_NOT_FOUND');
        }
        if (hide) {
            await conn.query(
                `UPDATE ${table} SET hidden_at = CURRENT_TIMESTAMP WHERE ${id} = ? AND hidden_at IS NULL`,
                [input.targetId],
            );
        }
    });
    await writeAuditLog({
        adminId: actor.adminId,
        action: `content_report.${input.action}`,
        targetType: input.targetType,
        targetId: input.targetId,
        ip: actor.ip,
        userAgent: actor.userAgent,
    });
}
