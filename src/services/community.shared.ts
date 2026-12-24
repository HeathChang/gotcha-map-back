import { query } from '../config/database';

export interface Page {
    page: number;
    limit: number;
}

/** 보는 사람이 차단한 회원의 글을 뺀다. 자리표시자 하나에 보는 사람 ID(비로그인은 빈 문자열)를 넣는다. */
export const NOT_BLOCKED_SQL = (authorColumn: string) =>
    `NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = ? AND b.blocked_id = ${authorColumn})`;

/** 목록과 전체 개수를 같은 조건으로 조회한다. */
export async function paginate<Row, Item>(params: {
    select: string;
    from: string;
    where: string;
    args: unknown[];
    orderBy: string;
    page: Page;
    map: (row: Row) => Item;
}) {
    const { page, limit } = params.page;
    const [counts, rows] = await Promise.all([
        query<Array<{ total: number }>>(
            `SELECT COUNT(*) AS total FROM ${params.from} WHERE ${params.where}`,
            params.args,
        ),
        query<Row[]>(
            `${params.select} WHERE ${params.where} ORDER BY ${params.orderBy} LIMIT ? OFFSET ?`,
            [...params.args, limit, (page - 1) * limit],
        ),
    ]);
    const total = Number(counts[0]?.total ?? 0);
    return {
        items: rows.map(params.map),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
}
