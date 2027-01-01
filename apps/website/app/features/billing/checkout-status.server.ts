import { TTLCache } from "@isaacs/ttlcache";

const cancellationCache = new TTLCache<string, boolean>({ ttl: 5 * 60_000 });

export const setCancellation = (purchaseId: string) => cancellationCache.set(purchaseId, true);

export const getCancellation = (purchaseId: string) => cancellationCache.get(purchaseId);

export const revokeCancellation = (purchaseId: string) => cancellationCache.delete(purchaseId);
