import { adminResolveOwnerApplicationSchema, createOwnerApplicationSchema } from '../../src/validators/ownerApplication.schema';

const base = { storeName: '가챠샵', applicantName: '김점주', phone: '010-1234-5678', email: 'a@b.co', agreed: true };

describe('점주 신청', () => {
    it('하이픈과 공백을 빼고 저장한다', () => {
        const parsed = createOwnerApplicationSchema.parse({ ...base, businessNumber: '123-45-67890' });
        expect(parsed).toMatchObject({ phone: '01012345678', businessNumber: '1234567890' });
    });
    it('사업자등록번호는 비워도 되지만 틀린 값은 안 된다', () => {
        expect(createOwnerApplicationSchema.parse({ ...base, businessNumber: '' }).businessNumber).toBeUndefined();
        expect(createOwnerApplicationSchema.safeParse({ ...base, businessNumber: '123' }).success).toBe(false);
    });
    it.each([{ agreed: false }, { phone: '1234' }, { email: 'x' }, { storeName: ' ' }])('필수 값이 틀리면 거부: %j', (over) => {
        expect(createOwnerApplicationSchema.safeParse({ ...base, ...over }).success).toBe(false);
    });
    it('승인에는 매장이 필요하고 반려에는 필요 없다', () => {
        expect(adminResolveOwnerApplicationSchema.safeParse({ action: 'approve' }).success).toBe(false);
        expect(adminResolveOwnerApplicationSchema.safeParse({ action: 'reject' }).success).toBe(true);
    });
});
