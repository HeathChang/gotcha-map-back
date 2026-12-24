import { z } from 'zod';

const digits = (v: unknown) => (typeof v === 'string' ? v.replace(/[\s-]/g, '') : v);
const optionalText = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .optional()
        .transform((v) => v || undefined);

export const createOwnerApplicationSchema = z.object({
    storeId: z.string().trim().min(1).max(36).optional(),
    storeName: z.string().trim().min(1, '매장 이름을 입력해주세요.').max(255),
    applicantName: z.string().trim().min(1, '이름을 입력해주세요.').max(50),
    phone: z.preprocess(digits, z.string().regex(/^0\d{7,10}$/, '전화번호를 확인해주세요.')),
    email: z.string().trim().email('이메일을 확인해주세요.').max(255),
    businessNumber: z.preprocess(
        (v) => digits(v) || undefined,
        z.string().regex(/^\d{10}$/, '사업자등록번호는 숫자 10자리입니다.').optional(),
    ),
    message: optionalText(500),
    agreed: z.literal(true, { errorMap: () => ({ message: '개인정보 수집에 동의해주세요.' }) }),
});
export type CreateOwnerApplicationInput = z.infer<typeof createOwnerApplicationSchema>;

export const adminOwnerApplicationListQuerySchema = z.object({
    status: z.enum(['pending', 'approved', 'rejected']).default('pending'),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(20),
});
export type AdminOwnerApplicationListQuery = z.infer<typeof adminOwnerApplicationListQuerySchema>;

export const adminResolveOwnerApplicationSchema = z
    .object({
        action: z.enum(['approve', 'reject']),
        /** 승인할 때 맡길 매장. 신청에 매장 ID 가 없으면 관리자가 골라야 한다. */
        storeId: z.string().trim().min(1).max(36).optional(),
        memo: optionalText(255),
    })
    .refine((d) => d.action === 'reject' || !!d.storeId, {
        message: '맡길 매장을 골라주세요.',
        path: ['storeId'],
    });
export type AdminResolveOwnerApplicationInput = z.infer<typeof adminResolveOwnerApplicationSchema>;

export const adminChangeMyPasswordSchema = z.object({
    oldPassword: z.string().min(1).max(128),
    newPassword: z.string().min(8, '비밀번호는 8자 이상이어야 합니다.').max(128),
});
export type AdminChangeMyPasswordInput = z.infer<typeof adminChangeMyPasswordSchema>;
