import type { Edge, Node } from '../../sim';

/** The word in brackets after a junction's name, or null for a plain junction. */
function typeNote(node: Node): string | null {
    switch (node.type) {
        case 'traffic_light':
            return 'lights';
        case 'stop_sign':
            return '4-way stop';
        case 'inflow_outflow':
            return 'spawn and exit';
        default:
            return null;
    }
}

/** A junction as people say it: its name, or "Junction 3" when the name is empty. */
export function nodeName(node: Node): string {
    const name = node.name.trim();
    return name === '' ? `Junction ${node.id.split('_')[1] ?? node.id}` : name;
}

/**
 * The name plus what it does: "Junction A (lights)". Used for what is selected. The note is left
 * out when the name already says it, so "Junction A (lights)" never becomes "... (lights) (lights)".
 */
export function describeNode(node: Node): string {
    const name = nodeName(node);
    const note = typeNote(node);
    if (!note || name.toLowerCase().includes(`(${note.toLowerCase()})`)) return name;
    return `${name} (${note})`;
}

/** A road by where it goes: "Road from Junction A to Junction B", or "Two-way road ...". */
export function describeRoad(edge: Edge): string {
    const from = nodeName(edge.startNode);
    const to = nodeName(edge.endNode);
    return edge.pairedEdgeId
        ? `Two-way road between ${from} and ${to}`
        : `Road from ${from} to ${to}`;
}
