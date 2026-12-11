/** The least the check needs to know about the map, so it can be tested without the sim. */
export interface StartCheckInput {
    roadCount: number;
    /** Trips that can run: a rate above 0 and a road all the way to the destination. */
    runnableTrips: number;
    /** Trips that cannot run because no road leads to their destination (or an end is not a spawn/exit point). */
    blockedTrips: number;
}

/** A warning to show when Start is pressed on a map that cannot produce (all) its traffic, else null. */
export function startWarning({
    roadCount,
    runnableTrips,
    blockedTrips,
}: StartCheckInput): string | null {
    if (roadCount === 0) {
        return 'There are no roads yet. Go back to Edit Mode and draw some, or import a map.';
    }
    if (runnableTrips === 0) {
        return blockedTrips > 0
            ? 'No car can get anywhere: no road leads to where the cars are meant to go. Check "Where do cars from here go?" on each spawn point.'
            : 'No cars will start. Select a Spawn/Exit Point and say where its cars go under "Where do cars from here go?".';
    }
    if (blockedTrips > 0) {
        const trips = blockedTrips === 1 ? '1 trip has' : `${blockedTrips} trips have`;
        return `${trips} no road to its destination, so those cars will not start. The rest will run.`;
    }
    return null;
}
