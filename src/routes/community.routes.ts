import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as ctrl from '../controllers/community.controller';
import { optionalAuthMiddleware } from '../middleware/auth.middleware';
import { defineRoute, type DefineRouteOptions } from '../openapi/defineRoute';
import type { AuthRequest } from '../types';
import {
    blockUserSchema,
    createContentReportSchema,
    createReviewSchema,
    createStockPostSchema,
    createStoreReportSchema,
    myContentQuerySchema,
    storeContentQuerySchema,
    updateReviewSchema,
} from '../validators/community.schema';
import { createOwnerApplicationSchema } from '../validators/ownerApplication.schema';
import { env } from '../config/env';

export const communityRouter = Router();
const BASE = '/api/v1/community';

/** 글 도배 방지. 로그인한 회원 기준이라 인증 뒤에 건다. */
const writeLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => (req as AuthRequest).user?.userId ?? 'anonymous',
    message: { code: 'TOO_MANY_REQUESTS', message: '글을 너무 자주 올렸어요. 잠시 후 다시 시도해주세요.' },
});

/** 로그인 없이 받는 신청이라 IP 기준으로 막는다. */
const applicationLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.AUTH_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    message: { code: 'TOO_MANY_REQUESTS', message: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.' },
});

const route = (opts: Omit<DefineRouteOptions, 'tag'>) =>
    defineRoute(communityRouter, BASE, { tag: 'Community', ...opts });
const write = { auth: true, postAuth: [writeLimiter] };

route({ method: 'get', path: '/reviews', summary: '매장 리뷰 목록 (로그인하면 숨긴 이용자의 글 제외)', pre: [optionalAuthMiddleware], query: storeContentQuerySchema, handler: ctrl.listReviews });
route({ method: 'get', path: '/reviews/mine', summary: '내가 쓴 리뷰', auth: true, query: myContentQuerySchema, handler: ctrl.listMyReviews });
route({ method: 'post', path: '/reviews', summary: '리뷰 쓰기 (매장마다 한 사람 하나)', ...write, body: createReviewSchema, handler: ctrl.createReview });
route({ method: 'patch', path: '/reviews/:reviewId', summary: '내 리뷰 수정', ...write, pathParams: [{ name: 'reviewId', description: '리뷰 ID' }], body: updateReviewSchema, handler: ctrl.updateReview });
route({ method: 'delete', path: '/reviews/:reviewId', summary: '내 리뷰 삭제', auth: true, pathParams: [{ name: 'reviewId', description: '리뷰 ID' }], handler: ctrl.deleteReview });

route({ method: 'get', path: '/stock-posts', summary: '매장 입고 소식 목록', pre: [optionalAuthMiddleware], query: storeContentQuerySchema, handler: ctrl.listStockPosts });
route({ method: 'get', path: '/stock-posts/mine', summary: '내가 쓴 입고 소식', auth: true, query: myContentQuerySchema, handler: ctrl.listMyStockPosts });
route({ method: 'post', path: '/stock-posts', summary: '입고 소식 쓰기', ...write, body: createStockPostSchema, handler: ctrl.createStockPost });
route({ method: 'delete', path: '/stock-posts/:postId', summary: '내 입고 소식 삭제', auth: true, pathParams: [{ name: 'postId', description: '입고 소식 ID' }], handler: ctrl.deleteStockPost });

route({ method: 'post', path: '/store-reports', summary: '매장 제보(new_store) 또는 정보 수정 제안(correction)', ...write, body: createStoreReportSchema, handler: ctrl.createStoreReport });
route({ method: 'get', path: '/store-reports/mine', summary: '내 제보와 처리 결과', auth: true, query: myContentQuerySchema, handler: ctrl.listMyStoreReports });

route({ method: 'post', path: '/content-reports', summary: '리뷰나 입고 소식 신고', ...write, body: createContentReportSchema, handler: ctrl.reportContent });
route({ method: 'get', path: '/blocks', summary: '보지 않는 이용자 목록', auth: true, handler: ctrl.listBlocks });
route({ method: 'post', path: '/blocks', summary: '이 이용자 글 보지 않기', auth: true, body: blockUserSchema, handler: ctrl.blockUser });
route({ method: 'delete', path: '/blocks/:userId', summary: '보지 않기 풀기', auth: true, pathParams: [{ name: 'userId', description: '회원 ID' }], handler: ctrl.unblockUser });

route({ method: 'post', path: '/owner-applications', summary: '매장 관리자 계정 신청 (로그인 불필요)', pre: [applicationLimiter], body: createOwnerApplicationSchema, handler: ctrl.createOwnerApplication });
