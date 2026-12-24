import { Response } from 'express';
import * as moderation from '../services/moderation.service';
import { createOwnerApplication as submitOwnerApplication } from '../services/ownerApplication.service';
import * as reviews from '../services/review.service';
import * as stockPosts from '../services/stockPost.service';
import * as storeReports from '../services/storeReport.service';
import type { AuthRequest } from '../types';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthenticationError } from '../utils/errors';
import { success } from '../utils/response';
import type {
    CreateContentReportInput,
    CreateReviewInput,
    CreateStockPostInput,
    CreateStoreReportInput,
    MyContentQuery,
    StoreContentQuery,
    UpdateReviewInput,
} from '../validators/community.schema';
import type { CreateOwnerApplicationInput } from '../validators/ownerApplication.schema';

function userIdOf(req: AuthRequest): string {
    const userId = req.user?.userId;
    if (!userId) throw new AuthenticationError('인증이 필요합니다.', 'UNAUTHENTICATED');
    return userId;
}
const queryOf = <T>(req: AuthRequest) => req.query as unknown as T;
const paramOf = (req: AuthRequest, name: string) => String(req.params[name]);

export const listReviews = asyncHandler(async (req: AuthRequest, res: Response) => {
    const { storeId, ...page } = queryOf<StoreContentQuery>(req);
    success(res, await reviews.listStoreReviews(storeId, req.user?.userId, page));
});
export const listMyReviews = asyncHandler(async (req: AuthRequest, res: Response) => {
    success(res, await reviews.listMyReviews(userIdOf(req), queryOf<MyContentQuery>(req)));
});
export const createReview = asyncHandler(async (req: AuthRequest, res: Response) => {
    const created = await reviews.createReview(userIdOf(req), req.body as CreateReviewInput);
    success(res, created, '리뷰가 등록되었습니다.', 201);
});
export const updateReview = asyncHandler(async (req: AuthRequest, res: Response) => {
    await reviews.updateReview(userIdOf(req), paramOf(req, 'reviewId'), req.body as UpdateReviewInput);
    success(res, null, '리뷰가 수정되었습니다.');
});
export const deleteReview = asyncHandler(async (req: AuthRequest, res: Response) => {
    await reviews.deleteReview(userIdOf(req), paramOf(req, 'reviewId'));
    success(res, null, '리뷰가 삭제되었습니다.');
});

export const listStockPosts = asyncHandler(async (req: AuthRequest, res: Response) => {
    const { storeId, ...page } = queryOf<StoreContentQuery>(req);
    success(res, await stockPosts.listStoreStockPosts(storeId, req.user?.userId, page));
});
export const listMyStockPosts = asyncHandler(async (req: AuthRequest, res: Response) => {
    success(res, await stockPosts.listMyStockPosts(userIdOf(req), queryOf<MyContentQuery>(req)));
});
export const createStockPost = asyncHandler(async (req: AuthRequest, res: Response) => {
    const created = await stockPosts.createStockPost(userIdOf(req), req.body as CreateStockPostInput);
    success(res, created, '입고 소식이 등록되었습니다.', 201);
});
export const deleteStockPost = asyncHandler(async (req: AuthRequest, res: Response) => {
    await stockPosts.deleteStockPost(userIdOf(req), paramOf(req, 'postId'));
    success(res, null, '입고 소식이 삭제되었습니다.');
});

export const createStoreReport = asyncHandler(async (req: AuthRequest, res: Response) => {
    await storeReports.createStoreReport(userIdOf(req), req.body as CreateStoreReportInput);
    success(res, null, '제보가 접수되었습니다.', 201);
});
export const listMyStoreReports = asyncHandler(async (req: AuthRequest, res: Response) => {
    success(res, await storeReports.listMyStoreReports(userIdOf(req), queryOf<MyContentQuery>(req)));
});

export const reportContent = asyncHandler(async (req: AuthRequest, res: Response) => {
    await moderation.reportContent(userIdOf(req), req.body as CreateContentReportInput);
    success(res, null, '신고가 접수되었습니다.', 201);
});
export const listBlocks = asyncHandler(async (req: AuthRequest, res: Response) => {
    success(res, await moderation.listBlockedUsers(userIdOf(req)));
});
export const blockUser = asyncHandler(async (req: AuthRequest, res: Response) => {
    await moderation.blockUser(userIdOf(req), (req.body as { userId: string }).userId);
    success(res, null, '이 이용자의 글을 숨겼습니다.', 201);
});
export const unblockUser = asyncHandler(async (req: AuthRequest, res: Response) => {
    await moderation.unblockUser(userIdOf(req), paramOf(req, 'userId'));
    success(res, null, '숨김을 풀었습니다.');
});

export const createOwnerApplication = asyncHandler(async (req: AuthRequest, res: Response) => {
    await submitOwnerApplication(req.body as CreateOwnerApplicationInput);
    success(res, null, '신청이 접수되었습니다.', 201);
});
