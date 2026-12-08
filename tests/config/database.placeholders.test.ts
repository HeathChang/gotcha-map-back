import { toPgPlaceholders } from '../../src/config/database';

describe('toPgPlaceholders — `?` → `$n` 변환', () => {
    it('순서대로 번호를 매긴다', () => {
        expect(toPgPlaceholders('SELECT * FROM t WHERE a = ? AND b = ? LIMIT ? OFFSET ?')).toBe(
            'SELECT * FROM t WHERE a = $1 AND b = $2 LIMIT $3 OFFSET $4',
        );
    });

    it('IN (?, ?, ?) 도 변환한다', () => {
        expect(toPgPlaceholders('WHERE id IN (?, ?, ?)')).toBe('WHERE id IN ($1, $2, $3)');
    });

    it('문자열 리터럴과 따옴표 식별자 안의 ? 는 그대로 둔다', () => {
        expect(toPgPlaceholders(`SELECT '?', 'it''s ?', "col?" FROM t WHERE x = ?`)).toBe(
            `SELECT '?', 'it''s ?', "col?" FROM t WHERE x = $1`,
        );
    });

    it('주석 안의 ? 는 그대로 둔다', () => {
        expect(toPgPlaceholders('SELECT 1 -- why?\nWHERE a = ? /* b = ? */ AND c = ?')).toBe(
            'SELECT 1 -- why?\nWHERE a = $1 /* b = ? */ AND c = $2',
        );
    });

    it('달러 인용 본문 안의 ? 는 그대로 둔다', () => {
        expect(toPgPlaceholders('SELECT $$a?b$$, $fn$c?$fn$, ?')).toBe('SELECT $$a?b$$, $fn$c?$fn$, $1');
    });

    it('이미 변환된 $1 은 건드리지 않는다', () => {
        expect(toPgPlaceholders('SELECT $1::text')).toBe('SELECT $1::text');
    });
});
