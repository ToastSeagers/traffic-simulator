// npm run docs:check: the DOC-18 checks (verified comments, glossary, banned characters, front matter).
import { fileURLToPath } from 'node:url';
import { checkDocs } from './docs/checks.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const problems = checkDocs(root);
if (problems.length > 0) {
    console.error(problems.join('\n'));
    console.error(`\n${problems.length} docs problem(s).`);
    process.exit(1);
}
console.log('Docs checks passed.');
