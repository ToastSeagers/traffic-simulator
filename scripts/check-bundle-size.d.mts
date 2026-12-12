export const LIMIT_BYTES: number;
export interface BundleSizeResult {
    ok: boolean;
    file: string | null;
    bytes: number;
    limit: number;
    message: string;
}
export function checkBundleSize(distDir: string, limit?: number): BundleSizeResult;
