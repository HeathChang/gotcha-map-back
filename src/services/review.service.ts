import { query, withTransaction } from '../config/database';
import { ConflictError, NotFoundError } from '../utils/errors';
import { isDuplicateEntryError } from '../utils/dbErrors';
import { assertCleanText } from '../utils/contentFilter';
import type { CreateReviewInput, UpdateReviewInput } from '../validators/community.schema';
import { getStore } from './store.service';
import { findUnusedImages, removeUploadedImages } from './uploadedImage.service';
import { NOT_BLOCKED_SQL, paginate, type Page } from './community.shared';

interface ReviewRow {
    review_id: string;
    store_id: string;
    store_name: string;
    user_id: string;
    nickname: string;
    rating: number;
    content: string;
    image_urls: string[];
    hidden_at: Date | null;
    created_at: Date;
}

function toReview(row: ReviewRow, viewerId?: string) {
    return {
        reviewId: row.review_id,
        storeId: row.store_id,
        storeName: row.store_name,
        author: { userId: row.user_id, nickname: row.nickname },
        rating: row.rating,
        content: row.content,
        imageUrls: row.image_urls,
        isHidden: row.hidden_at !== null,
        isMine: row.user_id === viewerId,
        createdAt: row.created_at,
    };
}

const REVIEW_SELECT = `
    SELECT r.review_id, r.store_id, s.name AS store_name, r.user_id, u.nickname, r.rating,
           r.content, r.image_urls, r.hidden_at, r.created_at
    FROM store_reviews r
    JOIN users u ON u.user_id = r.user_id
    JOIN stores s ON s.store_id = r.store_id`;

export async function listStoreReviews(storeId: string, viewerId: string | undefined, page: Page) {
    return paginate<ReviewRow, ReturnType<typeof toReview>>({
        select: REVIEW_SELECT,
        from: 'store_reviews r',
        where: `r.store_id = ? AND r.hidden_at IS NULL AND ${NOT_BLOCKED_SQL('r.user_id')}`,
        args: [storeId, viewerId ?? ''],
        orderBy: 'r.created_at DESC',
        page,
        map: (row) => toReview(row, viewerId),
    });
}

export async function listMyReviews(userId: string, page: Page) {
    return paginate<ReviewRow, ReturnType<typeof toReview>>({
        select: REVIEW_SELECT,
        from: 'store_reviews r',
        where: 'r.user_id = ?',
        args: [userId],
        orderBy: 'r.created_at DESC',
        page,
        map: (row) => toReview(row, userId),
    });
}

export async function createReview(userId: string, input: CreateReviewInput) {
    assertCleanText(input.content);
    await getStore(input.storeId);
    try {
        const rows = await query<Array<{ review_id: string }>>(
            `INSERT INTO store_reviews (store_id, user_id, rating, content, image_urls)
             VALUES (?, ?, ?, ?, ?::jsonb) RETURNING review_id`,
            [input.storeId, userId, input.rating, input.content, JSON.stringify(input.imageUrls)],
        );
        return { reviewId: rows[0].review_id };
    } catch (err) {
        if (isDuplicateEntryError(err)) {
            throw new ConflictError('이미 이 매장에 리뷰를 남겼어요.', 'REVIEW_ALREADY_EXISTS');
        }
        throw err;
    }
}

export async function updateReview(userId: string, reviewId: string, input: UpdateReviewInput) {
    assertCleanText(input.content);
    const files = await withTransaction(async (conn) => {
        const rows = await conn.query<Array<{ image_urls: string[] }>>(
            'SELECT image_urls FROM store_reviews WHERE review_id = ? AND user_id = ? FOR UPDATE',
            [reviewId, userId],
        );
        if (rows.length === 0) throw new NotFoundError('리뷰를 찾을 수 없습니다.', 'REVIEW_NOT_FOUND');
        await conn.query(
            'UPDATE store_reviews SET rating = ?, content = ?, image_urls = ?::jsonb WHERE review_id = ?',
            [input.rating, input.content, JSON.stringify(input.imageUrls), reviewId],
        );
        return findUnusedImages(conn, rows[0].image_urls);
    });
    await removeUploadedImages(files, userId);
}

export async function deleteReview(userId: string, reviewId: string) {
    const files = await withTransaction(async (conn) => {
        const rows = await conn.query<Array<{ image_urls: string[] }>>(
            'DELETE FROM store_reviews WHERE review_id = ? AND user_id = ? RETURNING image_urls',
            [reviewId, userId],
        );
        if (rows.length === 0) throw new NotFoundError('리뷰를 찾을 수 없습니다.', 'REVIEW_NOT_FOUND');
        await conn.query(`DELETE FROM content_reports WHERE target_type = 'review' AND target_id = ?`, [reviewId]);
        return findUnusedImages(conn, rows[0].image_urls);
    });
    await removeUploadedImages(files, userId);
}
