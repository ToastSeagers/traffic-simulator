/**
 * Generates the Traffic Simulator icon set into public/. The mark is the brand's toast, as in
 * "cheers": two champagne flutes clinking, gold on navy (the same icon as seagers.co.za).
 * Generated files are committed, so the build never needs sharp. Run with
 * `node scripts/generate-icons.mjs` after changing the design below, and do not hand-edit outputs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

// 64x64 design grid. `rounded` rounds the background corners (iOS applies its own mask, so the
// Apple icon is square). `padding` shrinks the artwork towards the centre, as a fraction of the
// grid, so the maskable icon survives a circular crop.
const svg = ({ rounded = true, padding = 0 } = {}) => {
    const scale = 1 - padding * 2;
    const glass = `
    <path fill="#fde68a" d="M-7-21h14c0 15-3 23-7 23s-7-8-7-23z"/>
    <path fill="#f59e0b" d="M-6.6-13h13.2c-.6 10-3.2 15-6.6 15s-6-5-6.6-15z"/>
    <rect x="-1.2" y="1" width="2.4" height="15" fill="#fde68a"/>
    <rect x="-6.5" y="15.5" width="13" height="3" rx="1.5" fill="#fde68a"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#111827"/><stop offset="1" stop-color="#1e3a8a"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="${rounded ? 14 : 0}" fill="url(#bg)"/>
  <g transform="translate(32 32) scale(${scale}) translate(-32 -32)">
    <g transform="translate(20.5 39) rotate(17)">${glass}
    </g>
    <g transform="translate(43.5 39) rotate(-17)">${glass}
    </g>
    <path fill="#ffffff" d="M32 4l1.7 4.8L38.5 10.5l-4.8 1.7L32 17l-1.7-4.8-4.8-1.7 4.8-1.7z"/>
  </g>
</svg>`;
};

const png = (size, options) =>
    sharp(Buffer.from(svg(options)), { density: 72 * (size / 64) * 4 })
        .resize(size, size)
        .png({ compressionLevel: 9, palette: true })
        .toBuffer();

// A multi-size .ico: 6-byte header, one 16-byte entry per image, then the PNG images.
function icoFromPngs(images) {
    const header = Buffer.alloc(6);
    header.writeUInt16LE(1, 2); // type: icon
    header.writeUInt16LE(images.length, 4);
    const entries = Buffer.alloc(16 * images.length);
    let offset = 6 + entries.length;
    images.forEach(({ size, data }, i) => {
        const at = i * 16;
        entries.writeUInt8(size, at);
        entries.writeUInt8(size, at + 1);
        entries.writeUInt16LE(1, at + 4); // colour planes
        entries.writeUInt16LE(32, at + 6); // bits per pixel
        entries.writeUInt32LE(data.length, at + 8);
        entries.writeUInt32LE(offset, at + 12);
        offset += data.length;
    });
    return Buffer.concat([header, entries, ...images.map((image) => image.data)]);
}

const write = (name, data) => fs.writeFileSync(path.join(PUBLIC_DIR, name), data);

fs.mkdirSync(PUBLIC_DIR, { recursive: true });
const sizes = [16, 32, 48];
const icoImages = await Promise.all(
    sizes.map(async (size) => ({ size, data: await png(size, { rounded: true }) }))
);
write('favicon.ico', icoFromPngs(icoImages));
write('icon.svg', svg({ rounded: true }) + '\n');
write('apple-touch-icon.png', await png(180, { rounded: false }));
write('icon-192.png', await png(192, { rounded: true }));
write('icon-512.png', await png(512, { rounded: true }));
write('icon-maskable-512.png', await png(512, { rounded: false, padding: 0.15 }));
console.log('Icons written to public/');
