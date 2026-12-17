import { z } from 'zod';

export const filterEnum = z.enum(['FEMALE', 'MALE', 'POPULAR', 'NEW']);
export type Filter = z.infer<typeof filterEnum>;

/** products.min_price/max_price 는 INT(int4). 넘는 값은 DB 오류(500)가 되므로 검증에서 막는다. */
const MAX_PRICE = 2_147_483_647;

const toArray = <T>(val: T | T[] | undefined): T[] | undefined =>
    val === undefined ? undefined : Array.isArray(val) ? val : [val];

export const getProductsQuerySchema = z.object({
    category: z.string().max(100).optional(),
    filter: z
        .union([filterEnum, z.array(filterEnum)])
        .optional()
        .transform(toArray),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    // 'new'는 FE v1 호환을 위한 추가. 내부적으로는 created_at DESC 와 동일.
    sortBy: z.enum(['popular', 'new', 'price_asc', 'price_desc']).optional(),
});
export type GetProductsQuery = z.infer<typeof getProductsQuerySchema>;

export const productDetailQuerySchema = z.object({
    productId: z.string().min(1, 'productId가 필요합니다.'),
});

// FE v1 호환: 클라이언트에 따라 `filter` 또는 `filters` 로 보낸다.
// preprocess 단계에서 두 키를 합쳐 단일 `filters` 배열로 정규화.
export const mainProductsQuerySchema = z.preprocess((raw) => {
    if (raw && typeof raw === 'object') {
        const obj = raw as Record<string, unknown>;
        if (obj.filters === undefined && obj.filter !== undefined) {
            return { filters: obj.filter };
        }
    }
    return raw;
}, z.object({
    filters: z
        .union([filterEnum, z.array(filterEnum)])
        .optional()
        .transform(toArray),
}));

export const searchProductsSchema = z
    .object({
        keyword: z.string().max(200).optional(),
        category: z.string().max(100).optional(),
        filter: z.array(filterEnum).optional(),
        // 가격대: 상품의 [minPrice, maxPrice] 구간이 요청 구간과 겹치면 포함한다.
        minPrice: z.number().int().nonnegative().max(MAX_PRICE).optional(),
        maxPrice: z.number().int().nonnegative().max(MAX_PRICE).optional(),
        // 고른 태그 중 하나라도 달린 상품을 찾는다(OR).
        tagIds: z.array(z.string().max(36).regex(/^[\w-]+$/)).max(20).optional(),
        // true 면 "파는 매장이 있는데 모두 재고 0" 인 상품을 뺀다.
        excludeSoldOut: z.boolean().optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        // service 의 listProducts.resolveOrderBy 가 이미 지원 — 검색 결과 정렬 옵션을 노출.
        sortBy: z.enum(['popular', 'new', 'price_asc', 'price_desc']).optional(),
    })
    .refine(
        (d) => d.minPrice === undefined || d.maxPrice === undefined || d.maxPrice >= d.minPrice,
        { message: 'maxPrice 는 minPrice 이상이어야 합니다.', path: ['maxPrice'] },
    );
export type SearchProductsInput = z.infer<typeof searchProductsSchema>;
