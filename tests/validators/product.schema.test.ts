import {
    getProductsQuerySchema,
    searchProductsSchema,
    productDetailQuerySchema,
    mainProductsQuerySchema,
} from '../../src/validators/product.schema';

describe('product.schema', () => {
    describe('getProductsQuerySchema', () => {
        it('applies defaults for page and limit', () => {
            const r = getProductsQuerySchema.parse({});
            expect(r.page).toBe(1);
            expect(r.limit).toBe(20);
            expect(r.filter).toBeUndefined();
        });

        it('coerces string query params to numbers', () => {
            const r = getProductsQuerySchema.parse({ page: '3', limit: '50' });
            expect(r.page).toBe(3);
            expect(r.limit).toBe(50);
        });

        it('normalizes single filter into array', () => {
            const r = getProductsQuerySchema.parse({ filter: 'NEW' });
            expect(r.filter).toEqual(['NEW']);
        });

        it('keeps array filter as-is', () => {
            const r = getProductsQuerySchema.parse({ filter: ['NEW', 'POPULAR'] });
            expect(r.filter).toEqual(['NEW', 'POPULAR']);
        });

        it('rejects invalid filter value', () => {
            expect(getProductsQuerySchema.safeParse({ filter: 'BOGUS' }).success).toBe(false);
        });

        it('rejects invalid sortBy', () => {
            expect(getProductsQuerySchema.safeParse({ sortBy: 'random' }).success).toBe(false);
        });

        it('caps limit at 100', () => {
            expect(getProductsQuerySchema.safeParse({ limit: 200 }).success).toBe(false);
        });
    });

    describe('searchProductsSchema', () => {
        it('accepts only optional fields', () => {
            const r = searchProductsSchema.parse({});
            expect(r.page).toBe(1);
            expect(r.limit).toBe(20);
        });

        it('rejects overly long keyword', () => {
            expect(searchProductsSchema.safeParse({ keyword: 'x'.repeat(201) }).success).toBe(
                false,
            );
        });

        it('가격대·태그·품절 제외 조건을 그대로 통과시킨다', () => {
            const r = searchProductsSchema.parse({
                minPrice: 0,
                maxPrice: 10000,
                tagIds: ['tag-001', 'tag-002'],
                excludeSoldOut: true,
            });
            expect(r).toMatchObject({
                minPrice: 0,
                maxPrice: 10000,
                tagIds: ['tag-001', 'tag-002'],
                excludeSoldOut: true,
            });
        });

        it('새 조건은 모두 선택값이라 안 보내면 undefined 다(기존 앱 호환)', () => {
            const r = searchProductsSchema.parse({ keyword: '산리오' });
            expect(r.minPrice).toBeUndefined();
            expect(r.maxPrice).toBeUndefined();
            expect(r.tagIds).toBeUndefined();
            expect(r.excludeSoldOut).toBeUndefined();
        });

        it('minPrice 와 maxPrice 가 같으면 통과, maxPrice 가 작으면 거절', () => {
            expect(searchProductsSchema.safeParse({ minPrice: 5000, maxPrice: 5000 }).success).toBe(
                true,
            );
            const r = searchProductsSchema.safeParse({ minPrice: 5000, maxPrice: 4999 });
            expect(r.success).toBe(false);
            expect(r.error?.issues[0].path).toEqual(['maxPrice']);
        });

        it.each([
            ['음수 가격', { minPrice: -1 }],
            ['소수 가격', { maxPrice: 1000.5 }],
            ['int4 를 넘는 가격', { maxPrice: 2_147_483_648 }],
            ['빈 태그 ID', { tagIds: [''] }],
            ['태그 ID 에 쓸 수 없는 글자', { tagIds: ['a\u0000'] }],
            ['너무 많은 태그', { tagIds: Array.from({ length: 21 }, (_, i) => `t${i}`) }],
            ['문자열 boolean', { excludeSoldOut: 'false' }],
        ])('rejects %s', (_name, body) => {
            expect(searchProductsSchema.safeParse(body).success).toBe(false);
        });
    });

    describe('productDetailQuerySchema', () => {
        it('requires productId', () => {
            expect(productDetailQuerySchema.safeParse({ productId: 'p1' }).success).toBe(true);
            expect(productDetailQuerySchema.safeParse({}).success).toBe(false);
        });
    });

    describe('mainProductsQuerySchema', () => {
        it('normalizes filters to array', () => {
            expect(mainProductsQuerySchema.parse({ filters: 'NEW' }).filters).toEqual(['NEW']);
            expect(mainProductsQuerySchema.parse({ filters: ['NEW', 'MALE'] }).filters).toEqual([
                'NEW',
                'MALE',
            ]);
            expect(mainProductsQuerySchema.parse({}).filters).toBeUndefined();
        });
    });
});
