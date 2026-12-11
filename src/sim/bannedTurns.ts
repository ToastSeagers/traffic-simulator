import type { BannedTurn } from './types';

/**
 * Banned turns (OSM-09): movements from one road into another that nobody may make at a junction.
 * They live on the junction as `node.bannedTurns`, `[fromEdgeId, toEdgeId]`, and are plain data, so
 * this file has no dependencies on the graph classes. Routing never uses a banned turn, and the
 * signal plan editor does not offer one.
 */

/** What a junction needs for these helpers. */
export interface HasBans {
    bannedTurns?: BannedTurn[];
}

/** Is the turn from road `fromId` onto road `toId` banned at this junction? */
export function isTurnBanned(node: HasBans, fromId: string, toId: string): boolean {
    const bans = node.bannedTurns;
    if (!bans) return false;
    for (const b of bans) if (b[0] === fromId && b[1] === toId) return true;
    return false;
}

/** Bans a turn. Returns false, changing nothing, when it is banned already. */
export function banTurn(node: HasBans, fromId: string, toId: string): boolean {
    if (isTurnBanned(node, fromId, toId)) return false;
    (node.bannedTurns ??= []).push([fromId, toId]);
    return true;
}

/** Allows a turn again. Returns false when it was not banned. The empty list is dropped. */
export function allowTurn(node: HasBans, fromId: string, toId: string): boolean {
    if (!isTurnBanned(node, fromId, toId)) return false;
    const rest = (node.bannedTurns ?? []).filter((b) => !(b[0] === fromId && b[1] === toId));
    if (rest.length > 0) node.bannedTurns = rest;
    else delete node.bannedTurns;
    return true;
}

/** A copy of a list that shares nothing with it. */
export const cloneBans = (bans: readonly BannedTurn[]): BannedTurn[] =>
    bans.map((b) => [b[0], b[1]] as BannedTurn);

/** The list in a fixed order, as text, so two lists with the same bans compare equal. */
export function bansKey(bans: readonly BannedTurn[] | null | undefined): string {
    if (!bans || bans.length === 0) return '';
    return bans
        .map((b) => `${b[0]}>${b[1]}`)
        .sort()
        .join('|');
}

/** The bans left once the given roads are gone. Undefined when none are left. */
export function withoutBansOn(
    bans: readonly BannedTurn[] | undefined,
    gone: ReadonlySet<string>
): BannedTurn[] | undefined {
    if (!bans) return undefined;
    const rest = bans.filter((b) => !gone.has(b[0]) && !gone.has(b[1]));
    return rest.length > 0 ? rest : undefined;
}

/**
 * Gives the bans that name a road its new road id. `side` says where the road sits in the ban:
 * `from` for the road that enters the junction, `to` for the one that leaves it. A road that is cut
 * in two keeps the bans that belong to the piece at this junction.
 */
export function renamedBans(
    bans: readonly BannedTurn[] | undefined,
    side: 'from' | 'to',
    rename: ReadonlyMap<string, string>
): BannedTurn[] | undefined {
    if (!bans) return undefined;
    const at = side === 'from' ? 0 : 1;
    const out = bans.map((b) => {
        const copy: BannedTurn = [b[0], b[1]];
        copy[at] = rename.get(copy[at]) ?? copy[at];
        return copy;
    });
    return out.length > 0 ? out : undefined;
}

/** Which roads a junction really has: the ones that end at it and the ones that start there. */
export interface BanRoads {
    inEdgeIds: ReadonlySet<string>;
    outEdgeIds: ReadonlySet<string>;
}

/**
 * Reads a list of banned turns from untrusted data (a file or a scenario). A pair that is not two
 * road ids, names a road that does not enter or leave this junction, or is a repeat, is dropped, and
 * the number dropped is returned so the caller can say so.
 */
export function readBannedTurns(
    raw: unknown,
    roads: BanRoads
): { bans: BannedTurn[]; dropped: number } {
    const bans: BannedTurn[] = [];
    if (!Array.isArray(raw)) return { bans, dropped: raw === undefined ? 0 : 1 };
    let dropped = 0;
    const seen = new Set<string>();
    for (const item of raw as unknown[]) {
        const pair = Array.isArray(item) ? (item as unknown[]) : null;
        if (
            !pair ||
            pair.length !== 2 ||
            typeof pair[0] !== 'string' ||
            typeof pair[1] !== 'string' ||
            !roads.inEdgeIds.has(pair[0]) ||
            !roads.outEdgeIds.has(pair[1])
        ) {
            dropped++;
            continue;
        }
        const key = `${pair[0]}>${pair[1]}`;
        if (seen.has(key)) continue;
        seen.add(key);
        bans.push([pair[0], pair[1]]);
    }
    return { bans, dropped };
}
