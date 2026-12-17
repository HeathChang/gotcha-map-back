/**
 * 검색 필터(가격대·태그·품절 제외)가 목록과 총개수 쿼리에 같은 조건·같은 순서의 값으로 들어가는지,
 * 정렬에 동점 처리(product_id)가 붙어 페이지가 겹치지 않는지 확인한다.
 */
jest.mock('../../../src/config/database', () => ({
    query: jest.fn(),
    withTransaction: jest.fn(),
}));

import { query } from '../../../src/config/database';
import { searchProducts } from '../../../src/services/product.service';

const mockQuery = query as jest.MockedFunction<typeof query>;

const calls = () => {
    const find = (isCount: boolean) =>
        mockQuery.mock.calls.find(([sql]) => /COUNT\(/i.test(sql) === isCount)!;
    const [countSql, countValues] = find(true);
    const [listSql, listValues] = find(false);
    return { countSql, countValues, listSql, listValues };
};

beforeEach(() => {
    mockQuery.mockReset();
    mockQuery.mockImplementation((async (sql: string) =>
        /COUNT\(/i.test(sql) ? [{ total: 0 }] : []) as never);
});

describe('searchProducts 필터', () => {
    it('모든 조건이 목록·총개수 쿼리에 같은 값 순서로 들어간다', async () => {
        await searchProducts({
            keyword: '산리오',
            minPrice: 5000,
            maxPrice: 9000,
            tagIds: ['tag-001', 'tag-002'],
            excludeSoldOut: true,
            page: 2,
            limit: 10,
        });
        const { countSql, countValues, listSql, listValues } = calls();

        // 태그 배열은 ANY(?) 에 배열 하나로 넘긴다(펼치면 자리 수가 어긋난다).
        expect((countValues as unknown[]).slice(-3)).toEqual([5000, 9000, ['tag-001', 'tag-002']]);
        expect(listValues).toEqual([...(countValues as unknown[]), 10, 10]);
        for (const [sql, values] of [
            [countSql, countValues],
            [listSql, listValues],
        ] as [string, unknown[]][]) {
            expect(sql.match(/\?/g)).toHaveLength(values.length);
            expect(sql).toContain('p.max_price >= ?');
            expect(sql).toContain('p.min_price <= ?');
            expect(sql).toContain('pt.tag_id = ANY(?)');
            expect(sql).toContain('sp.stock IS NULL OR sp.stock > 0');
        }
    });

    it('minPrice 0 도 조건으로 넣고, 빈 태그·excludeSoldOut false 는 무시한다', async () => {
        await searchProducts({ minPrice: 0, tagIds: [], excludeSoldOut: false, page: 1, limit: 20 });
        const { countSql, countValues } = calls();
        expect(countValues).toEqual([0]);
        expect(countSql).not.toContain('product_tags');
        expect(countSql).not.toContain('store_products');
    });

    it.each(['popular', 'new', 'price_asc', 'price_desc', undefined] as const)(
        '정렬 %s 에 product_id 동점 처리가 붙는다',
        async (sortBy) => {
            await searchProducts({ sortBy, page: 1, limit: 20 });
            expect(calls().listSql).toMatch(/ORDER BY p\.\w+ (ASC|DESC), p\.product_id/);
        },
    );
});
