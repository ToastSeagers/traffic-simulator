export interface VerifiedRef {
    pageLine: number;
    path?: string;
    from?: number;
    to?: number;
    id?: string;
    symbol?: string;
    raw: string;
}
export function parseVerifiedComments(text: string): VerifiedRef[];
export function verifiedProblems(
    refs: VerifiedRef[],
    readSource: (path: string) => string | null
): string[];
export function headingIds(markdown: string): { text: string; base: string; id: string }[];
export function glossaryDuplicates(glossaryMarkdown: string): string[];
export function glossaryLinkProblems(markdown: string, glossaryIds: Set<string>): string[];
export function bannedCharacterProblems(markdown: string): string[];
export function strictFrontMatterProblems(data: Record<string, unknown> | null): string[];
export function checkDocs(root: string, options?: { srcDir?: string }): string[];
