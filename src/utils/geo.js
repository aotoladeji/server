'use strict';

/**
 * Calculates the distance in metres between two GPS coordinates using the
 * Haversine formula — identical result to Android's Location.distanceBetween().
 *
 * @param {number} lat1  Centre latitude  (lecturer tablet)
 * @param {number} lon1  Centre longitude (lecturer tablet)
 * @param {number} lat2  Student latitude
 * @param {number} lon2  Student longitude
 * @returns {number}  Distance in metres
 */
function distanceBetween(lat1, lon1, lat2, lon2) {
  const R = 6371000; // Earth radius in metres
  const toRad = (deg) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Dual-validation geofence check.
 *
 * Both the phone AND the server must independently agree that the student
 * is within the geofence. The student submits:
 *   - Their GPS coordinates (measured on the phone)
 *   - A boolean phoneApproved (true = phone-side check passed)
 *
 * The server re-runs distanceBetween() with the submitted coordinates.
 * Both must pass for attendance to be marked.
 *
 * A small tolerance (GEOFENCE_TOLERANCE_METRES env var, default 10m) is added
 * to the radius on the server side to account for legitimate GPS drift between
 * when the phone checked and when the server checks.
 *
 * @param {object} session        The session row from DB
 * @param {number} studentLat     Submitted student latitude
 * @param {number} studentLon     Submitted student longitude
 * @param {boolean} phoneApproved Whether the phone-side check passed
 * @returns {{ allowed: boolean, distance: number, reason: string }}
 */
function dualGeofenceCheck(session, studentLat, studentLon, phoneApproved) {
  const tolerance = parseFloat(process.env.GEOFENCE_TOLERANCE_METRES || '10');
  const effectiveRadius = session.geofence_radius + tolerance;

  const distance = distanceBetween(
    session.latitude, session.longitude,
    studentLat, studentLon
  );

  const serverApproved = distance <= effectiveRadius;

  if (!phoneApproved && !serverApproved) {
    return {
      allowed: false,
      distance: Math.round(distance),
      reason: `You are ${Math.round(distance)}m from the classroom (limit ${Math.round(session.geofence_radius)}m). Both your device and our server confirm you are outside the attendance zone.`,
    };
  }

  if (!phoneApproved) {
    return {
      allowed: false,
      distance: Math.round(distance),
      reason: `Your device reported you are outside the classroom. Please move closer and try again.`,
    };
  }

  if (!serverApproved) {
    return {
      allowed: false,
      distance: Math.round(distance),
      reason: `Our server verification shows you are ${Math.round(distance)}m away (limit ${Math.round(session.geofence_radius)}m). Please move closer and try again.`,
    };
  }

  // Both approved
  return {
    allowed: true,
    distance: Math.round(distance),
    reason: null,
  };
}

module.exports = { distanceBetween, dualGeofenceCheck };
