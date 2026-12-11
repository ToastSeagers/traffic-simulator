/** One entry of `public/examples/index.json`. */
export interface ExampleInfo {
    /** File name inside `examples/`, such as `single-light.json`. */
    file: string;
    title: string;
    /** One line: what the map is. */
    description: string;
    /** One line: what it is good for showing. */
    teaches: string;
    /** True for the few that the welcome dialog offers. The picker lists all. */
    featured: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);

/** Only a plain file name ending in .json: no folders, no `..`, no address of another site. */
export function isSafeExampleFile(file: string): boolean {
    return /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(file) && !file.includes('..');
}

/** Reads the manifest. Entries that are not usable are left out, so one bad line cannot hide the rest. */
export function parseExampleIndex(data: unknown): ExampleInfo[] {
    if (!Array.isArray(data)) return [];
    const examples: ExampleInfo[] = [];
    for (const item of data) {
        if (!isRecord(item)) continue;
        const { file, title, description, teaches, featured } = item;
        if (typeof file !== 'string' || !isSafeExampleFile(file)) continue;
        if (typeof title !== 'string' || title === '') continue;
        if (typeof description !== 'string') continue;
        examples.push({
            file,
            title,
            description,
            teaches: typeof teaches === 'string' ? teaches : '',
            featured: featured === true,
        });
    }
    return examples;
}

/** Fetches the list of examples. A relative address, so a deploy under a sub-path still works. */
export async function fetchExampleIndex(): Promise<ExampleInfo[]> {
    const res = await fetch('./examples/index.json');
    if (!res.ok) throw new Error(`The examples list could not be loaded (${res.status}).`);
    return parseExampleIndex(await res.json());
}

/** Fetches the text of one example map. */
export async function fetchExample(file: string): Promise<string> {
    if (!isSafeExampleFile(file)) throw new Error('That is not an example map.');
    const res = await fetch(`./examples/${file}`);
    if (!res.ok) throw new Error(`The example could not be loaded (${res.status}).`);
    return res.text();
}
