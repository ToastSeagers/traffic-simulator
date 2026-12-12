# Capturing the user-guide screenshots

`scripts/capture-docs.mjs` makes every screenshot in `docs/user/img/`, so they can be redone when the screen changes (DOC-11).

## Run it

```
npm run docs:capture                                   # every shot, about 2 minutes
npm run docs:capture -- --only 05-dashboard,16-optimiser-results
npm run docs:capture -- --list                         # the shot names
npm run docs:capture -- --url http://localhost:5173/   # use a server that is already running
npm run docs:capture -- --browser "C:/path/to/chrome.exe"
```

What it needs: Node 22 or later, an installed Chrome or Edge (it looks under Program Files, `/usr/bin` and `/Applications`; set `CHROME_PATH` or pass `--browser` to use another), and an internet connection for the OpenStreetMap tiles.

How it works: it starts the Vite dev server on port 5188 (unless you give `--url`), starts the browser headless with a temporary profile on debugging port 9388, and drives the page over the Chrome DevTools Protocol using Node's own `fetch` and `WebSocket`. No extra npm package. Each shot is saved as WebP at a fixed 1440 x 900 window. Everything it started (server, browser, temporary profile) is stopped when it ends, also after an error or Ctrl+C.

Each shot opens the app with clean storage, the welcome box dismissed and the light theme (it reads better on paper), then loads an example map.

## After a run

1. Open every changed image and look at it. Redo any that is blank, half loaded or shows the wrong thing (tiles can be slow: `waitForTiles` waits for them).
2. Keep the whole `docs/user/img/` folder under 3 MB. Quality is 80 in `page.shot`; lower it for a big file.
3. Keep the OpenStreetMap attribution visible in any shot that shows the map. Documentation screenshots in small numbers are fine under the tile usage policy (https://operations.osmfoundation.org/policies/tiles/), but do not re-run the whole script in a loop.
4. Run `npm run docs` and `npm run docs:check`.

## Add or redo a shot

A shot is a small recipe near the end of `capture-docs.mjs`:

```js
shot('05-dashboard', async (page) => {
    await openExample(page, 'corridor.json'); // light theme, example loaded, tiles ready
    await runTraffic(page, 6000); // Simulation Mode, Max speed, Start, wait past the warm-up
    await page.click('#btn-pause');
    await page.scrollPanelTo('#metric-status', 150); // put the Dashboard under the header
    await page.shot('05-dashboard'); // saves docs/user/img/05-dashboard.webp
});
```

The name is the file name without `.webp`. It must match the image the page names (`![alt](img/05-dashboard.webp)`). To add one:

1. Add the `shot(...)` recipe. Use a name that starts with the page number.
2. Run it alone: `npm run docs:capture -- --only your-name`. View the image.
3. In the page, point the image at the `.webp` and delete any `<!-- TODO screenshot -->` comment.

Helpers on `page`:

| Helper | Does |
|---|---|
| `open({ theme })`, `loadExample('corridor.json')` | Fresh app; load a map from `public/examples/` |
| `click(selector)`, `clickText(selector, text)` | Click by CSS selector, or by the text inside |
| `setValue(selector, value)`, `selectByText(selector, text)` | Fill a box or pick a drop-down option (fires the events the app listens for) |
| `setFile(selector, path)` | Give a file input a file from disk |
| `nodeScreen(name)`, `roadScreen(from, to, t)` | Screen position of a node, or a point along a road, of the loaded example |
| `clickAt(x, y)`, `hoverAt(x, y)`, `zoomAt(x, y, ticks)` | Real mouse events on the map |
| `scrollPanelTo(selector, y)` | Scroll the side panel (it is `#ui-panel`) so the element sits `y` pixels from the top |
| `setTheme('dark' or 'light')`, `waitForTiles()`, `wait(ms)`, `waitFor(jsCondition)` | Theme, tiles and timing |
| `eval(js)`, `send(method, params)` | Run JavaScript in the page; send any DevTools Protocol command |
| `box(selector, pad)`, `shot(name, { clip, quality })` | Measure an element; save the screenshot (optionally clipped) |

The app keeps no handle to its map, so `nodeScreen` and `roadScreen` work out screen positions from the map tiles that are showing. Zoom with `zoomAt` around the point you want to keep, and work out positions after zooming.

## Notes

- The printed report shot (`17-printed-report`) emulates print media and an A4-wide window, since headless Chrome cannot print to an image.
- The green-wave shot (`40-green-wave-diagram`) captures the diagram twice and sets the two pictures one above the other on a plain page.
- Clips (short videos) are not made by this script.
- Numbered-arrow overlays are not drawn; no page refers to numbers in an image.
