
export function calculateDistanceKm(pointA, pointB) {
    if (!pointA || !pointB) {
        throw new Error("Both locations are required");
    }

    const getCoordinates = (point) => {
        const lat = Number(point.latitude ?? point.lat);
        const lon = Number(point.longitude ?? point.lng ?? point.lon);

        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
            throw new Error("Invalid location coordinates");
        }

        return { lat, lon };
    };

    const a = getCoordinates(pointA);
    const b = getCoordinates(pointB);

    const toRadians = (degrees) => degrees * Math.PI / 180;

    const dLat = toRadians(b.lat - a.lat);
    const dLon = toRadians(b.lon - a.lon);

    const value =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(a.lat)) *
        Math.cos(toRadians(b.lat)) *
        Math.sin(dLon / 2) ** 2;

    return 6371 * 2 * Math.atan2(
        Math.sqrt(value),
        Math.sqrt(1 - value)
    );
}
