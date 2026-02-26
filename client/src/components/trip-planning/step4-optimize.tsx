import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest } from "@/lib/queryClient";
import { isUnauthorizedError } from "@/lib/authUtils";
import LocationInput from "@/components/location-input";
import { Plus } from "lucide-react";
import type { Trip, WishlistItem, ItineraryItem, Accommodation } from "@shared/schema";

interface Step4Props {
  tripId: number | null;
  trip?: Trip;
  isLoading: boolean;
  onStepComplete: (step: number, data?: any) => void;
  onStepBack: (step: number) => void;
  currentStep: number;
}

interface DailyAccommodationTravel {
  date: string;
  toAccommodation: number;
}

interface OptimizedItinerary {
  items: ItineraryItem[];
  conflicts: ScheduleConflict[];
  metadata: {
    totalTravelTime: number;
    efficiencyScore: number;
    optimizationNotes: string[];
    finalDestinationTravelTime: number;
    finalDestinationTransportationMethod?: string;
    dailyAccommodationTravelTimes: DailyAccommodationTravel[];
  };
}

interface ScheduleConflict {
  type: 'time_overlap' | 'travel_time_insufficient' | 'location_unreachable';
  severity: 'low' | 'medium' | 'high';
  description: string;
  suggestedFix?: string;
  affectedItems: number[];
}

// Schedule adjustment helper functions
function addMinutesToTime(timeStr: string, dateStr: string, minutes: number): { time: string; date: string } {
  const [hours, mins] = timeStr.split(':').map(Number);
  const date = new Date(dateStr);
  
  // Set time on the date
  date.setHours(hours, mins, 0, 0);
  
  // Add minutes
  date.setMinutes(date.getMinutes() + minutes);
  
  // Extract new time and date
  const newHours = String(date.getHours()).padStart(2, '0');
  const newMins = String(date.getMinutes()).padStart(2, '0');
  const newTime = `${newHours}:${newMins}`;
  
  const newYear = date.getFullYear();
  const newMonth = String(date.getMonth() + 1).padStart(2, '0');
  const newDay = String(date.getDate()).padStart(2, '0');
  const newDate = `${newYear}-${newMonth}-${newDay}`;
  
  return { time: newTime, date: newDate };
}

function cascadeScheduleAdjustment(
  items: ItineraryItem[],
  startingItemId: number,
  newTravelTimeMinutes: number
): ItineraryItem[] {
  // Find the starting item (the one AFTER the gap that was edited)
  const startingItemIndex = items.findIndex(item => item.id === startingItemId);
  if (startingItemIndex === -1) return items;
  
  const startingItem = items[startingItemIndex];
  const previousItem = startingItemIndex > 0 ? items[startingItemIndex - 1] : null;
  
  if (!previousItem || !previousItem.scheduledTime || !previousItem.duration) return items;
  
  // Get the starting item's date for same-day filtering
  const targetDate = startingItem.scheduledDate?.toString().substring(0, 10);
  
  // Calculate previous item's end time
  const prevEndHours = parseInt(previousItem.scheduledTime.split(':')[0]);
  const prevEndMins = parseInt(previousItem.scheduledTime.split(':')[1]);
  const prevDuration = previousItem.duration;
  const prevEndTotalMins = prevEndHours * 60 + prevEndMins + prevDuration;
  const prevEndTime = `${String(Math.floor(prevEndTotalMins / 60)).padStart(2, '0')}:${String(prevEndTotalMins % 60).padStart(2, '0')}`;
  
  // Calculate new scheduled time for starting item
  const newSchedule = addMinutesToTime(
    prevEndTime,
    previousItem.scheduledDate?.toString().substring(0, 10) || '',
    newTravelTimeMinutes
  );
  
  // Calculate the time shift amount using full Date objects to handle day rollover
  const oldStartTime = startingItem.scheduledTime || "09:00";
  const oldStartDate = startingItem.scheduledDate?.toString().substring(0, 10) || targetDate;
  const [oldHours, oldMins] = oldStartTime.split(':').map(Number);
  const [newHours, newMins] = newSchedule.time.split(':').map(Number);
  
  const oldDateTime = new Date(oldStartDate);
  oldDateTime.setHours(oldHours, oldMins, 0, 0);
  
  const newDateTime = new Date(newSchedule.date);
  newDateTime.setHours(newHours, newMins, 0, 0);
  
  const shiftMinutes = Math.floor((newDateTime.getTime() - oldDateTime.getTime()) / 60000);
  
  // Update items
  const updatedItems = [...items];
  
  // Update starting item and all subsequent items on the same day
  for (let i = startingItemIndex; i < updatedItems.length; i++) {
    const item = updatedItems[i];
    const itemDate = item.scheduledDate?.toString().substring(0, 10);
    
    // Only adjust items on the same day
    if (itemDate !== targetDate) break;
    
    if (i === startingItemIndex) {
      // Update the starting item with the new schedule
      updatedItems[i] = {
        ...item,
        scheduledTime: newSchedule.time,
        scheduledDate: newSchedule.date as any,
        travelTimeFromPrevious: newTravelTimeMinutes,
      };
    } else {
      // Shift subsequent items
      const currentTime = item.scheduledTime || "09:00";
      const currentDate = item.scheduledDate?.toString().substring(0, 10) || targetDate;
      const shifted = addMinutesToTime(currentTime, currentDate, shiftMinutes);
      
      // Check if shifted to next day - if so, stop cascading
      if (shifted.date !== targetDate) {
        break;
      }
      
      updatedItems[i] = {
        ...item,
        scheduledTime: shifted.time,
        scheduledDate: shifted.date as any,
      };
    }
  }
  
  return updatedItems;
}

export default function Step4Optimize({ 
  tripId, 
  trip, 
  isLoading, 
  onStepComplete, 
  onStepBack 
}: Step4Props) {
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const [optimizationData, setOptimizationData] = useState<OptimizedItinerary | null>(null);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [showAccommodationRecommendations, setShowAccommodationRecommendations] = useState(false);
  
  // Dialog states
  const [editingItem, setEditingItem] = useState<ItineraryItem | null>(null);
  const [editTime, setEditTime] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editDuration, setEditDuration] = useState("");
  const [editTravelTime, setEditTravelTime] = useState("");
  const [editTransportation, setEditTransportation] = useState("");
  const [viewingItem, setViewingItem] = useState<{itinerary: ItineraryItem, wishlist: WishlistItem | null} | null>(null);
  
  // Add new location dialog states
  const [addingNewLocation, setAddingNewLocation] = useState(false);
  const [insertAtOrderIndex, setInsertAtOrderIndex] = useState<number | null>(null);
  const [newLocationName, setNewLocationName] = useState("");
  const [newLocationData, setNewLocationData] = useState<{
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    placeId: string;
  } | null>(null);
  const [newLocationDate, setNewLocationDate] = useState("");
  const [newLocationTime, setNewLocationTime] = useState("09:00");
  const [newLocationDuration, setNewLocationDuration] = useState("60");
  const [newLocationTransportation, setNewLocationTransportation] = useState("Walk");
  
  // Edit start/end location dialog states
  const [editingStartLocation, setEditingStartLocation] = useState(false);
  const [editingEndLocation, setEditingEndLocation] = useState(false);
  const [editStartLocationData, setEditStartLocationData] = useState<{
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    placeId: string;
  } | null>(null);
  const [editStartTime, setEditStartTime] = useState("");
  const [editEndLocationData, setEditEndLocationData] = useState<{
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    placeId: string;
  } | null>(null);
  const [editEndTime, setEditEndTime] = useState("");
  
  // View start/end location dialog states
  const [viewingStartLocation, setViewingStartLocation] = useState(false);
  const [viewingEndLocation, setViewingEndLocation] = useState(false);
  
  // Accommodation edit/view dialog states
  const [editingAccommodation, setEditingAccommodation] = useState<Accommodation | null>(null);
  const [editAccommodationLocationData, setEditAccommodationLocationData] = useState<{
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    placeId: string;
  } | null>(null);
  const [editAccommodationDate, setEditAccommodationDate] = useState("");
  const [editAccommodationArrivalTime, setEditAccommodationArrivalTime] = useState("");
  const [editAccommodationDepartureTime, setEditAccommodationDepartureTime] = useState("");
  const [viewingAccommodation, setViewingAccommodation] = useState<Accommodation | null>(null);
  
  // Add accommodation dialog states
  const [addingAccommodation, setAddingAccommodation] = useState(false);
  const [addAccommodationName, setAddAccommodationName] = useState("");
  const [addAccommodationLocationData, setAddAccommodationLocationData] = useState<{
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    placeId: string;
  } | null>(null);
  const [addAccommodationDate, setAddAccommodationDate] = useState("");
  const [addAccommodationArrivalTime, setAddAccommodationArrivalTime] = useState("15:00");
  const [addAccommodationDepartureTime, setAddAccommodationDepartureTime] = useState("09:00");
  
  // Edit gap travel time dialog states
  const [editingGapItem, setEditingGapItem] = useState<ItineraryItem | null>(null);
  const [editGapTravelTime, setEditGapTravelTime] = useState("");
  const [editGapTransportation, setEditGapTransportation] = useState("");
  
  // Edit final destination gap states
  const [editingFinalDestinationGap, setEditingFinalDestinationGap] = useState(false);
  const [editFinalDestTravelTime, setEditFinalDestTravelTime] = useState("");
  const [editFinalDestTransportation, setEditFinalDestTransportation] = useState("");
  
  // Edit accommodation gap states
  const [editingAccommodationGap, setEditingAccommodationGap] = useState<Accommodation | null>(null);
  const [editAccomGapTravelTime, setEditAccomGapTravelTime] = useState("");
  const [editAccomGapTransportation, setEditAccomGapTransportation] = useState("");

  const { data: wishlistItems = [] } = useQuery<WishlistItem[]>({
    queryKey: [`/api/trips/${tripId}/wishlist`],
    enabled: !!tripId,
  });

  const { data: itineraryItems = [], isLoading: isLoadingItinerary } = useQuery<ItineraryItem[]>({
    queryKey: [`/api/trips/${tripId}/itinerary`],
    enabled: !!tripId,
  });

  const { data: accommodations = [] } = useQuery<Accommodation[]>({
    queryKey: [`/api/trips/${tripId}/accommodations`],
    enabled: !!tripId,
  });


  const optimizeItineraryMutation = useMutation({
    mutationFn: async () => {
      setIsOptimizing(true);
      return await apiRequest('POST', `/api/trips/${tripId}/optimize`);
    },
    onSuccess: async (response) => {
      const data = await response.json();
      setOptimizationData(data);
      toast({
        title: t('step3.success'),
        description: t('step4.itineraryOptimized'),
      });
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary`] });
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/trips"] });
    },
    onError: async (error: any) => {
      if (isUnauthorizedError(error)) {
        toast({
          title: t('step4.unauthorized'),
          description: t('step4.loggingInAgain'),
          variant: "destructive",
        });
        setTimeout(() => {
          window.location.href = "/api/login";
        }, 500);
        return;
      }
      
      // Try to parse error response for more specific messages
      let errorMessage = error.message;
      if (error.response) {
        try {
          const errorData = await error.response.json();
          if (errorData.code === 'QUOTA_EXCEEDED') {
            toast({
              title: "OpenAI APIクォータ不足",
              description: "OpenAI APIの使用制限に達しました。APIキーの使用状況を確認してください。",
              variant: "destructive",
            });
            return;
          }
          if (errorData.message) {
            errorMessage = errorData.message;
          }
        } catch (e) {
          // Failed to parse error response, use original message
        }
      }
      
      toast({
        title: t('step3.error'),
        description: errorMessage,
        variant: "destructive",
      });
    },
    onSettled: () => {
      setIsOptimizing(false);
    },
  });

  const updateItemMutation = useMutation({
    mutationFn: async ({ itemId, updates }: { itemId: number; updates: Partial<{
      scheduledTime: string;
      scheduledDate: string;
      duration: number;
      travelTimeFromPrevious: number;
      transportationMethod: string;
      orderIndex: number;
      notes: string;
    }> }) => {
      return await apiRequest('PATCH', `/api/trips/${tripId}/itinerary/${itemId}`, updates);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary`] });
      setEditingItem(null);
      setEditingGapItem(null);
      toast({
        title: t('step4.success'),
        description: t('step4.itemUpdated'),
      });
    },
  });

  const batchUpdateItemsMutation = useMutation({
    mutationFn: async (itemUpdates: Array<{ itemId: number; updates: Partial<{
      scheduledTime: string;
      scheduledDate: string;
      duration: number;
      travelTimeFromPrevious: number;
      transportationMethod: string;
      orderIndex: number;
      notes: string;
    }> }>) => {
      // Execute all updates in parallel
      const promises = itemUpdates.map(({ itemId, updates }) =>
        apiRequest('PATCH', `/api/trips/${tripId}/itinerary/${itemId}`, updates)
      );
      return await Promise.all(promises);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary`] });
      setEditingGapItem(null);
      toast({
        title: t('step4.success'),
        description: t('step4.scheduleAdjusted'),
      });
    },
    onError: (error) => {
      toast({
        title: t('msg.error'),
        description: error instanceof Error ? error.message : t('step4.updateFailed'),
        variant: "destructive",
      });
    },
  });

  const deleteItemMutation = useMutation({
    mutationFn: async (itemId: number) => {
      return await apiRequest('DELETE', `/api/trips/${tripId}/itinerary/${itemId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary`] });
      toast({
        title: t('step4.success'),
        description: t('step4.itemRemoved'),
      });
    },
  });

  const addNewLocationMutation = useMutation({
    mutationFn: async (newLocation: {
      name: string;
      location: string;
      latitude: number;
      longitude: number;
      scheduledDate: string;
      scheduledTime: string;
      duration: number;
      transportationMethod: string;
    }) => {
      // Use insertAtOrderIndex if specified, otherwise calculate the next order index
      const orderIndex = insertAtOrderIndex !== null 
        ? insertAtOrderIndex 
        : itineraryItems.reduce((max, item) => Math.max(max, item.orderIndex), 0) + 1;
      
      return await apiRequest('POST', `/api/trips/${tripId}/itinerary`, {
        ...newLocation,
        orderIndex,
        travelTimeFromPrevious: 0,
        type: 'tourist_spot'
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary`] });
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/wishlist`] });
      setAddingNewLocation(false);
      setInsertAtOrderIndex(null);
      setNewLocationName("");
      setNewLocationData(null);
      setNewLocationDate("");
      setNewLocationTime("09:00");
      setNewLocationDuration("60");
      setNewLocationTransportation("Walk");
      toast({
        title: t('step4.success'),
        description: t('step4.locationAdded'),
      });
    },
  });

  const addAccommodationMutation = useMutation({
    mutationFn: async (accommodation: {
      date: string;
      name: string;
      location: string;
      latitude: string;
      longitude: string;
      placeId: string;
      arrivalTime: string;
      departureTime: string;
    }) => {
      return await apiRequest('POST', `/api/trips/${tripId}/accommodations`, accommodation);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/accommodations`] });
      setAddingAccommodation(false);
      setAddAccommodationLocationData(null);
      setAddAccommodationDate("");
      setAddAccommodationArrivalTime("15:00");
      setAddAccommodationDepartureTime("09:00");
      toast({
        title: t('msg.success'),
        description: t('step2.accommodationAdded'),
      });
    },
    onError: (error) => {
      toast({
        title: t('msg.error'),
        description: t('step3.errorDescription'),
        variant: "destructive",
      });
    },
  });

  // Check if accommodations were skipped
  const hasNoAccommodations = accommodations.length === 0;
  
  useEffect(() => {
    if (trip?.status === 'optimized' && itineraryItems.length > 0) {
      // Load existing optimization data if available
      if (trip.optimizationData) {
        setOptimizationData({
          items: itineraryItems,
          conflicts: [],
          metadata: trip.optimizationData as any,
        });
      }
    } else if (trip && wishlistItems.length > 0 && itineraryItems.length === 0 && !isLoadingItinerary && !isOptimizing && !optimizeItineraryMutation.isPending) {
      // Auto-optimize when first arriving at Step 4 with wishlist items but no itinerary
      // Only trigger if itinerary data has finished loading (to avoid race conditions)
      optimizeItineraryMutation.mutate();
    }
  }, [trip?.status, itineraryItems.length, wishlistItems.length, isLoadingItinerary, isOptimizing, optimizeItineraryMutation.isPending]);

  const getAllTripDays = () => {
    if (!trip) return [];
    
    const days: string[] = [];
    const start = new Date(trip.startDate);
    const end = new Date(trip.endDate);
    
    // Generate all dates from start to end
    const current = new Date(start);
    while (current <= end) {
      const dateStr = current.toISOString().split('T')[0];
      days.push(dateStr);
      current.setDate(current.getDate() + 1);
    }
    
    return days;
  };

  const groupItineraryByDay = () => {
    if (!itineraryItems.length) return {};
    
    const grouped: { [key: string]: ItineraryItem[] } = {};
    
    // Filter out invalid items (like trip objects mixed in)
    const validItems = itineraryItems.filter(item => 
      item && 
      item.scheduledDate && 
      item.wishlistItemId !== undefined &&
      !('title' in item) // Exclude trip objects
    );
    
    validItems.forEach(item => {
      // Use YYYY-MM-DD format for consistent sorting
      const dateStr = item.scheduledDate.toString().substring(0, 10);
      if (!grouped[dateStr]) {
        grouped[dateStr] = [];
      }
      grouped[dateStr].push(item);
    });

    // Sort items within each day by order index
    Object.keys(grouped).forEach(dateStr => {
      grouped[dateStr].sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
    });

    return grouped;
  };

  const getWishlistItemById = (id: number) => {
    return wishlistItems.find(item => item.id === id);
  };

  const getItemTypeColor = (type: string) => {
    switch (type) {
      case 'tourist_spot': return 'from-primary/5 to-transparent border-primary';
      case 'restaurant': return 'from-secondary/5 to-transparent border-secondary';
      case 'activity': return 'from-accent/5 to-transparent border-accent';
      case 'shopping': return 'from-purple-50/5 to-transparent border-purple-400';
      default: return 'from-gray-50/5 to-transparent border-gray-400';
    }
  };

  const getItemTypeIcon = (type: string) => {
    switch (type) {
      case 'tourist_spot': return 'fas fa-camera';
      case 'restaurant': return 'fas fa-utensils';
      case 'activity': return 'fas fa-play';
      case 'shopping': return 'fas fa-shopping-bag';
      default: return 'fas fa-map-marker-alt';
    }
  };

  const getLocaleCode = () => {
    const localeMap: Record<string, string> = {
      'ja': 'ja-JP',
      'en': 'en-US',
      'zh-CN': 'zh-CN',
      'zh-TW': 'zh-TW',
      'ko': 'ko-KR',
      'es': 'es-ES',
    };
    return localeMap[language] || 'en-US';
  };

  const formatTime = (timeString: string) => {
    try {
      const [hours, minutes] = timeString.split(':');
      const time = new Date();
      time.setHours(parseInt(hours), parseInt(minutes));
      return time.toLocaleTimeString(getLocaleCode(), { 
        hour: 'numeric', 
        minute: '2-digit',
        hour12: language === 'en'
      });
    } catch {
      return timeString;
    }
  };

  // Calculate when to leave the previous location to arrive at scheduledTime
  const calculatePreviousDepartureTime = (scheduledTime: string, travelTimeFromPrevious: number) => {
    if (!travelTimeFromPrevious) return null;
    
    try {
      const [hours, minutes] = scheduledTime.split(':');
      const time = new Date();
      time.setHours(parseInt(hours), parseInt(minutes));
      time.setMinutes(time.getMinutes() - travelTimeFromPrevious);
      
      const departureHours = time.getHours().toString().padStart(2, '0');
      const departureMinutes = time.getMinutes().toString().padStart(2, '0');
      return `${departureHours}:${departureMinutes}`;
    } catch {
      return null;
    }
  };

  const calculateDepartureTime = (scheduledTime: string, duration: number) => {
    if (!duration) return null;
    
    try {
      const [hours, minutes] = scheduledTime.split(':');
      const time = new Date();
      time.setHours(parseInt(hours), parseInt(minutes));
      time.setMinutes(time.getMinutes() + duration);
      
      const departureHours = time.getHours().toString().padStart(2, '0');
      const departureMinutes = time.getMinutes().toString().padStart(2, '0');
      return `${departureHours}:${departureMinutes}`;
    } catch {
      return null;
    }
  };

  // Convert time string (HH:MM) to total minutes since midnight
  const timeToMinutes = (timeString: string): number | null => {
    if (!timeString) return null;
    try {
      const [hours, minutes] = timeString.split(':').map(Number);
      if (isNaN(hours) || isNaN(minutes)) return null;
      return hours * 60 + minutes;
    } catch {
      return null;
    }
  };

  // Calculate the gap between previous spot departure and next spot arrival
  // Returns the time difference in minutes, handling midnight rollover
  const calculateScheduledGap = (prevEndMinutes: number | null, nextStartMinutes: number | null): number | null => {
    if (prevEndMinutes === null || nextStartMinutes === null) return null;
    
    let gap = nextStartMinutes - prevEndMinutes;
    
    // Handle midnight rollover (if next time is earlier, it's the next day)
    if (gap < 0) {
      gap += 24 * 60;
    }
    
    return gap;
  };

  // Get the departure time (in minutes) for a spot
  // For activities: scheduledTime + duration
  // For accommodations: departureTime (or default checkout time if not set)
  const getSpotDepartureMinutes = (
    spot: { scheduledTime?: string; duration?: number } | null,
    isAccommodation: boolean = false,
    accommodationDepartureTime?: string
  ): number | null => {
    if (!spot) return null;
    
    if (isAccommodation) {
      // For accommodations, use departureTime or default to 10:00 checkout
      const departureTime = accommodationDepartureTime || "10:00";
      return timeToMinutes(departureTime);
    } else {
      // For activities, calculate end time (scheduledTime + duration)
      const startMinutes = timeToMinutes(spot.scheduledTime || "09:00");
      const duration = spot.duration || 60;
      if (startMinutes === null) return null;
      return startMinutes + duration;
    }
  };

  // Calculate gap between spots on different days using actual dates
  // Handles multi-day spans and edge cases (late departures, early arrivals)
  const calculateCrossDayGap = (
    prevDate: string | null,
    prevTime: string | null,
    nextDate: string | null,
    nextTime: string | null
  ): number | null => {
    if (!prevDate || !prevTime || !nextDate || !nextTime) return null;
    
    try {
      const prevDateTime = new Date(`${prevDate}T${prevTime}:00`);
      const nextDateTime = new Date(`${nextDate}T${nextTime}:00`);
      
      const diffMs = nextDateTime.getTime() - prevDateTime.getTime();
      const diffMinutes = Math.round(diffMs / (1000 * 60));
      
      return diffMinutes > 0 ? diffMinutes : null;
    } catch {
      return null;
    }
  };

  const getConflictIcon = (severity: string) => {
    switch (severity) {
      case 'high': return 'fas fa-exclamation-triangle text-red-500';
      case 'medium': return 'fas fa-exclamation-circle text-yellow-500';
      case 'low': return 'fas fa-info-circle text-blue-500';
      default: return 'fas fa-info-circle text-gray-500';
    }
  };

  const groupedItinerary = groupItineraryByDay();
  // Use all trip days instead of just days with activities
  const dayKeys = getAllTripDays();

  if (isLoading || !trip) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2">
          <Card>
            <CardContent className="p-6">
              <div className="animate-pulse space-y-4">
                <div className="h-6 bg-gray-200 rounded w-1/3"></div>
                <div className="h-20 bg-gray-200 rounded"></div>
                <div className="h-20 bg-gray-200 rounded"></div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // Generate accommodation recommendations based on trip location
  const generateAccommodationRecommendations = () => {
    if (!hasNoAccommodations || !trip.startLocation || !trip.endLocation) return [];

    // Determine the country/region from the trip locations
    const startLocation = trip.startLocation.toLowerCase();
    const endLocation = trip.endLocation.toLowerCase();
    
    // Check if it's Korea
    if (startLocation.includes('korea') || startLocation.includes('incheon') || startLocation.includes('seoul') ||
        endLocation.includes('korea') || endLocation.includes('incheon') || endLocation.includes('seoul')) {
      
      return [
        {
          id: 1,
          name: t('step4.hotelRecommendation.nearMyeongdong'),
          area: t('step4.hotelRecommendation.centralSeoul'),
          description: t('step4.hotelRecommendation.myeongdongDesc'),
          rating: 4.5,
          priceRange: "₩80,000-150,000",
          benefits: ["Subway access", "Shopping district", "Tourist-friendly"],
          nearbySpots: wishlistItems.filter(item => 
            item.name.toLowerCase().includes('myeongdong') || 
            item.name.toLowerCase().includes('seoul') ||
            item.name.toLowerCase().includes('dongdaemun')
          ).slice(0, 2)
        },
        {
          id: 2,
          name: t('step4.hotelRecommendation.nearHongdae'),
          area: t('step4.hotelRecommendation.universityDistrict'),
          description: t('step4.hotelRecommendation.hongdaeDesc'),
          rating: 4.3,
          priceRange: "₩60,000-120,000",
          benefits: ["Nightlife", "University area", "Cultural spots"],
          nearbySpots: wishlistItems.filter(item => 
            item.name.toLowerCase().includes('hongdae') || 
            item.name.toLowerCase().includes('hongik') ||
            item.name.toLowerCase().includes('university')
          ).slice(0, 2)
        },
        {
          id: 3,
          name: t('step4.hotelRecommendation.nearGangnam'),
          area: t('step4.hotelRecommendation.businessDistrict'),
          description: t('step4.hotelRecommendation.gangnamDesc'),
          rating: 4.4,
          priceRange: "₩100,000-200,000",
          benefits: ["Business district", "Luxury shopping", "Modern amenities"],
          nearbySpots: wishlistItems.filter(item => 
            item.name.toLowerCase().includes('gangnam') || 
            item.name.toLowerCase().includes('coex') ||
            item.name.toLowerCase().includes('samsung')
          ).slice(0, 2)
        }
      ];
    }
    
    // Check if it's Japan
    if (startLocation.includes('japan') || startLocation.includes('tokyo') || startLocation.includes('narita') || startLocation.includes('haneda') ||
        endLocation.includes('japan') || endLocation.includes('tokyo') || endLocation.includes('narita') || endLocation.includes('haneda')) {
      
      return [
        {
          id: 1,
          name: t('step4.hotelRecommendation.nearShibuya'),
          area: t('step4.hotelRecommendation.shibuyaDistrict'),
          description: t('step4.hotelRecommendation.shibuyaDesc'),
          rating: 4.5,
          priceRange: "¥8,000-15,000",
          benefits: ["Near JR Yamanote Line", "Shopping and dining", "Close to selected spots"],
          nearbySpots: wishlistItems.filter(item => 
            item.name.toLowerCase().includes('shibuya') || 
            item.name.toLowerCase().includes('harajuku') ||
            item.name.toLowerCase().includes('tokyo')
          ).slice(0, 2)
        },
        {
          id: 2,
          name: t('step4.hotelRecommendation.nearAsakusa'),
          area: t('step4.hotelRecommendation.traditionalDistrict'), 
          description: t('step4.hotelRecommendation.asakusaDesc'),
          rating: 4.3,
          priceRange: "¥6,000-12,000",
          benefits: ["Traditional atmosphere", "Budget-friendly", "Cultural sites nearby"],
          nearbySpots: wishlistItems.filter(item => 
            item.name.toLowerCase().includes('asakusa') || 
            item.name.toLowerCase().includes('temple') ||
            item.name.toLowerCase().includes('sensoji')
          ).slice(0, 2)
        },
        {
          id: 3,
          name: t('step4.hotelRecommendation.nearTokyoStation'),
          area: t('step4.hotelRecommendation.marunouchiGinza'),
          description: t('step4.hotelRecommendation.tokyoStationDesc'),
          rating: 4.4,
          priceRange: "¥10,000-20,000",
          benefits: ["Central JR hub", "Business district", "Easy airport access"],
          nearbySpots: wishlistItems.slice(0, 2)
        }
      ];
    }

    // Default recommendations for other locations
    return [
      {
        id: 1,
        name: t('step4.hotelRecommendation.centralArea'),
        area: t('step4.hotelRecommendation.cityCenter'),
        description: t('step4.hotelRecommendation.centralAreaDesc'),
        rating: 4.3,
        priceRange: "Price varies by location",
        benefits: ["Central location", "Good accessibility", "Near main attractions"],
        nearbySpots: wishlistItems.slice(0, 2)
      },
      {
        id: 2,
        name: t('step4.hotelRecommendation.airportArea'),
        area: t('step4.hotelRecommendation.nearAirport'),
        description: t('step4.hotelRecommendation.airportAreaDesc'),
        rating: 4.1,
        priceRange: "Price varies by location",
        benefits: ["Airport proximity", "Transport links", "Early/late flights"],
        nearbySpots: wishlistItems.slice(0, 2)
      }
    ];
  };

  const accommodationRecommendations = generateAccommodationRecommendations();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
      {/* Accommodation Recommendations Alert */}
      {hasNoAccommodations && accommodationRecommendations.length > 0 && (
        <div className="lg:col-span-3 mb-6">
          <Alert className="border-blue-200 bg-blue-50">
            <i className="fas fa-hotel text-blue-600"></i>
            <AlertDescription>
              <div className="flex items-center justify-between">
                <span className="text-blue-800">
                  {t('step4.hotelRecommendations')}
                </span>
                <Button 
                  variant="outline" 
                  size="sm"
                  onClick={() => setShowAccommodationRecommendations(true)}
                  className="ml-4 border-blue-300 text-blue-700 hover:bg-blue-100"
                  data-testid="button-view-hotels"
                >
                  {t('step4.viewHotels')}
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        </div>
      )}

      {/* Schedule Timeline */}
      <div className="lg:col-span-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-xl">
                  {trip.status === 'optimized' ? t('step4.optimizedSchedule') : t('step4.createOptimizedSchedule')}
                </CardTitle>
                <p className="text-neutral-500 text-sm">
                  {trip.status === 'optimized' 
                    ? t('step4.aiGeneratedItinerary')
                    : t('step4.generateItinerary')
                  }
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {trip.status === 'optimized' && (
                  <>
                    <Button 
                      variant="outline"
                      onClick={() => {
                        // Set default date to first day of trip
                        const firstDay = trip?.startDate ? new Date(trip.startDate).toISOString().split('T')[0] : "";
                        setNewLocationDate(firstDay);
                        setAddingNewLocation(true);
                      }}
                      className="text-primary border-primary hover:bg-primary/10"
                      data-testid="button-add-new-location"
                    >
                      <i className="fas fa-plus mr-2"></i>
                      {t('step4.addNewLocation')}
                    </Button>
                    <Button 
                      variant="outline"
                      onClick={() => {
                        // Set default date to first day of trip
                        const firstDay = trip?.startDate ? new Date(trip.startDate).toISOString().split('T')[0] : "";
                        setAddAccommodationDate(firstDay);
                        setAddingAccommodation(true);
                      }}
                      className="text-blue-600 border-blue-600 hover:bg-blue-50"
                      data-testid="button-add-accommodation"
                    >
                      <i className="fas fa-hotel mr-2"></i>
                      {t('step2.addAccommodation')}
                    </Button>
                    <Button 
                      variant="outline"
                      onClick={() => optimizeItineraryMutation.mutate()}
                      disabled={isOptimizing}
                      className="text-accent border-accent hover:bg-accent/10"
                      data-testid="button-reoptimize"
                    >
                      {isOptimizing ? (
                        <i className="fas fa-spinner fa-spin mr-2"></i>
                      ) : (
                        <i className="fas fa-sync-alt mr-2"></i>
                      )}
                      {t('step4.reOptimize')}
                    </Button>
                  </>
                )}
                <Button className="bg-primary hover:bg-primary/90" data-testid="button-share">
                  <i className="fas fa-share mr-2"></i>
                  {t('step4.share')}
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {/* Generate Schedule Button */}
            {trip.status !== 'optimized' && itineraryItems.length === 0 && (
              <div className="text-center py-12">
                <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4">
                  <i className="fas fa-magic text-primary text-2xl"></i>
                </div>
                <h3 className="text-xl font-semibold mb-2">{t('step4.readyToOptimize')}</h3>
                <p className="text-neutral-500 mb-6">
                  {t('step4.generateItineraryDesc', { count: wishlistItems.length.toString() })}
                </p>
                <Button 
                  onClick={() => optimizeItineraryMutation.mutate()}
                  disabled={isOptimizing || wishlistItems.length === 0}
                  size="lg"
                  className="bg-primary hover:bg-primary/90"
                  data-testid="button-optimize-schedule"
                >
                  {isOptimizing ? (
                    <>
                      <i className="fas fa-spinner fa-spin mr-2"></i>
                      {t('step4.optimizingSchedule')}
                    </>
                  ) : (
                    <>
                      <i className="fas fa-magic mr-2"></i>
                      {t('step4.optimizeMySchedule')}
                    </>
                  )}
                </Button>
              </div>
            )}

            {/* Optimization Progress */}
            {isOptimizing && (
              <div className="mb-6 p-4 bg-primary/5 rounded-xl border border-primary/10">
                <div className="flex items-center space-x-3 mb-3">
                  <i className="fas fa-brain text-primary"></i>
                  <span className="font-medium">{t('step4.aiOptimizing')}</span>
                </div>
                <Progress value={75} className="mb-2" />
                <p className="text-sm text-neutral-600">
                  {t('step4.analyzingLocations', { count: wishlistItems.length.toString() })}
                </p>
              </div>
            )}

            {/* Schedule Conflicts */}
            {optimizationData?.conflicts && optimizationData.conflicts.length > 0 && (
              <div className="mb-6">
                {optimizationData.conflicts.map((conflict, index) => (
                  <Alert key={index} className="mb-3 border-red-200 bg-red-50">
                    <i className={getConflictIcon(conflict.severity)}></i>
                    <AlertDescription>
                      <div className="font-medium mb-1">{conflict.description}</div>
                      {conflict.suggestedFix && (
                        <div className="text-sm text-neutral-600">{conflict.suggestedFix}</div>
                      )}
                    </AlertDescription>
                  </Alert>
                ))}
              </div>
            )}

            {/* Daily Schedule */}
            {dayKeys.length > 0 && itineraryItems.length > 0 && (
              <div className="space-y-8">
                {dayKeys.map((dateKey, dayIndex) => {
                  const dayItems = groupedItinerary[dateKey] || [];
                  // dateKey is in YYYY-MM-DD format, parse it correctly
                  const date = new Date(dateKey + 'T00:00:00');
                  
                  return (
                    <div key={dateKey} className="mb-8">
                      <div className="flex items-center space-x-3 mb-4">
                        <div className="w-8 h-8 bg-primary rounded-full flex items-center justify-center">
                          <span className="text-white text-sm font-medium">{dayIndex + 1}</span>
                        </div>
                        <div>
                          <div className="font-semibold text-neutral-800">
                            {t('step4.day', { number: (dayIndex + 1).toString() })} - {date.toLocaleDateString(getLocaleCode(), { 
                              weekday: 'long',
                              month: 'long', 
                              day: 'numeric' 
                            })}
                          </div>
                          <div className="text-sm text-neutral-500">
                            {t('step4.dayActivities', { count: dayItems.length.toString() })}
                          </div>
                        </div>
                      </div>
                      
                      <div className="ml-11 space-y-4">
                        {/* Starting point */}
                        {(() => {
                          // Calculate departure time from starting point
                          const firstItem = dayItems.length > 0 ? dayItems[0] : null;
                          let departureFromStart = null;
                          
                          if (dayIndex === dayKeys.length - 1 && dayItems.length === 0) {
                            // Last day with no activities: calculate departure to reach final destination
                            const finalTravelTime = optimizationData?.metadata.finalDestinationTravelTime;
                            
                            if (finalTravelTime) {
                              // Find the last activity from previous days
                              const allItems = itineraryItems.filter(item => 
                                item && 
                                item.scheduledDate && 
                                item.scheduledTime &&
                                !('title' in item)
                              ).sort((a, b) => {
                                const dateA = new Date(a.scheduledDate + 'T' + a.scheduledTime);
                                const dateB = new Date(b.scheduledDate + 'T' + b.scheduledTime);
                                return dateB.getTime() - dateA.getTime();
                              });
                              
                              const lastItem = allItems[0];
                              
                              if (lastItem && lastItem.duration) {
                                // Calculate final destination arrival time
                                const lastActivityEndTime = calculateDepartureTime(lastItem.scheduledTime, lastItem.duration);
                                
                                if (lastActivityEndTime) {
                                  const arrivalAtDestination = calculateDepartureTime(lastActivityEndTime, finalTravelTime);
                                  
                                  if (arrivalAtDestination) {
                                    // Departure from last day's starting point = arrival at destination - final travel time
                                    departureFromStart = calculatePreviousDepartureTime(arrivalAtDestination, finalTravelTime);
                                  }
                                }
                              }
                            }
                          } else if (dayItems.length === 0) {
                            // No activities on this day (but not the last day)
                            // Try to find travel time to accommodation for this day from AI optimization
                            const dailyTravel = optimizationData?.metadata.dailyAccommodationTravelTimes?.find(
                              dt => dt.date === dateKey
                            );
                            
                            if (dailyTravel && dailyTravel.toAccommodation) {
                              // Assume arrival at accommodation at reasonable time (e.g., 15:00)
                              // Then calculate departure time by subtracting travel time
                              const assumedArrival = "15:00";
                              departureFromStart = calculatePreviousDepartureTime(assumedArrival, dailyTravel.toAccommodation);
                            }
                          } else if (firstItem && firstItem.travelTimeFromPrevious && firstItem.travelTimeFromPrevious > 0) {
                            // If there are activities, calculate departure to reach first activity
                            departureFromStart = calculatePreviousDepartureTime(firstItem.scheduledTime, firstItem.travelTimeFromPrevious);
                          }
                          
                          if (dayIndex === 0) {
                            // Day 1: Show trip start location
                            const firstItem = dayItems[0];
                            return (
                              <>
                                <div className="bg-gradient-to-r from-green-50/50 to-transparent border-l-4 border-green-400 rounded-r-xl p-4">
                                  <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center space-x-3">
                                      <i className="fas fa-map-marker-alt text-green-500"></i>
                                      <div>
                                        <div className="font-medium text-neutral-800">
                                          {trip.startLocation}
                                        </div>
                                        <div className="text-sm text-neutral-500">
                                          {t('step4.startingFrom')}
                                        </div>
                                        {departureFromStart && (
                                          <div className="flex items-center space-x-1 mt-1 text-sm text-neutral-600">
                                            <i className="fas fa-arrow-up text-xs"></i>
                                            <span>{t('step4.departureTime')}: {formatTime(departureFromStart)}</span>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 mt-3">
                                    <button
                                      onClick={() => {
                                        setEditStartTime(trip.startTime || "09:00");
                                        setEditingStartLocation(true);
                                      }}
                                      className="flex items-center gap-1 px-3 py-1.5 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded-md font-medium transition-colors"
                                      data-testid="button-edit-start-location"
                                      type="button"
                                    >
                                      <i className="fas fa-edit"></i>
                                      {t('step4.edit')}
                                    </button>
                                    <button
                                      onClick={() => setViewingStartLocation(true)}
                                      className="flex items-center gap-1 px-3 py-1.5 text-xs text-accent bg-accent/10 hover:bg-accent/20 rounded-md font-medium transition-colors"
                                      data-testid="button-view-start-location"
                                      type="button"
                                    >
                                      <i className="fas fa-eye"></i>
                                      {t('step4.viewDetails')}
                                    </button>
                                    <button
                                      onClick={async () => {
                                        if (!tripId) return;
                                        try {
                                          await apiRequest('PATCH', `/api/trips/${tripId}`, {
                                            startLocation: null,
                                            startLatitude: null,
                                            startLongitude: null,
                                            startTime: null,
                                          });
                                          queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}`] });
                                          toast({
                                            title: t('step3.success'),
                                            description: t('step1.startLocationCleared'),
                                          });
                                        } catch (error) {
                                          toast({
                                            title: t('step3.error'),
                                            description: t('step3.errorDescription'),
                                            variant: "destructive",
                                          });
                                        }
                                      }}
                                      className="flex items-center gap-1 px-3 py-1.5 text-xs text-red-600 bg-red-50 hover:bg-red-100 rounded-md font-medium transition-colors"
                                      data-testid="button-delete-start-location"
                                      type="button"
                                    >
                                      <i className="fas fa-trash-alt"></i>
                                      {t('step4.remove')}
                                    </button>
                                  </div>
                                </div>
                                
                                {/* Travel info and insert button after start location */}
                                {(() => {
                                  // Use the first item's travelTimeFromPrevious directly (calculated by server)
                                  const travelTimeToFirst = firstItem?.travelTimeFromPrevious || 0;
                                  
                                  return (
                                    <div className="my-2">
                                      <div className="flex items-center justify-between bg-gradient-to-r from-neutral-50/50 to-transparent border border-dashed border-neutral-300 rounded-lg p-3">
                                        <div className="flex items-center space-x-4">
                                          <button
                                            className="flex items-center space-x-2 px-4 py-2 text-sm text-primary hover:bg-primary/10 rounded-lg transition-all border border-dashed border-primary/30 hover:border-primary"
                                            onClick={() => {
                                              if (firstItem) {
                                                setInsertAtOrderIndex(firstItem.orderIndex);
                                                setNewLocationDate(firstItem.scheduledDate?.toString().substring(0, 10) || "");
                                              } else {
                                                // No items yet, insert at order index 1
                                                setInsertAtOrderIndex(1);
                                                setNewLocationDate(dateKey);
                                              }
                                              setAddingNewLocation(true);
                                            }}
                                            data-testid="button-insert-after-start-location"
                                          >
                                            <Plus className="w-4 h-4" />
                                            <span>{t('step4.addHere')}</span>
                                          </button>
                                          {travelTimeToFirst > 0 && (
                                            <div className="flex items-center space-x-3 text-sm">
                                              <div className="flex items-center space-x-1.5 text-neutral-600">
                                                <i className="fas fa-clock text-xs"></i>
                                                <span>{t('step4.travelTime')}: {travelTimeToFirst}{t('step4.minutesLabel')}</span>
                                              </div>
                                              {firstItem?.transportationMethod && (
                                                <div className="flex items-center space-x-1.5 text-neutral-600">
                                                  <i className="fas fa-car text-xs"></i>
                                                  <span>{t(`step4.${firstItem.transportationMethod.toLowerCase()}`)}</span>
                                                </div>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                        {firstItem && travelTimeToFirst > 0 && (
                                          <button
                                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded-md font-medium transition-colors"
                                            onClick={() => {
                                              setEditingGapItem(firstItem);
                                              setEditGapTravelTime(travelTimeToFirst.toString());
                                              setEditGapTransportation(firstItem.transportationMethod || "Walk");
                                            }}
                                            data-testid={`button-edit-gap-after-start-${firstItem.id}`}
                                          >
                                            <i className="fas fa-edit"></i>
                                            {t('step4.editTravelTime')}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })()}
                              </>
                            );
                          } else {
                            // Subsequent days: Show previous day's last location as starting point
                            const prevDateKey = dayKeys[dayIndex - 1];
                            
                            // First, try to find previous day's accommodation
                            const prevAccommodation = accommodations.find(acc => {
                              const accDateStr = acc.date.toString().substring(0, 10);
                              return accDateStr === prevDateKey;
                            });
                            
                            // If no accommodation, use the last activity from previous day
                            const prevDayItems = groupedItinerary[prevDateKey] || [];
                            const prevLastItem = prevDayItems[prevDayItems.length - 1];
                            const prevLastWishlist = prevLastItem?.wishlistItemId ? getWishlistItemById(prevLastItem.wishlistItemId) : null;
                            
                            // Decide which to display: accommodation or last activity
                            let startLocation = null;
                            let startName = '';
                            let startSubtext = '';
                            let startIcon = 'fas fa-map-marker-alt';
                            
                            if (prevAccommodation && prevAccommodation.name) {
                              startLocation = prevAccommodation;
                              startName = prevAccommodation.name;
                              startSubtext = prevAccommodation.location || '';
                              startIcon = 'fas fa-hotel';
                            } else if (prevLastWishlist) {
                              startLocation = prevLastWishlist;
                              startName = prevLastWishlist.name;
                              startSubtext = prevLastWishlist.location || '';
                              startIcon = getItemTypeIcon(prevLastWishlist.type || 'tourist_spot');
                            }
                            
                            if (startLocation) {
                              const firstItem = dayItems[0];
                              const isLastDay = dayIndex === dayKeys.length - 1;
                              
                              // Calculate previous day's departure time
                              let prevDepartureTime = null;
                              if (prevAccommodation) {
                                // If accommodation exists, always use its departure time (or default 10:00 checkout)
                                prevDepartureTime = prevAccommodation.departureTime || "10:00";
                              } else if (prevLastItem && prevLastItem.scheduledTime && prevLastItem.duration) {
                                // Only use activity end time if no accommodation exists
                                prevDepartureTime = calculateDepartureTime(prevLastItem.scheduledTime, prevLastItem.duration);
                              }
                              
                              return (
                                <>
                                  <div className="bg-gradient-to-r from-green-50/50 to-transparent border-l-4 border-green-400 rounded-r-xl p-4">
                                    <div className="flex items-center justify-between mb-2">
                                      <div className="flex items-center space-x-3">
                                        <i className={`${startIcon} text-green-500`}></i>
                                        <div>
                                          <div className="font-medium text-neutral-800">
                                            {startName}
                                          </div>
                                          <div className="text-sm text-neutral-500">
                                            {startSubtext}
                                          </div>
                                          {prevDepartureTime && (
                                            <div className="flex items-center space-x-1 mt-1 text-sm text-neutral-600">
                                              <i className="fas fa-arrow-up text-xs"></i>
                                              <span>{t('step4.departureTime')}: {formatTime(prevDepartureTime)}</span>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                      <div className="text-sm text-neutral-500">
                                        {t('step4.startingFrom')}
                                      </div>
                                    </div>
                                    {prevAccommodation && prevAccommodation.name && (
                                      <div className="flex items-center gap-2 mt-3">
                                        <button
                                          onClick={() => {
                                            setEditingAccommodation(prevAccommodation);
                                            setEditAccommodationLocationData(null);
                                            setEditAccommodationDate(prevAccommodation.date.toString().substring(0, 10));
                                            setEditAccommodationArrivalTime(prevAccommodation.arrivalTime || "15:00");
                                            setEditAccommodationDepartureTime(prevAccommodation.departureTime || "09:00");
                                          }}
                                          className="flex items-center gap-1 px-3 py-1.5 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded-md font-medium transition-colors"
                                          data-testid={`button-edit-accommodation-departure-${prevAccommodation.id}`}
                                          type="button"
                                        >
                                          <i className="fas fa-edit"></i>
                                          {t('step4.edit')}
                                        </button>
                                        <button
                                          onClick={() => setViewingAccommodation(prevAccommodation)}
                                          className="flex items-center gap-1 px-3 py-1.5 text-xs text-accent bg-accent/10 hover:bg-accent/20 rounded-md font-medium transition-colors"
                                          data-testid={`button-view-accommodation-departure-${prevAccommodation.id}`}
                                          type="button"
                                        >
                                          <i className="fas fa-eye"></i>
                                          {t('step4.viewDetails')}
                                        </button>
                                        <button
                                          onClick={async () => {
                                            if (window.confirm(t('step4.confirmDelete'))) {
                                              try {
                                                await apiRequest('DELETE', `/api/trips/${tripId}/accommodations/${prevAccommodation.id}`);
                                                queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/accommodations`] });
                                                toast({
                                                  title: t('msg.success'),
                                                  description: t('step2.accommodationDeleted'),
                                                });
                                              } catch (error) {
                                                toast({
                                                  title: t('msg.error'),
                                                  description: t('step3.errorDescription'),
                                                  variant: "destructive",
                                                });
                                              }
                                            }
                                          }}
                                          className="flex items-center gap-1 px-3 py-1.5 text-xs text-red-600 bg-red-50 hover:bg-red-100 rounded-md font-medium transition-colors"
                                          data-testid={`button-delete-accommodation-departure-${prevAccommodation.id}`}
                                          type="button"
                                        >
                                          <i className="fas fa-trash-alt"></i>
                                          {t('step4.remove')}
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                  
                                  {/* Travel info and insert button after previous day's last location (not on last day without activities) */}
                                  {(() => {
                                    if (isLastDay) return null;
                                    
                                    // Use the first item's travelTimeFromPrevious directly (calculated by server)
                                    const travelTimeFromPrevDay = firstItem?.travelTimeFromPrevious || 0;
                                    
                                    return (
                                      <div className="my-2">
                                        <div className="flex items-center justify-between bg-gradient-to-r from-neutral-50/50 to-transparent border border-dashed border-neutral-300 rounded-lg p-3">
                                          <div className="flex items-center space-x-4">
                                            <button
                                              className="flex items-center space-x-2 px-4 py-2 text-sm text-primary hover:bg-primary/10 rounded-lg transition-all border border-dashed border-primary/30 hover:border-primary"
                                              onClick={() => {
                                                if (firstItem) {
                                                  setInsertAtOrderIndex(firstItem.orderIndex);
                                                  setNewLocationDate(firstItem.scheduledDate?.toString().substring(0, 10) || "");
                                                } else {
                                                  const beforeDayItems = itineraryItems.filter(item => {
                                                    const itemDate = item.scheduledDate?.toString().substring(0, 10);
                                                    return itemDate && itemDate < dateKey;
                                                  });
                                                  if (beforeDayItems.length > 0) {
                                                    setInsertAtOrderIndex(Math.max(...beforeDayItems.map(item => item.orderIndex)) + 1);
                                                  } else {
                                                    setInsertAtOrderIndex(1);
                                                  }
                                                  setNewLocationDate(dateKey);
                                                }
                                                setAddingNewLocation(true);
                                              }}
                                              data-testid={`button-insert-after-previous-location-day-${dayIndex}`}
                                            >
                                              <Plus className="w-4 h-4" />
                                              <span>{t('step4.addHere')}</span>
                                            </button>
                                            {travelTimeFromPrevDay > 0 && (
                                              <div className="flex items-center space-x-3 text-sm">
                                                <div className="flex items-center space-x-1.5 text-neutral-600">
                                                  <i className="fas fa-clock text-xs"></i>
                                                  <span>{t('step4.travelTime')}: {travelTimeFromPrevDay}{t('step4.minutesLabel')}</span>
                                                </div>
                                                {firstItem && firstItem.transportationMethod && (
                                                  <div className="flex items-center space-x-1.5 text-neutral-600">
                                                    <i className="fas fa-car text-xs"></i>
                                                    <span>{t(`step4.${firstItem.transportationMethod.toLowerCase()}`)}</span>
                                                  </div>
                                                )}
                                              </div>
                                            )}
                                          </div>
                                          {travelTimeFromPrevDay > 0 && firstItem && (
                                            <button
                                              className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded-md font-medium transition-colors"
                                              onClick={() => {
                                                setEditingGapItem(firstItem);
                                                setEditGapTravelTime(travelTimeFromPrevDay.toString());
                                                setEditGapTransportation(firstItem.transportationMethod || "Walk");
                                              }}
                                              data-testid={`button-edit-gap-after-previous-${firstItem.id}`}
                                            >
                                              <i className="fas fa-edit"></i>
                                              {t('step4.editTravelTime')}
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                </>
                              );
                            }
                            return null;
                          }
                        })()}
                        
                        {/* Add button for empty days (no activities) - but not on the last day since it already has a button before final destination */}
                        {dayItems.length === 0 && dayIndex !== dayKeys.length - 1 && (
                          <div className="my-2">
                            <div className="flex items-center justify-between bg-gradient-to-r from-neutral-50/50 to-transparent border border-dashed border-neutral-300 rounded-lg p-3">
                              <div className="flex items-center space-x-4">
                                <button
                                  className="flex items-center space-x-2 px-4 py-2 text-sm text-primary hover:bg-primary/10 rounded-lg transition-all border border-dashed border-primary/30 hover:border-primary"
                                  onClick={() => {
                                    // For empty days, find what orderIndex to use
                                    // Check if there are items on this day at all
                                    const currentDayHasItems = itineraryItems.some(item => 
                                      item.scheduledDate?.toString().substring(0, 10) === dateKey
                                    );
                                    
                                    if (currentDayHasItems) {
                                      // Use minimum orderIndex of current day items
                                      const currentDayItems = itineraryItems.filter(item => 
                                        item.scheduledDate?.toString().substring(0, 10) === dateKey
                                      );
                                      const minOrderIndex = Math.min(...currentDayItems.map(item => item.orderIndex));
                                      setInsertAtOrderIndex(minOrderIndex);
                                    } else {
                                      // No items on this day, calculate a reasonable orderIndex
                                      // Find items before this day
                                      const beforeDayItems = itineraryItems.filter(item => {
                                        const itemDate = item.scheduledDate?.toString().substring(0, 10);
                                        return itemDate && itemDate < dateKey;
                                      });
                                      
                                      if (beforeDayItems.length > 0) {
                                        const maxBeforeIndex = Math.max(...beforeDayItems.map(item => item.orderIndex));
                                        setInsertAtOrderIndex(maxBeforeIndex + 1);
                                      } else {
                                        setInsertAtOrderIndex(1);
                                      }
                                    }
                                    
                                    // Set date to this day
                                    setNewLocationDate(dateKey);
                                    setAddingNewLocation(true);
                                  }}
                                  data-testid={`button-insert-empty-day-${dateKey}`}
                                >
                                  <Plus className="w-4 h-4" />
                                  <span>{t('step4.addHere')}</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                        
                        {dayItems.map((item, itemIndex) => {
                          const wishlistItem = item.wishlistItemId ? getWishlistItemById(item.wishlistItemId) : null;
                          const isFirst = itemIndex === 0;
                          const isLast = itemIndex === dayItems.length - 1;
                          const isSingleItem = dayItems.length === 1;
                          
                          // Display logic for all activity locations:
                          // - All locations show arrival time (if they have travel time from previous location)
                          // - All locations show departure time (if they have duration)
                          // This means:
                          //   First location: arrival + departure
                          //   Middle locations: arrival + departure
                          //   Last location: arrival + departure
                          const showArrival = item.travelTimeFromPrevious && item.travelTimeFromPrevious > 0;
                          const showDeparture = item.duration;
                          
                          // Right side time display: always show arrival time
                          const mainTimeDisplay = item.scheduledTime;
                          
                          return (
                            <div key={`item-${item.id}`}>
                              {/* Insert button before first item is now handled after the start location for all days, so this section is removed */}
                              
                              <div 
                                className={`bg-gradient-to-r ${getItemTypeColor(wishlistItem?.type || 'tourist_spot')} border-l-4 rounded-r-xl p-4 cursor-pointer hover:shadow-md transition-all`}
                              >
                                <div className="flex items-center justify-between mb-2">
                                  <div className="flex items-center space-x-3">
                                    <i className={`${getItemTypeIcon(wishlistItem?.type || 'tourist_spot')} text-primary`}></i>
                                    <div>
                                      <div className="font-medium text-neutral-800">
                                        {wishlistItem?.name || t('step4.unknownLocation')}
                                      </div>
                                      <div className="flex flex-wrap gap-3 mt-1 text-sm text-neutral-500">
                                        {showArrival && (
                                          <div className="flex items-center space-x-1">
                                            <i className="fas fa-arrow-down text-xs"></i>
                                            <span>{t('step4.arrivalTime')}: {formatTime(item.scheduledTime)}</span>
                                          </div>
                                        )}
                                        {showDeparture && item.duration && calculateDepartureTime(item.scheduledTime, item.duration) && (
                                          <div className="flex items-center space-x-1">
                                            <i className="fas fa-arrow-up text-xs"></i>
                                            <span>{t('step4.departureTime')}: {formatTime(calculateDepartureTime(item.scheduledTime, item.duration)!)}</span>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="text-right">
                                    {mainTimeDisplay && (
                                      <div className="text-sm font-medium text-neutral-800">
                                        {formatTime(mainTimeDisplay)}
                                      </div>
                                    )}
                                    {item.duration && (
                                      <div className="text-xs text-neutral-500">
                                        {t('step4.minutes', { count: item.duration.toString() })}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 mt-3">
                                  <button 
                                    className="flex items-center gap-1 px-3 py-1.5 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded-md font-medium transition-colors" 
                                    data-testid="button-edit-item"
                                    onClick={() => {
                                      setEditingItem(item);
                                      setEditTime(item.scheduledTime);
                                      setEditDate(item.scheduledDate.toString().substring(0, 10));
                                      setEditDuration(item.duration?.toString() || "");
                                      setEditTravelTime(item.travelTimeFromPrevious?.toString() || "");
                                      setEditTransportation(item.transportationMethod || "Walk");
                                    }}
                                  >
                                    <i className="fas fa-edit"></i>
                                    {t('step4.edit')}
                                  </button>
                                  <button 
                                    className="flex items-center gap-1 px-3 py-1.5 text-xs text-accent bg-accent/10 hover:bg-accent/20 rounded-md font-medium transition-colors" 
                                    data-testid="button-view-details"
                                    onClick={() => setViewingItem({ itinerary: item, wishlist: wishlistItem || null })}
                                  >
                                    <i className="fas fa-eye"></i>
                                    {t('step4.viewDetails')}
                                  </button>
                                  <button 
                                    className="flex items-center gap-1 px-3 py-1.5 text-xs text-red-600 bg-red-50 hover:bg-red-100 rounded-md font-medium transition-colors" 
                                    data-testid="button-remove"
                                    onClick={() => {
                                      if (confirm(t('step4.confirmRemove'))) {
                                        deleteItemMutation.mutate(item.id);
                                      }
                                    }}
                                  >
                                    <i className="fas fa-trash-alt"></i>
                                    {t('step4.remove')}
                                  </button>
                                </div>
                              </div>
                              
                              {/* Insert button after each item (only if there's a next item) */}
                              {(() => {
                                const nextItem = dayItems[itemIndex + 1];
                                // Only show this button if there's a next item in the same day
                                if (!nextItem) return null;
                                
                                // Use the next item's travelTimeFromPrevious directly (calculated by server)
                                const actualTravelTime = nextItem.travelTimeFromPrevious || 0;
                                
                                return (
                                  <div className="my-2">
                                    <div className="flex items-center justify-between bg-gradient-to-r from-neutral-50/50 to-transparent border border-dashed border-neutral-300 rounded-lg p-3">
                                      <div className="flex items-center space-x-4">
                                        <button
                                          className="flex items-center space-x-2 px-4 py-2 text-sm text-primary hover:bg-primary/10 rounded-lg transition-all border border-dashed border-primary/30 hover:border-primary"
                                          onClick={() => {
                                            setInsertAtOrderIndex(item.orderIndex + 1);
                                            setNewLocationDate(item.scheduledDate?.toString().substring(0, 10) || "");
                                            setAddingNewLocation(true);
                                          }}
                                          data-testid={`button-insert-after-${item.id}`}
                                        >
                                          <Plus className="w-4 h-4" />
                                          <span>{t('step4.addHere')}</span>
                                        </button>
                                        {actualTravelTime > 0 && (
                                          <div className="flex items-center space-x-3 text-sm">
                                            <div className="flex items-center space-x-1.5 text-neutral-600">
                                              <i className="fas fa-clock text-xs"></i>
                                              <span>{t('step4.travelTime')}: {actualTravelTime}{t('step4.minutesLabel')}</span>
                                            </div>
                                            {nextItem.transportationMethod && (
                                              <div className="flex items-center space-x-1.5 text-neutral-600">
                                                <i className="fas fa-car text-xs"></i>
                                                <span>{t(`step4.${nextItem.transportationMethod.toLowerCase()}`)}</span>
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                      {actualTravelTime > 0 && (
                                        <button
                                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded-md font-medium transition-colors"
                                          onClick={() => {
                                            setEditingGapItem(nextItem);
                                            setEditGapTravelTime(actualTravelTime.toString());
                                            setEditGapTransportation(nextItem.transportationMethod || "Walk");
                                          }}
                                          data-testid={`button-edit-gap-${nextItem.id}`}
                                        >
                                          <i className="fas fa-edit"></i>
                                          {t('step4.editTravelTime')}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })()}
                            </div>
                          );
                        })}
                        
                        {/* Accommodation for this day */}
                        {(() => {
                          // dateKey is already in YYYY-MM-DD format
                          const accommodation = accommodations.find(acc => {
                            // Extract date part from acc.date
                            const accDateStr = acc.date.toString().substring(0, 10);
                            return accDateStr === dateKey;
                          });
                          
                          // Get travel time to accommodation from server-calculated metadata
                          const lastItem = dayItems[dayItems.length - 1];
                          let travelTimeToAccommodation: number | null = null;
                          let arrivalAtAccommodation = null;
                          
                          if (accommodation) {
                            // Use accommodation's arrivalTime, or default to 15:00 if not set
                            arrivalAtAccommodation = accommodation.arrivalTime || "15:00";
                            
                            // Get pre-calculated travel time from optimization metadata
                            const dailyTravel = optimizationData?.metadata?.dailyAccommodationTravelTimes?.find(
                              dt => dt.date === dateKey
                            );
                            if (dailyTravel) {
                              travelTimeToAccommodation = dailyTravel.toAccommodation;
                            }
                          }
                          
                          if (accommodation && accommodation.name) {
                            return (
                              <>
                                {/* Travel info to accommodation with insert button */}
                                {lastItem && (
                                  <div className="my-2">
                                    <div className="flex items-center justify-between bg-gradient-to-r from-neutral-50/50 to-transparent border border-dashed border-neutral-300 rounded-lg p-3">
                                      <div className="flex items-center space-x-4">
                                        <button
                                          className="flex items-center space-x-2 px-4 py-2 text-sm text-primary hover:bg-primary/10 rounded-lg transition-all border border-dashed border-primary/30 hover:border-primary"
                                          onClick={() => {
                                            // Insert after the last item of the day (before accommodation)
                                            setInsertAtOrderIndex(lastItem.orderIndex + 1);
                                            setNewLocationDate(lastItem.scheduledDate?.toString().substring(0, 10) || "");
                                            setAddingNewLocation(true);
                                          }}
                                          data-testid={`button-insert-before-accommodation-${accommodation.id}`}
                                        >
                                          <Plus className="w-4 h-4" />
                                          <span>{t('step4.addHere')}</span>
                                        </button>
                                        {travelTimeToAccommodation && travelTimeToAccommodation > 0 && (
                                          <div className="flex items-center space-x-3 text-sm">
                                            <div className="flex items-center space-x-1.5 text-neutral-600">
                                              <i className="fas fa-clock text-xs"></i>
                                              <span>{t('step4.travelTime')}: {travelTimeToAccommodation}{t('step4.minutesLabel')}</span>
                                            </div>
                                            {accommodation.transportationMethodToAccommodation && (
                                              <div className="flex items-center space-x-1.5 text-neutral-600">
                                                <i className="fas fa-car text-xs"></i>
                                                <span>{t(`step4.${accommodation.transportationMethodToAccommodation.toLowerCase()}`)}</span>
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                      {travelTimeToAccommodation && travelTimeToAccommodation > 0 && (
                                        <button
                                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded-md font-medium transition-colors"
                                          onClick={() => {
                                            setEditingAccommodationGap(accommodation);
                                            setEditAccomGapTravelTime(travelTimeToAccommodation.toString());
                                            setEditAccomGapTransportation(accommodation.transportationMethodToAccommodation || "Walk");
                                          }}
                                          data-testid={`button-edit-accommodation-gap-${accommodation.id}`}
                                        >
                                          <i className="fas fa-edit"></i>
                                          {t('step4.editTravelTime')}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )}
                                
                                {/* Accommodation card */}
                                <div className="bg-gradient-to-r from-blue-50/50 to-transparent border-l-4 border-blue-400 rounded-r-xl p-4">
                                  <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center space-x-3">
                                      <i className="fas fa-hotel text-blue-500"></i>
                                      <div>
                                        <div className="font-medium text-neutral-800">
                                          {accommodation.name}
                                        </div>
                                        <div className="text-sm text-neutral-500">
                                          {accommodation.location}
                                        </div>
                                        {arrivalAtAccommodation && (
                                          <div className="flex items-center space-x-1 mt-1 text-sm text-neutral-600">
                                            <i className="fas fa-arrow-down text-xs"></i>
                                            <span>{t('step4.arrivalTime')}: {formatTime(arrivalAtAccommodation)}</span>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                    <div className="text-sm text-neutral-500">
                                      {t('step4.accommodation')}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 mt-3">
                                    <button
                                      onClick={() => {
                                        setEditingAccommodation(accommodation);
                                        setEditAccommodationLocationData(null);
                                        setEditAccommodationDate(accommodation.date.toString().substring(0, 10));
                                        setEditAccommodationArrivalTime(accommodation.arrivalTime || "15:00");
                                        setEditAccommodationDepartureTime(accommodation.departureTime || "09:00");
                                      }}
                                      className="flex items-center gap-1 px-3 py-1.5 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded-md font-medium transition-colors"
                                      data-testid={`button-edit-accommodation-${accommodation.id}`}
                                      type="button"
                                    >
                                      <i className="fas fa-edit"></i>
                                      {t('step4.edit')}
                                    </button>
                                    <button
                                      onClick={() => setViewingAccommodation(accommodation)}
                                      className="flex items-center gap-1 px-3 py-1.5 text-xs text-accent bg-accent/10 hover:bg-accent/20 rounded-md font-medium transition-colors"
                                      data-testid={`button-view-accommodation-${accommodation.id}`}
                                      type="button"
                                    >
                                      <i className="fas fa-eye"></i>
                                      {t('step4.viewDetails')}
                                    </button>
                                    <button
                                      onClick={async () => {
                                        if (!tripId) return;
                                        try {
                                          await apiRequest('DELETE', `/api/trips/${tripId}/accommodations/${accommodation.id}`);
                                          queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/accommodations`] });
                                          toast({
                                            title: t('step3.success'),
                                            description: t('step2.accommodationDeleted'),
                                          });
                                        } catch (error) {
                                          toast({
                                            title: t('step3.error'),
                                            description: t('step3.errorDescription'),
                                            variant: "destructive",
                                          });
                                        }
                                      }}
                                      className="flex items-center gap-1 px-3 py-1.5 text-xs text-red-600 bg-red-50 hover:bg-red-100 rounded-md font-medium transition-colors"
                                      data-testid={`button-delete-accommodation-${accommodation.id}`}
                                      type="button"
                                    >
                                      <i className="fas fa-trash-alt"></i>
                                      {t('step4.remove')}
                                    </button>
                                  </div>
                                </div>
                                
                                {/* Add button after accommodation if not the last day */}
                                {/* Note: Do not show travel time here because the next day starts from this accommodation, 
                                    so travel time from accommodation to next day's first activity is shown after the departure point */}
                                {dayIndex < dayKeys.length - 1 && (
                                  <div className="my-2">
                                    <div className="flex items-center justify-between bg-gradient-to-r from-neutral-50/50 to-transparent border border-dashed border-neutral-300 rounded-lg p-3">
                                      <div className="flex items-center space-x-4">
                                        <button
                                          className="flex items-center space-x-2 px-4 py-2 text-sm text-primary hover:bg-primary/10 rounded-lg transition-all border border-dashed border-primary/30 hover:border-primary"
                                          onClick={() => {
                                            const nextDayKey = dayKeys[dayIndex + 1];
                                            const nextDayItems = itineraryItems.filter(item => {
                                              return item.scheduledDate?.toString().substring(0, 10) === nextDayKey;
                                            });
                                            const nextOrderIndex = nextDayItems.length > 0 
                                              ? Math.min(...nextDayItems.map(item => item.orderIndex))
                                              : itineraryItems.reduce((max, item) => Math.max(max, item.orderIndex), 0) + 1;
                                            
                                            setInsertAtOrderIndex(nextOrderIndex);
                                            setNewLocationDate(nextDayKey || "");
                                            setAddingNewLocation(true);
                                          }}
                                          data-testid={`button-insert-after-accommodation-${dateKey}`}
                                        >
                                          <Plus className="w-4 h-4" />
                                          <span>{t('step4.addHere')}</span>
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </>
                            );
                          } else if (dayIndex < dayKeys.length - 1) {
                            // Show "Add accommodation" button if no accommodation for this day (but not on the last day)
                            return (
                              <div className="bg-gradient-to-r from-blue-50/30 to-transparent border-l-4 border-dashed border-blue-300 rounded-r-xl p-4 my-2">
                                <div className="flex items-center justify-center">
                                  <button
                                    className="flex items-center gap-1 px-3 py-1.5 text-xs text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-md font-medium transition-colors"
                                    onClick={() => {
                                      setAddAccommodationDate(dateKey);
                                      setAddingAccommodation(true);
                                    }}
                                    data-testid={`button-add-accommodation-day-${dateKey}`}
                                  >
                                    <i className="fas fa-hotel"></i>
                                    <span>{t('step4.addAccommodation')}</span>
                                  </button>
                                </div>
                              </div>
                            );
                          }
                          return null;
                        })()}
                        
                        {/* End destination on the last day */}
                        {dayIndex === dayKeys.length - 1 && (() => {
                          // Calculate travel time based on time difference
                          let travelTime = null;
                          let arrivalAtDestination = null;
                          let departureTime = null;
                          
                          // Find the last accommodation for the last day
                          const lastDayAccommodation = accommodations.find(acc => 
                            acc.date.toString().substring(0, 10) === dateKey
                          );
                          
                          // Find the last activity (all items, not just last day)
                          const allItems = itineraryItems.filter(item => 
                            item && 
                            item.scheduledDate && 
                            item.scheduledTime &&
                            !('title' in item)
                          ).sort((a, b) => {
                            const dateA = new Date(a.scheduledDate + 'T' + a.scheduledTime);
                            const dateB = new Date(b.scheduledDate + 'T' + b.scheduledTime);
                            return dateB.getTime() - dateA.getTime();
                          });
                          
                          const lastItem = allItems[0];
                          
                          // Get departure time (last activity end time or last accommodation departure)
                          if (lastItem && lastItem.duration && lastItem.scheduledTime) {
                            // If there's a last activity, use its end time
                            departureTime = calculateDepartureTime(lastItem.scheduledTime, lastItem.duration);
                          } else if (lastDayAccommodation && lastDayAccommodation.departureTime) {
                            // If there's an accommodation on the last day, use its departure time
                            departureTime = lastDayAccommodation.departureTime;
                          } else {
                            // If no accommodation on last day, find the previous day's accommodation
                            const prevDayKey = dayIndex > 0 ? dayKeys[dayIndex - 1] : null;
                            if (prevDayKey) {
                              const prevDayAccommodation = accommodations.find(acc => 
                                acc.date.toString().substring(0, 10) === prevDayKey
                              );
                              if (prevDayAccommodation && prevDayAccommodation.departureTime) {
                                departureTime = prevDayAccommodation.departureTime;
                              }
                            }
                          }
                          
                          // Get arrival time at final destination
                          if (trip.endTime) {
                            arrivalAtDestination = trip.endTime;
                            
                            // Calculate travel time using cross-day helper with actual dates
                            if (departureTime) {
                              // Determine departure date
                              let departureDate = null;
                              if (lastItem && lastItem.scheduledDate) {
                                departureDate = lastItem.scheduledDate.toString().substring(0, 10);
                              } else if (lastDayAccommodation) {
                                departureDate = lastDayAccommodation.date.toString().substring(0, 10);
                              } else {
                                // Use previous day's date
                                const prevDayKey = dayIndex > 0 ? dayKeys[dayIndex - 1] : null;
                                if (prevDayKey) {
                                  departureDate = prevDayKey;
                                }
                              }
                              
                              // Calculate gap using cross-day helper
                              const arrivalDate = trip.endDate ? new Date(trip.endDate).toISOString().substring(0, 10) : dateKey;
                              travelTime = calculateCrossDayGap(
                                departureDate,
                                departureTime,
                                arrivalDate,
                                arrivalAtDestination
                              );
                            }
                          }
                          
                          return (
                            <>
                              {/* Add button and travel info to final destination */}
                              <div className="my-2">
                                <div className="flex items-center justify-between bg-gradient-to-r from-neutral-50/50 to-transparent border border-dashed border-neutral-300 rounded-lg p-3">
                                  <div className="flex items-center space-x-4">
                                    <button
                                      className="flex items-center space-x-2 px-4 py-2 text-sm text-primary hover:bg-primary/10 rounded-lg transition-all border border-dashed border-primary/30 hover:border-primary"
                                      onClick={() => {
                                        // Insert at the end of all items (before final destination)
                                        const maxOrderIndex = itineraryItems.reduce((max, item) => Math.max(max, item.orderIndex), 0);
                                        setInsertAtOrderIndex(maxOrderIndex + 1);
                                        // Set date to last day of trip
                                        const lastDay = trip?.endDate ? new Date(trip.endDate).toISOString().split('T')[0] : "";
                                        setNewLocationDate(lastDay);
                                        setAddingNewLocation(true);
                                      }}
                                      data-testid="button-insert-before-final-destination"
                                    >
                                      <Plus className="w-4 h-4" />
                                      <span>{t('step4.addHere')}</span>
                                    </button>
                                    {travelTime && travelTime > 0 && (
                                      <div className="flex items-center space-x-3 text-sm">
                                        <div className="flex items-center space-x-1.5 text-neutral-600">
                                          <i className="fas fa-clock text-xs"></i>
                                          <span>{t('step4.travelTime')}: {travelTime}{t('step4.minutesLabel')}</span>
                                        </div>
                                        {(optimizationData?.metadata?.finalDestinationTransportationMethod || "Walk") && (
                                          <div className="flex items-center space-x-1.5 text-neutral-600">
                                            <i className="fas fa-car text-xs"></i>
                                            <span>{t(`step4.${(optimizationData?.metadata?.finalDestinationTransportationMethod || "Walk").toLowerCase()}`)}</span>
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                  {travelTime && travelTime > 0 && (
                                    <button
                                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded-md font-medium transition-colors"
                                      onClick={() => {
                                        setEditingFinalDestinationGap(true);
                                        setEditFinalDestTravelTime(travelTime.toString());
                                        setEditFinalDestTransportation(optimizationData?.metadata?.finalDestinationTransportationMethod || "Walk");
                                      }}
                                      data-testid="button-edit-final-destination-gap"
                                    >
                                      <i className="fas fa-edit"></i>
                                      {t('step4.editTravelTime')}
                                    </button>
                                  )}
                                </div>
                              </div>
                              
                              <div className="bg-gradient-to-r from-purple-50/50 to-transparent border-l-4 border-purple-400 rounded-r-xl p-4">
                                <div className="flex items-center justify-between mb-2">
                                  <div className="flex items-center space-x-3">
                                    <i className="fas fa-flag-checkered text-purple-500"></i>
                                    <div>
                                      <div className="font-medium text-neutral-800">
                                        {trip.endLocation}
                                      </div>
                                      <div className="text-sm text-neutral-500">
                                        {t('step4.endDestination')}
                                      </div>
                                      {arrivalAtDestination && (
                                        <div className="flex items-center space-x-1 mt-1 text-sm text-neutral-600">
                                          <i className="fas fa-arrow-down text-xs"></i>
                                          <span>{t('step4.arrivalTime')}: {formatTime(arrivalAtDestination)}</span>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 mt-3">
                                  <button
                                    onClick={() => {
                                      setEditEndTime(trip.endTime || "17:00");
                                      setEditingEndLocation(true);
                                    }}
                                    className="flex items-center gap-1 px-3 py-1.5 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded-md font-medium transition-colors"
                                    data-testid="button-edit-end-location"
                                    type="button"
                                  >
                                    <i className="fas fa-edit"></i>
                                    {t('step4.edit')}
                                  </button>
                                  <button
                                    onClick={() => setViewingEndLocation(true)}
                                    className="flex items-center gap-1 px-3 py-1.5 text-xs text-accent bg-accent/10 hover:bg-accent/20 rounded-md font-medium transition-colors"
                                    data-testid="button-view-end-location"
                                    type="button"
                                  >
                                    <i className="fas fa-eye"></i>
                                    {t('step4.viewDetails')}
                                  </button>
                                  <button
                                    onClick={async () => {
                                      if (!tripId) return;
                                      try {
                                        await apiRequest('PATCH', `/api/trips/${tripId}`, {
                                          endLocation: null,
                                          endLatitude: null,
                                          endLongitude: null,
                                          endTime: null,
                                        });
                                        queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}`] });
                                        toast({
                                          title: t('step3.success'),
                                          description: t('step1.endLocationCleared'),
                                        });
                                      } catch (error) {
                                        toast({
                                          title: t('step3.error'),
                                          description: t('step3.errorDescription'),
                                          variant: "destructive",
                                        });
                                      }
                                    }}
                                    className="flex items-center gap-1 px-3 py-1.5 text-xs text-red-600 bg-red-50 hover:bg-red-100 rounded-md font-medium transition-colors"
                                    data-testid="button-delete-end-location"
                                    type="button"
                                  >
                                    <i className="fas fa-trash-alt"></i>
                                    {t('step4.remove')}
                                  </button>
                                </div>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Navigation Buttons */}
            <div className="flex space-x-4 mt-8">
              <Button 
                variant="outline"
                onClick={() => onStepBack(4)}
                className="flex-1"
                data-testid="button-back"
              >
                <i className="fas fa-arrow-left mr-2"></i>
                {t('step4.backToWishlist')}
              </Button>
              {trip.status === 'optimized' && (
                <Button 
                  onClick={() => onStepComplete(4)}
                  className="flex-1 bg-primary hover:bg-primary/90"
                  data-testid="button-save"
                >
                  <i className="fas fa-save mr-2"></i>
                  {t('step4.saveItinerary')}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Schedule Overview Sidebar */}
      <div className="space-y-6">
        {/* Trip Stats */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t('step4.tripOverview')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-neutral-600">{t('step4.duration')}</span>
                <span className="font-medium">
                  {trip && trip.startDate && trip.endDate ? (() => {
                    const start = new Date(trip.startDate);
                    const end = new Date(trip.endDate);
                    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
                      return t('step4.invalidDates');
                    }
                    const diffTime = Math.abs(end.getTime() - start.getTime());
                    const days = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                    const nights = Math.max(0, days - 1);
                    return `${t('step4.days', { number: days.toString() })}, ${t('step4.nights', { number: nights.toString() })}`;
                  })() : t('step4.noDatesSet')}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-600">{t('step4.totalLocations')}</span>
                <span className="font-medium">{t('step4.locations', { count: wishlistItems.length.toString() })}</span>
              </div>
              {optimizationData?.metadata && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-neutral-600">{t('step4.travelTime')}</span>
                    <span className="font-medium">
                      ~{Math.round(optimizationData.metadata.totalTravelTime / 60)} {t('step4.hours')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-neutral-600">{t('step4.efficiencyScore')}</span>
                    <span className="font-medium text-accent">
                      {optimizationData.metadata.efficiencyScore}%
                    </span>
                  </div>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Map Preview */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t('step4.optimizedRoute')}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="h-48 relative rounded-b-xl overflow-hidden">
              <div className="w-full h-full bg-gradient-to-br from-primary/10 to-accent/10 flex items-center justify-center">
                <div className="text-center">
                  <i className="fas fa-route text-2xl text-primary/50 mb-2"></i>
                  <p className="text-sm text-neutral-500">{t('step4.routeVisualization')}</p>
                  <p className="text-xs text-neutral-400">{t('step4.mapIntegrationComingSoon')}</p>
                </div>
              </div>
              {optimizationData?.metadata && (
                <div className="absolute bottom-3 left-3 text-white text-sm font-medium bg-black/50 px-2 py-1 rounded">
                  {t('step4.optimizedForEfficiency')}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Share Options */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t('step4.shareYourTrip')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <Button 
                variant="outline" 
                className="w-full bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
                data-testid="button-share-facebook"
              >
                <i className="fab fa-facebook mr-2"></i>
                {t('step4.shareOnFacebook')}
              </Button>
              <Button 
                variant="outline" 
                className="w-full bg-green-50 text-green-700 border-green-200 hover:bg-green-100"
                data-testid="button-copy-link"
              >
                <i className="fas fa-link mr-2"></i>
                {t('step4.copyLink')}
              </Button>
              <Button 
                variant="outline" 
                className="w-full bg-gray-50 text-neutral-700 border-gray-200 hover:bg-gray-100"
                data-testid="button-email-invitation"
              >
                <i className="fas fa-envelope mr-2"></i>
                {t('step4.emailInvitation')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Accommodation Recommendations Dialog */}
      <Dialog open={showAccommodationRecommendations} onOpenChange={setShowAccommodationRecommendations}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>{t('step4.accommodationRecommendations')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 max-h-96 overflow-y-auto">
            {accommodationRecommendations.map((rec) => (
              <div 
                key={rec.id}
                className="border border-gray-200 rounded-xl p-4 hover:border-primary/30 transition-colors"
              >
                <div className="flex items-start space-x-4">
                  <div className="w-16 h-16 bg-primary/10 rounded-lg flex items-center justify-center">
                    <i className="fas fa-hotel text-primary text-xl"></i>
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-2">
                      <div className="font-medium text-neutral-800">{rec.name}</div>
                      <div className="flex items-center space-x-1">
                        <i className="fas fa-star text-yellow-400 text-xs"></i>
                        <span className="text-sm font-medium">{rec.rating}</span>
                      </div>
                    </div>
                    <div className="text-sm text-neutral-600 mb-2">{rec.area}</div>
                    <div className="text-sm text-neutral-500 mb-3">{rec.description}</div>
                    
                    {/* Nearby Spots */}
                    {rec.nearbySpots.length > 0 && (
                      <div className="mb-3">
                        <div className="text-xs text-neutral-500 mb-1">{t('step4.nearbySpots')}:</div>
                        <div className="flex flex-wrap gap-1">
                          {rec.nearbySpots.map((spot, idx) => (
                            <span key={idx} className="text-xs bg-blue-100 text-blue-800 px-2 py-1 rounded">
                              {spot.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    
                    <div className="flex items-center justify-between">
                      <div className="text-sm font-medium text-primary">{rec.priceRange}{t('step4.perNight')}</div>
                      <div className="flex flex-wrap gap-1">
                        {rec.benefits.slice(0, 2).map((benefit, idx) => (
                          <span key={idx} className="text-xs bg-gray-100 px-2 py-1 rounded">
                            {benefit}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 p-4 bg-blue-50 rounded-lg">
            <p className="text-sm text-blue-800">
              <i className="fas fa-info-circle mr-2"></i>
              {t('step4.basedOnSelectedSpots')}
            </p>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Item Dialog */}
      <Dialog open={!!editingItem} onOpenChange={(open) => !open && setEditingItem(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('step4.editItem')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {/* Date */}
            <div>
              <label className="text-sm font-medium block mb-1">
                <i className="fas fa-calendar mr-2 text-primary"></i>
                {t('step4.date')}
              </label>
              <Input
                type="date"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
              />
            </div>
            
            {/* Time */}
            <div>
              <label className="text-sm font-medium block mb-1">
                <i className="fas fa-clock mr-2 text-primary"></i>
                {t('step4.scheduledTime')}
              </label>
              <Input
                type="time"
                value={editTime}
                onChange={(e) => setEditTime(e.target.value)}
              />
            </div>
            
            {/* Duration */}
            <div>
              <label className="text-sm font-medium block mb-1">
                <i className="fas fa-hourglass-half mr-2 text-primary"></i>
                {t('step4.duration')} ({t('step4.minutesLabel')})
              </label>
              <Input
                type="number"
                min="0"
                value={editDuration}
                onChange={(e) => setEditDuration(e.target.value)}
                placeholder="60"
              />
            </div>
            
            {/* Travel Time */}
            <div>
              <label className="text-sm font-medium block mb-1">
                <i className="fas fa-route mr-2 text-primary"></i>
                {t('step4.travelTime')} ({t('step4.minutesLabel')})
              </label>
              <Input
                type="number"
                min="0"
                value={editTravelTime}
                onChange={(e) => setEditTravelTime(e.target.value)}
                placeholder="30"
              />
              <p className="text-xs text-neutral-500 mt-1">
                {t('step4.travelTimeHelp')}
              </p>
            </div>
            
            {/* Transportation Method */}
            <div>
              <label className="text-sm font-medium block mb-1">
                <i className="fas fa-car mr-2 text-primary"></i>
                {t('step4.transportation')}
              </label>
              <select
                value={editTransportation}
                onChange={(e) => setEditTransportation(e.target.value)}
                className="w-full px-3 py-2 border border-neutral-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="Walk">{t('step4.walk')}</option>
                <option value="Train">{t('step4.train')}</option>
                <option value="Bus">{t('step4.bus')}</option>
                <option value="Car">{t('step4.car')}</option>
                <option value="Airplane">{t('step4.airplane')}</option>
              </select>
            </div>
            
            <div className="flex justify-end space-x-2 pt-4">
              <Button variant="outline" onClick={() => setEditingItem(null)}>
                {t('step4.cancel')}
              </Button>
              <Button 
                onClick={() => {
                  if (editingItem) {
                    const updates = {
                      scheduledTime: editTime,
                      scheduledDate: editDate,
                      duration: parseInt(editDuration) || 0,
                      travelTimeFromPrevious: parseInt(editTravelTime) || 0,
                      transportationMethod: editTransportation,
                    };
                    updateItemMutation.mutate({ itemId: editingItem.id, updates });
                  }
                }}
                disabled={updateItemMutation.isPending}
                className="bg-primary hover:bg-primary/90"
              >
                {updateItemMutation.isPending ? t('step4.saving') : t('step4.save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Gap Travel Time Dialog */}
      <Dialog open={!!editingGapItem} onOpenChange={(open) => !open && setEditingGapItem(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('step4.editTravelTime')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {/* Travel Time */}
            <div>
              <label className="text-sm font-medium block mb-1">
                <i className="fas fa-route mr-2 text-primary"></i>
                {t('step4.travelTime')} ({t('step4.minutesLabel')})
              </label>
              <Input
                type="number"
                min="0"
                value={editGapTravelTime}
                onChange={(e) => setEditGapTravelTime(e.target.value)}
                placeholder="30"
                data-testid="input-gap-travel-time"
              />
              <p className="text-xs text-neutral-500 mt-1">
                {t('step4.travelTimeHelp')}
              </p>
            </div>
            
            {/* Transportation Method */}
            <div>
              <label className="text-sm font-medium block mb-1">
                <i className="fas fa-car mr-2 text-primary"></i>
                {t('step4.transportation')}
              </label>
              <select
                value={editGapTransportation}
                onChange={(e) => setEditGapTransportation(e.target.value)}
                className="w-full px-3 py-2 border border-neutral-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                data-testid="select-gap-transportation"
              >
                <option value="Walk">{t('step4.walk')}</option>
                <option value="Train">{t('step4.train')}</option>
                <option value="Bus">{t('step4.bus')}</option>
                <option value="Car">{t('step4.car')}</option>
                <option value="Airplane">{t('step4.airplane')}</option>
              </select>
            </div>
            
            <div className="flex justify-end space-x-2 pt-4">
              <Button variant="outline" onClick={() => setEditingGapItem(null)}>
                {t('step4.cancel')}
              </Button>
              <Button 
                onClick={() => {
                  if (editingGapItem && trip) {
                    const newTravelTime = parseInt(editGapTravelTime) || 0;
                    
                    // Perform cascade adjustment
                    const sortedItems = [...itineraryItems].sort((a, b) => a.orderIndex - b.orderIndex);
                    const adjustedItems = cascadeScheduleAdjustment(sortedItems, editingGapItem.id, newTravelTime);
                    
                    // Find which items were changed
                    const changedItems = adjustedItems.filter(adjustedItem => {
                      const originalItem = itineraryItems.find(item => item.id === adjustedItem.id);
                      if (!originalItem) return false;
                      
                      const schedTimeChanged = originalItem.scheduledTime !== adjustedItem.scheduledTime;
                      const schedDateChanged = originalItem.scheduledDate?.toString().substring(0, 10) !== adjustedItem.scheduledDate?.toString().substring(0, 10);
                      
                      return schedTimeChanged || schedDateChanged;
                    });
                    
                    // Always include the edited gap item to update transportation method
                    if (editingGapItem && !changedItems.find(item => item.id === editingGapItem.id)) {
                      const editedItem = adjustedItems.find(item => item.id === editingGapItem.id);
                      if (editedItem) {
                        changedItems.push(editedItem);
                      }
                    }
                    
                    // Check if any item was pushed past trip end date
                    const tripEndDate = trip.endDate ? new Date(trip.endDate).toISOString().substring(0, 10) : null;
                    const itemsPastEndDate = changedItems.filter(item => {
                      const itemDate = item.scheduledDate?.toString().substring(0, 10);
                      return tripEndDate && itemDate && itemDate > tripEndDate;
                    });
                    
                    if (itemsPastEndDate.length > 0) {
                      toast({
                        title: t('msg.warning'),
                        description: t('step4.scheduleExceedsTripEnd'),
                        variant: "destructive",
                      });
                      return;
                    }
                    
                    // Create batch updates
                    const batchUpdates = changedItems.map(item => ({
                      itemId: item.id,
                      updates: {
                        scheduledTime: item.scheduledTime,
                        scheduledDate: item.scheduledDate?.toString().substring(0, 10),
                        ...(item.id === editingGapItem.id ? {
                          travelTimeFromPrevious: newTravelTime,
                          transportationMethod: editGapTransportation,
                        } : {})
                      }
                    }));
                    
                    if (batchUpdates.length > 0) {
                      batchUpdateItemsMutation.mutate(batchUpdates);
                    } else {
                      // No changes needed, just close dialog
                      setEditingGapItem(null);
                    }
                  }
                }}
                disabled={batchUpdateItemsMutation.isPending}
                className="bg-primary hover:bg-primary/90"
                data-testid="button-save-gap-travel-time"
              >
                {batchUpdateItemsMutation.isPending ? t('step4.saving') : t('step4.save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Final Destination Gap Dialog */}
      <Dialog open={editingFinalDestinationGap} onOpenChange={(open) => !open && setEditingFinalDestinationGap(false)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('step4.editTravelTime')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {/* Travel Time */}
            <div>
              <label className="text-sm font-medium block mb-1">
                <i className="fas fa-route mr-2 text-primary"></i>
                {t('step4.travelTime')} ({t('step4.minutesLabel')})
              </label>
              <Input
                type="number"
                min="0"
                value={editFinalDestTravelTime}
                onChange={(e) => setEditFinalDestTravelTime(e.target.value)}
                placeholder="30"
                data-testid="input-final-dest-travel-time"
              />
              <p className="text-xs text-neutral-500 mt-1">
                {t('step4.travelTimeHelp')}
              </p>
            </div>
            
            {/* Transportation Method */}
            <div>
              <label className="text-sm font-medium block mb-1">
                <i className="fas fa-car mr-2 text-primary"></i>
                {t('step4.transportation')}
              </label>
              <select
                value={editFinalDestTransportation}
                onChange={(e) => setEditFinalDestTransportation(e.target.value)}
                className="w-full px-3 py-2 border border-neutral-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                data-testid="select-final-dest-transportation"
              >
                <option value="Walk">{t('step4.walk')}</option>
                <option value="Train">{t('step4.train')}</option>
                <option value="Bus">{t('step4.bus')}</option>
                <option value="Car">{t('step4.car')}</option>
                <option value="Airplane">{t('step4.airplane')}</option>
              </select>
            </div>
            
            <div className="flex justify-end space-x-2 pt-4">
              <Button variant="outline" onClick={() => setEditingFinalDestinationGap(false)}>
                {t('step4.cancel')}
              </Button>
              <Button 
                onClick={async () => {
                  if (!tripId) return;
                  try {
                    await apiRequest('PATCH', `/api/trips/${tripId}/optimization-metadata`, {
                      finalDestinationTravelTime: parseInt(editFinalDestTravelTime) || 0,
                      finalDestinationTransportationMethod: editFinalDestTransportation,
                    });
                    queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}`] });
                    setEditingFinalDestinationGap(false);
                    toast({
                      title: t('step4.updateSuccess'),
                      description: t('step4.travelTimeUpdated'),
                    });
                  } catch (error) {
                    console.error('Error updating final destination travel info:', error);
                    toast({
                      title: t('step4.updateError'),
                      description: t('step4.tryAgain'),
                      variant: "destructive",
                    });
                  }
                }}
                className="bg-primary hover:bg-primary/90"
                data-testid="button-save-final-dest-travel-time"
              >
                {t('step4.save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Accommodation Travel Time Dialog */}
      <Dialog open={!!editingAccommodationGap} onOpenChange={(open) => !open && setEditingAccommodationGap(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('step4.editTravelTime')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {/* Travel Time */}
            <div>
              <label className="text-sm font-medium block mb-1">
                <i className="fas fa-route mr-2 text-primary"></i>
                {t('step4.travelTime')} ({t('step4.minutesLabel')})
              </label>
              <Input
                type="number"
                min="0"
                value={editAccomGapTravelTime}
                onChange={(e) => setEditAccomGapTravelTime(e.target.value)}
                placeholder="30"
                data-testid="input-accom-gap-travel-time"
              />
              <p className="text-xs text-neutral-500 mt-1">
                {t('step4.travelTimeHelp')}
              </p>
            </div>
            
            {/* Transportation Method */}
            <div>
              <label className="text-sm font-medium block mb-1">
                <i className="fas fa-car mr-2 text-primary"></i>
                {t('step4.transportation')}
              </label>
              <select
                value={editAccomGapTransportation}
                onChange={(e) => setEditAccomGapTransportation(e.target.value)}
                className="w-full px-3 py-2 border border-neutral-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                data-testid="select-accom-gap-transportation"
              >
                <option value="Walk">{t('step4.walk')}</option>
                <option value="Train">{t('step4.train')}</option>
                <option value="Bus">{t('step4.bus')}</option>
                <option value="Car">{t('step4.car')}</option>
                <option value="Airplane">{t('step4.airplane')}</option>
              </select>
            </div>
            
            <div className="flex justify-end space-x-2 pt-4">
              <Button variant="outline" onClick={() => setEditingAccommodationGap(null)}>
                {t('step4.cancel')}
              </Button>
              <Button 
                onClick={async () => {
                  if (!tripId || !editingAccommodationGap) return;
                  try {
                    await apiRequest('PATCH', `/api/trips/${tripId}/accommodations/${editingAccommodationGap.id}`, {
                      travelTimeToAccommodation: parseInt(editAccomGapTravelTime) || 0,
                      transportationMethodToAccommodation: editAccomGapTransportation,
                    });
                    queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/accommodations`] });
                    setEditingAccommodationGap(null);
                    toast({
                      title: t('step4.updateSuccess'),
                      description: t('step4.travelTimeUpdated'),
                    });
                  } catch (error) {
                    console.error('Error updating accommodation travel info:', error);
                    toast({
                      title: t('step4.updateError'),
                      description: t('step4.tryAgain'),
                      variant: "destructive",
                    });
                  }
                }}
                className="bg-primary hover:bg-primary/90"
                data-testid="button-save-accom-gap-travel-time"
              >
                {t('step4.save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* View Details Dialog */}
      <Dialog open={!!viewingItem} onOpenChange={(open) => !open && setViewingItem(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{viewingItem?.wishlist?.name || t('step4.itemDetails')}</DialogTitle>
          </DialogHeader>
          {viewingItem && (
            <div className="space-y-4">
              {viewingItem.wishlist && (
                <>
                  <div>
                    <label className="text-sm font-medium text-neutral-600">{t('step4.location')}</label>
                    <p className="mt-1">{viewingItem.wishlist.location}</p>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-neutral-600">{t('step4.type')}</label>
                    <p className="mt-1 capitalize">{viewingItem.wishlist.type.replace('_', ' ')}</p>
                  </div>
                  {viewingItem.wishlist.estimatedDuration && (
                    <div>
                      <label className="text-sm font-medium text-neutral-600">{t('step4.estimatedDuration')}</label>
                      <p className="mt-1">{viewingItem.wishlist.estimatedDuration} {t('step4.minutes')}</p>
                    </div>
                  )}
                </>
              )}
              <div>
                <label className="text-sm font-medium text-neutral-600">{t('step4.scheduledTime')}</label>
                <p className="mt-1">{formatTime(viewingItem.itinerary.scheduledTime)}</p>
              </div>
              {viewingItem.itinerary.notes && (
                <div>
                  <label className="text-sm font-medium text-neutral-600">{t('step4.notes')}</label>
                  <p className="mt-1">{viewingItem.itinerary.notes}</p>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add New Location Dialog */}
      <Dialog open={addingNewLocation} onOpenChange={(open) => {
        if (!open) {
          setAddingNewLocation(false);
          setInsertAtOrderIndex(null);
          setNewLocationName("");
          setNewLocationData(null);
        }
      }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('step4.addNewLocation')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {/* Location Search */}
            <div>
              <Label className="mb-2 block">
                <i className="fas fa-map-marker-alt mr-2 text-primary"></i>
                {t('step4.selectLocation')}
              </Label>
              <LocationInput
                value={newLocationName}
                onChange={setNewLocationName}
                onLocationSelect={setNewLocationData}
                placeholder={t('step3.searchPlaceholder')}
                showLocationButton={false}
              />
            </div>

            {/* Date Selection */}
            <div>
              <Label className="mb-2 block">
                <i className="fas fa-calendar mr-2 text-primary"></i>
                {t('step4.selectDate')}
              </Label>
              <Select value={newLocationDate} onValueChange={setNewLocationDate}>
                <SelectTrigger data-testid="select-new-location-date">
                  <SelectValue placeholder={t('step4.selectDatePlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {getAllTripDays().map((date) => (
                    <SelectItem key={date} value={date}>
                      {new Date(date).toLocaleDateString(language === 'ja' ? 'ja-JP' : language === 'en' ? 'en-US' : language === 'zh-CN' ? 'zh-CN' : language === 'zh-TW' ? 'zh-TW' : language === 'ko' ? 'ko-KR' : 'es-ES')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Time Input */}
            <div>
              <Label className="mb-2 block">
                <i className="fas fa-clock mr-2 text-primary"></i>
                {t('step4.selectTime')}
              </Label>
              <Input
                type="time"
                value={newLocationTime}
                onChange={(e) => setNewLocationTime(e.target.value)}
                data-testid="input-new-location-time"
              />
            </div>

            {/* Duration Input */}
            <div>
              <Label className="mb-2 block">
                <i className="fas fa-hourglass-half mr-2 text-primary"></i>
                {t('step4.duration')} ({t('step4.minutesLabel')})
              </Label>
              <Input
                type="number"
                min="0"
                value={newLocationDuration}
                onChange={(e) => setNewLocationDuration(e.target.value)}
                placeholder="60"
                data-testid="input-new-location-duration"
              />
            </div>

            {/* Transportation Method */}
            <div>
              <Label className="mb-2 block">
                <i className="fas fa-car mr-2 text-primary"></i>
                {t('step4.transportation')}
              </Label>
              <Select value={newLocationTransportation} onValueChange={setNewLocationTransportation}>
                <SelectTrigger data-testid="select-new-location-transportation">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Walk">{t('step4.walk')}</SelectItem>
                  <SelectItem value="Train">{t('step4.train')}</SelectItem>
                  <SelectItem value="Bus">{t('step4.bus')}</SelectItem>
                  <SelectItem value="Car">{t('step4.car')}</SelectItem>
                  <SelectItem value="Airplane">{t('step4.airplane')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Action Buttons */}
            <div className="flex justify-end space-x-2 pt-4">
              <Button 
                variant="outline" 
                onClick={() => {
                  setAddingNewLocation(false);
                  setInsertAtOrderIndex(null);
                }}
                data-testid="button-cancel-add-location"
              >
                {t('step4.cancel')}
              </Button>
              <Button 
                onClick={() => {
                  if (newLocationData && newLocationDate && newLocationDuration) {
                    addNewLocationMutation.mutate({
                      name: newLocationData.name,
                      location: newLocationData.address,
                      latitude: newLocationData.latitude,
                      longitude: newLocationData.longitude,
                      scheduledDate: newLocationDate,
                      scheduledTime: newLocationTime,
                      duration: parseInt(newLocationDuration) || 60,
                      transportationMethod: newLocationTransportation,
                    });
                  } else {
                    toast({
                      title: t('step4.error'),
                      description: t('step4.fillAllFields'),
                      variant: "destructive",
                    });
                  }
                }}
                disabled={addNewLocationMutation.isPending || !newLocationData || !newLocationDate || !newLocationDuration}
                className="bg-primary hover:bg-primary/90"
                data-testid="button-add-new-location"
              >
                {addNewLocationMutation.isPending ? t('step4.saving') : t('step4.add')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Start Location Dialog */}
      <Dialog open={editingStartLocation} onOpenChange={(open) => {
        if (!open) {
          setEditingStartLocation(false);
          setEditStartLocationData(null);
        }
      }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('step1.editStartLocation')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="mb-2 block">
                <i className="fas fa-map-marker-alt mr-2 text-primary"></i>
                {t('step1.startLocation')}
              </Label>
              <LocationInput
                value={editStartLocationData?.name || trip?.startLocation || ""}
                onChange={(value) => {
                  if (!value && editStartLocationData) {
                    setEditStartLocationData(null);
                  }
                }}
                onLocationSelect={setEditStartLocationData}
                placeholder={t('step1.startLocationPlaceholder')}
                showLocationButton={false}
              />
            </div>

            <div>
              <Label className="mb-2 block">
                <i className="fas fa-clock mr-2 text-primary"></i>
                {t('step4.selectTime')}
              </Label>
              <Input
                type="time"
                value={editStartTime}
                onChange={(e) => setEditStartTime(e.target.value)}
                data-testid="input-edit-start-time"
              />
            </div>
            
            <div className="flex justify-end space-x-2 pt-4">
              <Button 
                variant="outline" 
                onClick={() => setEditingStartLocation(false)}
                data-testid="button-cancel-edit-start"
              >
                {t('step4.cancel')}
              </Button>
              <Button 
                onClick={async () => {
                  if (!tripId) return;
                  try {
                    await apiRequest('PATCH', `/api/trips/${tripId}`, {
                      ...(editStartLocationData && {
                        startLocation: editStartLocationData.name,
                        startLatitude: editStartLocationData.latitude,
                        startLongitude: editStartLocationData.longitude,
                      }),
                      startTime: editStartTime,
                    });
                    queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}`] });
                    setEditingStartLocation(false);
                    setEditStartLocationData(null);
                    toast({
                      title: t('step3.success'),
                      description: t('step1.startLocationUpdated'),
                    });
                  } catch (error) {
                    toast({
                      title: t('step3.error'),
                      description: t('step3.errorDescription'),
                      variant: "destructive",
                    });
                  }
                }}
                className="bg-primary hover:bg-primary/90"
                data-testid="button-save-start-location"
              >
                {t('step4.save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit End Location Dialog */}
      <Dialog open={editingEndLocation} onOpenChange={(open) => {
        if (!open) {
          setEditingEndLocation(false);
          setEditEndLocationData(null);
        }
      }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('step1.editEndLocation')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="mb-2 block">
                <i className="fas fa-flag-checkered mr-2 text-purple-500"></i>
                {t('step1.endDestination')}
              </Label>
              <LocationInput
                value={editEndLocationData?.name || trip?.endLocation || ""}
                onChange={(value) => {
                  if (!value && editEndLocationData) {
                    setEditEndLocationData(null);
                  }
                }}
                onLocationSelect={setEditEndLocationData}
                placeholder={t('step1.endDestinationPlaceholder')}
                showLocationButton={false}
              />
            </div>

            <div>
              <Label className="mb-2 block">
                <i className="fas fa-clock mr-2 text-primary"></i>
                {t('step4.selectTime')}
              </Label>
              <Input
                type="time"
                value={editEndTime}
                onChange={(e) => setEditEndTime(e.target.value)}
                data-testid="input-edit-end-time"
              />
            </div>
            
            <div className="flex justify-end space-x-2 pt-4">
              <Button 
                variant="outline" 
                onClick={() => setEditingEndLocation(false)}
                data-testid="button-cancel-edit-end"
              >
                {t('step4.cancel')}
              </Button>
              <Button 
                onClick={async () => {
                  if (!tripId) return;
                  try {
                    await apiRequest('PATCH', `/api/trips/${tripId}`, {
                      ...(editEndLocationData && {
                        endLocation: editEndLocationData.name,
                        endLatitude: editEndLocationData.latitude,
                        endLongitude: editEndLocationData.longitude,
                      }),
                      endTime: editEndTime,
                    });
                    queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}`] });
                    setEditingEndLocation(false);
                    setEditEndLocationData(null);
                    toast({
                      title: t('step3.success'),
                      description: t('step1.endLocationUpdated'),
                    });
                  } catch (error) {
                    toast({
                      title: t('step3.error'),
                      description: t('step3.errorDescription'),
                      variant: "destructive",
                    });
                  }
                }}
                className="bg-primary hover:bg-primary/90"
                data-testid="button-save-end-location"
              >
                {t('step4.save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* View Start Location Dialog */}
      <Dialog open={viewingStartLocation} onOpenChange={setViewingStartLocation}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('step4.startingFrom')}</DialogTitle>
          </DialogHeader>
          {trip && (
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium text-neutral-600">{t('step1.startLocation')}</label>
                <p className="mt-1 font-medium">{trip.startLocation}</p>
              </div>
              {trip.startTime && (
                <div>
                  <label className="text-sm font-medium text-neutral-600">{t('step4.scheduledTime')}</label>
                  <p className="mt-1">{formatTime(trip.startTime)}</p>
                </div>
              )}
              <div>
                <label className="text-sm font-medium text-neutral-600">{t('step4.coordinates')}</label>
                <p className="mt-1 text-sm text-neutral-600">
                  {Number(trip.startLatitude).toFixed(6)}, {Number(trip.startLongitude).toFixed(6)}
                </p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* View End Location Dialog */}
      <Dialog open={viewingEndLocation} onOpenChange={setViewingEndLocation}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('step4.endDestination')}</DialogTitle>
          </DialogHeader>
          {trip && (
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium text-neutral-600">{t('step1.endDestination')}</label>
                <p className="mt-1 font-medium">{trip.endLocation}</p>
              </div>
              {trip.endTime && (
                <div>
                  <label className="text-sm font-medium text-neutral-600">{t('step4.scheduledTime')}</label>
                  <p className="mt-1">{formatTime(trip.endTime)}</p>
                </div>
              )}
              <div>
                <label className="text-sm font-medium text-neutral-600">{t('step4.coordinates')}</label>
                <p className="mt-1 text-sm text-neutral-600">
                  {Number(trip.endLatitude).toFixed(6)}, {Number(trip.endLongitude).toFixed(6)}
                </p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Accommodation Dialog */}
      <Dialog open={!!editingAccommodation} onOpenChange={(open) => {
        if (!open) {
          setEditingAccommodation(null);
          setEditAccommodationLocationData(null);
        }
      }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('step2.editAccommodation')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="mb-2 block">
                <i className="fas fa-hotel mr-2 text-blue-500"></i>
                {t('step2.accommodationName')}
              </Label>
              <LocationInput
                value={editAccommodationLocationData?.name || editingAccommodation?.name || ""}
                onChange={(value) => {
                  if (!value && editAccommodationLocationData) {
                    setEditAccommodationLocationData(null);
                  }
                }}
                onLocationSelect={setEditAccommodationLocationData}
                placeholder={t('step2.accommodationPlaceholder')}
                showLocationButton={false}
              />
            </div>

            <div>
              <Label className="mb-2 block">
                <i className="fas fa-calendar mr-2 text-primary"></i>
                {t('step2.date')}
              </Label>
              <Input
                type="date"
                value={editAccommodationDate}
                onChange={(e) => setEditAccommodationDate(e.target.value)}
                data-testid="input-edit-accommodation-date"
              />
            </div>

            <div>
              <Label className="mb-2 block">
                <i className="fas fa-clock mr-2 text-primary"></i>
                {t('step4.arrivalTime')}
              </Label>
              <Input
                type="time"
                value={editAccommodationArrivalTime}
                onChange={(e) => setEditAccommodationArrivalTime(e.target.value)}
                data-testid="input-edit-accommodation-arrival-time"
              />
            </div>

            <div>
              <Label className="mb-2 block">
                <i className="fas fa-clock mr-2 text-primary"></i>
                {t('step4.departureTime')}
              </Label>
              <Input
                type="time"
                value={editAccommodationDepartureTime}
                onChange={(e) => setEditAccommodationDepartureTime(e.target.value)}
                data-testid="input-edit-accommodation-departure-time"
              />
            </div>
            
            <div className="flex justify-end space-x-2 pt-4">
              <Button 
                variant="outline" 
                onClick={() => setEditingAccommodation(null)}
                data-testid="button-cancel-edit-accommodation"
              >
                {t('step4.cancel')}
              </Button>
              <Button 
                onClick={async () => {
                  if (!tripId || !editingAccommodation) return;
                  try {
                    await apiRequest('PATCH', `/api/trips/${tripId}/accommodations/${editingAccommodation.id}`, {
                      ...(editAccommodationLocationData && {
                        name: editAccommodationLocationData.name,
                        location: editAccommodationLocationData.address,
                        latitude: editAccommodationLocationData.latitude.toString(),
                        longitude: editAccommodationLocationData.longitude.toString(),
                        placeId: editAccommodationLocationData.placeId,
                      }),
                      date: new Date(editAccommodationDate),
                      arrivalTime: editAccommodationArrivalTime,
                      departureTime: editAccommodationDepartureTime,
                    });
                    queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/accommodations`] });
                    setEditingAccommodation(null);
                    setEditAccommodationLocationData(null);
                    toast({
                      title: t('step3.success'),
                      description: t('step2.accommodationUpdated'),
                    });
                  } catch (error) {
                    toast({
                      title: t('step3.error'),
                      description: t('step3.errorDescription'),
                      variant: "destructive",
                    });
                  }
                }}
                className="bg-primary hover:bg-primary/90"
                data-testid="button-save-accommodation"
              >
                {t('step4.save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* View Accommodation Dialog */}
      <Dialog open={!!viewingAccommodation} onOpenChange={(open) => {
        if (!open) setViewingAccommodation(null);
      }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('step4.accommodation')}</DialogTitle>
          </DialogHeader>
          {viewingAccommodation && (
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium text-neutral-600">{t('step2.accommodationName')}</label>
                <p className="mt-1 font-medium">{viewingAccommodation.name}</p>
              </div>
              <div>
                <label className="text-sm font-medium text-neutral-600">{t('step2.location')}</label>
                <p className="mt-1">{viewingAccommodation.location}</p>
              </div>
              <div>
                <label className="text-sm font-medium text-neutral-600">{t('step2.date')}</label>
                <p className="mt-1">{viewingAccommodation.date.toString().substring(0, 10)}</p>
              </div>
              {viewingAccommodation.arrivalTime && (
                <div>
                  <label className="text-sm font-medium text-neutral-600">{t('step4.arrivalTime')}</label>
                  <p className="mt-1">{formatTime(viewingAccommodation.arrivalTime)}</p>
                </div>
              )}
              {viewingAccommodation.departureTime && (
                <div>
                  <label className="text-sm font-medium text-neutral-600">{t('step4.departureTime')}</label>
                  <p className="mt-1">{formatTime(viewingAccommodation.departureTime)}</p>
                </div>
              )}
              {viewingAccommodation.latitude && viewingAccommodation.longitude && (
                <div>
                  <label className="text-sm font-medium text-neutral-600">{t('step4.coordinates')}</label>
                  <p className="mt-1 text-sm text-neutral-600">
                    {Number(viewingAccommodation.latitude).toFixed(6)}, {Number(viewingAccommodation.longitude).toFixed(6)}
                  </p>
                </div>
              )}
              <div className="flex justify-end mt-6">
                <Button
                  onClick={() => setViewingAccommodation(null)}
                  data-testid="button-close-view-accommodation"
                >
                  {t('btn.close')}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add Accommodation Dialog */}
      <Dialog open={addingAccommodation} onOpenChange={(open) => {
        if (!open) {
          setAddingAccommodation(false);
          setAddAccommodationName("");
          setAddAccommodationLocationData(null);
          setAddAccommodationDate("");
          setAddAccommodationArrivalTime("15:00");
          setAddAccommodationDepartureTime("09:00");
        }
      }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('step2.addAccommodation')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="mb-2 block">
                <i className="fas fa-hotel mr-2 text-blue-500"></i>
                {t('step2.accommodationName')}
              </Label>
              <LocationInput
                value={addAccommodationName}
                onChange={(value) => setAddAccommodationName(value)}
                onLocationSelect={(locationData) => {
                  setAddAccommodationName(locationData.name);
                  setAddAccommodationLocationData(locationData);
                }}
                placeholder={t('step2.accommodationPlaceholder')}
                showLocationButton={false}
                testId="input-add-accommodation-name"
              />
            </div>

            <div>
              <Label className="mb-2 block">
                <i className="fas fa-calendar mr-2 text-primary"></i>
                {t('step2.date')}
              </Label>
              <Input
                type="date"
                value={addAccommodationDate}
                onChange={(e) => setAddAccommodationDate(e.target.value)}
                data-testid="input-add-accommodation-date"
              />
            </div>

            <div>
              <Label className="mb-2 block">
                <i className="fas fa-clock mr-2 text-primary"></i>
                {t('step4.arrivalTime')}
              </Label>
              <Input
                type="time"
                value={addAccommodationArrivalTime}
                onChange={(e) => setAddAccommodationArrivalTime(e.target.value)}
                data-testid="input-add-accommodation-arrival-time"
              />
            </div>

            <div>
              <Label className="mb-2 block">
                <i className="fas fa-clock mr-2 text-primary"></i>
                {t('step4.departureTime')}
              </Label>
              <Input
                type="time"
                value={addAccommodationDepartureTime}
                onChange={(e) => setAddAccommodationDepartureTime(e.target.value)}
                data-testid="input-add-accommodation-departure-time"
              />
            </div>

            <div className="flex justify-end space-x-3 pt-4">
              <Button
                variant="outline"
                onClick={() => {
                  setAddingAccommodation(false);
                  setAddAccommodationName("");
                  setAddAccommodationLocationData(null);
                  setAddAccommodationDate("");
                  setAddAccommodationArrivalTime("15:00");
                  setAddAccommodationDepartureTime("09:00");
                }}
                data-testid="button-cancel-add-accommodation"
              >
                {t('btn.cancel')}
              </Button>
              <Button
                onClick={() => {
                  if (!addAccommodationName.trim()) {
                    toast({
                      title: t('step3.error'),
                      description: t('step2.pleaseEnterAccommodationName'),
                      variant: "destructive",
                    });
                    return;
                  }

                  if (!addAccommodationDate) {
                    toast({
                      title: t('step3.error'),
                      description: t('step2.pleaseSelectDate'),
                      variant: "destructive",
                    });
                    return;
                  }

                  // Use locationData if available, otherwise use name with dummy coordinates
                  addAccommodationMutation.mutate({
                    date: addAccommodationDate,
                    name: addAccommodationName,
                    location: addAccommodationLocationData?.address || addAccommodationName,
                    latitude: addAccommodationLocationData?.latitude.toString() || "0",
                    longitude: addAccommodationLocationData?.longitude.toString() || "0",
                    placeId: addAccommodationLocationData?.placeId || `manual_${Date.now()}`,
                    arrivalTime: addAccommodationArrivalTime,
                    departureTime: addAccommodationDepartureTime,
                  });
                }}
                className="bg-primary hover:bg-primary/90"
                data-testid="button-save-add-accommodation"
                disabled={addAccommodationMutation.isPending}
              >
                {addAccommodationMutation.isPending ? (
                  <><i className="fas fa-spinner fa-spin mr-2"></i>{t('step4.saving')}</>
                ) : (
                  t('step4.save')
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
