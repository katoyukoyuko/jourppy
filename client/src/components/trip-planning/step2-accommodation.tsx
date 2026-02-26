import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest } from "@/lib/queryClient";
import LocationInput from "@/components/location-input";
import type { Trip, Accommodation, ItineraryItem } from "@shared/schema";

interface Step2Props {
  tripId: number | null;
  trip?: Trip;
  isLoading: boolean;
  onStepComplete: (step: number, data?: any) => void;
  onStepBack: (step: number) => void;
  currentStep: number;
}

interface AccommodationDay {
  date: Date;
  label: string;
  accommodation: string;
  accommodationId?: number; // ID of existing accommodation for deletion
  locationData?: {
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    placeId: string;
  };
}

export default function Step2Accommodation({ 
  tripId, 
  trip, 
  isLoading, 
  onStepComplete, 
  onStepBack 
}: Step2Props) {
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const [accommodationDays, setAccommodationDays] = useState<AccommodationDay[]>([]);
  const [editingDayIndex, setEditingDayIndex] = useState<number | null>(null);
  const [editTravelTime, setEditTravelTime] = useState("");
  const [editTransportation, setEditTransportation] = useState("");
  const isInitialized = useRef(false);

  const { data: existingAccommodations = [] } = useQuery<Accommodation[]>({
    queryKey: [`/api/trips/${tripId}/accommodations`],
    enabled: !!tripId,
    refetchOnMount: 'always',
  });

  const { data: itineraryItems = [] } = useQuery<ItineraryItem[]>({
    queryKey: [`/api/trips/${tripId}/itinerary`],
    enabled: !!tripId,
  });

  const accommodationDaysCalculated = useMemo(() => {
    if (!trip || existingAccommodations === undefined) return [];
    
    // Handle case where trip might be an array
    const tripData = Array.isArray(trip) ? trip.find(t => t.id === tripId) : trip;
    
    if (!tripData) return [];
    
    console.log('Processing trip for accommodation:', tripData);
    console.log('Existing accommodations:', existingAccommodations);
    
    const startDate = new Date(tripData.startDate);
    const endDate = new Date(tripData.endDate);
    
    // Check if dates are valid
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      console.error('Invalid dates:', tripData.startDate, tripData.endDate);
      return [];
    }
    
    const days: AccommodationDay[] = [];
    
    // Calculate the number of nights (difference in days)
    const timeDiff = endDate.getTime() - startDate.getTime();
    const totalNights = Math.floor(timeDiff / (1000 * 3600 * 24));
    
    console.log('Total nights calculated:', totalNights);
    
    if (totalNights <= 0) {
      console.warn('No nights calculated for trip');
      return [];
    }
    
    for (let i = 0; i < totalNights; i++) {
      const currentDate = new Date(startDate);
      currentDate.setDate(startDate.getDate() + i);
      
      // Find existing accommodation for this date
      const existingAccommodation = existingAccommodations.find(acc => {
        const accDate = new Date(acc.date);
        return accDate.toDateString() === currentDate.toDateString();
      });
      
      console.log(`Day ${i+1} (${currentDate.toDateString()}):`, existingAccommodation);
      
      days.push({
        date: new Date(currentDate),
        label: t('step2.nightLabel', { number: (i + 1).toString() }),
        accommodation: existingAccommodation?.name || "",
        accommodationId: existingAccommodation?.id,
        locationData: existingAccommodation && existingAccommodation.name && existingAccommodation.location && existingAccommodation.latitude && existingAccommodation.longitude ? {
          name: existingAccommodation.name,
          address: existingAccommodation.location,
          latitude: parseFloat(existingAccommodation.latitude),
          longitude: parseFloat(existingAccommodation.longitude),
          placeId: existingAccommodation.placeId || existingAccommodation.name,
        } : undefined,
      });
    }
    
    console.log('Generated accommodation days with existing data:', days);
    return days;
  }, [trip, existingAccommodations, tripId, t]);

  // Reset initialization flag when trip or language changes
  useEffect(() => {
    isInitialized.current = false;
  }, [tripId, trip, language]);

  // Initialize accommodationDays only once per trip when data is loaded
  useEffect(() => {
    if (accommodationDaysCalculated.length > 0 && !isInitialized.current) {
      setAccommodationDays(accommodationDaysCalculated);
      isInitialized.current = true;
    }
  }, [accommodationDaysCalculated]);



  const saveAccommodationMutation = useMutation({
    mutationFn: async (accommodations: any[]) => {
      // Save all accommodations with data
      const promises = accommodations.map(acc => 
        apiRequest('POST', `/api/trips/${tripId}/accommodations`, acc)
      );
      
      return await Promise.all(promises);
    },
    onSuccess: () => {
      toast({
        title: t('step2.success'),
        description: t('step2.accommodationsUpdated'),
      });
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/accommodations`] });
      onStepComplete(2);
    },
    onError: (error) => {
      toast({
        title: t('step2.error'),
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const deleteAccommodationMutation = useMutation({
    mutationFn: async ({ accommodationId, index }: { accommodationId: number; index: number }) => {
      return await apiRequest('DELETE', `/api/trips/${tripId}/accommodations/${accommodationId}`);
    },
    onSuccess: (_, { index }) => {
      // Clear local data immediately using functional update to prevent re-posting
      setAccommodationDays(prev => {
        const updated = [...prev];
        updated[index] = {
          ...updated[index],
          accommodation: "",
          accommodationId: undefined,
          locationData: undefined,
        };
        return updated;
      });
      
      toast({
        title: t('msg.success'),
        description: t('step2.accommodationDeleted'),
      });
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/accommodations`] });
    },
    onError: (error) => {
      toast({
        title: t('msg.error'),
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleAccommodationChange = (index: number, value: string) => {
    const updated = [...accommodationDays];
    updated[index].accommodation = value;
    setAccommodationDays(updated);
  };

  const handleLocationSelect = (index: number, locationData: any) => {
    const updated = [...accommodationDays];
    updated[index].locationData = locationData;
    setAccommodationDays(updated);
  };

  const copyPreviousAccommodation = (index: number) => {
    if (index === 0) return; // Can't copy for first night
    
    const updated = [...accommodationDays];
    const previousDay = updated[index - 1];
    
    updated[index] = {
      ...updated[index],
      accommodation: previousDay.accommodation,
      locationData: previousDay.locationData,
    };
    
    setAccommodationDays(updated);
  };

  const handleClearAccommodation = (index: number) => {
    const updated = [...accommodationDays];
    updated[index] = {
      ...updated[index],
      accommodation: "",
      locationData: undefined,
    };
    setAccommodationDays(updated);
  };

  const updateItemMutation = useMutation({
    mutationFn: async ({ itemId, data }: { itemId: number; data: any }) => {
      return await apiRequest('PATCH', `/api/trips/${tripId}/itinerary/${itemId}`, data);
    },
    onSuccess: () => {
      setEditingDayIndex(null);
      toast({
        title: t('msg.success'),
        description: t('step4.itemUpdated'),
      });
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary`] });
    },
    onError: (error) => {
      toast({
        title: t('msg.error'),
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const getTravelInfoForDay = (dayIndex: number) => {
    if (!trip || !itineraryItems || itineraryItems.length === 0) return null;
    
    const tripData = Array.isArray(trip) ? trip.find(t => t.id === tripId) : trip;
    if (!tripData) return null;
    
    const currentDay = accommodationDays[dayIndex];
    if (!currentDay) return null;
    
    // Get the next day's date
    const nextDay = new Date(currentDay.date);
    nextDay.setDate(nextDay.getDate() + 1);
    const nextDayStr = nextDay.toISOString().split('T')[0];
    
    // Find the first itinerary item on the next day
    const nextDayItems = itineraryItems.filter(item => {
      if (!item.scheduledDate) return false;
      const itemDateStr = typeof item.scheduledDate === 'string' 
        ? item.scheduledDate.split('T')[0] 
        : new Date(item.scheduledDate).toISOString().split('T')[0];
      return itemDateStr === nextDayStr;
    }).sort((a, b) => {
      const timeA = a.scheduledTime || "00:00";
      const timeB = b.scheduledTime || "00:00";
      return timeA.localeCompare(timeB);
    });
    
    const firstItem = nextDayItems[0];
    if (!firstItem) return null;
    
    return {
      item: firstItem,
      travelTime: firstItem.travelTimeFromPrevious || 0,
      transportation: firstItem.transportationMethod || "Walk"
    };
  };

  const handleDeleteAccommodation = async (index: number) => {
    const day = accommodationDays[index];
    
    // If there's an existing accommodation with an ID, delete it from the server
    if (day.accommodationId) {
      deleteAccommodationMutation.mutate({ accommodationId: day.accommodationId, index });
    } else {
      // Just clear it locally if it hasn't been saved yet
      handleClearAccommodation(index);
    }
  };

  const handleSave = () => {
    if (!tripId) return;

    // Only save accommodations that have actual data
    const accommodations = accommodationDays
      .filter(day => day.accommodation.trim() !== "")
      .map((day) => {
        // Format date as YYYY-MM-DD to avoid timezone issues
        const year = day.date.getFullYear();
        const month = String(day.date.getMonth() + 1).padStart(2, '0');
        const dayOfMonth = String(day.date.getDate()).padStart(2, '0');
        const dateString = `${year}-${month}-${dayOfMonth}`;
        
        return {
          tripId,
          date: dateString,
          name: day.accommodation || null,
          location: day.locationData?.address || day.accommodation || null,
          latitude: day.locationData?.latitude?.toString() || null,
          longitude: day.locationData?.longitude?.toString() || null,
          placeId: day.locationData?.placeId || null,
        };
      });

    if (accommodations.length === 0) {
      // No accommodations entered, skip to next step
      onStepComplete(2);
      return;
    }

    saveAccommodationMutation.mutate(accommodations);
  };

  if (isLoading || !trip) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <Card>
          <CardContent className="p-6">
            <div className="animate-pulse space-y-4">
              <div className="h-4 bg-gray-200 rounded w-1/4"></div>
              <div className="h-20 bg-gray-200 rounded"></div>
              <div className="h-20 bg-gray-200 rounded"></div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
      {/* Accommodation Form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">{t('step2.title')}</CardTitle>
          <p className="text-neutral-500 text-sm">{t('step2.subtitle')}</p>
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 mt-2">
            <p className="text-blue-800 text-sm">
              <i className="fas fa-info-circle mr-2"></i>
              {t('step2.skipInfo')}
            </p>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-6">            
            {/* Daily Accommodation */}
            {accommodationDays.length === 0 ? (
              <div className="text-center py-8 text-gray-500">
                {trip ? t('step2.noAccommodationDays') : t('step2.loadingTripData')}
              </div>
            ) : (
              <div className="space-y-4">
                {accommodationDays.map((day, index) => (
                  <div key={index} className="border border-gray-200 rounded-xl p-4">
                    <div className="mb-4">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center space-x-3">
                          <div className="w-8 h-8 bg-primary/10 rounded-full flex items-center justify-center">
                            <span className="text-primary text-sm font-medium">{index + 1}</span>
                          </div>
                          <div>
                            <div className="font-medium">{day.label}</div>
                            <div className="text-sm text-neutral-500">
                              {day.date.toLocaleDateString()} - {new Date(day.date.getTime() + 24 * 60 * 60 * 1000).toLocaleDateString()}
                            </div>
                          </div>
                        </div>
                        {day.accommodation && (
                          <button
                            type="button"
                            onClick={() => handleDeleteAccommodation(index)}
                            className="flex items-center gap-1 px-3 py-1.5 text-xs text-red-600 bg-red-50 hover:bg-red-100 rounded-md font-medium transition-colors disabled:opacity-50"
                            data-testid={`button-delete-accommodation-${index}`}
                            disabled={deleteAccommodationMutation.isPending}
                          >
                            <i className="fas fa-trash-alt"></i>
                            {t('btn.remove')}
                          </button>
                        )}
                      </div>
                      {index > 0 && (
                        <Button 
                          variant="outline" 
                          size="sm"
                          onClick={() => copyPreviousAccommodation(index)}
                          className="text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                          data-testid="button-copy-previous"
                        >
                          <i className="fas fa-copy mr-1"></i>
                          {t('step2.copyPrevious')}
                        </Button>
                      )}
                    </div>
                    <LocationInput
                      value={day.accommodation}
                      onChange={(value) => handleAccommodationChange(index, value)}
                      onLocationSelect={(locationData) => handleLocationSelect(index, locationData)}
                      placeholder={t('step2.enterHotel')}
                      showLocationButton={false}
                      testId={`input-accommodation-${index}`}
                    />
                    
                    {/* Display selected accommodation details */}
                    {day.locationData && (
                      <div className="mt-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                        <div className="flex items-start space-x-3">
                          <i className="fas fa-hotel text-blue-600 mt-1"></i>
                          <div className="flex-1">
                            <div className="font-medium text-blue-900">
                              {day.locationData.name}
                            </div>
                            <div className="text-sm text-blue-700 mt-1">
                              <i className="fas fa-map-marker-alt mr-1"></i>
                              {day.locationData.address}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Display travel info to next day */}
                    {(() => {
                      const travelInfo = getTravelInfoForDay(index);
                      if (!travelInfo || travelInfo.travelTime <= 0) return null;
                      
                      return (
                        <div className="mt-3 flex items-center justify-between p-2 bg-gray-50 rounded-lg">
                          <div className="flex items-center gap-2 text-sm text-gray-600">
                            <i className="fas fa-route"></i>
                            <span>
                              {t('step4.travelInfo')}: {travelInfo.travelTime}{t('step4.minutes')} ({travelInfo.transportation})
                            </span>
                          </div>
                          <button
                            onClick={() => {
                              setEditingDayIndex(index);
                              setEditTravelTime(travelInfo.travelTime.toString());
                              setEditTransportation(travelInfo.transportation);
                            }}
                            className="flex items-center gap-1 px-2 py-1 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded transition-colors"
                            data-testid={`button-edit-travel-${index}`}
                            type="button"
                          >
                            <i className="fas fa-edit"></i>
                            {t('step4.editTravelTime')}
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                ))}
              </div>
            )}

            {/* Navigation Buttons */}
            <div className="flex space-x-4 mt-6">
              <Button 
                variant="outline"
                onClick={() => onStepBack(2)}
                className="flex-1"
                data-testid="button-back"
              >
                <i className="fas fa-arrow-left mr-2"></i>
                {t('step2.back')}
              </Button>
              <Button 
                onClick={handleSave}
                disabled={saveAccommodationMutation.isPending}
                className="flex-1 bg-primary hover:bg-primary/90"
                data-testid="button-continue"
              >
                {saveAccommodationMutation.isPending ? (
                  <>
                    <i className="fas fa-spinner fa-spin mr-2"></i>
                    {t('step2.saving')}
                  </>
                ) : (
                  <>
                    <span>{t('step2.continueToWishlist')}</span>
                    <i className="fas fa-arrow-right ml-2"></i>
                  </>
                )}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Edit Travel Time Dialog */}
      <Dialog open={editingDayIndex !== null} onOpenChange={(open) => !open && setEditingDayIndex(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('step4.editTravelTime')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>{t('step4.travelTime')} ({t('step4.minutes')})</Label>
              <Input
                type="number"
                value={editTravelTime}
                onChange={(e) => setEditTravelTime(e.target.value)}
                placeholder="30"
                data-testid="input-edit-travel-time"
              />
            </div>
            <div>
              <Label>{t('step4.transportationMethod')}</Label>
              <Select value={editTransportation} onValueChange={setEditTransportation}>
                <SelectTrigger data-testid="select-edit-transportation">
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
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setEditingDayIndex(null)}
                className="flex-1"
                data-testid="button-cancel-edit-travel"
              >
                {t('btn.cancel')}
              </Button>
              <Button
                onClick={() => {
                  const travelInfo = editingDayIndex !== null ? getTravelInfoForDay(editingDayIndex) : null;
                  if (travelInfo && travelInfo.item.id) {
                    updateItemMutation.mutate({
                      itemId: travelInfo.item.id,
                      data: {
                        travelTimeFromPrevious: parseInt(editTravelTime) || 0,
                        transportationMethod: editTransportation,
                      },
                    });
                  }
                }}
                disabled={updateItemMutation.isPending}
                className="flex-1"
                data-testid="button-save-edit-travel"
              >
                {updateItemMutation.isPending ? t('btn.saving') : t('btn.save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
