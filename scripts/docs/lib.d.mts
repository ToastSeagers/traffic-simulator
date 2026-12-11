export interface FrontMatter {
    [key: string]: string | boolean | string[];
}
export interface Banner {
    kind: string;
    html: string;
}
export interface LinkContext {
    fromFile: string;
    pages: Set<string>;
    exists: (path: string) => boolean;
}
export interface LinkResult {
    href: string;
    error?: string;
    pageFile?: string;
    hash?: string;
}
export interface PageHeading {
    depth: number;
    text: string;
    id: string;
}
export interface SearchEntry {
    t: string;
    u: string;
    h: [string, string][];
}
export const SKIPPED_FILES: Set<string>;
export const REPO_BLOB_URL: string;
export const STATUSES: string[];
export const NUMBERS_PAGE: string;
export const NO_NUMBERS_PAGES: Set<string>;
export const LANDSCAPE_PAGES: Set<string>;
export const GROUPS: { id: string; title: string }[];
export function isBuiltFile(name: string): boolean;
export function htmlName(mdName: string): string;
export function parseFrontMatter(source: string): { data: FrontMatter | null; body: string };
export function frontMatterProblems(data: FrontMatter | null): string[];
export function stripHtmlComments(text: string): string;
export function slugifyHeading(text: string): string;
export class SlugCounter {
    next(text: string): string;
}
export function rewriteLink(href: string, ctx: LinkContext): LinkResult;
export function formatDate(text: unknown): string;
export function showsNumbers(file: string, data: FrontMatter | null): boolean;
export function bannersFor(file: string, data: FrontMatter, appVersion?: string): Banner[];
export function escapeHtml(text: string): string;
export function placeFile(name: string): { group: string; rank: [number, number, string] };
export function orderPages(names: string[]): { file: string; group: string }[];
export function groupPages(
    ordered: { file: string; group: string }[]
): { id: string; title: string; pages: { file: string; group: string }[] }[];
export function buildSearchIndex(
    pages: { file: string; title: string; headings: PageHeading[] }[]
): SearchEntry[];
