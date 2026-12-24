import { withTransaction, query } from '../config/database';
import {
    importProductRowSchema,
    importStoreRowSchema,
    type AdminBulkImportInput,
    type ImportProductRow,
    type ImportStoreRow,
} from '../validators/bulkImport.schema';
import { writeAuditLog } from './admin.service';
import type { AuditActor } from './adminTag.service';

export interface ImportRowResult {
    /** 보낸 배열에서의 순서(1부터). */
    row: number;
    name: string;
    status: 'new' | 'duplicate' | 'error';
    message?: string;
}

/** 이 거리 안에 이름이 같은 매장이 있으면 같은 매장으로 본다. */
const SAME_STORE_METERS = 50;

const normalize = (text: string) => text.toLowerCase().replace(/[\s()[\]·.,&-]/g, '');

function metersBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
    const dy = (a.lat - b.lat) * 111_000;
    const dx = (a.lon - b.lon) * 111_000 * Math.cos((a.lat * Math.PI) / 180);
    return Math.hypot(dx, dy);
}

/** 줄마다 검증하고 중복을 가려, 등록할 줄과 결과를 나눈다. */
function classify<Row>(
    rows: unknown[],
    parse: (row: unknown) => { ok: true; value: Row } | { ok: false; message: string },
    nameOf: (row: Row) => string,
    findDuplicate: (row: Row, accepted: Row[]) => string | null,
): { accepted: Row[]; results: ImportRowResult[] } {
    const accepted: Row[] = [];
    const results = rows.map((raw, index): ImportRowResult => {
        const parsed = parse(raw);
        if (!parsed.ok) {
            const name = (raw as { name?: unknown } | null)?.name;
            return {
                row: index + 1,
                name: typeof name === 'string' ? name : '',
                status: 'error',
                message: parsed.message,
            };
        }
        const name = nameOf(parsed.value);
        const duplicate = findDuplicate(parsed.value, accepted);
        if (duplicate) return { row: index + 1, name, status: 'duplicate', message: duplicate };
        accepted.push(parsed.value);
        return { row: index + 1, name, status: 'new' };
    });
    return { accepted, results };
}

const summarize = (results: ImportRowResult[], dryRun: boolean) => ({
    dryRun,
    newCount: results.filter((r) => r.status === 'new').length,
    duplicateCount: results.filter((r) => r.status === 'duplicate').length,
    errorCount: results.filter((r) => r.status === 'error').length,
    results,
});

export async function importStores(input: AdminBulkImportInput, actor: AuditActor) {
    const existing = (
        await query<Array<{ name: string; lat: string; lon: string; external_id: string | null }>>(
            'SELECT name, lat, lon, external_id FROM stores',
        )
    ).map((s) => ({ name: s.name, lat: Number(s.lat), lon: Number(s.lon), externalId: s.external_id }));

    const { accepted, results } = classify<ImportStoreRow>(
        input.rows,
        (row) => {
            const parsed = importStoreRowSchema.safeParse(row);
            return parsed.success
                ? { ok: true, value: parsed.data }
                : { ok: false, message: parsed.error.issues[0].message };
        },
        (row) => row.name,
        (row, before) => {
            const isSame = (s: { name: string; lat: number; lon: number; externalId?: string | null }) =>
                (!!row.externalId && s.externalId === row.externalId) ||
                (normalize(s.name) === normalize(row.name) && metersBetween(s, row) < SAME_STORE_METERS);
            if (existing.some(isSame)) return '이미 등록된 매장';
            if (before.some(isSame)) return '파일 안에 같은 매장이 있음';
            return null;
        },
    );

    if (!input.dryRun && accepted.length > 0) {
        await withTransaction(async (conn) => {
            for (const row of accepted) {
                await conn.query(
                    `INSERT INTO stores (name, address, lat, lon, phone, opening_hours, external_id)
                     VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [
                        row.name,
                        row.address,
                        row.lat,
                        row.lon,
                        row.phone ?? null,
                        row.openingHours ?? null,
                        row.externalId ?? null,
                    ],
                );
            }
        });
        await auditImport('store', accepted.map((r) => r.name), actor);
    }
    return summarize(results, input.dryRun);
}

export async function importProducts(input: AdminBulkImportInput, actor: AuditActor) {
    const keyOf = (name: string, manufacturer?: string | null) =>
        `${normalize(name)}|${normalize(manufacturer ?? '')}`;
    const existing = new Set(
        (
            await query<Array<{ product_name: string; product_manufacturer: string | null }>>(
                'SELECT product_name, product_manufacturer FROM products',
            )
        ).map((p) => keyOf(p.product_name, p.product_manufacturer)),
    );

    const { accepted, results } = classify<ImportProductRow>(
        input.rows,
        (row) => {
            const parsed = importProductRowSchema.safeParse(row);
            return parsed.success
                ? { ok: true, value: parsed.data }
                : { ok: false, message: parsed.error.issues[0].message };
        },
        (row) => row.name,
        (row, before) => {
            const key = keyOf(row.name, row.manufacturer);
            if (existing.has(key)) return '이미 등록된 상품';
            if (before.some((b) => keyOf(b.name, b.manufacturer) === key)) return '파일 안에 같은 상품이 있음';
            return null;
        },
    );

    if (!input.dryRun && accepted.length > 0) {
        await withTransaction(async (conn) => {
            for (const row of accepted) {
                await conn.query(
                    `INSERT INTO products
                        (product_name, product_manufacturer, category, product_info, min_price, max_price)
                     VALUES (?, ?, ?, ?, ?, ?)`,
                    [
                        row.name,
                        row.manufacturer ?? null,
                        row.category ?? null,
                        row.info ?? null,
                        row.price ?? 0,
                        row.price ?? 0,
                    ],
                );
            }
        });
        await auditImport('product', accepted.map((r) => r.name), actor);
    }
    return summarize(results, input.dryRun);
}

async function auditImport(targetType: 'store' | 'product', names: string[], actor: AuditActor) {
    await writeAuditLog({
        adminId: actor.adminId,
        action: `${targetType}.import`,
        targetType,
        targetId: 'bulk',
        diff: { after: { count: names.length, names } },
        ip: actor.ip,
        userAgent: actor.userAgent,
    });
}
