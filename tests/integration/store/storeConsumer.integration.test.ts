/**
 * 소비자 매장 조회 — 옵션 A 병합(gotcha-map-policy §5) 회귀 방지.
 *  - getStoreGachaList(productId): 가격 비교 = store_products(원본) + 매장 오버라이드(추가본), source 플래그.
 *  - getStoreCatalog(storeId): 매장 취급 상품 = 카탈로그 + 매장 추가본. productId=null 오버라이드는 override_id 를 키로.
 */
jest.mock('../../../src/config/database', () => ({
    query: jest.fn(),
    withTransaction: jest.fn(),
}));

import { query } from '../../../src/config/database';
import { getNearStoreList, getStoreCatalog, getStoreGachaList } from '../../../src/services/store.service';

const mockQuery = query as jest.MockedFunction<typeof query>;

const storeRow = (over: Partial<Record<string, unknown>> = {}) => ({
    store_id: 's1', name: '강남점', address: '서울', lat: 37.5, lon: 127.0,
    phone: null, description: null, image_url: null, opening_hours: null, rating: 4.5,
    created_at: new Date('2026-01-01'), updated_at: new Date('2026-01-01'),
    ...over,
});

beforeEach(() => mockQuery.mockReset());

describe('getStoreGachaList — 가격 비교 옵션 A 병합', () => {
    it('가격 오름차순 통합 정렬 — 최저가가 override(추가본)여도 최상단 + source 플래그', async () => {
        mockQuery
            .mockResolvedValueOnce([storeRow({ store_id: 's1', price: 7000, stock: 3 })] as never)  // catalog(비쌈)
            .mockResolvedValueOnce([storeRow({ store_id: 's2', price: 5000, stock: 1 })] as never)  // override(최저가)
            .mockResolvedValueOnce([] as never);                                                   // 이용자 제보 없음

        const list = (await getStoreGachaList('p1')) as Array<{ source: string; price: number }>;

        expect(list).toHaveLength(2);
        // 구버전(단순 concat)은 catalog 7000 을 먼저 둬 깨졌다. 통합 정렬이면 최저가 override 가 최상단.
        expect(list[0].source).toBe('store');
        expect(list[0].price).toBe(5000);
        expect(list[1].source).toBe('catalog');
        expect(list[1].price).toBe(7000);
    });

    it('동일 가격이면 안정 정렬로 catalog(원본)을 store(추가본)보다 앞에 둔다', async () => {
        mockQuery
            .mockResolvedValueOnce([storeRow({ store_id: 's1', price: 5000, stock: 3 })] as never)  // catalog
            .mockResolvedValueOnce([storeRow({ store_id: 's2', price: 5000, stock: 1 })] as never)  // override(동가)
            .mockResolvedValueOnce([] as never);                                                   // 이용자 제보 없음

        const list = (await getStoreGachaList('p1')) as Array<{ source: string; price: number }>;

        expect(list.map((x) => x.source)).toEqual(['catalog', 'store']);
    });

    it('이용자가 올린 가격은 본 날짜와 함께 source=user 로 섞인다', async () => {
        mockQuery
            .mockResolvedValueOnce([storeRow({ store_id: 's1', price: 5000, stock: 3 })] as never)
            .mockResolvedValueOnce([] as never)
            .mockResolvedValueOnce([storeRow({ store_id: 's3', price: 4000, seen_on: '2026-12-20' })] as never);

        const list = await getStoreGachaList('p1');

        expect(list[0]).toMatchObject({ storeId: 's3', price: 4000, stock: null, source: 'user', seenOn: '2026-12-20' });
        expect(list[1]).toMatchObject({ storeId: 's1', source: 'catalog' });
    });
});

describe('getNearStoreList — 결과 상한(limit)', () => {
    it('limit 지정 시 SQL LIMIT 파라미터로 전달', async () => {
        mockQuery.mockResolvedValueOnce([storeRow({ distance: 1.2 })] as never);
        await getNearStoreList(37.5, 127.0, 5, 200);
        const [sql, args] = mockQuery.mock.calls[0];
        expect(sql).toMatch(/LIMIT \?/);
        expect(args).toEqual([37.5, 127.0, 37.5, 5, 200]);
    });

    it('limit 미지정 시 기본값 100 적용', async () => {
        mockQuery.mockResolvedValueOnce([] as never);
        await getNearStoreList(37.5, 127.0, 5);
        expect(mockQuery.mock.calls[0][1]).toEqual([37.5, 127.0, 37.5, 5, 100]);
    });
});

describe('getStoreCatalog — 매장 취급 상품', () => {
    it('카탈로그 + 매장 추가본, productId=null 오버라이드는 override_id 를 productId 로', async () => {
        mockQuery
            .mockResolvedValueOnce([storeRow()] as never)                                      // getStore 존재 검증
            .mockResolvedValueOnce([
                {
                    product_id: 'p1', product_name: '카탈로그상품', product_manufacturer: null,
                    product_info: null, category: null, image_url: null,
                    is_new: 0, is_popular: 0, gender_target: 'ALL', price: 4200, stock: 5,
                },
            ] as never)                                                                        // catalog JOIN
            .mockResolvedValueOnce([
                {
                    override_id: 'o1', product_id: null, product_name: '매장 한정 신상',
                    product_info: null, image_url: null, price: 9900, stock: 2,
                },
            ] as never);                                                                       // overrides

        const list = (await getStoreCatalog('s1')) as Array<{
            productId: string; productName: string; source: string; minPrice: number;
        }>;

        expect(list).toHaveLength(2);
        expect(list[0]).toMatchObject({ productId: 'p1', source: 'catalog', minPrice: 4200 });
        // productId 가 null 이면 override_id 를 카드 키로 사용
        expect(list[1]).toMatchObject({ productId: 'o1', productName: '매장 한정 신상', source: 'store', minPrice: 9900 });
    });

    it('storeOnly: 매장 신규 상품만 true, 카탈로그와 카탈로그 상품을 덮어쓴 매장 추가본은 false', async () => {
        mockQuery
            .mockResolvedValueOnce([storeRow()] as never)
            .mockResolvedValueOnce([
                {
                    product_id: 'p1', product_name: '카탈로그상품', product_manufacturer: null,
                    product_info: null, category: null, image_url: null,
                    is_new: 0, is_popular: 0, gender_target: 'ALL', price: 4200, stock: 5,
                },
            ] as never)
            .mockResolvedValueOnce([
                { override_id: 'o1', product_id: null, product_name: '매장 한정 신상', product_info: null, image_url: null, price: 9900, stock: 2 },
                { override_id: 'o2', product_id: 'p2', product_name: '매장가 상품', product_info: null, image_url: null, price: 3000, stock: 1 },
            ] as never);

        const list = (await getStoreCatalog('s1')) as Array<{ productId: string; storeOnly: boolean }>;

        expect(list.map((p) => [p.productId, p.storeOnly])).toEqual([
            ['p1', false],
            ['o1', true],
            ['p2', false],
        ]);
    });
});

describe('H5 — 소비자 매장 응답 숫자 정규화(DECIMAL 문자열 방지)', () => {
    it('getNearStoreList: DECIMAL(lat/lon/rating)·계산 distance 를 number 로 반환', async () => {
        // 실 pg 드라이버는 NUMERIC(DECIMAL) 을 문자열로 반환한다(mock 이 숫자면 버그가 가려짐).
        mockQuery.mockResolvedValueOnce([
            storeRow({ lat: '37.4979000', lon: '127.0276000', rating: '4.6', distance: '1.23' }),
        ] as never);

        const [store] = (await getNearStoreList(37.5, 127.0, 5)) as Array<{
            lat: number;
            lon: number;
            rating: number;
            distance: number;
        }>;

        expect(typeof store.lat).toBe('number');
        expect(typeof store.lon).toBe('number');
        expect(typeof store.rating).toBe('number');
        expect(typeof store.distance).toBe('number');
        expect(store.lat).toBeCloseTo(37.4979);
        expect(store.rating).toBe(4.6);
    });
});
