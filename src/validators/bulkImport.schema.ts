import { z } from 'zod';

// 표 파일의 빈 칸은 빈 문자열로 온다. 선택 값의 빈 칸은 "없음"으로 본다.
const optionalCell = (max: number, label: string) =>
    z.preprocess(
        (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.string().trim().max(max, `${label}: 너무 김`).optional(),
    );
const requiredCell = (max: number, label: string) =>
    z.string({ required_error: `${label} 없음`, invalid_type_error: `${label} 없음` })
        .trim()
        .min(1, `${label} 없음`)
        .max(max, `${label}: 너무 김`);
// z.coerce 는 빈 칸을 0 으로 바꿔 바다 한가운데 매장이 생긴다. 빈 칸은 오류로 둔다.
const coordinate = (min: number, max: number, label: string) =>
    z.preprocess(
        (v) => (typeof v === 'string' ? (v.trim() === '' ? undefined : Number(v)) : v),
        z
            .number({ required_error: `${label} 없음`, invalid_type_error: `${label}: 숫자가 아님` })
            .min(min, `${label}: 우리나라 밖`)
            .max(max, `${label}: 우리나라 밖`),
    );

export const importStoreRowSchema = z.object({
    name: requiredCell(255, '매장 이름'),
    address: requiredCell(500, '주소'),
    lat: coordinate(33, 39, '위도'),
    lon: coordinate(124, 132, '경도'),
    phone: optionalCell(20, '전화번호'),
    openingHours: optionalCell(255, '영업시간'),
    externalId: optionalCell(50, '상가업소번호'),
});
export type ImportStoreRow = z.infer<typeof importStoreRowSchema>;

export const importProductRowSchema = z.object({
    name: requiredCell(255, '상품 이름'),
    manufacturer: optionalCell(255, '제조사'),
    category: optionalCell(100, '분류'),
    info: optionalCell(2000, '설명'),
    price: z.preprocess(
        (v) => (typeof v === 'string' ? (v.trim() === '' ? undefined : Number(v.replace(/[,원\s]/g, ''))) : v),
        z
            .number({ invalid_type_error: '가격이 숫자가 아님' })
            .int('가격이 숫자가 아님')
            .nonnegative('가격이 0보다 작음')
            .max(1_000_000, '가격이 너무 큼')
            .optional(),
    ),
});
export type ImportProductRow = z.infer<typeof importProductRowSchema>;

/** 줄 단위 오류는 결과 목록으로 알려 주므로 여기서는 개수만 제한한다. */
export const adminBulkImportSchema = z.object({
    rows: z.array(z.unknown()).min(1, '등록할 줄이 없습니다.').max(1000, '한 번에 1,000줄까지 올릴 수 있습니다.'),
    dryRun: z.boolean().default(true),
});
export type AdminBulkImportInput = z.infer<typeof adminBulkImportSchema>;
