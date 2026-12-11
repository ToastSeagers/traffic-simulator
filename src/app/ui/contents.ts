import type { Edge, Graph, Node } from '../../sim';
import { describeNode, describeRoad } from './names';

/** One line in the "Map contents" list: a junction or a road. */
export type ContentItem =
    | { kind: 'node'; key: string; label: string; node: Node }
    | { kind: 'road'; key: string; label: string; edge: Edge };

/** The two lists, each in the order things were added to the map. */
export interface MapContents {
    nodes: ContentItem[];
    roads: ContentItem[];
}

/**
 * Everything on the map as list items, in plain words. A two-way road is one item, not two (it
 * stands for the first of its two roads), and each road says its speed limit so roads that run
 * side by side can be told apart. Plain TypeScript, no DOM.
 */
export function mapContents(graph: Graph): MapContents {
    const nodes: ContentItem[] = [...graph.nodes.values()].map((node) => ({
        kind: 'node',
        key: `node:${node.id}`,
        label: describeNode(node),
        node,
    }));
    const roads: ContentItem[] = [];
    const listed = new Set<string>();
    for (const edge of graph.edges.values()) {
        if (listed.has(edge.id)) continue;
        listed.add(edge.id);
        if (edge.pairedEdgeId) listed.add(edge.pairedEdgeId);
        roads.push({
            kind: 'road',
            key: `road:${edge.id}`,
            label: `${describeRoad(edge)}, ${edge.speedLimit} km/h`,
            edge,
        });
    }
    return { nodes, roads };
}

/** The middle of a road (of its end points, which is close enough to bring it into view). */
export function itemCentre(item: ContentItem): { lat: number; lng: number } {
    if (item.kind === 'node') return { lat: item.node.lat, lng: item.node.lng };
    const { startNode, endNode } = item.edge;
    return { lat: (startNode.lat + endNode.lat) / 2, lng: (startNode.lng + endNode.lng) / 2 };
}
