/**
 * 회원 프로필 수정 — 회귀 방지.
 *  - 다른 회원 이메일로 변경 시 DB UNIQUE 위반(23505) → 500 이 아니라 409 ConflictError(EMAIL_ALREADY_EXISTS).
 *  - 사진을 바꾸거나 지우면 이전 사진 파일을 지운다. 다른 곳에서 쓰는 파일과 저장에 실패한 경우는 지우지 않는다.
 */
jest.mock('../../../src/config/database', () => ({
    query: jest.fn(),
    withTransaction: jest.fn(),
}));
jest.mock('node:fs/promises', () => ({
    __esModule: true,
    default: { unlink: jest.fn() },
}));

import fs from 'node:fs/promises';
import path from 'node:path';
import { query, withTransaction } from '../../../src/config/database';
import { updateUser } from '../../../src/services/user.service';
import { ConflictError, NotFoundError } from '../../../src/utils/errors';

const mockQuery = query as jest.MockedFunction<typeof query>;
const mockUnlink = fs.unlink as jest.Mock;

const OLD = '3f1c2a9e-1111-4222-8333-123456789abc.jpg';
const NEW_URL = '/uploads/9a8b7c6d-1111-4222-8333-123456789abc.png';

interface Scenario {
    found?: boolean;
    oldUrl?: string | null;
    usedElsewhere?: boolean;
    updateError?: unknown;
}

/** 트랜잭션 안의 쿼리를 흉내 낸다. 커밋 전에 파일을 지우면 시험이 실패하도록 순서도 본다. */
function setup({ found = true, oldUrl = `/uploads/${OLD}`, usedElsewhere = false, updateError }: Scenario = {}) {
    const connQuery = jest.fn(async (sql: string, _params?: unknown[]): Promise<unknown> => {
        if (/FOR UPDATE/.test(sql)) return found ? [{ profile_image_url: oldUrl }] : [];
        if (/strpos/.test(sql)) return usedElsewhere ? [{ '?column?': 1 }] : [];
        if (updateError) throw updateError;
        return { affectedRows: 1 };
    });
    (withTransaction as unknown as jest.Mock).mockImplementation(
        async (cb: (c: { query: jest.Mock }) => Promise<unknown>) => {
            const result = await cb({ query: connQuery });
            expect(mockUnlink).not.toHaveBeenCalled();
            return result;
        },
    );
    mockQuery.mockResolvedValue([{ user_id: 'u1', email: 'a@b.c', nickname: '앨리스', user_status: 1 }] as never);
    return connQuery;
}

beforeEach(() => {
    jest.clearAllMocks();
    mockUnlink.mockResolvedValue(undefined);
});

describe('updateUser — 오류 처리', () => {
    it('다른 회원 이메일로 변경 시 UNIQUE 위반(23505) → 409 EMAIL_ALREADY_EXISTS, 이전 사진은 그대로', async () => {
        setup({ updateError: { code: '23505' } });

        const error = await updateUser('u1', { email: 'taken@example.com', profileImageUrl: NEW_URL }).catch((e) => e);

        expect(error).toBeInstanceOf(ConflictError);
        expect(error).toMatchObject({ code: 'EMAIL_ALREADY_EXISTS' });
        expect(mockUnlink).not.toHaveBeenCalled();
    });

    it('대상 회원이 없으면 404', async () => {
        setup({ found: false });

        await expect(updateUser('missing', { nickname: '새닉' })).rejects.toBeInstanceOf(NotFoundError);
    });
});

describe('updateUser — 이전 사진 정리', () => {
    it.each([
        ['바꾸면', NEW_URL],
        ['지우면(빈 문자열)', ''],
    ])('사진을 %s 이전 파일을 지운다', async (_name, profileImageUrl) => {
        setup();

        await updateUser('u1', { profileImageUrl });

        expect(mockUnlink).toHaveBeenCalledTimes(1);
        expect(mockUnlink).toHaveBeenCalledWith(path.join('uploads', OLD));
    });

    it('이전 사진을 쓰는지는 회원 행을 바꾼 뒤에 확인한다', async () => {
        const connQuery = setup();

        await updateUser('u1', { profileImageUrl: NEW_URL });

        const order = connQuery.mock.calls.map(([sql]) => (/strpos/.test(sql) ? 'check' : /UPDATE users/.test(sql) ? 'update' : 'lock'));
        expect(order).toEqual(['lock', 'update', 'check']);
    });

    it('닉네임만 바꾸면 사진을 건드리지 않는다', async () => {
        setup();

        await updateUser('u1', { nickname: '새닉' });

        expect(mockUnlink).not.toHaveBeenCalled();
    });

    it('배너나 다른 회원이 쓰는 사진, 같은 사진을 다시 저장한 경우는 지우지 않는다', async () => {
        setup({ usedElsewhere: true });

        await updateUser('u1', { profileImageUrl: NEW_URL });

        expect(mockUnlink).not.toHaveBeenCalled();
    });

    it('이전 사진이 없으면 지울 것도 없다', async () => {
        setup({ oldUrl: null });

        await updateUser('u1', { profileImageUrl: NEW_URL });

        expect(mockUnlink).not.toHaveBeenCalled();
    });

    it('파일 삭제가 실패해도 수정은 성공한다', async () => {
        setup();
        mockUnlink.mockRejectedValueOnce(new Error('ENOENT'));

        await expect(updateUser('u1', { profileImageUrl: NEW_URL })).resolves.toBeDefined();
    });
});
