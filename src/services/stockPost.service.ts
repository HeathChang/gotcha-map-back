import { query, withTransaction } from '../config/database';
import { NotFoundError } from '../utils/errors';
import { assertCleanText } from '../utils/contentFilter';
import type { CreateStockPostInput } from '../validators/community.schema';
import { getStore } from './store.service';
import { findUnusedImages, removeUploadedImages } from './uploadedImage.service';
import { NOT_BLOCKED_SQL, paginate, type Page } from './community.shared';

interface StockPostRow {
    post_id: string;
    store_id: string;
    store_name: string;
    user_id: string;
    nickname: string;
    product_id: string | null;
    product_name: string;
    price: number | null;
    seen_on: string;
    image_urls: string[];
    hidden_at: Date | null;
    created_at: Date;
}

function toStockPost(row: StockPostRow, viewerId?: string) {
    return {
        postId: row.post_id,
        storeId: row.store_id,
        storeName: row.store_name,
        author: { userId: row.user_id, nickname: row.nickname },
        productId: row.product_id,
        productName: row.product_name,
        price: row.price,
        seenOn: row.seen_on,
        imageUrls: row.image_urls,
        isHidden: row.hidden_at !== null,
        isMine: row.user_id === viewerId,
        createdAt: row.created_at,
    };
}

// DATE 를 그대로 받으면 드라이버가 서버 시간대의 Date 로 바꿔 하루가 밀릴 수 있어 문자열로 받는다.
const STOCK_POST_SELECT = `
    SELECT p.post_id, p.store_id, s.name AS store_name, p.user_id, u.nickname, p.product_id,
           p.product_name, p.price, to_char(p.seen_on, 'YYYY-MM-DD') AS seen_on, p.image_urls,
           p.hidden_at, p.created_at
    FROM stock_posts p
    JOIN users u ON u.user_id = p.user_id
    JOIN stores s ON s.store_id = p.store_id`;
const ORDER_BY = 'p.seen_on DESC, p.created_at DESC';

export async function listStoreStockPosts(storeId: string, viewerId: string | undefined, page: Page) {
    return paginate<StockPostRow, ReturnType<typeof toStockPost>>({
        select: STOCK_POST_SELECT,
        from: 'stock_posts p',
        where: `p.store_id = ? AND p.hidden_at IS NULL AND ${NOT_BLOCKED_SQL('p.user_id')}`,
        args: [storeId, viewerId ?? ''],
        orderBy: ORDER_BY,
        page,
        map: (row) => toStockPost(row, viewerId),
    });
}

export async function listMyStockPosts(userId: string, page: Page) {
    return paginate<StockPostRow, ReturnType<typeof toStockPost>>({
        select: STOCK_POST_SELECT,
        from: 'stock_posts p',
        where: 'p.user_id = ?',
        args: [userId],
        orderBy: ORDER_BY,
        page,
        map: (row) => toStockPost(row, userId),
    });
}

export async function createStockPost(userId: string, input: CreateStockPostInput) {
    assertCleanText(input.productName);
    await getStore(input.storeId);
    let productName = input.productName;
    if (input.productId) {
        // 목록에서 고른 상품은 등록된 이름을 쓴다. 이름을 바꿔 보내 다른 상품처럼 보이게 하지 못한다.
        const rows = await query<Array<{ product_name: string }>>(
            'SELECT product_name FROM products WHERE product_id = ?',
            [input.productId],
        );
        if (rows.length === 0) throw new NotFoundError('상품을 찾을 수 없습니다.', 'PRODUCT_NOT_FOUND');
        productName = rows[0].product_name;
    }
    const rows = await query<Array<{ post_id: string }>>(
        `INSERT INTO stock_posts (store_id, user_id, product_id, product_name, price, seen_on, image_urls)
         VALUES (?, ?, ?, ?, ?, ?::date, ?::jsonb) RETURNING post_id`,
        [
            input.storeId,
            userId,
            input.productId ?? null,
            productName,
            input.price ?? null,
            input.seenOn,
            JSON.stringify(input.imageUrls),
        ],
    );
    return { postId: rows[0].post_id };
}

export async function deleteStockPost(userId: string, postId: string) {
    const files = await withTransaction(async (conn) => {
        const rows = await conn.query<Array<{ image_urls: string[] }>>(
            'DELETE FROM stock_posts WHERE post_id = ? AND user_id = ? RETURNING image_urls',
            [postId, userId],
        );
        if (rows.length === 0) throw new NotFoundError('입고 소식을 찾을 수 없습니다.', 'STOCK_POST_NOT_FOUND');
        await conn.query(`DELETE FROM content_reports WHERE target_type = 'stock_post' AND target_id = ?`, [postId]);
        return findUnusedImages(conn, rows[0].image_urls);
    });
    await removeUploadedImages(files, userId);
}
