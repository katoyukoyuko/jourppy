export interface PlaceSuggestion {
  placeId: string;
  description: string;
  mainText: string;
  secondaryText: string;
  types: string[];
}

export interface PlaceDetails {
  placeId: string;
  name: string;
  formattedAddress: string;
  latitude: number;
  longitude: number;
  types: string[];
  rating?: number;
  photos?: string[];
}

class GoogleMapsService {
  private apiKey: string;
  private baseUrl = 'https://maps.googleapis.com/maps/api';

  constructor() {
    this.apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.MAPS_API_KEY || '';
    if (!this.apiKey) {
      console.warn('Google Maps API key not found. Location services will not work.');
    }
  }

  async getPlacesAutocomplete(input: string, types?: string): Promise<PlaceSuggestion[]> {
    if (!this.apiKey) {
      throw new Error('Google Maps API key not configured');
    }

    const url = new URL(`${this.baseUrl}/place/autocomplete/json`);
    url.searchParams.append('input', input);
    url.searchParams.append('key', this.apiKey);
    if (types) {
      url.searchParams.append('types', types);
    }

    try {
      const response = await fetch(url.toString());
      const data = await response.json();

      if (data.status !== 'OK') {
        throw new Error(`Google Places API error: ${data.status}`);
      }

      return data.predictions.map((prediction: any) => ({
        placeId: prediction.place_id,
        description: prediction.description,
        mainText: prediction.structured_formatting?.main_text || prediction.description,
        secondaryText: prediction.structured_formatting?.secondary_text || '',
        types: prediction.types || [],
      }));
    } catch (error) {
      console.error('Error fetching place autocomplete:', error);
      throw error;
    }
  }

  async getPlaceDetails(placeId: string): Promise<PlaceDetails> {
    if (!this.apiKey) {
      throw new Error('Google Maps API key not configured');
    }

    const url = new URL(`${this.baseUrl}/place/details/json`);
    url.searchParams.append('place_id', placeId);
    url.searchParams.append('fields', 'place_id,name,formatted_address,geometry,types,rating,photos');
    url.searchParams.append('key', this.apiKey);

    try {
      const response = await fetch(url.toString());
      const data = await response.json();

      if (data.status !== 'OK') {
        throw new Error(`Google Places API error: ${data.status}`);
      }

      const place = data.result;
      return {
        placeId: place.place_id,
        name: place.name,
        formattedAddress: place.formatted_address,
        latitude: place.geometry.location.lat,
        longitude: place.geometry.location.lng,
        types: place.types || [],
        rating: place.rating,
        photos: place.photos?.map((photo: any) => 
          `${this.baseUrl}/place/photo?maxwidth=400&photoreference=${photo.photo_reference}&key=${this.apiKey}`
        ) || [],
      };
    } catch (error) {
      console.error('Error fetching place details:', error);
      throw error;
    }
  }

  async getDistance(origin: { lat: number; lng: number }, destination: { lat: number; lng: number }): Promise<{ distance: number; duration: number }> {
    if (!this.apiKey) {
      throw new Error('Google Maps API key not configured');
    }

    const url = new URL(`${this.baseUrl}/distancematrix/json`);
    url.searchParams.append('origins', `${origin.lat},${origin.lng}`);
    url.searchParams.append('destinations', `${destination.lat},${destination.lng}`);
    url.searchParams.append('mode', 'transit');
    url.searchParams.append('key', this.apiKey);

    try {
      const response = await fetch(url.toString());
      const data = await response.json();

      if (data.status !== 'OK') {
        throw new Error(`Google Distance Matrix API error: ${data.status}`);
      }

      const element = data.rows[0]?.elements[0];
      if (element?.status !== 'OK') {
        throw new Error(`No route found between the locations`);
      }

      return {
        distance: element.distance.value, // in meters
        duration: element.duration.value, // in seconds
      };
    } catch (error) {
      console.error('Error calculating distance:', error);
      throw error;
    }
  }
}

export const googleMapsService = new GoogleMapsService();
