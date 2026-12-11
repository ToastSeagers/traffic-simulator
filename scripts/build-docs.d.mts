export function buildDocs(options?: { srcDir?: string; outDir?: string }): Promise<{
    pages: number;
    bytes: number;
    errors: string[];
    warnings: string[];
}>;
