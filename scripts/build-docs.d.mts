export function buildDocs(options?: { srcDir?: string; outDir?: string }): Promise<{
    pages: number;
    bytes: number;
    errors: string[];
    warnings: string[];
}>;

/** Wraps each bare Markdown <table> in a sideways-scrolling box; raw HTML tables are left alone. */
export function wrapTables(html: string): string;
