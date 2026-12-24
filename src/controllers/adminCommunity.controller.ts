import { Request, Response } from 'express';
import type { AuditActor } from '../services/adminTag.service';
import { importProducts, importStores } from '../services/bulkImport.service';
import { listContentReportsForAdmin, resolveContentReport } from '../services/moderation.service';
import { listOwnerApplications, resolveOwnerApplication } from '../services/ownerApplication.service';
import { listStoreReportsForAdmin, resolveStoreReport } from '../services/storeReport.service';
import type { AdminAuthRequest } from '../types';
import { asyncHandler } from '../utils/asyncHandler';
import { success } from '../utils/response';
import type { AdminBulkImportInput } from '../validators/bulkImport.schema';
import type {
    AdminContentReportListQuery,
    AdminResolveContentReportInput,
    AdminResolveStoreReportInput,
    AdminStoreReportListQuery,
} from '../validators/community.schema';
import type {
    AdminOwnerApplicationListQuery,
    AdminResolveOwnerApplicationInput,
} from '../validators/ownerApplication.schema';

const actorOf = (req: Request): AuditActor => ({
    adminId: (req as AdminAuthRequest).user.userId,
    ip: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
});

export const listStoreReports = asyncHandler(async (req: Request, res: Response) => {
    success(res, await listStoreReportsForAdmin(req.query as unknown as AdminStoreReportListQuery));
});
export const resolveStore = asyncHandler(async (req: Request, res: Response) => {
    const result = await resolveStoreReport(
        String(req.params.reportId),
        req.body as AdminResolveStoreReportInput,
        actorOf(req),
    );
    success(res, result, '제보를 처리했습니다.');
});
export const listContentReports = asyncHandler(async (req: Request, res: Response) => {
    success(res, await listContentReportsForAdmin(req.query as unknown as AdminContentReportListQuery));
});
export const resolveContent = asyncHandler(async (req: Request, res: Response) => {
    await resolveContentReport(req.body as AdminResolveContentReportInput, actorOf(req));
    success(res, null, '신고를 처리했습니다.');
});
export const bulkStores = asyncHandler(async (req: Request, res: Response) => {
    success(res, await importStores(req.body as AdminBulkImportInput, actorOf(req)));
});
export const bulkProducts = asyncHandler(async (req: Request, res: Response) => {
    success(res, await importProducts(req.body as AdminBulkImportInput, actorOf(req)));
});
export const listApplications = asyncHandler(async (req: Request, res: Response) => {
    success(res, await listOwnerApplications(req.query as unknown as AdminOwnerApplicationListQuery));
});
export const resolveApplication = asyncHandler(async (req: Request, res: Response) => {
    const result = await resolveOwnerApplication(
        String(req.params.applicationId),
        req.body as AdminResolveOwnerApplicationInput,
        actorOf(req),
    );
    success(res, result, '신청을 처리했습니다.');
});
