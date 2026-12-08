import { Pool, PoolClient, QueryResult, types } from 'pg';
import { env } from './env';

// COUNT(*) 등 int8(bigint) 결과는 pg 가 문자열로 돌려준다. 이 서비스의 카운트/ID 는
// Number 범위를 넘지 않으므로 숫자로 받는다. (NUMERIC/DECIMAL 은 정밀도 보존을 위해 문자열 유지.)
types.setTypeParser(types.builtins.INT8, (v) => Number(v));

const pgPool = new Pool({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    max: 10,
    connectionTimeoutMillis: 30000,
    ssl: env.DB_SSL ? { rejectUnauthorized: false } : undefined,
});

/** INSERT/UPDATE/DELETE 결과. 서비스 코드가 영향받은 행 수를 확인할 때 쓴다. */
export interface WriteResult {
    affectedRows: number;
}

/**
 * 서비스 코드에서 쓰는 커넥션 인터페이스.
 * SQL 은 `?` 플레이스홀더로 작성하고, 실행 직전에 Postgres 의 `$1, $2 …` 로 변환한다.
 */
export interface DbConnection {
    query<T = unknown>(sql: string, params?: unknown[]): Promise<T>;
    beginTransaction(): Promise<void>;
    commit(): Promise<void>;
    rollback(): Promise<void>;
    release(): void;
}

/**
 * `?` 플레이스홀더를 `$n` 으로 바꾼다. 문자열 리터럴('…'), 따옴표 식별자("…"),
 * 주석(-- …, / * … * /), 달러 인용($$…$$, $tag$…$tag$) 안의 `?` 는 건드리지 않는다.
 */
export function toPgPlaceholders(sql: string): string {
    let out = '';
    let n = 0;
    let i = 0;
    while (i < sql.length) {
        const ch = sql[i];
        const next = sql[i + 1];

        if (ch === "'" || ch === '"') {
            const end = findQuoteEnd(sql, i, ch);
            out += sql.slice(i, end);
            i = end;
        } else if (ch === '-' && next === '-') {
            const nl = sql.indexOf('\n', i);
            const end = nl === -1 ? sql.length : nl;
            out += sql.slice(i, end);
            i = end;
        } else if (ch === '/' && next === '*') {
            const close = sql.indexOf('*/', i + 2);
            const end = close === -1 ? sql.length : close + 2;
            out += sql.slice(i, end);
            i = end;
        } else if (ch === '$' && /[A-Za-z_$]/.test(next ?? '') && !/\w/.test(sql[i - 1] ?? '')) {
            const tagMatch = /^\$[A-Za-z_]*\$/.exec(sql.slice(i));
            if (tagMatch) {
                const tag = tagMatch[0];
                const close = sql.indexOf(tag, i + tag.length);
                const end = close === -1 ? sql.length : close + tag.length;
                out += sql.slice(i, end);
                i = end;
            } else {
                out += ch;
                i += 1;
            }
        } else if (ch === '?') {
            n += 1;
            out += `$${n}`;
            i += 1;
        } else {
            out += ch;
            i += 1;
        }
    }
    return out;
}

function findQuoteEnd(sql: string, start: number, quote: string): number {
    let i = start + 1;
    while (i < sql.length) {
        if (sql[i] === quote) {
            if (sql[i + 1] === quote) {
                i += 2; // '' 또는 "" 이스케이프
                continue;
            }
            return i + 1;
        }
        i += 1;
    }
    return sql.length;
}

/**
 * pg 결과를 서비스 코드가 기대하는 모양으로 맞춘다.
 *  - 행을 돌려주는 문장(SELECT, RETURNING 포함) → 행 배열
 *  - 그 외(INSERT/UPDATE/DELETE/DDL) → { affectedRows }
 * 여러 문장을 한 번에 실행하면(파라미터 없는 마이그레이션) 마지막 결과를 쓴다.
 */
function normalize(result: QueryResult | QueryResult[]): unknown {
    const last = Array.isArray(result) ? result[result.length - 1] : result;
    if (!last) return [];
    if (last.command === 'SELECT' || (last.fields && last.fields.length > 0)) {
        return last.rows;
    }
    return { affectedRows: last.rowCount ?? 0 } satisfies WriteResult;
}

async function run(client: Pool | PoolClient, sql: string, params?: unknown[]): Promise<unknown> {
    // 파라미터가 없으면 변환하지 않는다: 여러 문장을 담은 마이그레이션 파일을 그대로 실행할 수 있다.
    if (!params || params.length === 0) {
        return normalize((await client.query(sql)) as QueryResult | QueryResult[]);
    }
    return normalize(await client.query(toPgPlaceholders(sql), params));
}

function wrap(client: PoolClient): DbConnection {
    return {
        query: async <T>(sql: string, params?: unknown[]) => (await run(client, sql, params)) as T,
        beginTransaction: async () => {
            await client.query('BEGIN');
        },
        commit: async () => {
            await client.query('COMMIT');
        },
        rollback: async () => {
            await client.query('ROLLBACK');
        },
        release: () => client.release(),
    };
}

export async function getConnection(): Promise<DbConnection> {
    return wrap(await pgPool.connect());
}

export async function query<T = unknown>(sql: string, params?: unknown[]): Promise<T> {
    return (await run(pgPool, sql, params)) as T;
}

export async function withTransaction<T>(fn: (conn: DbConnection) => Promise<T>): Promise<T> {
    const conn = await getConnection();
    try {
        await conn.beginTransaction();
        const result = await fn(conn);
        await conn.commit();
        return result;
    } catch (err) {
        try {
            await conn.rollback();
        } catch {
            /* ignore rollback failure */
        }
        throw err;
    } finally {
        conn.release();
    }
}

const pool = {
    getConnection,
    end: () => pgPool.end(),
};

export default pool;
