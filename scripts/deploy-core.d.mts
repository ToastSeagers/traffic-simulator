export const MANIFEST_NAME: string;
export const EXCLUDE: RegExp[];
export const FORBIDDEN_REMOTE_NAMES: string[];
export function isExcluded(rel: string): boolean;
export function hashBytes(bytes: Uint8Array): string;
export function hashFile(file: string): string;
export function listLocalFiles(dir: string, base?: string): string[];
export function remotePath(remoteDir: string, rel: string): string;
export function normaliseRemoteDir(value: string | undefined): string;
export function diffManifests(
    local: Record<string, string>,
    previous: Record<string, string>
): { toUpload: string[]; removed: string[] };
export function orderForUpload(files: string[]): string[];
export function checkRemoteFolder(
    entryNames: string[],
    options?: { allowEmpty?: boolean }
): string[];
export function formatSize(bytes: number): string;
export function entryBundle(html: string): string | null;
