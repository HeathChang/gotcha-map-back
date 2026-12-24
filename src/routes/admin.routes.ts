import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as adminCtrl from '../controllers/admin.controller';
import * as adminInquiryCtrl from '../controllers/adminInquiry.controller';
import * as adminStoreCtrl from '../controllers/adminStore.controller';
import * as adminTagCtrl from '../controllers/adminTag.controller';
import * as adminAnnouncementCtrl from '../controllers/adminAnnouncement.controller';
import * as adminBannerCtrl from '../controllers/adminBanner.controller';
import * as adminAuditLogCtrl from '../controllers/adminAuditLog.controller';
import * as adminUserCtrl from '../controllers/adminUser.controller';
import * as adminProductCtrl from '../controllers/adminProduct.controller';
import * as adminStoreProductCtrl from '../controllers/adminStoreProduct.controller';
import * as adminManagementCtrl from '../controllers/adminManagement.controller';
import * as adminCommunityCtrl from '../controllers/adminCommunity.controller';
import * as defaultCtrl from '../controllers/default.controller';
import { defineRoute } from '../openapi/defineRoute';
import { requireStoreOwnership } from '../middleware/adminAuth.middleware';
import { env } from '../config/env';
import { imageUpload } from '../middleware/upload.middleware';
import {
    adminAnnouncementListQuerySchema,
    adminAnswerInquirySchema,
    adminAuditLogListQuerySchema,
    adminBannerListQuerySchema,
    adminCreateAdminSchema,
    adminCreateAnnouncementSchema,
    adminCreateBannerSchema,
    adminCreateOverrideSchema,
    adminCreateProductSchema,
    adminCreateStoreProductSchema,
    adminCreateStoreSchema,
    adminCreateTagSchema,
    adminInquiryListQuerySchema,
    adminListAdminsQuerySchema,
    adminLoginSchema,
    adminProductListQuerySchema,
    adminResetAdminPasswordSchema,
    adminStoreListQuerySchema,
    adminTagListQuerySchema,
    adminUpdateAdminStatusSchema,
    adminUpdateAnnouncementSchema,
    adminUpdateBannerSchema,
    adminUpdateOverrideSchema,
    adminUpdateProductSchema,
    adminUpdateStoreProductSchema,
    adminUpdateStoreSchema,
    adminUpdateTagSchema,
    adminUpdateUserStatusSchema,
    adminUserListQuerySchema,
} from '../validators/admin.schema';
import { adminBulkImportSchema } from '../validators/bulkImport.schema';
import {
    adminContentReportListQuerySchema,
    adminResolveContentReportSchema,
    adminResolveStoreReportSchema,
    adminStoreReportListQuerySchema,
} from '../validators/community.schema';
import {
    adminChangeMyPasswordSchema,
    adminOwnerApplicationListQuerySchema,
    adminResolveOwnerApplicationSchema,
} from '../validators/ownerApplication.schema';

export const adminRouter = Router();
const BASE = '/api/v1/admin';

const adminAuthLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.AUTH_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        code: 'TOO_MANY_REQUESTS',
        message: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
    },
});

// ----------------------------------------------------------------
// Admin Auth
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/login',
    tag: 'Admin',
    summary: '어드민 로그인 (Access + Refresh 토큰 발급, kind=admin)',
    pre: [adminAuthLimiter],
    body: adminLoginSchema,
    handler: adminCtrl.login,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/logout',
    tag: 'Admin',
    summary: '어드민 로그아웃 (refresh family 무효화 + 쿠키 제거)',
    pre: [adminAuthLimiter],
    handler: adminCtrl.logout,
});

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/me',
    tag: 'Admin',
    summary: '현재 어드민 프로필 조회',
    adminAuth: true,
    handler: adminCtrl.me,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/me/password',
    tag: 'Admin',
    summary: '내 비밀번호 변경 (모든 기기에서 로그아웃)',
    pre: [adminAuthLimiter],
    adminAuth: true,
    body: adminChangeMyPasswordSchema,
    handler: adminManagementCtrl.changeMyPassword,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/refresh',
    tag: 'Admin',
    summary: '어드민 refresh 토큰 회전 (httpOnly 쿠키 또는 body, 1회용 + family rotation)',
    description:
        'Refresh 토큰은 1회용. 정상 회전 시 새 access + refresh 발급. 재사용 감지 시 family 전체 무효화.',
    pre: [adminAuthLimiter],
    handler: adminCtrl.refresh,
});

// ----------------------------------------------------------------
// Admin Inquiries
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/inquiries',
    tag: 'Admin',
    summary: '문의 목록 조회 (페이지네이션, 상태/검색 필터)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    query: adminInquiryListQuerySchema,
    handler: adminInquiryCtrl.list,
});

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/inquiries/stats',
    tag: 'Admin',
    summary: '문의 SLA 통계 (상태별 건수 / 평균·중앙값 응답시간 / 24h 초과 미답변)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    handler: adminInquiryCtrl.stats,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/inquiries/:inquiryId',
    tag: 'Admin',
    summary: '문의 답변 저장 + 상태 변경 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'inquiryId', description: '문의 ID' }],
    body: adminAnswerInquirySchema,
    handler: adminInquiryCtrl.answer,
});

// ----------------------------------------------------------------
// Admin Stores (매장 관리)
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/stores',
    tag: 'Admin',
    summary: '매장 목록 조회 (페이지네이션, 이름/주소 검색)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    query: adminStoreListQuerySchema,
    handler: adminStoreCtrl.list,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/stores',
    tag: 'Admin',
    summary: '매장 생성',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    body: adminCreateStoreSchema,
    handler: adminStoreCtrl.create,
});

// '/stores/:storeId' 보다 먼저 등록한다. 뒤에 두면 'import' 가 매장 ID 로 읽힌다.
defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/stores/import',
    tag: 'Admin',
    summary: '매장 한꺼번에 등록 (dryRun=true 면 결과만 미리 보기, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    body: adminBulkImportSchema,
    handler: adminCommunityCtrl.bulkStores,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/products/import',
    tag: 'Admin',
    summary: '상품 한꺼번에 등록 (dryRun=true 면 결과만 미리 보기, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    body: adminBulkImportSchema,
    handler: adminCommunityCtrl.bulkProducts,
});

// ----------------------------------------------------------------
// Admin Community (제보, 신고)
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/store-reports',
    tag: 'Admin',
    summary: '매장 제보와 수정 제안 목록 (근처 매장, 같은 제보 수 포함)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    query: adminStoreReportListQuerySchema,
    handler: adminCommunityCtrl.listStoreReports,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/store-reports/:reportId',
    tag: 'Admin',
    summary: '제보 승인 또는 반려 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'reportId', description: '제보 ID' }],
    body: adminResolveStoreReportSchema,
    handler: adminCommunityCtrl.resolveStore,
});

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/content-reports',
    tag: 'Admin',
    summary: '신고된 글 목록 (글 단위로 묶음)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    query: adminContentReportListQuerySchema,
    handler: adminCommunityCtrl.listContentReports,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/content-reports',
    tag: 'Admin',
    summary: '신고된 글 숨기기 또는 신고 넘기기 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    body: adminResolveContentReportSchema,
    handler: adminCommunityCtrl.resolveContent,
});

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/stores/:storeId',
    tag: 'Admin',
    summary: '매장 상세 조회 (member 는 자기 매장만 — 소유권 검사)',
    adminAuth: true,
    adminRoles: ['admin', 'staff', 'member'],
    postAuth: [requireStoreOwnership()],
    pathParams: [{ name: 'storeId', description: '매장 ID' }],
    handler: adminStoreCtrl.detail,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/stores/:storeId',
    tag: 'Admin',
    summary: '매장 수정 (부분 업데이트). member 는 자기 매장만 (소유권 검사)',
    adminAuth: true,
    adminRoles: ['admin', 'staff', 'member'],
    postAuth: [requireStoreOwnership()],
    pathParams: [{ name: 'storeId', description: '매장 ID' }],
    body: adminUpdateStoreSchema,
    handler: adminStoreCtrl.update,
});

defineRoute(adminRouter, BASE, {
    method: 'delete',
    path: '/stores/:storeId',
    tag: 'Admin',
    summary: '매장 삭제',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'storeId', description: '매장 ID' }],
    handler: adminStoreCtrl.remove,
});

// ----------------------------------------------------------------
// Admin Store Products (매장 가격·재고 — gotcha-map-policy §4)
//   admin/staff 전 매장, member 자기 매장(requireStoreOwnership). 가격 비교의 데이터 입력 경로.
// ----------------------------------------------------------------

const STORE_SCOPED_ROLES = ['admin', 'staff', 'member'] as const;

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/stores/:storeId/products',
    tag: 'Admin',
    summary: '매장 가격·재고 목록 (제품명 JOIN)',
    adminAuth: true,
    adminRoles: [...STORE_SCOPED_ROLES],
    postAuth: [requireStoreOwnership()],
    pathParams: [{ name: 'storeId', description: '매장 ID' }],
    handler: adminStoreProductCtrl.listProducts,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/stores/:storeId/products',
    tag: 'Admin',
    summary: '매장 가격·재고 등록 (기존 카탈로그 제품에 매핑, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: [...STORE_SCOPED_ROLES],
    postAuth: [requireStoreOwnership()],
    pathParams: [{ name: 'storeId', description: '매장 ID' }],
    body: adminCreateStoreProductSchema,
    handler: adminStoreProductCtrl.createProduct,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/stores/:storeId/products/:storeProductId',
    tag: 'Admin',
    summary: '매장 가격·재고 수정 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: [...STORE_SCOPED_ROLES],
    postAuth: [requireStoreOwnership()],
    pathParams: [
        { name: 'storeId', description: '매장 ID' },
        { name: 'storeProductId', description: '매장 상품 매핑 ID' },
    ],
    body: adminUpdateStoreProductSchema,
    handler: adminStoreProductCtrl.updateProduct,
});

defineRoute(adminRouter, BASE, {
    method: 'delete',
    path: '/stores/:storeId/products/:storeProductId',
    tag: 'Admin',
    summary: '매장 가격·재고 삭제 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: [...STORE_SCOPED_ROLES],
    postAuth: [requireStoreOwnership()],
    pathParams: [
        { name: 'storeId', description: '매장 ID' },
        { name: 'storeProductId', description: '매장 상품 매핑 ID' },
    ],
    handler: adminStoreProductCtrl.removeProduct,
});

// ----------------------------------------------------------------
// Admin Store Catalog Overrides (매장별 카탈로그 추가/보강 — gotcha-map-policy §5, 옵션 A)
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/stores/:storeId/catalog',
    tag: 'Admin',
    summary: '매장 카탈로그 오버라이드 목록',
    adminAuth: true,
    adminRoles: [...STORE_SCOPED_ROLES],
    postAuth: [requireStoreOwnership()],
    pathParams: [{ name: 'storeId', description: '매장 ID' }],
    handler: adminStoreProductCtrl.listCatalog,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/stores/:storeId/catalog',
    tag: 'Admin',
    summary: '매장 카탈로그 추가 (productId null=매장 신규 상품, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: [...STORE_SCOPED_ROLES],
    postAuth: [requireStoreOwnership()],
    pathParams: [{ name: 'storeId', description: '매장 ID' }],
    body: adminCreateOverrideSchema,
    handler: adminStoreProductCtrl.createCatalog,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/stores/:storeId/catalog/:overrideId',
    tag: 'Admin',
    summary: '매장 카탈로그 항목 수정 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: [...STORE_SCOPED_ROLES],
    postAuth: [requireStoreOwnership()],
    pathParams: [
        { name: 'storeId', description: '매장 ID' },
        { name: 'overrideId', description: '오버라이드 ID' },
    ],
    body: adminUpdateOverrideSchema,
    handler: adminStoreProductCtrl.updateCatalog,
});

defineRoute(adminRouter, BASE, {
    method: 'delete',
    path: '/stores/:storeId/catalog/:overrideId',
    tag: 'Admin',
    summary: '매장 카탈로그 항목 삭제 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: [...STORE_SCOPED_ROLES],
    postAuth: [requireStoreOwnership()],
    pathParams: [
        { name: 'storeId', description: '매장 ID' },
        { name: 'overrideId', description: '오버라이드 ID' },
    ],
    handler: adminStoreProductCtrl.removeCatalog,
});

// ----------------------------------------------------------------
// Admin Tags (태그 관리)
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/tags',
    tag: 'Admin',
    summary: '태그 목록 조회 (페이지네이션, 이름 검색 / relationType 필터)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    query: adminTagListQuerySchema,
    handler: adminTagCtrl.list,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/tags',
    tag: 'Admin',
    summary: '태그 생성 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    body: adminCreateTagSchema,
    handler: adminTagCtrl.create,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/tags/:tagId',
    tag: 'Admin',
    summary: '태그 수정 (부분 업데이트, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'tagId', description: '태그 ID' }],
    body: adminUpdateTagSchema,
    handler: adminTagCtrl.update,
});

defineRoute(adminRouter, BASE, {
    method: 'delete',
    path: '/tags/:tagId',
    tag: 'Admin',
    summary: '태그 삭제 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'tagId', description: '태그 ID' }],
    handler: adminTagCtrl.remove,
});

// ----------------------------------------------------------------
// Admin Announcements (공지 관리)
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/announcements',
    tag: 'Admin',
    summary: '공지 목록 조회 (페이지네이션, 제목 검색 / isActive 필터)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    query: adminAnnouncementListQuerySchema,
    handler: adminAnnouncementCtrl.list,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/announcements',
    tag: 'Admin',
    summary: '공지 생성 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    body: adminCreateAnnouncementSchema,
    handler: adminAnnouncementCtrl.create,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/announcements/:announceId',
    tag: 'Admin',
    summary: '공지 수정 (부분 업데이트 / isActive 토글, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'announceId', description: '공지 ID' }],
    body: adminUpdateAnnouncementSchema,
    handler: adminAnnouncementCtrl.update,
});

defineRoute(adminRouter, BASE, {
    method: 'delete',
    path: '/announcements/:announceId',
    tag: 'Admin',
    summary: '공지 삭제 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'announceId', description: '공지 ID' }],
    handler: adminAnnouncementCtrl.remove,
});

// ----------------------------------------------------------------
// Admin Banners (배너 관리)
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/banners',
    tag: 'Admin',
    summary: '배너 목록 조회 (페이지네이션, 제목 검색 / isActive 필터)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    query: adminBannerListQuerySchema,
    handler: adminBannerCtrl.list,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/banners',
    tag: 'Admin',
    summary: '배너 생성 (이미지 업로드 후 imageUrl 등록, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    body: adminCreateBannerSchema,
    handler: adminBannerCtrl.create,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/banners/:bannerId',
    tag: 'Admin',
    summary: '배너 수정 (부분 업데이트 / isActive·순서 토글, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'bannerId', description: '배너 ID' }],
    body: adminUpdateBannerSchema,
    handler: adminBannerCtrl.update,
});

defineRoute(adminRouter, BASE, {
    method: 'delete',
    path: '/banners/:bannerId',
    tag: 'Admin',
    summary: '배너 삭제 (감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'bannerId', description: '배너 ID' }],
    handler: adminBannerCtrl.remove,
});

// ----------------------------------------------------------------
// Admin Image Upload (관리자 이미지 업로드)
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/images',
    tag: 'Admin',
    summary: '관리자 이미지 업로드 (multipart/form-data, field=image, max 5MB) → { imageUrl }',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    // 인증 뒤에 받는다. pre 에 두면 로그인하지 않은 요청의 파일도 디스크에 저장된다.
    postAuth: [imageUpload.single('image')],
    handler: defaultCtrl.uploadImage,
});

// ----------------------------------------------------------------
// Admin Products (제품 관리)
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/products',
    tag: 'Admin',
    summary: '제품 목록 조회 (이름 검색, category·isNew·isPopular·genderTarget 필터, 페이지네이션)',
    adminAuth: true,
    // member 도 자기 매장 가격·재고를 매길 제품을 고르기 위해 카탈로그를 읽는다(읽기 전용).
    adminRoles: ['admin', 'staff', 'member'],
    query: adminProductListQuerySchema,
    handler: adminProductCtrl.list,
});

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/products/:productId',
    tag: 'Admin',
    summary: '제품 상세 조회 (갤러리 이미지 + 연결 태그 포함)',
    adminAuth: true,
    adminRoles: ['admin', 'staff', 'member'],
    pathParams: [{ name: 'productId', description: '제품 ID' }],
    handler: adminProductCtrl.detail,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/products',
    tag: 'Admin',
    summary: '제품 생성 (이미지·태그 동시 등록, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    body: adminCreateProductSchema,
    handler: adminProductCtrl.create,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/products/:productId',
    tag: 'Admin',
    summary: '제품 수정 (부분 업데이트, images/tagIds 명시 시 전체 교체, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'productId', description: '제품 ID' }],
    body: adminUpdateProductSchema,
    handler: adminProductCtrl.update,
});

defineRoute(adminRouter, BASE, {
    method: 'delete',
    path: '/products/:productId',
    tag: 'Admin',
    summary: '제품 삭제 (CASCADE: product_images / product_tags / store_products)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'productId', description: '제품 ID' }],
    handler: adminProductCtrl.remove,
});

// ----------------------------------------------------------------
// Admin Users (회원 관리)
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/users',
    tag: 'Admin',
    summary:
        '회원 목록 조회 (이메일/닉네임 검색, status 필터, 페이지네이션). admin·staff 는 이메일 풀 노출.',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    query: adminUserListQuerySchema,
    handler: adminUserCtrl.list,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/users/:userId/status',
    tag: 'Admin',
    summary: '회원 상태 변경 (1=활성, 0=비활성, -1=탈퇴, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin', 'staff'],
    pathParams: [{ name: 'userId', description: '회원 ID' }],
    body: adminUpdateUserStatusSchema,
    handler: adminUserCtrl.updateStatus,
});

// ----------------------------------------------------------------
// Admin Audit Logs (감사 로그 — 읽기 전용, admin 전용)
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/audit-logs',
    tag: 'Admin',
    summary: '감사 로그 목록 조회 (페이지네이션, targetType/action 필터)',
    adminAuth: true,
    adminRoles: ['admin'],
    query: adminAuditLogListQuerySchema,
    handler: adminAuditLogCtrl.list,
});

// ----------------------------------------------------------------
// Admin Operator Management (운영자 계정 관리 — admin 전용, gotcha-map-policy §9)
//   계정 생성(role 선택 + member 매장 배정) / 상태 변경 / 비밀번호 재설정. 전부 감사 로그.
// ----------------------------------------------------------------

defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/admins',
    tag: 'Admin',
    summary: '운영자 목록 조회 (이메일/이름 검색, role 필터, 매장명 JOIN)',
    adminAuth: true,
    adminRoles: ['admin'],
    query: adminListAdminsQuerySchema,
    handler: adminManagementCtrl.list,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/admins',
    tag: 'Admin',
    summary: '운영자 계정 생성 (member 는 storeId 필수, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin'],
    body: adminCreateAdminSchema,
    handler: adminManagementCtrl.create,
});

// 계정을 만드는 일이라 운영자 관리와 같은 admin 전용이다.
defineRoute(adminRouter, BASE, {
    method: 'get',
    path: '/owner-applications',
    tag: 'Admin',
    summary: '매장 관리자 계정 신청 목록 (처리 30일 뒤 자동 삭제)',
    adminAuth: true,
    adminRoles: ['admin'],
    query: adminOwnerApplicationListQuerySchema,
    handler: adminCommunityCtrl.listApplications,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/owner-applications/:applicationId',
    tag: 'Admin',
    summary: '신청 승인(점주 계정 생성, 임시 비밀번호 1회 표시) 또는 반려',
    adminAuth: true,
    adminRoles: ['admin'],
    pathParams: [{ name: 'applicationId', description: '신청 ID' }],
    body: adminResolveOwnerApplicationSchema,
    handler: adminCommunityCtrl.resolveApplication,
});

defineRoute(adminRouter, BASE, {
    method: 'patch',
    path: '/admins/:adminId/status',
    tag: 'Admin',
    summary: '운영자 활성/비활성 변경 (1=활성, 0=비활성, 감사 로그 기록)',
    adminAuth: true,
    adminRoles: ['admin'],
    pathParams: [{ name: 'adminId', description: '운영자 ID' }],
    body: adminUpdateAdminStatusSchema,
    handler: adminManagementCtrl.updateStatus,
});

defineRoute(adminRouter, BASE, {
    method: 'post',
    path: '/admins/:adminId/password',
    tag: 'Admin',
    summary: '운영자 비밀번호 재설정 (감사 로그 기록 — diff 미저장)',
    adminAuth: true,
    adminRoles: ['admin'],
    pathParams: [{ name: 'adminId', description: '운영자 ID' }],
    body: adminResetAdminPasswordSchema,
    handler: adminManagementCtrl.resetPassword,
});
