import {
    adminResolveStoreReportSchema,
    createReviewSchema,
    createStockPostSchema,
    createStoreReportSchema,
} from '../../src/validators/community.schema';
import { importProductRowSchema, importStoreRowSchema } from '../../src/validators/bulkImport.schema';
import { koreaDate } from '../../src/utils/koreaDate';

const review = { storeId: 's1', rating: 5, content: '좋아요' };
const post = { storeId: 's1', productName: '고양이 우산', seenOn: koreaDate() };

describe('사진 주소', () => {
    it('우리 서버에 올린 사진만 받는다', () => {
        expect(createReviewSchema.safeParse({ ...review, imageUrls: ['/uploads/ab12-cd.jpg'] }).success).toBe(true);
        for (const url of ['https://evil.example/a.jpg', '/uploads/../.env', '/uploads/a.svg']) {
            expect(createReviewSchema.safeParse({ ...review, imageUrls: [url] }).success).toBe(false);
        }
    });
    it('장수 제한: 리뷰 5장, 입고 소식 3장', () => {
        const urls = (n: number) => Array.from({ length: n }, (_, i) => `/uploads/${i}.jpg`);
        expect(createReviewSchema.safeParse({ ...review, imageUrls: urls(5) }).success).toBe(true);
        expect(createReviewSchema.safeParse({ ...review, imageUrls: urls(6) }).success).toBe(false);
        expect(createStockPostSchema.safeParse({ ...post, imageUrls: urls(4) }).success).toBe(false);
    });
});

describe('입고 소식', () => {
    it('오늘부터 30일 전까지만 받는다', () => {
        const ok = (daysAgo: number) => createStockPostSchema.safeParse({ ...post, seenOn: koreaDate(daysAgo) }).success;
        expect([ok(0), ok(30), ok(31), ok(-1)]).toEqual([true, true, false, false]);
    });
    it('가격은 비워 둘 수 있지만 0원은 안 된다', () => {
        expect(createStockPostSchema.safeParse(post).success).toBe(true);
        expect(createStockPostSchema.safeParse({ ...post, price: 0 }).success).toBe(false);
    });
});

describe('제보', () => {
    it('새 매장은 위치가, 수정 제안은 사유가 필요하다', () => {
        expect(createStoreReportSchema.safeParse({ type: 'new_store', storeName: '코너' }).success).toBe(false);
        expect(createStoreReportSchema.safeParse({ type: 'new_store', storeName: '코너', lat: 37.5, lon: 127 }).success).toBe(true);
        expect(createStoreReportSchema.safeParse({ type: 'correction', storeId: 's1' }).success).toBe(false);
        expect(createStoreReportSchema.safeParse({ type: 'correction', storeId: 's1', reason: 'closed' }).success).toBe(true);
    });
    it('반려할 때는 이유가 있어야 한다', () => {
        expect(adminResolveStoreReportSchema.safeParse({ action: 'reject', memo: ' ' }).success).toBe(false);
        expect(adminResolveStoreReportSchema.safeParse({ action: 'reject', memo: '중복' }).success).toBe(true);
    });
});

describe('한꺼번에 등록하는 줄', () => {
    const store = { name: '가챠샵', address: '서울 마포구', lat: '37.55', lon: '126.92' };
    it('빈 좌표를 0으로 바꾸지 않고 오류로 둔다', () => {
        expect(importStoreRowSchema.safeParse(store).success).toBe(true);
        for (const lat of ['', ' ', undefined, 'abc', '0', '137.5']) {
            expect(importStoreRowSchema.safeParse({ ...store, lat }).success).toBe(false);
        }
    });
    it('선택 칸의 빈 값은 없음으로 본다', () => {
        expect(importStoreRowSchema.parse({ ...store, phone: ' ', externalId: '' })).toMatchObject({ phone: undefined, externalId: undefined });
    });
    it('상품 가격의 쉼표와 원 표시를 읽는다', () => {
        expect(importProductRowSchema.parse({ name: 'a', price: '5,000원' }).price).toBe(5000);
        expect(importProductRowSchema.parse({ name: 'a', price: '' }).price).toBeUndefined();
        expect(importProductRowSchema.safeParse({ name: 'a', price: '문의' }).success).toBe(false);
    });
});
