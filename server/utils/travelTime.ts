/**
 * Travel time calculation utilities using Haversine formula and realistic speeds
 */

/**
 * Calculate distance between two coordinates using Haversine formula
 * @param lat1 Latitude of first point
 * @param lon1 Longitude of first point
 * @param lat2 Latitude of second point
 * @param lon2 Longitude of second point
 * @returns Distance in kilometers
 */
export function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth's radius in kilometers
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distance = R * c;
  
  return distance;
}

function toRad(degrees: number): number {
  return degrees * (Math.PI / 180);
}

/**
 * Determine the best transportation method based on distance
 * @param distanceKm Distance in kilometers
 * @returns Transportation method
 */
export function determineTransportationMethod(distanceKm: number): string {
  if (distanceKm < 2) return 'Walk';
  if (distanceKm < 10) return 'Bus';
  if (distanceKm < 300) return 'Train';
  return 'Airplane';
}

/**
 * Calculate circuity factor (road distance / straight-line distance ratio)
 * Real roads are not straight lines - they curve, detour, and follow terrain
 * @param distanceKm Straight-line distance in kilometers
 * @param transportMethod Transportation method
 * @returns Circuity factor (typically 1.2-1.5)
 */
function getCircuityFactor(distanceKm: number, transportMethod: string): number {
  switch (transportMethod) {
    case 'Walk':
    case '徒歩':
      // Walking in cities often follows shortest paths through streets
      // Urban: 1.35, Suburban: 1.25
      return distanceKm < 5 ? 1.35 : 1.25;

    case 'Train':
    case '電車':
      // Trains follow railway tracks which are relatively straight for efficiency
      // Short distance local lines: more curves (1.2)
      // Long distance: straighter routes (1.15)
      if (distanceKm < 50) return 1.2;
      if (distanceKm < 200) return 1.15;
      return 1.1; // Bullet trains use very straight tracks

    case 'Bus':
    case 'バス':
      // Buses follow urban roads with many turns
      // Urban routes have higher circuity
      return distanceKm < 10 ? 1.4 : 1.3;

    case 'Car':
    case '車':
      // Cars can use highways which are more direct
      // City roads: 1.3, Highways: 1.2
      return distanceKm < 20 ? 1.3 : 1.2;

    case 'Airplane':
    case '飛行機':
      // Airplanes can fly relatively straight, but not perfectly direct
      // Air traffic routes and no-fly zones cause minor detours
      return 1.05;

    default:
      return 1.25; // Conservative default
  }
}

/**
 * Calculate realistic travel time based on distance and transportation method
 * Uses circuity factor to convert straight-line distance to actual route distance
 * @param distanceKm Straight-line distance in kilometers (Haversine)
 * @param transportMethod Transportation method (Walk, Train, Bus, Car, Airplane)
 * @returns Travel time in minutes
 */
export function calculateTravelTime(
  distanceKm: number,
  transportMethod: string
): number {
  // Apply circuity factor to get realistic route distance
  const circuityFactor = getCircuityFactor(distanceKm, transportMethod);
  const actualDistanceKm = distanceKm * circuityFactor;

  let baseTimeMinutes: number;
  let bufferMinutes: number;

  switch (transportMethod) {
    case 'Walk':
    case '徒歩':
      // Walking speed: 4-5 km/h (use 4.5 km/h average)
      baseTimeMinutes = (actualDistanceKm / 4.5) * 60;
      bufferMinutes = 0; // No additional buffer for walking
      break;

    case 'Train':
    case '電車':
      // Train speed varies by distance:
      // - Short distance (< 50km): 35 km/h average (local trains, many stops, urban congestion)
      // - Medium distance (50-200km): 70 km/h average (express trains, fewer stops)
      // - Long distance (> 200km): 140 km/h average (bullet trains, high-speed rail)
      if (actualDistanceKm < 50) {
        baseTimeMinutes = (actualDistanceKm / 35) * 60;
        bufferMinutes = 20; // Station access (10min) + waiting (10min)
      } else if (actualDistanceKm < 200) {
        baseTimeMinutes = (actualDistanceKm / 70) * 60;
        bufferMinutes = 25; // Station access (10min) + waiting (10min) + transfer (5min)
      } else {
        baseTimeMinutes = (actualDistanceKm / 140) * 60;
        bufferMinutes = 35; // Station access (15min) + waiting (10min) + transfer (10min) for bullet train
      }
      break;

    case 'Bus':
    case 'バス':
      // Bus speed: 25-30 km/h average (urban traffic, frequent stops)
      baseTimeMinutes = (actualDistanceKm / 28) * 60;
      bufferMinutes = 18; // Waiting (10min) + stops + traffic delays (8min)
      break;

    case 'Car':
    case '車':
      // Car speed varies by distance:
      // - City (< 20km): 35 km/h (traffic lights, congestion, parking challenges)
      // - Highway (> 20km): 75 km/h (highway driving, less congestion)
      if (actualDistanceKm < 20) {
        baseTimeMinutes = (actualDistanceKm / 35) * 60;
        bufferMinutes = 18; // Traffic delays (8min) + parking + walking (10min)
      } else {
        baseTimeMinutes = (actualDistanceKm / 75) * 60;
        bufferMinutes = 22; // Highway access (5min) + rest stops (5min) + parking + walking (12min)
      }
      break;

    case 'Airplane':
    case '飛行機':
      // Airplane only for long distances (> 300km)
      // Flight speed: 500 km/h, but add significant airport procedures
      baseTimeMinutes = (actualDistanceKm / 500) * 60;
      bufferMinutes = 160; // Airport arrival (30min) + check-in (40min) + security (30min) + 
                           // boarding (20min) + taxi/landing (20min) + baggage claim (20min)
      break;

    default:
      // Default to train if method is unknown
      baseTimeMinutes = (actualDistanceKm / 60) * 60;
      bufferMinutes = 20;
  }

  const totalMinutes = Math.round(baseTimeMinutes + bufferMinutes);
  
  // Minimum travel time is 5 minutes (even for very short distances)
  return Math.max(5, totalMinutes);
}

/**
 * Calculate travel time between two locations with coordinates (synchronous, Haversine-based)
 * @param from Location with latitude and longitude
 * @param to Location with latitude and longitude
 * @param transportMethod Optional transportation method (auto-determined if not provided)
 * @returns Object with travel time in minutes and transportation method
 */
export function calculateTravelTimeBetweenLocations(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
  transportMethod?: string
): { travelTime: number; transportMethod: string } {
  const distance = calculateDistance(
    from.latitude,
    from.longitude,
    to.latitude,
    to.longitude
  );

  const method = transportMethod || determineTransportationMethod(distance);
  const travelTime = calculateTravelTime(distance, method);

  return {
    travelTime,
    transportMethod: method,
  };
}

/**
 * Calculate travel time between two locations using Google Distance Matrix API
 * Falls back to Haversine calculation if API is unavailable
 * @param from Location with latitude and longitude
 * @param to Location with latitude and longitude
 * @param transportMethod Optional transportation method (auto-determined if not provided)
 * @returns Object with travel time in minutes, transportation method, and source
 */
export async function calculateTravelTimeBetweenLocationsWithAPI(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
  transportMethod?: string
): Promise<{ travelTime: number; transportMethod: string; source: 'api' | 'fallback' }> {
  // Determine transport method if not provided
  const distance = calculateDistance(
    from.latitude,
    from.longitude,
    to.latitude,
    to.longitude
  );
  const method = transportMethod || determineTransportationMethod(distance);

  // Use Google Distance Matrix API
  const { calculateTravelTimeWithAPI } = await import('./googleDistanceMatrix');
  return calculateTravelTimeWithAPI(from, to, method);
}
