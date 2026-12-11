/**
 * What a click in the Draw Road tool would hit: a junction (reuse it), a road (join onto it by
 * splitting it) or open ground (place a new junction). Pure pixel maths with no DOM, so it can
 * be tested. The renderer feeds it the map's nodes and roads and draws the answer as a preview.
 */
import type { Pixel } from './curveGeometry';

/** A new junction may not sit closer than this (pixels) to another junction or to a road. */
export const MIN_NODE_GAP_PX = 12;

/** A junction, as a point on screen. */
export interface NodeCandidate<N> {
    item: N;
    at: Pixel;
}

/** A road, as the points of its line on screen: start node, bend points, end node. */
export interface RoadCandidate<E> {
    item: E;
    path: readonly Pixel[];
}

export type DrawTarget<N, E> =
    | { kind: 'node'; node: N }
    | { kind: 'road'; edge: E; x: number; y: number }
    | { kind: 'ground' };

/** The nearest point on a line of pixel points: how far away, and where. */
export function closestOnPath(
    path: readonly Pixel[],
    target: Pixel
): { distance: number; x: number; y: number } {
    let best = { distance: Infinity, x: target.x, y: target.y };
    for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const lengthSq = dx * dx + dy * dy;
        const t =
            lengthSq === 0
                ? 0
                : Math.max(
                      0,
                      Math.min(1, ((target.x - a.x) * dx + (target.y - a.y) * dy) / lengthSq)
                  );
        const x = a.x + t * dx;
        const y = a.y + t * dy;
        const distance = Math.hypot(target.x - x, target.y - y);
        if (distance < best.distance) best = { distance, x, y };
    }
    return best;
}

/**
 * Decides what the pointer is over. A junction within `nodeRadius` wins (the nearest one), then
 * a road within `roadRadius` (the nearest one), else the ground. Junctions come first so a road
 * that ends at a junction never splits right next to it.
 */
export function pickDrawTarget<N, E>(
    pointer: Pixel,
    nodes: Iterable<NodeCandidate<N>>,
    roads: Iterable<RoadCandidate<E>>,
    nodeRadius: number = MIN_NODE_GAP_PX,
    roadRadius: number = MIN_NODE_GAP_PX
): DrawTarget<N, E> {
    let bestNode: N | null = null;
    let bestNodeDistance = nodeRadius;
    for (const { item, at } of nodes) {
        const d = Math.hypot(at.x - pointer.x, at.y - pointer.y);
        if (d <= bestNodeDistance) {
            bestNodeDistance = d;
            bestNode = item;
        }
    }
    if (bestNode !== null) return { kind: 'node', node: bestNode };

    let best: { edge: E; x: number; y: number } | null = null;
    let bestDistance = roadRadius;
    for (const { item, path } of roads) {
        const hit = closestOnPath(path, pointer);
        if (hit.distance <= bestDistance) {
            bestDistance = hit.distance;
            best = { edge: item, x: hit.x, y: hit.y };
        }
    }
    return best ? { kind: 'road', ...best } : { kind: 'ground' };
}
