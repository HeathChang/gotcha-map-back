/**
 * 회원탈퇴(즉시 익명화) — 회귀 방지.
 *  - users 행은 남기되 user_status=-1, 이메일·비밀번호·닉네임·성별·사진을 지운다.
 *  - 찜·문의·재설정 토큰·refresh 토큰을 삭제한다.
 *  - 원래 이메일을 비워 같은 이메일로 재가입할 수 있게 한다.
 *  - 대상이 없거나 이미 탈퇴면 404 NotFound, 아무것도 지우지 않는다.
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
import { withTransaction } from '../../../src/config/database';
import { withdrawUser } from '../../../src/services/user.service';
import { NotFoundError } from '../../../src/utils/errors';

const mockWithTransaction = withTransaction as jest.MockedFunction<typeof withTransaction>;
const mockUnlink = fs.unlink as jest.Mock;

// withTransaction 의 conn 을 모킹해 콜백을 실행한다.
function runTx(connQuery: jest.Mock) {
    (mockWithTransaction as unknown as jest.Mock).mockImplementation(
        async (cb: (c: { query: jest.Mock }) => Promise<unknown>) => cb({ query: connQuery }),
    );
}

function txReturning(profileImageUrl: string | null, imageUsedElsewhere = false) {
    return jest.fn(async (sql: string, _params?: unknown[]): Promise<unknown> => {
        if (/FOR UPDATE/.test(sql)) return [{ profile_image_url: profileImageUrl }];
        if (/strpos/.test(sql)) return imageUsedElsewhere ? [{ '?column?': 1 }] : [];
        return { affectedRows: 1 }; // UPDATE users, DELETE 4건
    });
}

beforeEach(() => jest.clearAllMocks());

describe('withdrawUser — 즉시 익명화', () => {
    it('개인정보 컬럼을 지우고 user_status=-1 로 바꾼다', async () => {
        const connQuery = txReturning(null);
        runTx(connQuery);

        await withdrawUser('u1');

        const [lockSql, lockArgs] = connQuery.mock.calls[0];
        expect(lockSql).toMatch(/FOR UPDATE/);
        expect(lockArgs).toEqual(['u1']);

        const [updateSql, updateArgs] = connQuery.mock.calls[1];
        expect(updateSql).toMatch(/UPDATE users/);
        expect(updateSql).toMatch(/user_status = -1/);
        expect(updateSql).toMatch(/gender = NULL/);
        expect(updateSql).toMatch(/profile_image_url = NULL/);
        const [email, password, nickname, userId] = updateArgs as string[];
        expect(email).toBe('withdrawn-u1@deleted.invalid');
        expect(password).toMatch(/^\$2[aby]\$/); // bcrypt 해시 형식. 원문은 아무도 모른다
        expect(nickname).toBe('탈퇴한 회원');
        expect(userId).toBe('u1');
    });

    it('찜, 문의, 재설정 토큰, refresh 토큰을 삭제한다', async () => {
        const connQuery = txReturning(null);
        runTx(connQuery);

        await withdrawUser('u1');

        expect(connQuery.mock.calls.slice(2)).toEqual([
            ['DELETE FROM bookmarks WHERE user_id = ?', ['u1']],
            ['DELETE FROM inquiries WHERE user_id = ?', ['u1']],
            ['DELETE FROM password_reset_tokens WHERE user_id = ?', ['u1']],
            ['DELETE FROM refresh_tokens WHERE user_id = ?', ['u1']],
        ]);
    });

    it('업로드한 프로필 사진 파일을 지운다', async () => {
        runTx(txReturning('/uploads/3f1c2a9e-1111-4222-8333-123456789abc.jpg'));

        await withdrawUser('u1');

        expect(mockUnlink).toHaveBeenCalledWith(
            path.join('uploads', '3f1c2a9e-1111-4222-8333-123456789abc.jpg'),
        );
    });

    it('배너나 다른 회원이 쓰는 사진이면 파일을 지우지 않는다', async () => {
        const connQuery = txReturning('/uploads/3f1c2a9e-1111-4222-8333-123456789abc.jpg', true);
        runTx(connQuery);

        await withdrawUser('u1');

        const [sql, params] = connQuery.mock.calls.find(([q]) => /strpos/.test(q))!;
        for (const table of ['users', 'products', 'product_images', 'stores', 'banners', 'store_product_overrides']) {
            expect(sql).toContain(`FROM ${table} WHERE`);
        }
        expect(params).toHaveLength((sql.match(/\?/g) ?? []).length);
        expect(mockUnlink).not.toHaveBeenCalled();
    });

    it('업로드 형식이 아닌 사진 주소면 파일을 건드리지 않는다', async () => {
        runTx(txReturning('/uploads/../.env'));

        await withdrawUser('u1');

        expect(mockUnlink).not.toHaveBeenCalled();
    });

    it('사진 삭제가 실패해도 탈퇴는 성공한다', async () => {
        runTx(txReturning('/uploads/3f1c2a9e-1111-4222-8333-123456789abc.png'));
        mockUnlink.mockRejectedValueOnce(new Error('ENOENT'));

        await expect(withdrawUser('u1')).resolves.toBeUndefined();
    });

    it('대상 회원이 없거나 이미 탈퇴면 404, 아무것도 바꾸지 않는다', async () => {
        const connQuery = jest.fn().mockResolvedValueOnce([]);
        runTx(connQuery);

        await expect(withdrawUser('missing')).rejects.toBeInstanceOf(NotFoundError);
        expect(connQuery).toHaveBeenCalledTimes(1);
        expect(mockUnlink).not.toHaveBeenCalled();
    });
});
