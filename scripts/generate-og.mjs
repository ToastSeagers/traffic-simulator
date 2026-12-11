/**
 * Generates public/og-default.jpg (1200x630), the share image chat apps and search engines show
 * for the site. It uses the app's own palette (index.css): dark background, green accent. The
 * artwork is a road with a queue stopped at a red light, next to the brand icon (the toast).
 * Text is rendered by sharp with generic sans-serif fonts, so look at the output after running
 * on a different machine. Run with `node scripts/generate-og.mjs`; the output is committed so
 * the build never needs sharp.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const FONT = "'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif";

const car = (x, y, colour) =>
    `<g transform="translate(${x} ${y})">
      <rect width="84" height="42" rx="12" fill="${colour}"/>
      <rect x="52" y="6" width="22" height="30" rx="6" fill="#121212" opacity="0.45"/>
    </g>`;

const art = `
  <!-- faint side streets, like map tiles behind the roads -->
  <g stroke="#262626" stroke-width="14" stroke-linecap="round">
    <path d="M520 110H1200M520 570H1200M1060 0V630M700 0V250M700 430V630"/>
  </g>
  <!-- main roads -->
  <rect x="470" y="300" width="730" height="100" fill="#2e2e2e"/>
  <rect x="850" y="0" width="100" height="630" fill="#2e2e2e"/>
  <rect x="850" y="300" width="100" height="100" fill="#383838"/>
  <path d="M470 350H850M950 350H1200M900 0V300M900 400V630" stroke="#6b6b6b" stroke-width="5" stroke-dasharray="26 22"/>
  <!-- stop line -->
  <rect x="826" y="352" width="10" height="48" fill="#e0e0e0"/>
  <!-- the queue held at the red light -->
  ${car(716, 358, '#4caf50')}
  ${car(612, 358, '#e0e0e0')}
  ${car(508, 358, '#64b5f6')}
  <!-- cross traffic flowing through -->
  <g transform="translate(870 500) rotate(90 21 21)"><rect width="84" height="42" rx="12" fill="#ffb300"/></g>
  <g transform="translate(920 90) rotate(90 21 21)"><rect width="84" height="42" rx="12" fill="#4caf50"/></g>
  <!-- traffic light, red -->
  <g transform="translate(790 198)">
    <rect x="-4" y="-4" width="76" height="164" rx="18" fill="#121212" stroke="#4a4a4a" stroke-width="3"/>
    <circle cx="34" cy="34" r="22" fill="#ff3b30"/>
    <circle cx="34" cy="34" r="36" fill="#ff3b30" opacity="0.22"/>
    <circle cx="34" cy="80" r="20" fill="#3a3320"/>
    <circle cx="34" cy="124" r="20" fill="#1f3322"/>
  </g>
  <!-- node ring, as in the editor -->
  <circle cx="900" cy="350" r="9" fill="#121212" stroke="#4caf50" stroke-width="5"/>`;

const glass = `
    <path fill="#fde68a" d="M-7-21h14c0 15-3 23-7 23s-7-8-7-23z"/>
    <path fill="#f59e0b" d="M-6.6-13h13.2c-.6 10-3.2 15-6.6 15s-6-5-6.6-15z"/>
    <rect x="-1.2" y="1" width="2.4" height="15" fill="#fde68a"/>
    <rect x="-6.5" y="15.5" width="13" height="3" rx="1.5" fill="#fde68a"/>`;

// Brand icon at 112px: the same artwork as scripts/generate-icons.mjs.
const icon = `
  <g transform="translate(70 48) scale(1.75)">
    <rect width="64" height="64" rx="14" fill="#1b2b66"/>
    <g transform="translate(20.5 39) rotate(17)">${glass}</g>
    <g transform="translate(43.5 39) rotate(-17)">${glass}</g>
    <path fill="#fff" d="M32 4l1.7 4.8L38.5 10.5l-4.8 1.7L32 17l-1.7-4.8-4.8-1.7 4.8-1.7z"/>
  </g>`;

const text = `
  <text x="70" y="262" font-family="${FONT}" font-size="92" font-weight="700" fill="#ffffff">Traffic</text>
  <text x="70" y="352" font-family="${FONT}" font-size="92" font-weight="700" fill="#ffffff">Simulator</text>
  <text x="70" y="430" font-family="${FONT}" font-size="40" fill="#e0e0e0">Draw roads on a real map.</text>
  <text x="70" y="484" font-family="${FONT}" font-size="40" fill="#e0e0e0">Add traffic lights.</text>
  <text x="70" y="538" font-family="${FONT}" font-size="40" fill="#4caf50" font-weight="600">Watch the queues.</text>
  <text x="70" y="596" font-family="${FONT}" font-size="26" fill="#9e9e9e">traffic.seagers.co.za</text>`;

const image = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="fade" x1="0" x2="1">
      <stop offset="0" stop-color="#121212" stop-opacity="1"/>
      <stop offset="1" stop-color="#121212" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="#121212"/>
  ${art}
  <rect x="440" width="150" height="630" fill="url(#fade)"/>
  <rect width="440" height="630" fill="#121212"/>
  ${icon}
  ${text}
</svg>`;

fs.mkdirSync(PUBLIC_DIR, { recursive: true });
await sharp(Buffer.from(image))
    .jpeg({ quality: 82, mozjpeg: true })
    .toFile(path.join(PUBLIC_DIR, 'og-default.jpg'));
console.log('Wrote public/og-default.jpg');
