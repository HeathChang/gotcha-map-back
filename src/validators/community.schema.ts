import { z } from 'zod';
import { koreaDate } from '../utils/koreaDate';
import { UPLOADED_IMAGE_URL } from '../services/uploadedImage.service';

const id = z.string().trim().min(1).max(36);
// 우리 서버에 올린 사진만 받는다. 외부 주소를 받으면 신고 뒤에도 내용을 바꿔치기할 수 있다.
const images = (max: number) =>
    z
        .array(z.string().regex(UPLOADED_IMAGE_URL, '업로드한 사진만 쓸 수 있습니다.'))
        .max(max, `사진은 최대 ${max}장입니다.`)
        .default([]);
const optionalText = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .optional()
        .transform((v) => v || undefined);
const paging = {
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(20),
};

export const storeContentQuerySchema = z.object({ storeId: id, ...paging });
export type StoreContentQuery = z.infer<typeof storeContentQuerySchema>;

export const myContentQuerySchema = z.object(paging);
export type MyContentQuery = z.infer<typeof myContentQuerySchema>;

const reviewFields = {
    rating: z.number().int().min(1).max(5),
    content: z.string().trim().min(1, '내용을 입력해주세요.').max(500),
    imageUrls: images(5),
};
export const createReviewSchema = z.object({ storeId: id, ...reviewFields });
export type CreateReviewInput = z.infer<typeof createReviewSchema>;
export const updateReviewSchema = z.object(reviewFields);
export type UpdateReviewInput = z.infer<typeof updateReviewSchema>;

/** 입고 소식은 오늘부터 이만큼 전까지만 받고, 가격 비교에도 이 기간만 보여 준다. */
export const STOCK_POST_DAYS = 30;

export const createStockPostSchema = z.object({
    storeId: id,
    productId: id.optional(),
    productName: z.string().trim().min(1, '상품 이름을 입력해주세요.').max(255),
    price: z.number().int().positive().max(1_000_000).optional(),
    seenOn: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, '날짜 형식이 아닙니다.')
        .refine((d) => d <= koreaDate() && d >= koreaDate(STOCK_POST_DAYS), {
            message: `오늘부터 ${STOCK_POST_DAYS}일 전까지만 고를 수 있습니다.`,
        }),
    imageUrls: images(3),
});
export type CreateStockPostInput = z.infer<typeof createStockPostSchema>;

export const CORRECTION_REASONS = ['closed', 'moved', 'hours', 'no_gacha', 'etc'] as const;

export const createStoreReportSchema = z.discriminatedUnion('type', [
    z.object({
        type: z.literal('new_store'),
        storeName: z.string().trim().min(1, '매장 이름을 입력해주세요.').max(255),
        lat: z.number().gte(-90).lte(90),
        lon: z.number().gte(-180).lte(180),
        locationHint: optionalText(255),
        openingHours: optionalText(255),
        imageUrls: images(3),
    }),
    z.object({
        type: z.literal('correction'),
        storeId: id,
        reason: z.enum(CORRECTION_REASONS),
        content: optionalText(500),
    }),
]);
export type CreateStoreReportInput = z.infer<typeof createStoreReportSchema>;

export const createContentReportSchema = z.object({
    targetType: z.enum(['review', 'stock_post']),
    targetId: id,
    reason: z.enum(['abuse', 'spam', 'false_info', 'privacy', 'etc']),
});
export type CreateContentReportInput = z.infer<typeof createContentReportSchema>;

export const blockUserSchema = z.object({ userId: id });

// 관리자 ———————————————————————————————————————————————————————

export const adminStoreReportListQuerySchema = z.object({
    status: z.enum(['pending', 'approved', 'rejected']).default('pending'),
    type: z.enum(['new_store', 'correction']).optional(),
    ...paging,
});
export type AdminStoreReportListQuery = z.infer<typeof adminStoreReportListQuerySchema>;

export const adminResolveStoreReportSchema = z
    .object({
        action: z.enum(['approve', 'reject']),
        memo: optionalText(255),
        /** 새 매장 승인 때 등록할 값. 제보에는 주소가 없으므로 관리자가 확인해 채운다. */
        store: z
            .object({
                name: z.string().trim().min(1).max(255),
                address: z.string().trim().min(1, '주소를 입력해주세요.').max(500),
                lat: z.number().gte(-90).lte(90),
                lon: z.number().gte(-180).lte(180),
                openingHours: optionalText(255),
            })
            .optional(),
        /** 수정 제안 승인 때 매장을 지도에서 숨긴다(폐업, 가챠 기계 없음). */
        closeStore: z.boolean().optional(),
    })
    .refine((d) => d.action === 'approve' || !!d.memo, {
        message: '반영하지 않는 이유를 적어주세요.',
        path: ['memo'],
    });
export type AdminResolveStoreReportInput = z.infer<typeof adminResolveStoreReportSchema>;

export const adminContentReportListQuerySchema = z.object({
    status: z.enum(['pending', 'hidden', 'dismissed']).default('pending'),
    ...paging,
});
export type AdminContentReportListQuery = z.infer<typeof adminContentReportListQuerySchema>;

export const adminResolveContentReportSchema = z.object({
    targetType: z.enum(['review', 'stock_post']),
    targetId: id,
    action: z.enum(['hide', 'dismiss']),
});
export type AdminResolveContentReportInput = z.infer<typeof adminResolveContentReportSchema>;
