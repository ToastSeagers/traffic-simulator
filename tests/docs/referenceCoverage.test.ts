import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * DOC-03: every control in index.html must be in the controls reference (06) or the numbers
 * reference (07). The ids listed here are skipped because they are not controls or figures a
 * reader works with. Each has a reason.
 */
const SKIPPED: Record<string, string> = {
    app: 'Page container.',
    'ui-panel': 'Side panel container.',
    'map-container': 'Map and canvas container.',
    'leaflet-map': 'The map surface itself, described under the map tools.',
    'simulation-canvas': 'The drawing surface for roads and cars.',
    'print-report': 'Hidden container the print command fills in.',
    'welcome-title': 'Heading of a dialog.',
    'share-open-title': 'Heading of a dialog.',
    'compare-title-dialog': 'Heading of a dialog.',
    'optimise-title-dialog': 'Heading of a dialog.',
    'calibration-title': 'Heading of a dialog.',
    'timespace-title': 'Heading of a dialog.',
    'readme-title': 'Heading of a dialog.',
    'shortcuts-title': 'Heading of a dialog.',
    'calibration-obs-title': 'Section heading inside a dialog.',
    'calibration-compare-title': 'Section heading inside a dialog.',
    'calibration-demand-title': 'Section heading inside a dialog.',
    'calibration-behaviour-title': 'Section heading inside a dialog.',
    'calibration-discharge-title': 'Section heading inside a dialog.',
    'osm-preview-title': 'Heading of the import preview.',
    'readme-content': 'Container the Help text is placed in.',
    'shortcuts-content': 'Container the shortcut list is placed in.',
    'welcome-examples': 'Container for the example buttons in the welcome dialog.',
    'selection-details': 'Container for the Selection panel contents.',
    'optimise-fields': 'Container for the optimiser fields.',
    'coordination-body': 'Container the green-wave editor is built in.',
    'compare-results': 'Container for the comparison tables.',
    'optimise-results': 'Container for the optimiser tables.',
    'optimise-dialog-actions': 'Container for the optimiser dialog buttons.',
    'map-contents-body': 'Container for the Map contents lists.',
    'live-charts-body': 'Container the live charts are drawn in.',
    'metric-types-body': 'Container for the by-type table rows.',
    'scenario-changes-list': 'Container for the list of changes.',
    'calibration-obs-errors-summary': 'Summary line of a details box.',
    'calibration-obs-error-list': 'Container for the list of rejected rows.',
    'osm-preview-lines': 'Container for the import preview lines.',
    'osm-merge-lines': 'Container for the import preview lines.',
    'osm-preview-warnings-list': 'Container for the import warning list.',
    'osm-warnings-list': 'Container for the import warning list.',
    'osm-result-lines': 'Container for the import result lines.',
    'fast-trace-list': 'Container for the repeat-this-run details.',
    'compare-trace-list': 'Container for the repeat-this-run details.',
};

const root = new URL('../../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');

describe('reference pages cover every control id', () => {
    const html = read('index.html');
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const pages =
        read('docs/user/06-reference-controls.md') + read('docs/user/07-reference-numbers.md');

    it('finds the ids', () => {
        expect(ids.length).toBeGreaterThan(200);
    });

    it('has a reason for every skipped id, and each skipped id exists', () => {
        for (const [id, reason] of Object.entries(SKIPPED)) {
            expect(reason.length, id).toBeGreaterThan(5);
            expect(ids, `skipped id ${id} is not in index.html`).toContain(id);
        }
    });

    it('mentions every other id in page 06 or 07', () => {
        const missing = ids.filter((id) => !(id in SKIPPED) && !pages.includes(`\`${id}\``));
        expect(missing).toEqual([]);
    });
});
