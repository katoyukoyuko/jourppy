/**
 * Google Distance Matrix API client for calculating actual travel times
 * Uses real road routes instead of straight-line distances
 */

// Rate limiting: Track last request time to avoid exceeding QPS limits
let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL_MS = 25; // 40 requests per second max (well below 50 QPS limit)

// Semaphore for limiting concurrent requests
class Semaphore {
  private permits: number;
  private queue: Array<() => void> = [];

  constructor(permits: number) {
    this.permits = permits;
  }

  async acquire(): Promise<void> {
    if (this.permits > 0) {
      this.permits--;
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      this.queue.push(resolve);
    });
  }

  release(): void {
    this.permits++;
    const nextResolve = this.queue.shift();
    if (nextResolve) {
      this.permits--;
      nextResolve();
    }
  }
}

const concurrencySemaphore = new Semaphore(10); // Maximum 10 concurrent requests

// Track if we've already warned about API not being enabled
let hasWarnedAboutApiStatus = false;

interface DistanceMatrixResult {
  distance: number; // Distance in meters
  duration: number; // Duration in seconds
  status: string;
}

interface DistanceMatrixResponse {
  rows: Array<{
    elements: Array<{
      distance?: { value: number; text: string };
      duration?: { value: number; text: string };
      status: string;
    }>;
  }>;
  status: string;
}

/**
 * Sleep for a given number of milliseconds
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Calculate travel distance and time using Google Distance Matrix API
 * @param from Starting location with latitude and longitude
 * @param to Destination location with latitude and longitude
 * @param mode Transportation mode: driving, transit, walking, bicycling
 * @param retries Number of retries on failure
 * @returns Distance in kilometers and duration in minutes
 */
export async function getDistanceMatrix(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
  mode: 'driving' | 'transit' | 'walking' | 'bicycling' = 'driving',
  retries = 2
): Promise<{ distanceKm: number; durationMinutes: number } | null> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  
  if (!apiKey) {
    console.error('GOOGLE_MAPS_API_KEY not configured');
    return null;
  }

  // Acquire semaphore permit to limit concurrent requests
  await concurrencySemaphore.acquire();

  // Rate limiting: Ensure minimum interval between requests
  const now = Date.now();
  const timeSinceLastRequest = now - lastRequestTime;
  if (timeSinceLastRequest < MIN_REQUEST_INTERVAL_MS) {
    const delayNeeded = MIN_REQUEST_INTERVAL_MS - timeSinceLastRequest;
    await sleep(delayNeeded);
  }
  lastRequestTime = Date.now();

  const origins = `${from.latitude},${from.longitude}`;
  const destinations = `${to.latitude},${to.longitude}`;
  
  const url = new URL('https://maps.googleapis.com/maps/api/distancematrix/json');
  url.searchParams.set('origins', origins);
  url.searchParams.set('destinations', destinations);
  url.searchParams.set('mode', mode);
  url.searchParams.set('key', apiKey);
  url.searchParams.set('language', 'ja'); // Japanese language for results

  try {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        if (attempt > 0) {
          console.log(`[Distance Matrix] Retry attempt ${attempt}/${retries}`);
          await sleep(1000 * attempt); // Exponential backoff: 1s, 2s
        }

        console.log(`[Distance Matrix] Requesting: ${origins} -> ${destinations} (${mode})`);
        
        const response = await fetch(url.toString());
        
        if (!response.ok) {
          console.error(`[Distance Matrix] HTTP error: ${response.status}`);
          
          // Retry on server errors (5xx) or rate limit (429)
          if (attempt < retries && (response.status >= 500 || response.status === 429)) {
            continue;
          }
          return null;
        }

        const data = await response.json() as DistanceMatrixResponse;

        if (data.status !== 'OK') {
          console.error(`[Distance Matrix] API error: ${data.status}`);
          if ((data as any).error_message) {
            console.error(`[Distance Matrix] Error message: ${(data as any).error_message}`);
          }
          
          // Special handling for REQUEST_DENIED - this usually means API is not enabled
          if (data.status === 'REQUEST_DENIED' && !hasWarnedAboutApiStatus) {
            hasWarnedAboutApiStatus = true;
            console.warn('');
            console.warn('═══════════════════════════════════════════════════════════════════');
            console.warn('⚠️  Google Distance Matrix API is not enabled');
            console.warn('═══════════════════════════════════════════════════════════════════');
            console.warn('The app will continue to work using Haversine distance calculations,');
            console.warn('but travel times will be less accurate (straight-line distance).');
            console.warn('');
            console.warn('To enable real-world road-based travel times:');
            console.warn('1. Go to https://console.cloud.google.com/');
            console.warn('2. Enable "Distance Matrix API" in your project');
            console.warn('3. See DISTANCE_API_SETUP.md for detailed instructions');
            console.warn('');
            console.warn('Cost: ~$0.15-0.30 per trip optimization (within free tier)');
            console.warn('═══════════════════════════════════════════════════════════════════');
            console.warn('');
          }
          
          // Retry on specific error codes
          if (attempt < retries && (data.status === 'UNKNOWN_ERROR' || data.status === 'OVER_QUERY_LIMIT')) {
            continue;
          }
          return null;
        }

        if (!data.rows || data.rows.length === 0) {
          console.error('[Distance Matrix] No rows in response');
          return null;
        }

        const element = data.rows[0].elements[0];

        if (element.status !== 'OK') {
          console.error(`[Distance Matrix] Element error: ${element.status}`);
          
          // Retry on UNKNOWN_ERROR
          if (attempt < retries && element.status === 'UNKNOWN_ERROR') {
            continue;
          }
          return null;
        }

        if (!element.distance || !element.duration) {
          console.error('[Distance Matrix] Missing distance or duration');
          return null;
        }

        const distanceKm = element.distance.value / 1000; // Convert meters to km
        const durationMinutes = Math.round(element.duration.value / 60); // Convert seconds to minutes

        console.log(`[Distance Matrix] Result: ${distanceKm.toFixed(2)}km, ${durationMinutes}min (${mode})`);

        return { distanceKm, durationMinutes };
      } catch (error) {
        console.error(`[Distance Matrix] Request failed (attempt ${attempt + 1}/${retries + 1}):`, error);
        
        // Retry on network errors
        if (attempt < retries) {
          continue;
        }
        return null;
      }
    }

    return null;
  } finally {
    // Always release the semaphore permit
    concurrencySemaphore.release();
  }
}

/**
 * Map transportation method to Google Distance Matrix mode
 * @param transportMethod Transportation method from our system
 * @returns Google Distance Matrix API mode
 */
export function mapTransportMethodToMode(
  transportMethod: string
): 'driving' | 'transit' | 'walking' | 'bicycling' {
  switch (transportMethod) {
    case 'Walk':
    case '徒歩':
      return 'walking';
    
    case 'Train':
    case 'Bus':
    case '電車':
    case 'バス':
      return 'transit';
    
    case 'Car':
    case '車':
      return 'driving';
    
    case 'Airplane':
    case '飛行機':
      // Airplane is not supported by Distance Matrix API
      // Will use Haversine fallback
      return 'driving';
    
    default:
      return 'driving';
  }
}

/**
 * Calculate travel time with Google Distance Matrix API
 * Falls back to Haversine calculation if API fails
 * @param from Starting location
 * @param to Destination location
 * @param transportMethod Transportation method
 * @returns Travel time in minutes
 */
export async function calculateTravelTimeWithAPI(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
  transportMethod: string
): Promise<{ travelTime: number; transportMethod: string; source: 'api' | 'fallback' }> {
  // Map our transport method to Google's mode
  const mode = mapTransportMethodToMode(transportMethod);

  // Special case: Airplane - use Haversine calculation
  if (transportMethod === 'Airplane' || transportMethod === '飛行機') {
    const { calculateDistance, calculateTravelTime } = await import('./travelTime');
    const distance = calculateDistance(from.latitude, from.longitude, to.latitude, to.longitude);
    const travelTime = calculateTravelTime(distance, transportMethod);
    
    console.log(`[Travel Time] Airplane: ${distance.toFixed(2)}km, ${travelTime}min (Haversine)`);
    
    return {
      travelTime,
      transportMethod,
      source: 'fallback'
    };
  }

  // Try Google Distance Matrix API first
  const result = await getDistanceMatrix(from, to, mode);

  if (result) {
    return {
      travelTime: result.durationMinutes,
      transportMethod,
      source: 'api'
    };
  }

  // Fallback to Haversine calculation
  console.log(`[Travel Time] API failed, using Haversine fallback`);
  const { calculateDistance, calculateTravelTime } = await import('./travelTime');
  const distance = calculateDistance(from.latitude, from.longitude, to.latitude, to.longitude);
  const travelTime = calculateTravelTime(distance, transportMethod);
  
  console.log(`[Travel Time] Fallback: ${distance.toFixed(2)}km, ${travelTime}min (Haversine)`);
  
  return {
    travelTime,
    transportMethod,
    source: 'fallback'
  };
}
