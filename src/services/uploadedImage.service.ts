import fs from 'node:fs/promises';
import path from 'node:path';
import type { DbConnection } from '../config/database';
import { logger } from '../utils/logger';

// 업로드 라우트가 저장하는 주소 형식(default.controller.ts). 이 형식일 때만 파일을 지운다.
export const UPLOADED_IMAGE_URL = /^\/uploads\/([0-9a-f-]+\.(?:jpg|jpeg|png|gif|webp))$/i;

// 사진 주소는 회원이 직접 보내는 값이라 남의 사진이나 배너 주소일 수 있다.
// 이미지 주소를 담는 모든 컬럼을 보고, 다른 곳에서 쓰는 파일은 지우지 않는다. 이미지 컬럼을 추가하면 여기에도 넣는다.
const IMAGE_COLUMNS: ReadonlyArray<[table: string, column: string]> = [
    ['users', 'profile_image_url'],
    ['products', 'image_url'],
    ['product_images', 'image_url'],
    ['stores', 'image_url'],
    ['banners', 'image_url'],
    ['store_product_overrides', 'image_url'],
    ['store_reports', 'image_urls::text'],
    ['store_reviews', 'image_urls::text'],
    ['stock_posts', 'image_urls::text'],
];
const IMAGE_IN_USE_SQL = `${IMAGE_COLUMNS.map(
    ([table, column]) => `SELECT 1 FROM ${table} WHERE strpos(${column}, ?) > 0`,
).join('\n    UNION ALL ')}
    LIMIT 1`;

/**
 * 더는 쓰지 않는 사진의 파일 이름들. 업로드 파일이 아니거나 다른 곳에서 쓰면 빠진다.
 * 사진을 가리키던 행을 바꾸거나 지운 뒤 같은 트랜잭션에서 부른다. 그 전이면 항상 "사용 중"이 된다.
 */
export async function findUnusedImages(
    conn: DbConnection,
    urls: ReadonlyArray<string | null>,
): Promise<string[]> {
    const unused: string[] = [];
    for (const url of new Set(urls)) {
        const file = UPLOADED_IMAGE_URL.exec(url ?? '')?.[1];
        if (!file) continue;
        const inUse = await conn.query<unknown[]>(
            IMAGE_IN_USE_SQL,
            Array(IMAGE_COLUMNS.length).fill(file),
        );
        if (inUse.length === 0) unused.push(file);
    }
    return unused;
}

/** 파일은 되돌릴 수 없으므로 커밋 뒤에 부른다. 실패해도 요청은 성공으로 둔다. */
export async function removeUploadedImages(files: ReadonlyArray<string>, userId: string) {
    for (const file of files) {
        try {
            await fs.unlink(path.join('uploads', file));
        } catch (err) {
            logger.warn('user.image_unlink_failed', { userId, error: (err as Error).message });
        }
    }
}
