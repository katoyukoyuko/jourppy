import { useState, useEffect, useRef } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

interface LocationSuggestion {
  placeId: string;
  description: string;
  mainText: string;
  secondaryText: string;
}

interface LocationInputProps {
  value: string;
  onChange: (value: string) => void;
  onLocationSelect?: (location: { 
    name: string; 
    address: string; 
    latitude: number; 
    longitude: number; 
    placeId: string;
  }) => void;
  placeholder?: string;
  showLocationButton?: boolean;
  testId?: string;
}

export default function LocationInput({
  value,
  onChange,
  onLocationSelect,
  placeholder = "Enter city, address, or place name...",
  showLocationButton = true,
  testId,
}: LocationInputProps) {
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [hasSelectedLocation, setHasSelectedLocation] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      if (value.length > 2 && isFocused && !hasSelectedLocation) {
        fetchSuggestions(value);
      } else {
        setSuggestions([]);
        setShowSuggestions(false);
      }
    }, 300);

    return () => clearTimeout(timeoutId);
  }, [value, isFocused, hasSelectedLocation]);

  const fetchSuggestions = async (input: string) => {
    setIsLoading(true);
    try {
      const response = await fetch(`/api/places/autocomplete?input=${encodeURIComponent(input)}`);
      if (response.ok) {
        const data = await response.json();
        setSuggestions(data);
        setShowSuggestions(true);
      }
    } catch (error) {
      console.error('Error fetching suggestions:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSuggestionClick = async (suggestion: LocationSuggestion) => {
    onChange(suggestion.description);
    setShowSuggestions(false);
    setHasSelectedLocation(true);
    
    if (onLocationSelect) {
      try {
        const response = await fetch(`/api/places/details?placeId=${suggestion.placeId}`);
        if (response.ok) {
          const details = await response.json();
          onLocationSelect({
            name: details.name,
            address: details.formattedAddress,
            latitude: details.latitude,
            longitude: details.longitude,
            placeId: details.placeId,
          });
        }
      } catch (error) {
        console.error('Error fetching place details:', error);
      }
    }
  };

  const handleCurrentLocation = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const { latitude, longitude } = position.coords;
          
          // Reverse geocoding would go here
          // For now, just set coordinates
          onChange(`Current Location (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`);
          
          if (onLocationSelect) {
            onLocationSelect({
              name: "Current Location",
              address: `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`,
              latitude,
              longitude,
              placeId: `current_${Date.now()}`,
            });
          }
        },
        (error) => {
          console.error('Error getting current location:', error);
        }
      );
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        suggestionsRef.current &&
        inputRef.current &&
        !suggestionsRef.current.contains(event.target as Node) &&
        !inputRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
        setIsFocused(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleInputChange = (newValue: string) => {
    onChange(newValue);
    if (newValue !== value) {
      setHasSelectedLocation(false);
    }
  };

  const handleInputFocus = () => {
    setIsFocused(true);
  };

  const handleInputBlur = () => {
    setTimeout(() => {
      setIsFocused(false);
      setShowSuggestions(false);
    }, 150);
  };

  return (
    <div className="relative">
      <div className="relative">
        <Input
          ref={inputRef}
          type="text"
          placeholder={placeholder}
          value={value}
          onChange={(e) => handleInputChange(e.target.value)}
          onFocus={handleInputFocus}
          onBlur={handleInputBlur}
          className="pr-12"
          data-testid={testId}
        />
        {showLocationButton && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="absolute right-2 top-1/2 transform -translate-y-1/2 h-8 w-8 p-0 text-primary hover:text-primary/80"
            onClick={handleCurrentLocation}
          >
            <i className="fas fa-crosshairs"></i>
          </Button>
        )}
      </div>
      
      {showSuggestions && suggestions.length > 0 && isFocused && (
        <div
          ref={suggestionsRef}
          className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-60 overflow-y-auto"
        >
          {suggestions.map((suggestion) => (
            <div
              key={suggestion.placeId}
              className="p-3 hover:bg-gray-50 cursor-pointer border-b border-gray-100 last:border-b-0"
              onClick={() => handleSuggestionClick(suggestion)}
            >
              <div className="flex items-center space-x-3">
                <i className="fas fa-map-marker-alt text-primary text-sm"></i>
                <div>
                  <div className="font-medium text-sm">{suggestion.mainText}</div>
                  <div className="text-xs text-gray-500">{suggestion.secondaryText}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      
      {isLoading && (
        <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg p-3">
          <div className="flex items-center space-x-2 text-sm text-gray-500">
            <i className="fas fa-spinner fa-spin"></i>
            <span>Searching locations...</span>
          </div>
        </div>
      )}
    </div>
  );
}
