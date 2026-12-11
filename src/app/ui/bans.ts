import {
    allowTurn,
    banTurn,
    bannedMovements,
    describeMovement,
    incomingEdgesOf,
    possibleMovements,
} from '../../sim';
import type { Graph, MovementEdges, Node } from '../../sim';

/*
 * Banned turns in the node panel (OSM-09): the turns cars may not make at the selected junction, in
 * plain words ("Heading North: right"), a button to allow one again, and a menu to ban one by hand
 * (OpenStreetMap is incomplete). It uses the light plan editor's classes, so it looks the same.
 */

const keyOf = (m: MovementEdges): string => `${m.inEdge.id}>${m.outEdge.id}`;

function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/**
 * Fills the container with the banned turns of a node. Hides it (leaves it empty) when there is
 * nothing to show: no turn is banned and no turn can be.
 */
export function renderBannedTurns(container: HTMLElement, node: Node | null, graph: Graph): void {
    container.innerHTML = '';
    if (!node) return;
    const incoming = incomingEdgesOf(node, graph.edges.values());
    const banned = bannedMovements(node, incoming);
    const allowed = possibleMovements(node, incoming);
    if (banned.length === 0 && allowed.length === 0) return;

    container.append(el('h4', 'plan-title', 'Banned turns'));
    container.append(
        el(
            'p',
            'plan-intro',
            banned.length === 0
                ? 'No turns are banned here. Cars may make every turn the roads allow.'
                : 'Cars never make these turns. Their routes go another way, or the trip shows as having no route.'
        )
    );
    if (banned.length > 0) {
        const list = el('ul', 'plan-moves');
        list.setAttribute('aria-label', 'Banned turns at this junction');
        for (const m of banned) {
            const li = el('li', 'plan-move');
            li.append(el('span', 'plan-move-name', describeMovement(m)));
            const allow = el('button', 'plan-btn', 'Allow');
            allow.type = 'button';
            allow.dataset.action = 'allow-turn';
            allow.dataset.turn = keyOf(m);
            allow.setAttribute('aria-label', `Allow ${describeMovement(m)} again`);
            li.append(allow);
            list.append(li);
        }
        container.append(list);
    }
    if (allowed.length > 0) {
        const add = el('select', 'plan-select plan-add');
        add.dataset.action = 'ban-turn';
        add.setAttribute('aria-label', 'Ban a turn at this junction');
        add.append(new Option('Ban a turn', ''));
        for (const m of allowed) add.append(new Option(describeMovement(m), keyOf(m)));
        container.append(add);
    }
}

/** What an edit did, for the message line. */
export interface BanEdit {
    what: string;
}

/**
 * Applies a click on "Allow" or a choice in the "Ban a turn" menu to the node. Returns null when
 * nothing changed. The caller tells the map it changed (one undo step).
 */
export function editBans(node: Node, graph: Graph, target: HTMLElement): BanEdit | null {
    const action = target.dataset.action;
    if (action === 'allow-turn') {
        const [from, to] = (target.dataset.turn ?? '').split('>');
        if (!from || !to || !allowTurn(node, from, to)) return null;
        return { what: 'turn allowed again' };
    }
    if (action === 'ban-turn' && target instanceof HTMLSelectElement) {
        const [from, to] = target.value.split('>');
        target.value = '';
        if (!from || !to) return null;
        const inEdge = graph.edges.get(from);
        const outEdge = graph.edges.get(to);
        if (!inEdge || !outEdge || inEdge.endNode !== node || outEdge.startNode !== node) {
            return null;
        }
        return banTurn(node, from, to) ? { what: 'turn banned' } : null;
    }
    return null;
}
