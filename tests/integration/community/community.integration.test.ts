/** 제보, 리뷰, 입고 소식, 신고 — 권한과 분기. 실제 SQL 이 아니라 요청이 어디로 가는지를 본다. */
jest.mock('../../../src/config/database', () => ({ query: jest.fn(), withTransaction: jest.fn() }));

import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../../../src/app';
import { env } from '../../../src/config/env';
import { query, withTransaction } from '../../../src/config/database';
import { adminToken } from '../../helpers/adminToken';

const mockQuery = query as jest.MockedFunction<typeof query>;
const BASE = '/api/v1/community';
const user = (id = 'u1') => `Bearer ${jwt.sign({ userId: id, email: 'a@b.c' }, env.JWT_SECRET, { expiresIn: '5m' })}`;
const admin = (role: 'admin' | 'staff' | 'member' = 'staff') => `Bearer ${adminToken(role)}`;
const sqls = () => mockQuery.mock.calls.map(([sql]) => sql);

beforeEach(() => mockQuery.mockReset());

describe('권한', () => {
    it.each([
        ['post', '/reviews'], ['post', '/stock-posts'], ['post', '/store-reports'],
        ['post', '/content-reports'], ['get', '/reviews/mine'], ['get', '/blocks'], ['delete', '/reviews/r1'],
    ] as const)('비로그인은 %s %s 를 쓸 수 없다', async (method, path) => {
        const res = await request(app)[method](`${BASE}${path}`).send({});
        expect(res.status).toBe(401);
        expect(mockQuery).not.toHaveBeenCalled();
    });

    it('리뷰 목록은 비로그인도 보고, 만료된 토큰이면 401 로 갱신을 유도한다', async () => {
        mockQuery.mockResolvedValueOnce([{ total: 0 }] as never).mockResolvedValueOnce([] as never);
        expect((await request(app).get(`${BASE}/reviews?storeId=s1`)).status).toBe(200);

        const expired = jwt.sign({ userId: 'u1' }, env.JWT_SECRET, { expiresIn: -1 });
        const res = await request(app).get(`${BASE}/reviews?storeId=s1`).set('Authorization', `Bearer ${expired}`);
        expect(res.status).toBe(401);
    });

    it('로그인하지 않은 사진 업로드는 파일을 저장하기 전에 막는다', async () => {
        const res = await request(app).post('/api/v1/images').attach('image', Buffer.from('x'), 'a.jpg');
        expect(res.status).toBe(401);
    });

    it('점주는 제보와 신고 관리, 한꺼번에 등록을 쓸 수 없다', async () => {
        for (const path of ['/store-reports', '/content-reports']) {
            expect((await request(app).get(`/api/v1/admin${path}`).set('Authorization', admin('member'))).status).toBe(403);
        }
        const res = await request(app).post('/api/v1/admin/stores/import').set('Authorization', admin('member')).send({ rows: [{}] });
        expect(res.status).toBe(403);
    });
});

describe('쓰기', () => {
    it('욕설이 든 리뷰는 저장하지 않는다', async () => {
        const res = await request(app).post(`${BASE}/reviews`).set('Authorization', user())
            .send({ storeId: 's1', rating: 1, content: '씨발' });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('INAPPROPRIATE_CONTENT');
        expect(mockQuery).not.toHaveBeenCalled();
    });

    it('내가 쓴 글은 신고할 수 없다', async () => {
        mockQuery.mockResolvedValueOnce([{ user_id: 'u1' }] as never);
        const res = await request(app).post(`${BASE}/content-reports`).set('Authorization', user())
            .send({ targetType: 'review', targetId: 'r1', reason: 'spam' });
        expect(res.body.code).toBe('CANNOT_REPORT_OWN_CONTENT');
    });
});

describe('제보 처리', () => {
    const report = { report_id: 'r1', type: 'new_store', store_id: null, reason: null, status: 'pending', image_urls: [] };
    const patch = (body: object) =>
        request(app).patch('/api/v1/admin/store-reports/r1').set('Authorization', admin()).send(body);
    const store = { name: '코너', address: '서울 마포구', lat: 37.5, lon: 127 };

    it('새 매장 승인에는 매장 정보가 필요하다', async () => {
        mockQuery.mockResolvedValueOnce([report] as never);
        expect((await patch({ action: 'approve' })).body.code).toBe('STORE_REQUIRED');
        expect(sqls().some((q) => /UPDATE/.test(q))).toBe(false);
    });

    it('이미 처리된 제보면 409, 매장을 만들지 않는다', async () => {
        mockQuery.mockResolvedValueOnce([report] as never).mockResolvedValueOnce([] as never);
        const res = await patch({ action: 'approve', store });
        expect(res.status).toBe(409);
        expect(sqls().some((q) => /INSERT INTO stores/.test(q))).toBe(false);
    });

    it('매장 등록이 실패하면 제보를 대기 상태로 되돌린다', async () => {
        mockQuery
            .mockResolvedValueOnce([report] as never)
            .mockResolvedValueOnce([{ report_id: 'r1' }] as never)
            .mockRejectedValueOnce(new Error('db down') as never)
            .mockResolvedValue({ affectedRows: 1 } as never);
        expect((await patch({ action: 'approve', store })).status).toBe(500);
        expect(sqls().at(-1)).toMatch(/SET status = 'pending'/);
    });
});

describe('매장 한꺼번에 등록', () => {
    const row = (name: string, over: object = {}) => ({ name, address: '서울 마포구', lat: '37.5500', lon: '126.9200', ...over });
    const post = (body: object) =>
        request(app).post('/api/v1/admin/stores/import').set('Authorization', admin()).send(body);
    const rows = [
        row('새 가챠샵'),
        row('우주 가챠', { lat: '37.5601' }),                    // 이름 같고 11m 거리: 이미 있음
        row('우주가챠', { lat: '37.6000' }),                     // 이름 같지만 다른 지점
        row('이름 바뀐 곳', { externalId: 'MA1', lat: '37.7' }), // 번호가 같음
        row('새가챠샵'),                                         // 파일 안 중복
        row('좌표 없음', { lat: '' }),
    ];

    beforeEach(() => {
        mockQuery.mockResolvedValue([
            { name: '우주가챠', lat: '37.5600000', lon: '126.9200000', external_id: null },
            { name: '옛 이름', lat: '37.0', lon: '127.0', external_id: 'MA1' },
        ] as never);
    });

    it('미리 보기는 결과만 알려 주고 저장하지 않는다', async () => {
        const res = await post({ rows });
        expect(res.body.data.results.map((r: { status: string }) => r.status)).toEqual([
            'new', 'duplicate', 'new', 'duplicate', 'duplicate', 'error',
        ]);
        expect(res.body.data).toMatchObject({ dryRun: true, newCount: 2, duplicateCount: 3, errorCount: 1 });
        expect(res.body.data.results[5]).toMatchObject({ row: 6, name: '좌표 없음' });
        expect(withTransaction).not.toHaveBeenCalled();
    });

    it('등록하면 새 매장만 한 트랜잭션으로 넣고 감사 로그를 남긴다', async () => {
        const inserted: unknown[] = [];
        (withTransaction as unknown as jest.Mock).mockImplementation(async (cb) =>
            cb({ query: async (_sql: string, params: unknown[]) => { inserted.push(params[0]); } }),
        );
        await post({ rows, dryRun: false });
        expect(inserted).toEqual(['새 가챠샵', '우주가챠']);
        expect(sqls().at(-1)).toMatch(/INSERT INTO admin_audit_logs/);
    });
});
