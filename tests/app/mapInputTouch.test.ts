import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Graph } from '../../src/sim';
import type { Node } from '../../src/sim';
import { longestStretch, MapInput } from '../../src/app/ui/mapInput';
import type { EditorState } from '../../src/app/ui/mapInput';
import { SelectionModel } from '../../src/app/ui/selection';

/** The bits of a pointer event that MapInput reads. */
function pointer(type: string, init: Partial<PointerEvent> & { lat?: number; lng?: number } = {}) {
    const e = new Event(type, { cancelable: true }) as unknown as PointerEvent & {
        lat: number;
        lng: number;
    };
    Object.assign(
        e,
        { pointerId: 1, pointerType: 'touch', button: 0, buttons: 1, lat: 0, lng: 0 },
        init
    );
    return e;
}

function setup(state: Partial<EditorState> = {}) {
    const graph = new Graph();
    const a = graph.addNode(-33.98, 18.47);
    const b = graph.addNode(-33.99, 18.48);
    const edge = graph.addEdge(a, b);
    if (!edge) throw new Error('no road');

    const container = new EventTarget() as EventTarget & {
        style: { touchAction: string };
        setPointerCapture: ReturnType<typeof vi.fn>;
    };
    container.style = { touchAction: '' };
    container.setPointerCapture = vi.fn();
    const win = new EventTarget();
    vi.stubGlobal('window', win);

    const dragging = { enable: vi.fn(), disable: vi.fn() };
    const map = {
        getContainer: () => container,
        dragging,
        on: vi.fn(),
        mouseEventToLatLng: (e: { lat: number; lng: number }) => ({ lat: e.lat, lng: e.lng }),
    };
    let grab: Node | null = a;
    const renderer = {
        findNodeAt: () => grab,
        findControlPointAt: () => null,
        findMidpointHandleAt: () => null,
        draw: vi.fn(),
        setDrawPreview: vi.fn(),
    };
    const selection = new SelectionModel();
    const editor: EditorState = { mode: 'edit', editSubMode: 'select', ...state };
    const changed = vi.fn();
    graph.onChange(changed);
    new MapInput(graph, renderer as never, { map } as never, selection, editor);
    return {
        graph,
        a,
        container,
        dragging,
        changed,
        editor,
        release: () => (grab = null),
        send: (e: Event) => container.dispatchEvent(e),
    };
}

beforeEach(() => vi.unstubAllGlobals());

describe('map pointer input', () => {
    it('drags a junction with one finger and takes the pan away from Leaflet', () => {
        const t = setup();
        t.send(pointer('pointerdown', { lat: -33.98, lng: 18.47 }));
        expect(t.dragging.disable).toHaveBeenCalled();
        expect(t.container.setPointerCapture).toHaveBeenCalledWith(1);
        expect(t.container.style.touchAction).toBe('none');

        t.send(pointer('pointermove', { lat: -33.97, lng: 18.46 }));
        expect(t.a.lat).toBe(-33.97);
        expect(t.a.lng).toBe(18.46);

        t.send(pointer('pointerup'));
        expect(t.dragging.enable).toHaveBeenCalled();
        expect(t.container.style.touchAction).toBe('');
        expect(t.changed).toHaveBeenCalledTimes(1); // one undo step for the whole drag
    });

    it('treats a tap on a junction as a click, not an edit', () => {
        const t = setup();
        t.send(pointer('pointerdown'));
        t.send(pointer('pointerup'));
        expect(t.changed).not.toHaveBeenCalled();
    });

    it('lets a second finger take over: the drag ends and the pinch is left to the map', () => {
        const t = setup();
        t.send(pointer('pointerdown', { pointerId: 1 }));
        t.send(pointer('pointermove', { pointerId: 1, lat: -33.97, lng: 18.46 }));
        t.send(pointer('pointerdown', { pointerId: 2 }));
        expect(t.dragging.enable).toHaveBeenCalled();
        // The first finger no longer moves the junction.
        t.send(pointer('pointermove', { pointerId: 1, lat: -33.5, lng: 18.0 }));
        expect(t.a.lat).toBe(-33.97);
    });

    it('ends the drag when the browser cancels the touch or loses the capture', () => {
        for (const type of ['pointercancel', 'lostpointercapture']) {
            const t = setup();
            t.send(pointer('pointerdown'));
            t.send(pointer(type));
            expect(t.dragging.enable, type).toHaveBeenCalled();
        }
    });

    it('lets Leaflet pan when the press is on empty ground', () => {
        const t = setup();
        t.release();
        t.send(pointer('pointerdown'));
        expect(t.dragging.disable).not.toHaveBeenCalled();
    });

    it('ignores a right mouse button', () => {
        const t = setup();
        t.send(pointer('pointerdown', { pointerType: 'mouse', button: 2 }));
        expect(t.dragging.disable).not.toHaveBeenCalled();
    });

    it('does not move junctions while the phone lock is on', () => {
        const t = setup({ locked: true });
        t.send(pointer('pointerdown'));
        expect(t.dragging.disable).not.toHaveBeenCalled();
    });

    it('still drags with the mouse, and stops when the button was let go elsewhere', () => {
        const t = setup();
        t.send(pointer('pointerdown', { pointerType: 'mouse' }));
        t.send(pointer('pointermove', { pointerType: 'mouse', buttons: 0, lat: -33.5 }));
        expect(t.a.lat).toBe(-33.98);
        expect(t.dragging.enable).toHaveBeenCalled();
    });
});

describe('longestStretch', () => {
    it('picks the gap that is longest, counting the road ends', () => {
        const graph = new Graph();
        const a = graph.addNode(-33.98, 18.47);
        const b = graph.addNode(-33.98, 18.5);
        const edge = graph.addEdge(a, b);
        if (!edge) throw new Error('no road');
        expect(longestStretch(edge)).toBe(0);
        edge.controlPoints.push({ lat: -33.98, lng: 18.472 });
        expect(longestStretch(edge)).toBe(1); // 18.472 to 18.5 is the long way
        edge.controlPoints.push({ lat: -33.98, lng: 18.499 });
        expect(longestStretch(edge)).toBe(1);
    });
});
