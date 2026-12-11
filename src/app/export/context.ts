import type { Graph } from '../../sim';
import { appBuild, mapNameOf, mapSizeText } from './meta';
import type { ExportMeta } from './meta';

/*
 * The facts every export needs from the page (browser only, EXP-05): the app build, the time, and
 * the map's name and size. The map has no name of its own in the file, so the person types one in
 * the Exports box; it is remembered in this browser and used in file names and report titles.
 */

export const MAP_NAME_KEY = 'trafficSim.mapName';

export function savedMapName(): string {
    try {
        return localStorage.getItem(MAP_NAME_KEY) ?? '';
    } catch {
        return '';
    }
}

export function saveMapName(name: string): void {
    try {
        localStorage.setItem(MAP_NAME_KEY, name);
    } catch {
        // Private mode or a full store: the name is only a convenience, so carry on.
    }
}

export function exportMeta(graph: Graph, now: Date = new Date()): ExportMeta {
    return {
        ...appBuild(),
        exportedAt: now,
        mapName: mapNameOf(savedMapName()),
        mapSize: mapSizeText(graph.nodes.size, graph.edges.size),
    };
}
