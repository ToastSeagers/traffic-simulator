export const SITE: string;
export interface CheckResult {
    name: string;
    ok: boolean;
    detail: string;
}
export function runChecks(site?: string): Promise<CheckResult[]>;
export function report(results: CheckResult[], log?: (line: string) => void): boolean;
