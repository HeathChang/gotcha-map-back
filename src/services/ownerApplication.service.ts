import { randomInt } from 'node:crypto';
import { query } from '../config/database';
import { ConflictError, NotFoundError } from '../utils/errors';
import type {
    AdminOwnerApplicationListQuery,
    AdminResolveOwnerApplicationInput,
    CreateOwnerApplicationInput,
} from '../validators/ownerApplication.schema';
import { writeAuditLog } from './admin.service';
import { createAdmin } from './adminManagement.service';
import type { AuditActor } from './adminTag.service';
import { paginate } from './community.shared';
import { getStore } from './store.service';

/** 처리한 신청의 연락처를 보관하는 기간. 신청 화면의 안내 문구와 처리방침도 같은 값이다. */
const RETENTION_DAYS = 30;

// 별도 예약 작업이 없어, 신청이 들어오거나 관리자가 목록을 열 때 지난 신청을 지운다.
const purgeOld = () =>
    query(
        `DELETE FROM store_owner_applications
          WHERE status <> 'pending' AND resolved_at < CURRENT_TIMESTAMP - INTERVAL '${RETENTION_DAYS} days'`,
    );

export async function createOwnerApplication(input: CreateOwnerApplicationInput) {
    await purgeOld();
    const storeName = input.storeId ? (await getStore(input.storeId)).name : input.storeName;
    await query(
        `INSERT INTO store_owner_applications
            (store_id, store_name, applicant_name, phone, email, business_number, message)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
            input.storeId ?? null,
            storeName,
            input.applicantName,
            input.phone,
            input.email.toLowerCase(),
            input.businessNumber ?? null,
            input.message ?? null,
        ],
    );
}

interface ApplicationRow {
    application_id: string;
    store_id: string | null;
    store_name: string;
    store_phone: string | null;
    applicant_name: string;
    phone: string;
    email: string;
    business_number: string | null;
    message: string | null;
    status: 'pending' | 'approved' | 'rejected';
    admin_memo: string | null;
    created_at: Date;
}

export async function listOwnerApplications(params: AdminOwnerApplicationListQuery) {
    await purgeOld();
    return paginate({
        select: `
            SELECT a.application_id, a.store_id, a.store_name, s.phone AS store_phone, a.applicant_name,
                   a.phone, a.email, a.business_number, a.message, a.status, a.admin_memo, a.created_at
            FROM store_owner_applications a
            LEFT JOIN stores s ON s.store_id = a.store_id`,
        from: 'store_owner_applications a',
        where: 'a.status = ?',
        args: [params.status],
        orderBy: 'a.created_at ASC',
        page: params,
        map: (row: ApplicationRow) => ({
            applicationId: row.application_id,
            storeId: row.store_id,
            storeName: row.store_name,
            /** 우리가 알고 있는 매장 전화번호. 신청한 사람이 진짜 점주인지 이 번호로 확인한다. */
            storePhone: row.store_phone,
            applicantName: row.applicant_name,
            phone: row.phone,
            email: row.email,
            businessNumber: row.business_number,
            message: row.message,
            status: row.status,
            adminMemo: row.admin_memo,
            createdAt: row.created_at,
        }),
    });
}

// 헷갈리는 글자(0/O, 1/l/I)를 뺀다. 전화나 문자로 불러 주는 임시 비밀번호이기 때문이다.
const PASSWORD_CHARS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
const temporaryPassword = () =>
    Array.from({ length: 12 }, () => PASSWORD_CHARS[randomInt(PASSWORD_CHARS.length)]).join('');

/**
 * 신청 승인 또는 반려. 승인하면 그 매장만 관리하는 member 계정을 만든다.
 * 임시 비밀번호는 이 응답에서만 볼 수 있다. DB 와 감사 로그에는 남지 않는다.
 */
export async function resolveOwnerApplication(
    applicationId: string,
    input: AdminResolveOwnerApplicationInput,
    actor: AuditActor,
) {
    const status = input.action === 'approve' ? 'approved' : 'rejected';
    const claimed = await query<ApplicationRow[]>(
        `UPDATE store_owner_applications
            SET status = ?, admin_memo = ?, resolved_by = ?, resolved_at = CURRENT_TIMESTAMP,
                store_id = COALESCE(?, store_id)
          WHERE application_id = ? AND status = 'pending'
          RETURNING *`,
        [status, input.memo ?? null, actor.adminId, input.storeId ?? null, applicationId],
    );
    const application = claimed[0];
    if (!application) {
        const exists = await query<unknown[]>(
            'SELECT 1 FROM store_owner_applications WHERE application_id = ?',
            [applicationId],
        );
        if (exists.length === 0) throw new NotFoundError('신청을 찾을 수 없습니다.', 'APPLICATION_NOT_FOUND');
        throw new ConflictError('이미 처리된 신청입니다.', 'APPLICATION_ALREADY_RESOLVED');
    }

    let account: { email: string; temporaryPassword: string; storeName: string | null } | null = null;
    if (input.action === 'approve') {
        const password = temporaryPassword();
        try {
            const created = await createAdmin(
                {
                    email: application.email,
                    password,
                    name: application.applicant_name,
                    role: 'member',
                    storeId: input.storeId,
                },
                actor,
            );
            account = { email: created.email, temporaryPassword: password, storeName: created.storeName };
        } catch (err) {
            await query(
                `UPDATE store_owner_applications
                    SET status = 'pending', admin_memo = NULL, resolved_by = NULL, resolved_at = NULL
                  WHERE application_id = ?`,
                [applicationId],
            );
            throw err;
        }
    }

    await writeAuditLog({
        adminId: actor.adminId,
        action: `owner_application.${input.action}`,
        targetType: 'owner_application',
        targetId: applicationId,
        // 연락처는 감사 로그에 남기지 않는다. 신청을 지운 뒤에도 로그에 남기 때문이다.
        diff: { after: { status, storeId: application.store_id, memo: input.memo ?? null } },
        ip: actor.ip,
        userAgent: actor.userAgent,
    });
    return { account };
}
