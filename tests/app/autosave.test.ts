import { describe, it, expect } from 'vitest';
import { Graph } from '../../src/sim';
import {
    AUTOSAVE_KEY,
    Autosave,
    Debounce,
    SAVE_DELAY_MS,
    VIEW_SAVE_DELAY_MS,
    describeSavedAt,
    encodeEntry,
    parseEntry,
} from '../../src/app/autosave';
import type { Scheduler, StorageLike } from '../../src/app/autosave';
import { ScenarioController } from '../../src/app/scenarios';
import { must } from '../sim/helpers';

/** A timer you move by hand. */
class FakeClock {
    now = 0;
    private tasks: Array<{ id: number; at: number; fn: () => void }> = [];
    private next = 1;

    schedule: Scheduler = (fn, ms) => {
        const id = this.next++;
        this.tasks.push({ id, at: this.now + ms, fn });
        return () => {
            this.tasks = this.tasks.filter((t) => t.id !== id);
        };
    };

    advance(ms: number): void {
        this.now += ms;
        const due = this.tasks.filter((t) => t.at <= this.now).sort((a, b) => a.at - b.at);
        this.tasks = this.tasks.filter((t) => t.at > this.now);
        for (const t of due) t.fn();
    }
}

class FakeStorage implements StorageLike {
    data = new Map<string, string>();
    getItem(key: string): string | null {
        return this.data.get(key) ?? null;
    }
    setItem(key: string, value: string): void {
        this.data.set(key, value);
    }
    removeItem(key: string): void {
        this.data.delete(key);
    }
}

/** A storage that refuses everything, like a blocked or full one. */
const throwingStorage: StorageLike = {
    getItem: () => {
        throw new Error('blocked');
    },
    setItem: () => {
        throw new Error('quota');
    },
    removeItem: () => {
        throw new Error('blocked');
    },
};

const VIEW = { lat: -33.99, lng: 18.47, zoom: 16 };

function drawnGraph(): Graph {
    const g = new Graph();
    const a = g.addNode(-33.99, 18.47);
    const b = g.addNode(-33.991, 18.472);
    g.addEdge(a, b);
    return g;
}

function setup(storage: StorageLike | null, graph = new Graph()) {
    const clock = new FakeClock();
    let problems = 0;
    const autosave = new Autosave(graph, () => VIEW, {
        storage,
        schedule: clock.schedule,
        now: () => new Date('2026-12-11T10:00:00Z'),
        onProblem: () => problems++,
    });
    return { graph, clock, autosave, problems: () => problems };
}

describe('autosave', () => {
    it('uses a versioned key', () => {
        expect(AUTOSAVE_KEY).toBe('trafficSim.autosave.v1');
    });

    it('saves after the debounce', () => {
        const storage = new FakeStorage();
        const { graph, clock } = setup(storage);
        const a = graph.addNode(-33.99, 18.47);
        graph.addNode(-33.991, 18.472);
        expect(a.id).toBe('node_0');
        clock.advance(SAVE_DELAY_MS - 1);
        expect(storage.data.has(AUTOSAVE_KEY)).toBe(false);
        clock.advance(1);
        const entry = parseEntry(storage.getItem(AUTOSAVE_KEY));
        expect(entry?.view).toEqual(VIEW);
        expect(entry?.savedAt).toBe('2026-12-11T10:00:00.000Z');
        expect(JSON.parse(entry?.map ?? '{}').nodes).toHaveLength(2);
    });

    it('waits for a pause in editing, then saves once', () => {
        const storage = new FakeStorage();
        let writes = 0;
        const counting: StorageLike = {
            getItem: (k) => storage.getItem(k),
            setItem: (k, v) => {
                writes++;
                storage.setItem(k, v);
            },
            removeItem: (k) => storage.removeItem(k),
        };
        const { graph, clock } = setup(counting);
        for (let i = 0; i < 5; i++) {
            graph.addNode(-33.99 - i / 1000, 18.47);
            clock.advance(SAVE_DELAY_MS - 100);
        }
        expect(writes).toBe(0);
        clock.advance(100);
        expect(writes).toBe(1);
    });

    it('restores a valid entry through the loader checks', () => {
        const storage = new FakeStorage();
        const first = setup(storage, drawnGraph());
        first.graph.addNode(-33.992, 18.473); // an edit, so a save is queued
        first.clock.advance(SAVE_DELAY_MS);

        const second = setup(storage);
        const result = second.autosave.restore();
        expect(result.kind).toBe('restored');
        expect(second.graph.nodes.size).toBe(3);
        expect(second.graph.edges.size).toBe(1);
        expect(second.graph.view).toEqual(VIEW);
    });

    it('does not save a restore as an edit, and saves nothing for an untouched empty map', () => {
        const storage = new FakeStorage();
        const { clock, autosave } = setup(storage);
        autosave.restore();
        clock.advance(5000);
        expect(storage.data.size).toBe(0);
    });

    it('discards a corrupt entry and starts empty', () => {
        for (const bad of [
            'not json',
            '[]',
            '{"savedAt":"x","map":"{}"}',
            '{"savedAt":"2026-12-11T10:00:00Z","map":"nope"}',
        ]) {
            const storage = new FakeStorage();
            storage.setItem(AUTOSAVE_KEY, bad);
            const { graph, autosave } = setup(storage);
            expect(autosave.restore().kind, bad).toBe('discarded');
            expect(graph.nodes.size).toBe(0);
            expect(storage.data.has(AUTOSAVE_KEY)).toBe(false);
        }
    });

    it('survives a storage that throws', () => {
        const { graph, clock, autosave, problems } = setup(throwingStorage);
        expect(autosave.restore().kind).toBe('none'); // the read throws; no crash
        expect(problems()).toBe(1); // reported once, on the first failure
        graph.addNode(-33.99, 18.47);
        expect(() => clock.advance(SAVE_DELAY_MS)).not.toThrow();
        graph.addNode(-33.98, 18.47);
        clock.advance(SAVE_DELAY_MS);
        expect(autosave.ok).toBe(false);
        expect(problems()).toBe(1);
    });

    it('survives having no storage at all', () => {
        const { graph, clock, autosave, problems } = setup(null);
        expect(autosave.ok).toBe(false);
        expect(problems()).toBe(1);
        graph.addNode(-33.99, 18.47);
        expect(() => clock.advance(SAVE_DELAY_MS)).not.toThrow();
    });

    it('reports a full storage once and keeps going', () => {
        const storage = new FakeStorage();
        let full = true;
        const flaky: StorageLike = {
            getItem: (k) => storage.getItem(k),
            setItem: (k, v) => {
                if (full) throw new Error('quota');
                storage.setItem(k, v);
            },
            removeItem: (k) => storage.removeItem(k),
        };
        const { graph, clock, autosave, problems } = setup(flaky);
        graph.addNode(-33.99, 18.47);
        clock.advance(SAVE_DELAY_MS);
        expect(autosave.ok).toBe(false);
        full = false;
        graph.addNode(-33.98, 18.47);
        clock.advance(SAVE_DELAY_MS);
        expect(autosave.ok).toBe(true);
        expect(problems()).toBe(1);
    });

    it('start fresh clears the graph and the entry, and does not save an empty map', () => {
        const storage = new FakeStorage();
        const first = setup(storage, drawnGraph());
        first.graph.addNode(-33.992, 18.473);
        first.clock.advance(SAVE_DELAY_MS);
        const { graph, clock, autosave } = setup(storage);
        autosave.restore();
        autosave.startFresh();
        expect(graph.nodes.size).toBe(0);
        expect(storage.data.has(AUTOSAVE_KEY)).toBe(false);
        clock.advance(5000);
        expect(storage.data.has(AUTOSAVE_KEY)).toBe(false);
        graph.addNode(-33.99, 18.47); // a real change after Start fresh saves again
        clock.advance(SAVE_DELAY_MS);
        expect(storage.data.has(AUTOSAVE_KEY)).toBe(true);
    });

    it('saves a view change after one second, only when something is saved', () => {
        const storage = new FakeStorage();
        const { graph, clock, autosave } = setup(storage);
        autosave.viewChanged();
        clock.advance(VIEW_SAVE_DELAY_MS);
        expect(storage.data.size).toBe(0); // nothing saved yet: a pan alone writes nothing
        graph.addNode(-33.99, 18.47);
        clock.advance(SAVE_DELAY_MS);
        const before = storage.getItem(AUTOSAVE_KEY);
        autosave.viewChanged();
        clock.advance(VIEW_SAVE_DELAY_MS - 1);
        expect(storage.getItem(AUTOSAVE_KEY)).toBe(before);
        clock.advance(1);
        expect(parseEntry(storage.getItem(AUTOSAVE_KEY))?.map).toBe(parseEntry(before)?.map);
    });

    it('holds its own saves while another tab has changed the entry', () => {
        const storage = new FakeStorage();
        const { graph, clock, autosave } = setup(storage);
        expect(autosave.storageChanged('something.else')).toBe(false);
        expect(autosave.storageChanged(AUTOSAVE_KEY)).toBe(true);
        graph.addNode(-33.99, 18.47);
        clock.advance(5000);
        expect(storage.data.size).toBe(0);
        autosave.keepMine();
        clock.advance(SAVE_DELAY_MS);
        expect(storage.data.has(AUTOSAVE_KEY)).toBe(true);
    });

    it('ignores an entry stored under another version of the key', () => {
        const storage = new FakeStorage();
        storage.setItem(
            'trafficSim.autosave.v2',
            encodeEntry({ savedAt: '2026-12-11T10:00:00Z', map: drawnGraph().toJSON(), view: null })
        );
        const { graph, autosave } = setup(storage);
        expect(autosave.restore().kind).toBe('none');
        expect(graph.nodes.size).toBe(0);
        expect(storage.data.has('trafficSim.autosave.v2')).toBe(true); // left alone
    });
});

describe('parseEntry', () => {
    it('round-trips an entry and drops a bad view', () => {
        const entry = { savedAt: '2026-12-11T10:00:00Z', map: '{"nodes":[]}', view: VIEW };
        expect(parseEntry(encodeEntry(entry))).toEqual(entry);
        const bad = parseEntry(JSON.stringify({ ...entry, view: { lat: 999, lng: 0, zoom: 1 } }));
        expect(bad?.view).toBeNull();
    });

    it('refuses nothing, junk and wrong shapes', () => {
        expect(parseEntry(null)).toBeNull();
        expect(parseEntry('')).toBeNull();
        expect(parseEntry('{')).toBeNull();
        expect(parseEntry('null')).toBeNull();
        expect(parseEntry('{"savedAt":5,"map":"x"}')).toBeNull();
    });
});

describe('Debounce', () => {
    it('runs once after the last trigger, and can be cleared or flushed', () => {
        const clock = new FakeClock();
        let runs = 0;
        const d = new Debounce(() => runs++, 100, clock.schedule);
        d.trigger();
        clock.advance(50);
        d.trigger();
        clock.advance(99);
        expect(runs).toBe(0);
        clock.advance(1);
        expect(runs).toBe(1);
        d.trigger();
        d.clear();
        clock.advance(500);
        expect(runs).toBe(1);
        d.trigger();
        d.flush();
        expect(runs).toBe(2);
    });
});

describe('describeSavedAt', () => {
    it('gives a readable date, or the raw text when it is not a date', () => {
        expect(describeSavedAt('2026-12-11T10:00:00Z', 'en-ZA')).toContain('2026');
        expect(describeSavedAt('garbage')).toBe('garbage');
    });
});

describe('autosave with scenarios', () => {
    it('keeps the scenarios and the open one, and brings them back', () => {
        const storage = new FakeStorage();
        const graph = drawnGraph();
        const scenarios = new ScenarioController(graph);
        const clock = new FakeClock();
        const autosave = new Autosave(graph, () => VIEW, {
            storage,
            schedule: clock.schedule,
            save: () => scenarios.toProjectText(),
            load: (text) => {
                scenarios.loadProjectText(text);
            },
        });
        scenarios.subscribe(() => autosave.changed());

        scenarios.create('Proposal');
        scenarios.create('Closed road');
        graph.removeEdge(must(graph.edges.get('edge_0')));
        scenarios.rename(must(scenarios.scenarios[0]).id, 'Longer greens');
        clock.advance(SAVE_DELAY_MS);

        const other = drawnGraph();
        const restoredScenarios = new ScenarioController(other);
        const restored = new Autosave(other, () => VIEW, {
            storage,
            schedule: new FakeClock().schedule,
            load: (text) => {
                restoredScenarios.loadProjectText(text);
            },
        });
        expect(restored.restore().kind).toBe('restored');
        expect(restoredScenarios.scenarios.map((s) => s.name)).toEqual([
            'Longer greens',
            'Closed road',
        ]);
        expect(restoredScenarios.active?.name).toBe('Closed road');
        expect(restoredScenarios.active?.overrides.closed).toEqual(['edge_0']);
        expect(other.edges.size).toBe(0);
    });
});
