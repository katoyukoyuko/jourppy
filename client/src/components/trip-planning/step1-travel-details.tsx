import { useState, useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { DateTimePicker } from "@/components/ui/datetime-picker";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest } from "@/lib/queryClient";
import LocationInput from "@/components/location-input";
import type { Trip } from "@shared/schema";

const createStep1Schema = (t: (key: string) => string) => z.object({
  title: z.string().min(1, t('validation.tripTitle')),
  startDate: z.string().min(1, t('validation.required')),
  endDate: z.string().min(1, t('validation.required')),
  startLocation: z.string().min(1, t('validation.location')),
  endLocation: z.string().min(1, t('validation.location')),
}).refine((data) => {
  if (data.startDate && data.endDate) {
    const startDate = new Date(data.startDate);
    const endDate = new Date(data.endDate);
    return endDate > startDate;
  }
  return true;
}, {
  message: t('validation.dateOrder'),
  path: ["endDate"],
});

type Step1FormData = z.infer<ReturnType<typeof createStep1Schema>>;

interface Step1Props {
  tripId: number | null;
  trip?: Trip;
  isLoading: boolean;
  onStepComplete: (step: number, data?: any) => void;
  onStepBack: (step: number) => void;
  currentStep: number;
}

interface LocationData {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  placeId: string;
}

export default function Step1TravelDetails({ 
  tripId, 
  trip, 
  isLoading, 
  onStepComplete 
}: Step1Props) {
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const [startLocationData, setStartLocationData] = useState<LocationData | null>(null);
  const [endLocationData, setEndLocationData] = useState<LocationData | null>(null);

  const form = useForm<Step1FormData>({
    resolver: zodResolver(createStep1Schema(t)),
    defaultValues: {
      title: "",
      startDate: "",
      endDate: "",
      startLocation: "",
      endLocation: "",
    },
  });

  // Reset form validation when language changes
  useEffect(() => {
    if (form) {
      form.clearErrors();
    }
  }, [language, form]);

  useEffect(() => {
    if (trip && tripId) {
      // Handle case where trip might be an array (from query response)
      const tripData = Array.isArray(trip) ? trip.find(t => t.id === tripId) : trip;
      
      if (tripData) {
        console.log('Loading trip data into form:', tripData);
        const startDate = tripData.startDate ? new Date(tripData.startDate) : null;
        const endDate = tripData.endDate ? new Date(tripData.endDate) : null;
        
        const formData = {
          title: tripData.title || "",
          startDate: startDate && !isNaN(startDate.getTime()) ? startDate.toISOString().slice(0, 16) : "",
          endDate: endDate && !isNaN(endDate.getTime()) ? endDate.toISOString().slice(0, 16) : "",
          startLocation: tripData.startLocation || "",
          endLocation: tripData.endLocation || "",
        };
        
        console.log('Form data to set:', formData);
        form.reset(formData);
        
        // Set location data for autocomplete
        if (tripData.startLocation) {
          setStartLocationData({
            name: tripData.startLocation,
            address: tripData.startLocation,
            latitude: parseFloat(tripData.startLatitude || "0"),
            longitude: parseFloat(tripData.startLongitude || "0"),
            placeId: "",
          });
        }
        
        if (tripData.endLocation) {
          setEndLocationData({
            name: tripData.endLocation,
            address: tripData.endLocation,
            latitude: parseFloat(tripData.endLatitude || "0"),
            longitude: parseFloat(tripData.endLongitude || "0"),
            placeId: "",
          });
        }
      }
    }
  }, [trip, tripId, form]);

  const createTripMutation = useMutation({
    mutationFn: async (data: any) => {
      const url = tripId ? `/api/trips/${tripId}` : '/api/trips';
      const method = tripId ? 'PUT' : 'POST';
      return await apiRequest(method, url, data);
    },
    onSuccess: async (response) => {
      const data = await response.json();
      toast({
        title: t('msg.success'),
        description: tripId ? t('step1.tripUpdated') : t('step1.tripCreated'),
      });
      queryClient.invalidateQueries({ queryKey: ["/api/trips"] });
      onStepComplete(1, { tripId: data.id });
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: Step1FormData) => {
    if (!startLocationData || !endLocationData) {
      toast({
        title: t('msg.error'),
        description: t('step1.selectValidLocations'),
        variant: "destructive",
      });
      return;
    }

    // Extract time from datetime strings
    let startTime = null;
    let endTime = null;
    
    if (data.startDate) {
      const startDateTime = new Date(data.startDate);
      startTime = `${String(startDateTime.getHours()).padStart(2, '0')}:${String(startDateTime.getMinutes()).padStart(2, '0')}`;
    }
    
    if (data.endDate) {
      const endDateTime = new Date(data.endDate);
      endTime = `${String(endDateTime.getHours()).padStart(2, '0')}:${String(endDateTime.getMinutes()).padStart(2, '0')}`;
    }

    const tripData = {
      title: data.title,
      startDate: data.startDate,
      endDate: data.endDate,
      startTime,
      endTime,
      startLocation: startLocationData.address,
      startLatitude: startLocationData.latitude.toString(),
      startLongitude: startLocationData.longitude.toString(),
      endLocation: endLocationData.address,
      endLatitude: endLocationData.latitude.toString(),
      endLongitude: endLocationData.longitude.toString(),
    };

    createTripMutation.mutate(tripData);
  };

  const calculateTripDuration = () => {
    const startDate = form.watch('startDate');
    const endDate = form.watch('endDate');
    
    if (startDate && endDate) {
      const start = new Date(startDate);
      const end = new Date(endDate);
      const diffTime = Math.abs(end.getTime() - start.getTime());
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      const nights = Math.max(0, diffDays - 1);
      
      return { days: diffDays, nights };
    }
    
    return null;
  };

  const duration = calculateTripDuration();

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <Card>
          <CardContent className="p-6">
            <div className="animate-pulse space-y-4">
              <div className="h-4 bg-gray-200 rounded w-1/4"></div>
              <div className="h-10 bg-gray-200 rounded"></div>
              <div className="h-4 bg-gray-200 rounded w-1/3"></div>
              <div className="h-10 bg-gray-200 rounded"></div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
      {/* Form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">{t('step1.title')}</CardTitle>
          <p className="text-neutral-500 text-sm">{t('step1.subtitle')}</p>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              {/* Trip Title */}
              <FormField
                control={form.control}
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="flex items-center">
                      <i className="fas fa-tag mr-2 text-primary"></i>
                      {t('form.tripTitle')}
                    </FormLabel>
                    <FormControl>
                      <Input placeholder={t('form.tripTitlePlaceholder')} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Travel Dates */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="startDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="flex items-center">
                        <i className="fas fa-calendar-alt mr-2 text-primary"></i>
                        {t('form.startDate')}
                      </FormLabel>
                      <FormControl>
                        <DateTimePicker
                          value={field.value ? new Date(field.value) : undefined}
                          onChange={(date) => {
                            if (date) {
                              // Format as local datetime string (YYYY-MM-DDTHH:mm)
                              const year = date.getFullYear();
                              const month = String(date.getMonth() + 1).padStart(2, '0');
                              const day = String(date.getDate()).padStart(2, '0');
                              const hours = String(date.getHours()).padStart(2, '0');
                              const minutes = String(date.getMinutes()).padStart(2, '0');
                              const localDateTimeString = `${year}-${month}-${day}T${hours}:${minutes}`;
                              field.onChange(localDateTimeString);
                            } else {
                              field.onChange('');
                            }
                            // Trigger validation for end date when start date changes
                            if (form.getValues('endDate')) {
                              form.trigger('endDate');
                            }
                          }}
                          placeholder={t('form.selectDateTime')}
                          locale={language}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="endDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="flex items-center">
                        <i className="fas fa-calendar-alt mr-2 text-primary"></i>
                        {t('form.endDate')}
                      </FormLabel>
                      <FormControl>
                        <DateTimePicker
                          value={field.value ? new Date(field.value) : undefined}
                          onChange={(date) => {
                            if (date) {
                              // Format as local datetime string (YYYY-MM-DDTHH:mm)
                              const year = date.getFullYear();
                              const month = String(date.getMonth() + 1).padStart(2, '0');
                              const day = String(date.getDate()).padStart(2, '0');
                              const hours = String(date.getHours()).padStart(2, '0');
                              const minutes = String(date.getMinutes()).padStart(2, '0');
                              const localDateTimeString = `${year}-${month}-${day}T${hours}:${minutes}`;
                              field.onChange(localDateTimeString);
                            } else {
                              field.onChange('');
                            }
                            // Trigger validation when end date changes
                            form.trigger('endDate');
                          }}
                          placeholder={t('form.selectDateTime')}
                          locale={language}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Start Location */}
              <FormField
                control={form.control}
                name="startLocation"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="flex items-center justify-between">
                      <span className="flex items-center">
                        <i className="fas fa-map-marker-alt mr-2 text-primary"></i>
                        {t('form.startLocation')}
                      </span>
                      {field.value && (
                        <button
                          type="button"
                          onClick={() => {
                            field.onChange("");
                            setStartLocationData(null);
                          }}
                          className="flex items-center gap-1 px-3 py-1.5 text-xs text-red-600 bg-red-50 hover:bg-red-100 rounded-md font-medium transition-colors"
                          data-testid="button-clear-start-location"
                        >
                          <i className="fas fa-trash-alt"></i>
                          {t('btn.clear')}
                        </button>
                      )}
                    </FormLabel>
                    <FormControl>
                      <LocationInput
                        value={field.value}
                        onChange={(value) => {
                          field.onChange(value);
                          // Only reset location data if user is actively changing the input
                          // (not during initial form load)
                          if (value !== startLocationData?.name && value !== startLocationData?.address) {
                            setStartLocationData(null);
                          }
                        }}
                        onLocationSelect={(locationData) => {
                          setStartLocationData(locationData);
                          field.onChange(locationData.name);
                        }}
                        placeholder={t('form.locationPlaceholder')}
                        testId="input-startLocation"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* End Location */}
              <FormField
                control={form.control}
                name="endLocation"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="flex items-center justify-between">
                      <span className="flex items-center">
                        <i className="fas fa-flag-checkered mr-2 text-primary"></i>
                        {t('form.endLocation')}
                      </span>
                      {field.value && (
                        <button
                          type="button"
                          onClick={() => {
                            field.onChange("");
                            setEndLocationData(null);
                          }}
                          className="flex items-center gap-1 px-3 py-1.5 text-xs text-red-600 bg-red-50 hover:bg-red-100 rounded-md font-medium transition-colors"
                          data-testid="button-clear-end-location"
                        >
                          <i className="fas fa-trash-alt"></i>
                          {t('btn.clear')}
                        </button>
                      )}
                    </FormLabel>
                    <FormControl>
                      <LocationInput
                        value={field.value}
                        onChange={(value) => {
                          field.onChange(value);
                          // Only reset location data if user is actively changing the input
                          // (not during initial form load)
                          if (value !== endLocationData?.name && value !== endLocationData?.address) {
                            setEndLocationData(null);
                          }
                        }}
                        onLocationSelect={(locationData) => {
                          setEndLocationData(locationData);
                          field.onChange(locationData.name);
                        }}
                        placeholder={t('form.locationPlaceholder')}
                        testId="input-endDestination"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Trip Summary */}
              {duration && (
                <div className="bg-gradient-to-r from-primary/5 to-accent/5 rounded-xl p-4 border border-primary/10">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-3">
                      <div className="w-10 h-10 bg-primary/10 rounded-full flex items-center justify-center">
                        <i className="fas fa-route text-primary"></i>
                      </div>
                      <div>
                        <div className="font-medium text-neutral-800">
                          {duration.days} {duration.days === 1 ? t('step1.day') : t('step1.days')}, {duration.nights} {duration.nights === 1 ? t('step1.night') : t('step1.nights')}
                        </div>
                        <div className="text-sm text-neutral-500">{form.watch('title') || t('step1.yourTrip')}</div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Continue Button */}
              <Button 
                type="submit" 
                className="w-full bg-primary hover:bg-primary/90"
                disabled={createTripMutation.isPending}
                data-testid="button-next"
              >
                {createTripMutation.isPending ? (
                  <>
                    <i className="fas fa-spinner fa-spin mr-2"></i>
                    {tripId ? t('btn.save') : t('msg.loading')}
                  </>
                ) : (
                  <>
                    <span>{t('btn.next')}</span>
                    <i className="fas fa-arrow-right ml-2"></i>
                  </>
                )}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>

      {/* Map Preview */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('step1.routePreview')}</CardTitle>
          <p className="text-neutral-500 text-sm">{t('step1.journeyVisualization')}</p>
        </CardHeader>
        <CardContent className="p-0">
          <div className="h-96 relative rounded-b-xl overflow-hidden">
            <div className="w-full h-full bg-gradient-to-br from-primary/10 to-accent/10 flex items-center justify-center">
              <div className="text-center">
                <i className="fas fa-map text-4xl text-primary/50 mb-4"></i>
                <p className="text-neutral-500">{t('step1.mapPreview')}</p>
                <p className="text-sm text-neutral-400">{t('step1.selectLocations')}</p>
              </div>
            </div>
            
            {/* Mock map markers when locations are selected */}
            {startLocationData && (
              <div className="absolute top-4 left-4">
                <div className="bg-primary text-white px-3 py-1 rounded-full text-sm font-medium flex items-center space-x-2">
                  <i className="fas fa-play"></i>
                  <span>{t('step1.start')}</span>
                </div>
              </div>
            )}
            
            {endLocationData && (
              <div className="absolute bottom-4 right-4">
                <div className="bg-secondary text-white px-3 py-1 rounded-full text-sm font-medium flex items-center space-x-2">
                  <i className="fas fa-flag"></i>
                  <span>{t('step1.end')}</span>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
