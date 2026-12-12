#!/usr/bin/env node
/**
 * Captures the screenshots for the user guide (DOC-11).
 *
 *   npm run docs:capture                    every shot
 *   npm run docs:capture -- --only 02-screen-overview,05-dashboard
 *   npm run docs:capture -- --list          the shot names
 *   npm run docs:capture -- --url http://localhost:5173/   use a server that is already running
 *
 * It drives an installed Chrome or Edge in headless mode over the Chrome DevTools Protocol, with
 * Node's own fetch and WebSocket, so it needs no extra npm package. Each shot is a small recipe
 * in the SHOTS list below. scripts/capture-docs.md explains how to add or redo one.
 *
 * Everything the script starts (the dev server, the browser, the temporary profile) is stopped
 * again when it ends, also after an error or Ctrl+C.
 */
import { spawn, spawnSync } from 'node:child_process';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    rmSync,
    statSync,
    writeFileSync,
    readdirSync,
    readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'docs', 'user', 'img');
const WIDTH = 1440;
const HEIGHT = 900;
const DEV_PORT = 5188;
const DEBUG_PORT = 9388;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------
// Starting and stopping things
// ---------------------------------------------------------------------------------------------

/** Every child process and temp folder we made, so cleanup can undo all of it. */
const started = { procs: [], dirs: [] };

function killTree(proc) {
    if (!proc || proc.exitCode !== null || proc.pid === undefined) return;
    try {
        if (process.platform === 'win32') {
            spawnSync('taskkill', ['/pid', String(proc.pid), '/t', '/f'], { stdio: 'ignore' });
        } else {
            process.kill(proc.pid, 'SIGKILL');
        }
    } catch {
        // Already gone.
    }
}

function cleanup() {
    for (const p of started.procs) killTree(p);
    started.procs = [];
    // Give the browser a moment to let go of its profile folder before we delete it.
    if (started.dirs.length) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
    for (const d of started.dirs) {
        try {
            rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        } catch {
            // A locked temp folder is harmless.
        }
    }
    started.dirs = [];
}

function findBrowser(explicit) {
    const candidates = [
        explicit,
        process.env.CHROME_PATH,
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ].filter(Boolean);
    const found = candidates.find((c) => existsSync(c));
    if (!found)
        throw new Error('No Chrome or Edge found. Pass --browser <path> or set CHROME_PATH.');
    return found;
}

async function waitForHttp(url, ms = 30000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        try {
            const r = await fetch(url);
            if (r.ok) return;
        } catch {
            // Not up yet.
        }
        await sleep(300);
    }
    throw new Error(`Timed out waiting for ${url}`);
}

async function startDevServer() {
    const vite = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
    const proc = spawn(process.execPath, [vite, '--port', String(DEV_PORT), '--strictPort'], {
        cwd: ROOT,
        stdio: 'ignore',
    });
    started.procs.push(proc);
    const url = `http://localhost:${DEV_PORT}/`;
    await waitForHttp(url);
    return url;
}

async function startBrowser(explicitPath) {
    const profile = mkdtempSync(join(tmpdir(), 'docs-capture-'));
    started.dirs.push(profile);
    const proc = spawn(
        findBrowser(explicitPath),
        [
            '--headless=new',
            `--remote-debugging-port=${DEBUG_PORT}`,
            `--user-data-dir=${profile}`,
            `--window-size=${WIDTH},${HEIGHT}`,
            '--hide-scrollbars',
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-extensions',
            '--force-device-scale-factor=1',
            'about:blank',
        ],
        { stdio: 'ignore' }
    );
    started.procs.push(proc);
    await waitForHttp(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
    const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?about:blank`, {
        method: 'PUT',
    });
    const target = await res.json();
    return target.webSocketDebuggerUrl;
}

// ---------------------------------------------------------------------------------------------
// A tiny DevTools Protocol client, and the helpers the recipes use
// ---------------------------------------------------------------------------------------------

class Page {
    constructor(ws, baseUrl) {
        this.ws = ws;
        this.baseUrl = baseUrl;
        this.nextId = 1;
        this.pending = new Map();
        ws.addEventListener('message', (ev) => {
            const msg = JSON.parse(ev.data);
            const p = msg.id !== undefined ? this.pending.get(msg.id) : undefined;
            if (!p) return;
            this.pending.delete(msg.id);
            if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
            else p.resolve(msg.result);
        });
    }

    static async connect(wsUrl, baseUrl) {
        const ws = new WebSocket(wsUrl);
        await new Promise((res, rej) => {
            ws.addEventListener('open', res, { once: true });
            ws.addEventListener('error', () => rej(new Error('Could not connect to the browser')), {
                once: true,
            });
        });
        const page = new Page(ws, baseUrl);
        await page.send('Page.enable');
        await page.send('Runtime.enable');
        await page.send('Emulation.setDeviceMetricsOverride', {
            width: WIDTH,
            height: HEIGHT,
            deviceScaleFactor: 1,
            mobile: false,
        });
        return page;
    }

    send(method, params = {}) {
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject, method });
            this.ws.send(JSON.stringify({ id, method, params }));
        });
    }

    /** Runs JavaScript in the page and returns its value. Await works at the top level. */
    async eval(expression) {
        const r = await this.send('Runtime.evaluate', {
            expression: `(async () => { ${expression} })()`,
            awaitPromise: true,
            returnByValue: true,
        });
        if (r.exceptionDetails) {
            const d = r.exceptionDetails;
            throw new Error(`Page error: ${d.exception?.description ?? d.text}`);
        }
        return r.result.value;
    }

    wait(ms) {
        return sleep(ms);
    }

    /** Waits until the JavaScript expression is truthy. */
    async waitFor(expression, ms = 15000, what = expression) {
        const end = Date.now() + ms;
        while (Date.now() < end) {
            if (await this.eval(`return Boolean(${expression});`)) return;
            await sleep(150);
        }
        throw new Error(`Timed out waiting for: ${what}`);
    }

    /** Opens the app fresh: clean storage, welcome dialog out of the way, the chosen theme. */
    async open({ theme = 'dark' } = {}) {
        await this.send('Page.navigate', { url: 'about:blank' });
        await this.send('Page.navigate', { url: this.baseUrl });
        await this.waitFor(`document.readyState === 'complete'`);
        await this.eval(`localStorage.clear(); localStorage.setItem('trafficSim.welcomeSeen', '1');
            localStorage.setItem('theme', ${JSON.stringify(theme)});`);
        await this.send('Page.navigate', { url: this.baseUrl });
        await this.waitFor(`document.readyState === 'complete'`);
        await this.waitFor(
            `!document.getElementById('btn-example-load').disabled`,
            20000,
            'examples list'
        );
        await this.wait(500);
    }

    /** Clicks an element by CSS selector (a real click, so the app's own handlers run). */
    async click(selector) {
        await this.eval(`const el = document.querySelector(${JSON.stringify(selector)});
            if (!el) throw new Error('No element ' + ${JSON.stringify(selector)});
            el.scrollIntoView({ block: 'center' }); el.click();`);
        await this.wait(250);
    }

    /** Clicks the first element of that selector whose text contains the text. */
    async clickText(selector, text) {
        await this.eval(`const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
            .find((e) => e.textContent.includes(${JSON.stringify(text)}));
            if (!el) throw new Error('No ' + ${JSON.stringify(selector)} + ' with text ' + ${JSON.stringify(text)});
            el.scrollIntoView({ block: 'center' }); el.click();`);
        await this.wait(250);
    }

    /** Sets a form field and fires the events the app listens for. */
    async setValue(selector, value) {
        await this.eval(`const el = document.querySelector(${JSON.stringify(selector)});
            if (!el) throw new Error('No element ' + ${JSON.stringify(selector)});
            el.value = ${JSON.stringify(String(value))};
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));`);
        await this.wait(150);
    }

    /** Loads one of the example maps (by its file name, e.g. "corridor.json") and waits for it. */
    async loadExample(file) {
        await this.setValue('#example-select', file);
        await this.click('#btn-example-load');
        this.example = await this.eval(`return await (await fetch('/examples/${file}')).json();`);
        await this.wait(1800);
    }

    /** Where a node of the loaded example is on the screen, found by its name. */
    async nodeScreen(name) {
        const n = this.example.nodes.find((x) => x.name === name);
        if (!n) throw new Error(`No node called ${name}`);
        return this.latLngToScreen(n.lat, n.lng);
    }

    /** A point along the road between two named nodes of the loaded example (t is 0 to 1). */
    async roadScreen(from, to, t = 0.5) {
        const a = this.example.nodes.find((x) => x.name === from);
        const b = this.example.nodes.find((x) => x.name === to);
        return this.latLngToScreen(a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t);
    }

    /** Scrolls the side panel so the element sits `y` pixels from the top of the window (below the sticky header). */
    async scrollPanelTo(selector, y = 150) {
        await this.eval(`const panel = document.getElementById('ui-panel');
            const el = document.querySelector(${JSON.stringify(selector)});
            if (!el) throw new Error('No element ' + ${JSON.stringify(selector)});
            panel.scrollTop += el.getBoundingClientRect().top - ${y};`);
        await this.wait(200);
    }

    /** Picks the option of a select whose text contains the text. */
    async selectByText(selector, text) {
        await this.eval(`const el = document.querySelector(${JSON.stringify(selector)});
            const o = [...el.options].find((x) => x.textContent.includes(${JSON.stringify(text)}));
            if (!o) throw new Error('No option ' + ${JSON.stringify(text)});
            el.value = o.value;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));`);
        await this.wait(200);
    }

    /** Gives a file input a file from disk. */
    async setFile(selector, path) {
        const { root } = await this.send('DOM.getDocument');
        const { nodeId } = await this.send('DOM.querySelector', { nodeId: root.nodeId, selector });
        await this.send('DOM.setFileInputFiles', { files: [path], nodeId });
        await this.wait(500);
    }

    /** Zooms the map in (positive) or out (negative) by wheel ticks, around a screen position. */
    async zoomAt(x, y, ticks) {
        for (let i = 0; i < Math.abs(ticks); i++) {
            await this.send('Input.dispatchMouseEvent', {
                type: 'mouseWheel',
                x,
                y,
                deltaX: 0,
                deltaY: ticks > 0 ? -120 : 120,
            });
            await this.wait(500);
        }
        await this.wait(500);
    }

    /** Dismisses the status message and anything that would sit over the map. */
    async quiet() {
        await this.eval(`document.getElementById('ui-panel').scrollTop = 0;`);
    }

    /** Switches the whole page to the light or dark theme. */
    async setTheme(theme) {
        const now = await this.eval(`return document.documentElement.dataset.theme || '';`);
        if (now !== theme) await this.click('#btn-theme');
        await this.wait(300);
    }

    /** Waits for the map tiles to finish loading (and a beat more so they paint). */
    async waitForTiles() {
        await this.waitFor(
            `(() => { const t = [...document.querySelectorAll('img.leaflet-tile')];
                return t.length > 0 && t.every((i) => i.complete && i.naturalWidth > 0); })()`,
            25000,
            'map tiles'
        );
        await this.wait(600);
    }

    /**
     * The screen position (CSS pixels) of a latitude and longitude, worked out from the map tiles
     * that are showing. The app keeps no handle to its map, so we read the tiles instead.
     */
    async latLngToScreen(lat, lng) {
        return this.eval(`
            const t = [...document.querySelectorAll('img.leaflet-tile')].find((i) => i.complete && i.naturalWidth > 0);
            const m = /\\/(\\d+)\\/(\\d+)\\/(\\d+)\\.(png|jpg)/.exec(t.src);
            const z = +m[1], tx = +m[2], ty = +m[3];
            const r = t.getBoundingClientRect();
            const scale = r.width / 256;
            const n = 256 * Math.pow(2, z);
            const px = ((${lng} + 180) / 360) * n;
            const s = Math.sin((${lat} * Math.PI) / 180);
            const py = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
            return { x: r.left + (px - tx * 256) * scale, y: r.top + (py - ty * 256) * scale };
        `);
    }

    /** A real mouse click at a screen position. */
    async clickAt(x, y) {
        const base = { x, y, button: 'left', clickCount: 1 };
        await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
        await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base });
        await this.wait(350);
    }

    /** Moves the mouse without clicking (for hover effects). */
    async hoverAt(x, y) {
        await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        await this.wait(250);
    }

    /** Saves a screenshot as WebP in docs/user/img. `clip` is {x, y, width, height} in CSS pixels. */
    async shot(name, { clip, quality = 80 } = {}) {
        const params = { format: 'webp', quality, captureBeyondViewport: false };
        if (clip) params.clip = { ...clip, scale: 1 };
        const r = await this.send('Page.captureScreenshot', params);
        mkdirSync(OUT_DIR, { recursive: true });
        const file = join(OUT_DIR, `${name}.webp`);
        writeFileSync(file, Buffer.from(r.data, 'base64'));
        console.log(`  saved ${name}.webp (${(statSync(file).size / 1024).toFixed(0)} KB)`);
    }

    /** The bounding box of an element, for clipping a shot to a dialog. */
    async box(selector, pad = 0) {
        return this.eval(`const el = document.querySelector(${JSON.stringify(selector)});
            if (!el) throw new Error('No element ' + ${JSON.stringify(selector)});
            const r = el.getBoundingClientRect();
            return { x: Math.max(0, r.left - ${pad}), y: Math.max(0, r.top - ${pad}),
                     width: Math.min(${WIDTH}, r.width + ${pad * 2}), height: Math.min(${HEIGHT}, r.height + ${pad * 2}) };`);
    }

    close() {
        try {
            this.ws.close();
        } catch {
            // Closing twice is fine.
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The shots. Add one by adding an entry: a name (the file name without .webp) and a recipe.
// A recipe gets a Page, opens the app, sets it up and calls page.shot(name).
// ---------------------------------------------------------------------------------------------

export const SHOTS = [];
export function shot(name, recipe) {
    SHOTS.push({ name, recipe });
}

// RECIPES-START
/** Opens the app in the light theme (it reads better on paper) with an example map loaded. */
async function openExample(page, file) {
    await page.open({ theme: 'light' });
    await page.loadExample(file);
    await page.waitForTiles();
}

/** Starts the simulation at top speed and waits until the warm-up is over and cars are moving. */
async function runTraffic(page, extraMs = 4000) {
    await page.click('#btn-sim-mode');
    await page.click('.speed-btn[data-speed="max"]');
    await page.click('#btn-start');
    await page.waitFor(
        `!document.getElementById('metric-status').innerText.includes('Warming up')`,
        90000,
        'the warm-up to finish'
    );
    await page.wait(extraMs);
}

/** Makes a new scenario (a copy of the Base map) with the given name. Needs Simulation Mode. */
async function newScenario(page, name) {
    await page.click('#btn-scenario-new');
    await page.setValue('#scenario-name', name);
    await page.click('#scenario-name-form button[type="submit"]');
    await page.wait(500);
}

/** Opens the app in the light theme and imports page 34's own map file (the way Import Map does). */
async function openKenilworth(page) {
    const file = join(ROOT, 'docs', 'user', 'examples', 'kenilworth-junction.json');
    page.example = JSON.parse(readFileSync(file, 'utf8')); // so nodeScreen can find the nodes
    await page.open({ theme: 'light' });
    await page.setFile('#file-import', file);
    await page.waitFor(
        `document.getElementById('status').innerText.includes('Map loaded')`,
        15000,
        'the map to load'
    );
    await page.wait(1500);
    await page.waitForTiles();
}

shot('02-screen-overview', async (page) => {
    await openExample(page, 'corridor.json');
    await page.click('#btn-edit-mode');
    await page.click('#btn-tool-select');
    await page.clickAt(...Object.values(await page.nodeScreen('Light 2')));
    await page.quiet();
    await page.shot('02-screen-overview');
});

shot('05-dashboard', async (page) => {
    await openExample(page, 'corridor.json');
    await runTraffic(page, 6000);
    await page.click('#btn-pause');
    await page.scrollPanelTo('#metric-status', 150);
    await page.shot('05-dashboard');
});

shot('12-turn-arrows-picker', async (page) => {
    await openExample(page, 'single-light.json');
    await page.click('#btn-edit-mode');
    await page.click('#btn-tool-select');
    await page.clickAt(
        ...Object.values(await page.roadScreen('West arm', 'Crossing (lights)', 0.5))
    );
    await page.setValue('#edge-lanes', 2);
    await page.waitFor(`!document.getElementById('edge-arrows').classList.contains('hidden')`);
    await page.scrollPanelTo('#edge-lanes', 190);
    await page.shot('12-turn-arrows-picker');
});

shot('13-stops-on-road', async (page) => {
    await openExample(page, 'corridor.json');
    await page.click('#btn-edit-mode');
    // Zoom in on the road between Light 1 and Light 2 so the stops can be seen.
    const mid = await page.roadScreen('Light 1', 'Light 2', 0.5);
    await page.zoomAt(mid.x, mid.y, 2);
    await page.click('#btn-tool-stop');
    // A click a few pixels below the centre line is the eastbound lane of the two-way road.
    for (const t of [0.4, 0.62]) {
        const p = await page.roadScreen('Light 1', 'Light 2', t);
        await page.clickAt(p.x, p.y + 4);
    }
    await page.click('#btn-tool-select');
    await page.waitFor(`document.getElementById('stop-kind-1')`, 5000, 'the second stop row');
    await page.selectByText('#stop-kind-1', 'Bus stop');
    await page.click('#stop-bay-1');
    await page.scrollPanelTo('#edge-stops', 150);
    await page.shot('13-stops-on-road');
});

shot('15-time-space-diagram', async (page) => {
    await openExample(page, 'corridor.json');
    await page.click('#btn-sim-mode');
    await page.scrollPanelTo('#coordination-run', 8);
    const selects = await page.eval(
        `return [...document.querySelectorAll('#coordination-body select')].length`
    );
    if (selects < 2) throw new Error('Green waves selects not found');
    await page.eval(`const s = document.querySelectorAll('#coordination-body select');
        const pick = (el, t) => { const o = [...el.options].find((x) => x.textContent.includes(t)); el.value = o.value;
            el.dispatchEvent(new Event('change', { bubbles: true })); };
        pick(s[0], 'Main road west'); pick(s[1], 'Main road east');`);
    await page.clickText('#coordination-body button', 'Make a group along this route');
    await page.clickText('#coordination-body button', 'Suggest offsets');
    await page.clickText('#coordination-body button', 'Time-space diagram');
    await page.waitFor(`document.getElementById('timespace-modal').open`);
    await page.wait(600);
    await page.shot('15-time-space-diagram');
});

shot('16-optimiser-results', async (page) => {
    await openExample(page, 'corridor.json');
    await page.click('#btn-sim-mode');
    await page.scrollPanelTo('#optimise-run', 150);
    await page.selectByText('#optimise-scope', 'Light 2');
    await page.click('#btn-optimise-run');
    await page.waitFor(
        `document.getElementById('optimise-modal').open`,
        240000,
        'the optimiser to finish'
    );
    await page.wait(800);
    await page.shot('16-optimiser-results');
});

shot('17-open-shared-project', async (page) => {
    await openExample(page, 'corridor.json');
    await page.click('#btn-sim-mode');
    await newScenario(page, 'Longer main green at Light 2');
    await newScenario(page, 'Shorter cycle');
    await page.click('#btn-share-link');
    // Headless Chrome has no clipboard permission, so the app shows the link in a box instead.
    await page.waitFor(`document.getElementById('share-link-text').value`, 10000, 'the link');
    const link = await page.eval(`return document.getElementById('share-link-text').value;`);
    await page.send('Page.navigate', { url: 'about:blank' });
    await page.send('Page.navigate', { url: link });
    await page.waitFor(
        `document.getElementById('share-open-modal')?.open`,
        20000,
        'the Open shared project box'
    );
    // The page was reloaded, so autosave says it restored the map. Dismiss that note.
    await page.eval(
        `[...document.querySelectorAll('#notice-actions button')].find((b) => b.textContent.includes('Dismiss'))?.click();`
    );
    await page.wait(800);
    await page.shot('17-open-shared-project');
});

shot('17-printed-report', async (page) => {
    await openExample(page, 'corridor.json');
    // A scenario with a longer main green at Light 2, compared with the Base map.
    await page.click('#btn-sim-mode');
    await newScenario(page, 'Longer main green at Light 2');
    await page.click('#btn-edit-mode');
    await page.click('#btn-tool-select');
    await page.clickAt(...Object.values(await page.nodeScreen('Light 2')));
    await page.eval(`const label = [...document.querySelectorAll('#node-phases-container label')]
        .find((l) => l.textContent.includes('Green (s)'));
        const input = label.control; input.value = '30';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));`);
    await page.click('#btn-sim-mode');
    await page.eval(`window.print = () => {};`);
    // A short comparison is enough for a picture of the report.
    await page.scrollPanelTo('#compare-run', 150);
    await page.setValue('#compare-seeds', 3);
    await page.setValue('#compare-warmup', 2);
    await page.setValue('#compare-duration', 10);
    await page.click('#btn-compare-run');
    await page.waitFor(
        `document.getElementById('compare-modal').open`,
        240000,
        'the comparison to finish'
    );
    await page.click('#btn-compare-print');
    // Show the page as paper would: print styles, A4 width, white margins.
    await page.send('Emulation.setEmulatedMedia', { media: 'print' });
    await page.send('Emulation.setDeviceMetricsOverride', {
        width: 794,
        height: 1123,
        deviceScaleFactor: 1,
        mobile: false,
    });
    await page.eval(`const st = document.createElement('style');
        st.textContent = 'body { padding: 60px 56px !important; box-sizing: border-box; }';
        document.head.append(st);`);
    await page.wait(800);
    await page.shot('17-printed-report', { clip: { x: 0, y: 0, width: 794, height: 1123 } });
    await page.send('Emulation.setEmulatedMedia', { media: '' });
    await page.send('Emulation.setDeviceMetricsOverride', {
        width: WIDTH,
        height: HEIGHT,
        deviceScaleFactor: 1,
        mobile: false,
    });
});

shot('27-light-panel', async (page) => {
    await openExample(page, 'single-light.json');
    await page.click('#btn-edit-mode');
    await page.click('#btn-tool-select');
    await page.clickAt(...Object.values(await page.nodeScreen('Crossing (lights)')));
    await page.scrollPanelTo('#node-phases-container', 190);
    await page.shot('27-light-panel');
});

shot('28-calibration-compare', async (page) => {
    await openExample(page, 'corridor.json');
    await page.setFile(
        '#calibration-file',
        join(ROOT, 'public', 'examples', 'observations-corridor.csv')
    );
    await page.waitFor(
        `document.getElementById('calibration-panel-status').innerText.toLowerCase().includes('observ')
         && !document.getElementById('calibration-panel-status').innerText.includes('No observations')`,
        15000,
        'the observations to load'
    );
    await page.click('#btn-calibration-open');
    await page.waitFor(`document.getElementById('calibration-modal').open`);
    await page.click('#btn-calibration-compare');
    await page.waitFor(
        `document.querySelectorAll('#calibration-table tbody tr').length > 1
         && document.getElementById('calibration-busy').hidden`,
        240000,
        'Compare now to finish'
    );
    await page.eval(`let el = document.getElementById('calibration-table');
        while (el) { el.scrollTop = 0; el = el.parentElement; }`);
    await page.wait(500);
    await page.shot('28-calibration-compare');
});

shot('30-compare-box-corridor', async (page) => {
    await openExample(page, 'corridor.json');
    await page.click('#btn-sim-mode');
    await page.scrollPanelTo('#scenarios', 150);
    await page.click('#btn-scenario-new');
    await page.setValue('#scenario-name', 'Longer main green at Light 2');
    await page.click('#scenario-name-form button[type="submit"]');
    await page.wait(500);
    await page.scrollPanelTo('#compare-run', 150);
    await page.shot('30-compare-box-corridor');
});

shot('40-two-lane-approach', async (page) => {
    await openExample(page, 'single-light.json');
    await page.click('#btn-edit-mode');
    await page.click('#btn-tool-select');
    // Zoom in around the middle of the west arm, so the whole arm stays on screen.
    const arm = await page.roadScreen('West arm', 'Crossing (lights)', 0.5);
    await page.zoomAt(arm.x, arm.y, 1);
    await page.clickAt(
        ...Object.values(await page.roadScreen('West arm', 'Crossing (lights)', 0.5))
    );
    await page.setValue('#edge-lanes', 2);
    await page.eval(`document.getElementById('ui-panel').scrollTop = 0;`);
    await page.wait(300);
    await page.shot('40-two-lane-approach');
});

shot('40-green-wave-diagram', async (page) => {
    await openExample(page, 'corridor.json');
    await page.click('#btn-sim-mode');
    await page.scrollPanelTo('#coordination-run', 150);
    await page.eval(`const s = document.querySelectorAll('#coordination-body select');
        const pick = (el, t) => { const o = [...el.options].find((x) => x.textContent.includes(t)); el.value = o.value;
            el.dispatchEvent(new Event('change', { bubbles: true })); };
        pick(s[0], 'Main road west'); pick(s[1], 'Main road east');`);
    await page.clickText('#coordination-body button', 'Make a group along this route');
    // Before: the lights all start together.
    const grab = async () => {
        await page.clickText('#coordination-body button', 'Time-space diagram');
        await page.waitFor(`document.getElementById('timespace-modal').open`);
        await page.wait(700);
        const box = await page.box('#timespace-canvas', 6);
        // Scaled down a little so the finished picture is under 1000 px wide.
        const r = await page.send('Page.captureScreenshot', {
            format: 'png',
            clip: { ...box, scale: 0.9 },
        });
        await page.click('#btn-timespace-close');
        return { data: r.data, box: { width: box.width * 0.9, height: box.height * 0.9 } };
    };
    const before = await grab();
    await page.clickText('#coordination-body button', 'Suggest offsets');
    await page.clickText('#coordination-body button', 'Apply to lights');
    const after = await grab();
    // Put the two pictures side by side on a plain page and photograph that.
    const w = Math.round(before.box.width);
    const h = Math.round(before.box.height);
    await page.eval(`document.body.innerHTML = '';
        document.body.style.cssText = 'margin:0;background:#fff;font:600 18px sans-serif;color:#111;';
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;flex-direction:column;gap:14px;padding:12px;width:${w}px;';
        for (const [label, data] of [['Before: all lights start together', ${JSON.stringify(before.data)}],
                                     ['After: Suggest offsets, applied', ${JSON.stringify(after.data)}]]) {
            const col = document.createElement('div');
            col.innerHTML = '<div style="margin-bottom:8px">' + label + '</div><img style="display:block" src="data:image/png;base64,' + data + '">';
            row.append(col);
        }
        document.body.append(row);`);
    await page.wait(500);
    await page.send('Emulation.setDeviceMetricsOverride', {
        width: w + 24,
        height: 2 * h + 100,
        deviceScaleFactor: 1,
        mobile: false,
    });
    await page.wait(300);
    await page.shot('40-green-wave-diagram', {
        clip: { x: 0, y: 0, width: w + 24, height: 2 * h + 100 },
    });
    await page.send('Emulation.setDeviceMetricsOverride', {
        width: WIDTH,
        height: HEIGHT,
        deviceScaleFactor: 1,
        mobile: false,
    });
});
shot('34-kenilworth-map', async (page) => {
    await openKenilworth(page);
    await page.click('#btn-edit-mode');
    // One notch out, so the north and south ends of Main Road are on screen too.
    await page.zoomAt(900, 450, -1);
    await page.click('#btn-tool-select');
    await page.clickAt(...Object.values(await page.nodeScreen('Main Road at Murray Road')));
    await page.quiet();
    await page.shot('34-kenilworth-map');
});

shot('34-calibration-compare', async (page) => {
    await openKenilworth(page);
    await page.setFile(
        '#calibration-file',
        join(ROOT, 'docs', 'user', 'examples', 'kenilworth-observations.csv')
    );
    await page.waitFor(
        `document.getElementById('calibration-panel-status').innerText.toLowerCase().includes('observ')
         && !document.getElementById('calibration-panel-status').innerText.includes('No observations')`,
        15000,
        'the observations to load'
    );
    await page.click('#btn-calibration-open');
    await page.waitFor(`document.getElementById('calibration-modal').open`);
    await page.click('#btn-calibration-compare');
    await page.waitFor(
        `document.querySelectorAll('#calibration-table tbody tr').length > 1
         && document.getElementById('calibration-busy').hidden`,
        240000,
        'Compare now to finish'
    );
    // Scroll the window down to the table, so the queue row that misses its target is on show.
    await page.eval(`const row = [...document.querySelectorAll('#calibration-table tbody tr')]
        .find((r) => r.textContent.includes('queue') || r.textContent.includes('Queue'));
        (row ?? document.getElementById('calibration-table')).scrollIntoView({ block: 'center' });`);
    await page.wait(500);
    await page.shot('34-calibration-compare');
});

shot('34-compare-results', async (page) => {
    await openKenilworth(page);
    await page.click('#btn-sim-mode');
    await page.scrollPanelTo('#compare-run', 150);
    // The scenario in the file is ticked already. Use the app's starting values (10 runs, 300 s, 1800 s).
    await page.click('#btn-compare-run');
    await page.waitFor(
        `document.getElementById('compare-modal').open`,
        600000,
        'the comparison to finish'
    );
    await page.wait(800);
    // Open the approach figures and scroll so the whole-map table and the approach rows both show.
    await page.eval(
        `const d = document.querySelector('#compare-results details'); if (d) d.open = true;`
    );
    await page.wait(300);
    await page.eval(`const r = document.getElementById('compare-results');
        let el = r; while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement;
        if (el) el.scrollTop = 150;`);
    await page.wait(300);
    await page.shot('34-compare-results');
});

// RECIPES-END

// ---------------------------------------------------------------------------------------------

function parseArgs(argv) {
    const args = { only: null, url: null, browser: null, list: false };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--only') args.only = argv[++i].split(',');
        else if (a === '--url') args.url = argv[++i];
        else if (a === '--browser') args.browser = argv[++i];
        else if (a === '--list') args.list = true;
        else throw new Error(`Unknown option ${a}`);
    }
    return args;
}

export async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.list) {
        for (const s of SHOTS) console.log(s.name);
        return;
    }
    const chosen = args.only ? SHOTS.filter((s) => args.only.includes(s.name)) : SHOTS;
    if (args.only) {
        const missing = args.only.filter((n) => !SHOTS.some((s) => s.name === n));
        if (missing.length) throw new Error(`No such shot: ${missing.join(', ')}`);
    }
    mkdirSync(OUT_DIR, { recursive: true });

    const baseUrl = args.url ?? (await startDevServer());
    const wsUrl = await startBrowser(args.browser);
    const page = await Page.connect(wsUrl, baseUrl);
    let failed = 0;
    for (const s of chosen) {
        console.log(s.name);
        try {
            await s.recipe(page);
        } catch (e) {
            failed++;
            console.error(`  FAILED: ${e.message}`);
        }
    }
    page.close();
    const total = readdirSync(OUT_DIR)
        .filter((f) => f.endsWith('.webp'))
        .reduce((sum, f) => sum + statSync(join(OUT_DIR, f)).size, 0);
    console.log(`img folder total: ${(total / 1024).toFixed(0)} KB`);
    if (failed) process.exitCode = 1;
}

export { Page, startBrowser, startDevServer, cleanup, WIDTH, HEIGHT };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    for (const sig of ['SIGINT', 'SIGTERM']) {
        process.on(sig, () => {
            cleanup();
            process.exit(130);
        });
    }
    process.on('exit', cleanup);
    main()
        .catch((e) => {
            console.error(e.message);
            process.exitCode = 1;
        })
        .finally(cleanup);
}
