import { query } from '../config/database';
import { ConflictError, NotFoundError, ValidationError } from '../utils/errors';
import type {
    AdminResolveStoreReportInput,
    AdminStoreReportListQuery,
    CreateStoreReportInput,
} from '../validators/community.schema';
import { writeAuditLog } from './admin.service';
import type { AuditActor } from './adminTag.service';
import { paginate, type Page } from './community.shared';
import { createStore, getStore, updateStore } from './store.service';

/** 이 거리 안에 등록된 매장이 있으면 관리자에게 중복 가능성을 알린다. */
const NEARBY_METERS = 50;

interface StoreReportRow {
    report_id: string;
    type: 'new_store' | 'correction';
    store_id: string | null;
    store_name: string;
    lat: string | null;
    lon: string | null;
    location_hint: string | null;
    opening_hours: string | null;
    reason: string | null;
    content: string | null;
    image_urls: string[];
    status: 'pending' | 'approved' | 'rejected';
    admin_memo: string | null;
    created_at: Date;
}

const toStoreReport = (row: StoreReportRow) => ({
    reportId: row.report_id,
    type: row.type,
    storeId: row.store_id,
    storeName: row.store_name,
    lat: row.lat === null ? null : Number(row.lat),
    lon: row.lon === null ? null : Number(row.lon),
    locationHint: row.location_hint,
    openingHours: row.opening_hours,
    reason: row.reason,
    content: row.content,
    imageUrls: row.image_urls,
    status: row.status,
    adminMemo: row.admin_memo,
    createdAt: row.created_at,
});

const COLUMNS = `r.report_id, r.type, r.store_id, r.store_name, r.lat, r.lon, r.location_hint,
    r.opening_hours, r.reason, r.content, r.image_urls, r.status, r.admin_memo, r.created_at`;

export async function createStoreReport(userId: string, input: CreateStoreReportInput) {
    if (input.type === 'correction') {
        const store = await getStore(input.storeId);
        await query(
            `INSERT INTO store_reports (user_id, type, store_id, store_name, reason, content)
             VALUES (?, 'correction', ?, ?, ?, ?)`,
            [userId, store.storeId, store.name, input.reason, input.content ?? null],
        );
        return;
    }
    await query(
        `INSERT INTO store_reports
            (user_id, type, store_name, lat, lon, location_hint, opening_hours, image_urls)
         VALUES (?, 'new_store', ?, ?, ?, ?, ?, ?::jsonb)`,
        [
            userId,
            input.storeName,
            input.lat,
            input.lon,
            input.locationHint ?? null,
            input.openingHours ?? null,
            JSON.stringify(input.imageUrls),
        ],
    );
}

export async function listMyStoreReports(userId: string, page: Page) {
    return paginate<StoreReportRow, ReturnType<typeof toStoreReport>>({
        select: `SELECT ${COLUMNS} FROM store_reports r`,
        from: 'store_reports r',
        where: 'r.user_id = ?',
        args: [userId],
        orderBy: 'r.created_at DESC',
        page,
        map: toStoreReport,
    });
}

// 관리자 ———————————————————————————————————————————————————————

interface AdminStoreReportRow extends StoreReportRow {
    nickname: string;
    nearby_stores: string | null;
    same_reports: number;
}

export async function listStoreReportsForAdmin(params: AdminStoreReportListQuery) {
    // 같은 매장의 같은 사유 제안은 가장 먼저 온 것 하나만 보여 준다. 몇 명이 보냈는지는 sameReportCount 로 알린다.
    const isFirst = `NOT EXISTS (SELECT 1 FROM store_reports e
        WHERE r.type = 'correction' AND e.type = 'correction' AND e.store_id = r.store_id
          AND e.reason = r.reason AND e.status = r.status
          AND (e.created_at, e.report_id) < (r.created_at, r.report_id))`;
    const where = ['r.status = ?', ...(params.type ? ['r.type = ?'] : []), isFirst].join(' AND ');
    const args = [params.status, ...(params.type ? [params.type] : [])];
    return paginate<AdminStoreReportRow, ReturnType<typeof toAdminStoreReport>>({
        // 위도 1도는 약 111km, 경도 1도는 서울에서 약 88km. 중복 확인용이라 근사값으로 충분하다.
        select: `
            SELECT ${COLUMNS}, u.nickname,
                (SELECT string_agg(s.name, ', ') FROM stores s
                  WHERE r.type = 'new_store'
                    AND ABS(s.lat - r.lat) < ${NEARBY_METERS / 111000}
                    AND ABS(s.lon - r.lon) < ${NEARBY_METERS / 88000}) AS nearby_stores,
                (SELECT COUNT(*) FROM store_reports o
                  WHERE o.store_id = r.store_id AND o.reason = r.reason AND o.status = r.status) AS same_reports
            FROM store_reports r
            JOIN users u ON u.user_id = r.user_id`,
        from: 'store_reports r',
        where,
        args,
        orderBy: 'r.created_at ASC',
        page: params,
        map: toAdminStoreReport,
    });
}

const toAdminStoreReport = (row: AdminStoreReportRow) => ({
    ...toStoreReport(row),
    reporterNickname: row.nickname,
    nearbyStores: row.nearby_stores,
    sameReportCount: Number(row.same_reports),
});

export async function resolveStoreReport(
    reportId: string,
    input: AdminResolveStoreReportInput,
    actor: AuditActor,
) {
    const found = await query<StoreReportRow[]>(
        `SELECT ${COLUMNS} FROM store_reports r WHERE r.report_id = ?`,
        [reportId],
    );
    const report = found[0];
    if (!report) throw new NotFoundError('제보를 찾을 수 없습니다.', 'STORE_REPORT_NOT_FOUND');
    const approve = input.action === 'approve';
    if (approve && report.type === 'new_store' && !input.store) {
        throw new ValidationError('등록할 매장 정보가 필요합니다.', 'STORE_REQUIRED');
    }

    // 먼저 상태를 바꿔 자리를 잡는다. 두 관리자가 동시에 승인해도 매장이 두 번 등록되지 않는다.
    // 같은 매장의 같은 사유 수정 제안은 한 번에 처리한다.
    const status = approve ? 'approved' : 'rejected';
    const claimed = await query<Array<{ report_id: string }>>(
        `UPDATE store_reports
            SET status = ?, admin_memo = ?, resolved_by = ?, resolved_at = CURRENT_TIMESTAMP
          WHERE status = 'pending'
            AND (report_id = ? OR (type = 'correction' AND store_id = ? AND reason = ?))
          RETURNING report_id`,
        [status, input.memo ?? null, actor.adminId, reportId, report.store_id, report.reason],
    );
    if (!claimed.some((row) => row.report_id === reportId)) {
        throw new ConflictError('이미 처리된 제보입니다.', 'STORE_REPORT_ALREADY_RESOLVED');
    }

    let storeId = report.store_id;
    try {
        if (approve && report.type === 'new_store' && input.store) {
            storeId = (await createStore(input.store, actor)).storeId;
            await query('UPDATE store_reports SET store_id = ? WHERE report_id = ?', [storeId, reportId]);
        }
        if (approve && report.type === 'correction' && input.closeStore && storeId) {
            await updateStore(storeId, { isClosed: true }, actor);
        }
    } catch (err) {
        await query(
            `UPDATE store_reports SET status = 'pending', admin_memo = NULL, resolved_by = NULL, resolved_at = NULL
              WHERE report_id = ANY(?::text[])`,
            [claimed.map((row) => row.report_id)],
        );
        throw err;
    }

    await writeAuditLog({
        adminId: actor.adminId,
        action: `store_report.${input.action}`,
        targetType: 'store_report',
        targetId: reportId,
        diff: { after: { status, memo: input.memo ?? null, storeId, resolvedCount: claimed.length } },
        ip: actor.ip,
        userAgent: actor.userAgent,
    });
    return { storeId, resolvedCount: claimed.length };
}
