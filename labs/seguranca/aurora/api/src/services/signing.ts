import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

const DOWNLOAD_TTL_SECONDS = 15 * 60;

function signature(exportId: number | string, expires: number): string {
  return createHmac('sha256', config.downloadSigningSecret).update(`${exportId}.${expires}`).digest('hex');
}

export function signedDownloadPath(exportId: number): string {
  const expires = Math.floor(Date.now() / 1000) + DOWNLOAD_TTL_SECONDS;
  return `/api/exports/${exportId}/download?exp=${expires}&sig=${signature(exportId, expires)}`;
}

export function verifyDownload(exportId: string, expires: string, sig: string): boolean {
  const exp = Number(expires);
  if (!Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = Buffer.from(signature(exportId, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
