import { Request, Response } from 'express';
import * as storeService from '../services/store.service';
import { success } from '../utils/response';
import { asyncHandler } from '../utils/asyncHandler';
import { NearbyStoresInput } from '../validators/store.schema';

export const getNearStoreList = asyncHandler(async (req: Request, res: Response) => {
    const { lat, lon, radiusKm, limit } = req.body as NearbyStoresInput;
    const stores = await storeService.getNearStoreList(lat, lon, radiusKm, limit);
    success(res, stores);
});

export const getStore = asyncHandler(async (req: Request, res: Response) => {
    const { storeId } = req.query as { storeId: string };
    const store = await storeService.getStoreDetail(storeId);
    success(res, store);
});

export const getStoreGachaList = asyncHandler(async (req: Request, res: Response) => {
    const { productId } = req.query as { productId: string };
    const stores = await storeService.getStoreGachaList(productId);
    success(res, stores);
});

export const getStoreCatalog = asyncHandler(async (req: Request, res: Response) => {
    const { storeId } = req.query as { storeId: string };
    const products = await storeService.getStoreCatalog(storeId);
    success(res, products);
});
