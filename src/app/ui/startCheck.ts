/** The least the check needs to know about the map, so it can be tested without the sim. */
export interface StartCheckInput {
    roadCount: number;
    spawnInflows: readonly number[];
}

/** A warning to show when Start is pressed on a map that cannot produce traffic, else null. */
export function startWarning({ roadCount, spawnInflows }: StartCheckInput): string | null {
    if (roadCount === 0) {
        return 'There are no roads yet. Go back to Edit Mode and draw some, or import a map.';
    }
    if (!spawnInflows.some((rate) => rate > 0)) {
        return 'No spawn points: set a node to Spawn/Exit Point with an inflow above 0, or the simulation will stay empty.';
    }
    return null;
}
