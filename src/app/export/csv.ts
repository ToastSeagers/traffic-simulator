/*
 * CSV building for the exports (EXP-05). Pure functions, no DOM, tested.
 *
 * The format: UTF-8 with a byte order mark (so Excel reads accents and en dashes properly), comma
 * separated, CRLF line ends, a header row, a dot as the decimal point and no thousands separators.
 * Any cell that contains a comma, a quote or a line break is wrapped in quotes with inner quotes
 * doubled. Text that a spreadsheet would run as a formula gets an apostrophe in front.
 *
 * The facts about the file (map, scenarios, run numbers, warm-up, version) are written as comment
 * lines at the top, each starting with "# ", then the header row. See metaLines in meta.ts.
 */

export type CsvValue = string | number | null | undefined;

/** Bytes that tell Excel the file is UTF-8. */
export const CSV_BOM = '\uFEFF';

/** Four decimals at most, no exponent, no trailing zeros. Not a number gives an empty cell. */
export function formatNumber(value: number | null | undefined): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return '';
    return String(Number(value.toFixed(4)));
}

/**
 * Stops a spreadsheet from running text as a formula: a cell starting with =, +, - or @ (or a tab
 * or carriage return, which some programs strip first) gets an apostrophe in front. Only text goes
 * through this. Numbers are written by formatNumber, so a negative number stays a number.
 */
export function guardFormula(text: string): string {
    return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** One cell, quoted where it needs to be. */
export function csvCell(value: CsvValue): string {
    if (value === null || value === undefined) return '';
    const text = typeof value === 'number' ? formatNumber(value) : guardFormula(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** One line of cells joined with commas (no line end). */
export function csvLine(cells: readonly CsvValue[]): string {
    return cells.map(csvCell).join(',');
}

/** Rows to text, CRLF after every row (RFC 4180). */
export function toCSV(rows: readonly (readonly CsvValue[])[]): string {
    return rows.map((row) => csvLine(row) + '\r\n').join('');
}

/** A comment line: "# text", on one line, never quoted. */
export function commentLine(text: string): string {
    return `# ${text.replace(/[\r\n]+/g, ' ')}\r\n`;
}

export interface CsvFile {
    /** Facts about the file, one per line, written first as "# " lines. */
    comments: readonly string[];
    header: readonly string[];
    rows: readonly (readonly CsvValue[])[];
}

/** The whole file as text: byte order mark, comment lines, header row, data rows. */
export function csvFile(file: CsvFile): string {
    return CSV_BOM + file.comments.map(commentLine).join('') + toCSV([file.header, ...file.rows]);
}
