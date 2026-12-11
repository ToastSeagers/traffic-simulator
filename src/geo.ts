// Geometry helpers shared by the physics and the traffic lights.

// Haversine formula to calculate distance in metres between two lat/lng points
export function getDistanceInMetres(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
): number {
    const R = 6371e3; // metres
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const Δφ = ((lat2 - lat1) * Math.PI) / 180;
    const Δλ = ((lon2 - lon1) * Math.PI) / 180;

    const a =
        Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
        Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
}

/**
 * Direction from point 1 to point 2 on the ground, in radians, counter-clockwise from
 * east (east = 0, north = PI/2), range (-PI, PI]. This is the convention of
 * docs/design/sim-core.md section 4 (not a compass bearing).
 * One degree of longitude is shorter than one degree of latitude by cos(latitude), so the
 * longitude difference is scaled by the cosine of the mean latitude. Web Mercator is
 * conformal, so this is also the on-screen angle.
 */
export function bearingRadians(lat1: number, lng1: number, lat2: number, lng2: number): number {
    return Math.atan2(lat2 - lat1, (lng2 - lng1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180));
}
