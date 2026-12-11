import type { Graph } from '../../sim';
import { byId } from '../dom';
import type { MapManager } from '../map';
import type { Renderer } from '../renderer';
import { itemCentre, mapContents } from './contents';
import type { ContentItem } from './contents';
import type { SelectionModel } from './selection';

/**
 * The "Map contents" list: every junction and road in words, so an item can be picked without
 * clicking the map (and so overlapping roads and two-way pairs can be reached). It is a
 * collapsible `<details>`; inside, each item is a button and the whole list is one Tab stop:
 * Up and Down (and Home and End) move between items, Enter or Space selects one and moves the
 * map to it. The list rebuilds when the map changes and never takes focus.
 */
export class ContentsList {
    private readonly details = byId<HTMLDetailsElement>('map-contents');
    private readonly summary = byId('map-contents-summary');
    private readonly body = byId('map-contents-body');
    private items: ContentItem[] = [];
    private signature = '';
    private dirty = true;

    constructor(
        private readonly graph: Graph,
        private readonly renderer: Renderer,
        private readonly mapManager: MapManager,
        private readonly selection: SelectionModel
    ) {
        graph.onChange(() => this.refresh());
        selection.subscribe(() => this.markSelected());
        this.details.addEventListener('toggle', () => {
            if (this.details.open) this.refresh();
        });
        this.body.addEventListener('click', (e) => this.onClick(e));
        this.body.addEventListener('keydown', (e) => this.onKeyDown(e));
        this.refresh();
    }

    /** Rebuilds the list if what it says changed. Keeps focus on the same item if it was in it. */
    refresh(): void {
        const { nodes, roads } = mapContents(this.graph);
        this.summary.textContent = `Map contents (${nodes.length} junctions, ${roads.length} roads)`;
        if (!this.details.open) {
            this.dirty = true;
            return;
        }
        const all = [...nodes, ...roads];
        const signature = all.map((i) => `${i.key}=${i.label}`).join('|');
        if (signature === this.signature && !this.dirty) {
            this.items = all;
            this.markSelected();
            return;
        }
        this.signature = signature;
        this.dirty = false;
        this.items = all;
        const active = document.activeElement;
        const focusedKey =
            active instanceof HTMLElement && this.body.contains(active)
                ? (active.dataset.key ?? null)
                : null;
        this.build(nodes, roads);
        this.markSelected();
        if (focusedKey) this.buttonFor(focusedKey)?.focus();
    }

    private build(nodes: ContentItem[], roads: ContentItem[]): void {
        this.body.replaceChildren();
        this.body.append(
            this.group('Junctions', 'map-contents-nodes', nodes, 'No junctions yet.'),
            this.group('Roads', 'map-contents-roads', roads, 'No roads yet.')
        );
    }

    private group(title: string, id: string, items: ContentItem[], empty: string): HTMLElement {
        const section = document.createElement('div');
        const heading = document.createElement('h4');
        heading.id = `${id}-heading`;
        heading.textContent = `${title} (${items.length})`;
        section.appendChild(heading);
        if (items.length === 0) {
            const note = document.createElement('p');
            note.className = 'map-contents-empty';
            note.textContent = empty;
            section.appendChild(note);
            return section;
        }
        const list = document.createElement('ul');
        list.className = 'map-contents-list';
        list.setAttribute('aria-labelledby', heading.id);
        for (const item of items) {
            const li = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'map-contents-item';
            button.dataset.key = item.key;
            button.textContent = item.label;
            button.tabIndex = -1;
            li.appendChild(button);
            list.appendChild(li);
        }
        section.appendChild(list);
        return section;
    }

    private buttons(): HTMLButtonElement[] {
        return [...this.body.querySelectorAll<HTMLButtonElement>('button.map-contents-item')];
    }

    private buttonFor(key: string): HTMLButtonElement | undefined {
        return this.buttons().find((b) => b.dataset.key === key);
    }

    /** The selected item is marked (for screen readers too) and is the list's one Tab stop. */
    private markSelected(): void {
        const { node, edge } = this.selection;
        const selectedKey = node ? `node:${node.id}` : edge ? `road:${this.roadKey(edge.id)}` : '';
        const buttons = this.buttons();
        let stop: HTMLButtonElement | undefined;
        for (const button of buttons) {
            const selected = button.dataset.key === selectedKey;
            if (selected) button.setAttribute('aria-current', 'true');
            else button.removeAttribute('aria-current');
            if (selected) stop = button;
        }
        // Keep the Tab stop where the user already moved it, if it is still there.
        const current = buttons.find((b) => b.tabIndex === 0);
        stop = stop ?? current ?? buttons[0];
        for (const button of buttons) button.tabIndex = button === stop ? 0 : -1;
    }

    /** A two-way road is listed once, under whichever of its two roads came first. */
    private roadKey(edgeId: string): string {
        const edge = this.graph.edges.get(edgeId);
        const other = edge?.pairedEdgeId;
        if (!other) return edgeId;
        return this.items.some((i) => i.key === `road:${edgeId}`) ? edgeId : other;
    }

    private onClick(e: Event): void {
        const target = e.target;
        if (!(target instanceof HTMLElement)) return;
        const button = target.closest<HTMLButtonElement>('button.map-contents-item');
        const item = this.items.find((i) => i.key === button?.dataset.key);
        if (item) this.choose(item);
    }

    /** Selects the item and brings it into view (the map moves only if it is out of sight). */
    private choose(item: ContentItem): void {
        if (item.kind === 'node') this.selection.selectNode(item.node);
        else this.selection.selectEdge(item.edge);
        const { lat, lng } = itemCentre(item);
        this.mapManager.panToIfHidden(lat, lng);
        this.renderer.draw();
    }

    private onKeyDown(e: KeyboardEvent): void {
        const buttons = this.buttons();
        const at = buttons.findIndex((b) => b === document.activeElement);
        if (at < 0 || buttons.length === 0) return;
        let next = at;
        if (e.key === 'ArrowDown') next = Math.min(at + 1, buttons.length - 1);
        else if (e.key === 'ArrowUp') next = Math.max(at - 1, 0);
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = buttons.length - 1;
        else return;
        e.preventDefault();
        buttons.forEach((b, i) => (b.tabIndex = i === next ? 0 : -1));
        buttons[next].focus();
    }
}
