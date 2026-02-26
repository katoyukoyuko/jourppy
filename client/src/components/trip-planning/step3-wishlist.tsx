import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import LocationInput from "@/components/location-input";
import type { Trip, WishlistItem, ItineraryItem } from "@shared/schema";
import { useLanguage } from "@/contexts/LanguageContext";

interface Step3Props {
  tripId: number | null;
  trip?: Trip;
  isLoading: boolean;
  onStepComplete: (step: number, data?: any) => void;
  onStepBack: (step: number) => void;
  currentStep: number;
}

type LocationType = 'tourist_spot' | 'restaurant' | 'activity' | 'shopping';

export default function Step3Wishlist({ 
  tripId, 
  trip, 
  isLoading, 
  onStepComplete, 
  onStepBack 
}: Step3Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { t } = useLanguage();
  const [newLocation, setNewLocation] = useState("");
  const [newLocationType, setNewLocationType] = useState<LocationType>("tourist_spot");
  const [newLocationData, setNewLocationData] = useState<any>(null);
  const [editingWishlistId, setEditingWishlistId] = useState<number | null>(null);
  const [editTravelTime, setEditTravelTime] = useState("");
  const [editTransportation, setEditTransportation] = useState("");

  const LOCATION_TYPES = [
    { value: 'tourist_spot', label: t('step3.touristSpot'), icon: 'fas fa-camera' },
    { value: 'restaurant', label: t('step3.restaurant'), icon: 'fas fa-utensils' },
    { value: 'activity', label: t('step3.activity'), icon: 'fas fa-play' },
    { value: 'shopping', label: t('step3.shopping'), icon: 'fas fa-shopping-bag' },
  ];

  const { data: wishlistItems = [], isLoading: wishlistLoading, error: wishlistError } = useQuery<WishlistItem[]>({
    queryKey: [`/api/trips/${tripId}/wishlist`],
    enabled: !!tripId,
  });

  const { data: itineraryItems = [] } = useQuery<ItineraryItem[]>({
    queryKey: [`/api/trips/${tripId}/itinerary`],
    enabled: !!tripId,
  });



  const addItemMutation = useMutation({
    mutationFn: async (data: any) => {
      return await apiRequest('POST', `/api/trips/${tripId}/wishlist`, data);
    },
    onSuccess: () => {
      toast({
        title: t('step3.success'),
        description: t('step3.locationAdded'),
      });
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/wishlist`] });
      setNewLocation("");
      setNewLocationData(null);
      setNewLocationType("tourist_spot");
    },
    onError: (error) => {
      toast({
        title: t('step3.error'),
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const deleteItemMutation = useMutation({
    mutationFn: async (id: number) => {
      return await apiRequest('DELETE', `/api/trips/${tripId}/wishlist/${id}`);
    },
    onSuccess: () => {
      toast({
        title: t('step3.success'),
        description: t('step3.locationRemoved'),
      });
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/wishlist`] });
    },
    onError: (error) => {
      toast({
        title: t('step3.error'),
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const updateItemMutation = useMutation({
    mutationFn: async ({ itemId, data }: { itemId: number; data: any }) => {
      return await apiRequest('PATCH', `/api/trips/${tripId}/itinerary/${itemId}`, data);
    },
    onSuccess: () => {
      setEditingWishlistId(null);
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

  const getTravelInfoForWishlistItem = (wishlistItemId: number) => {
    if (!itineraryItems || itineraryItems.length === 0) return null;
    
    // Find the itinerary item for this wishlist item
    const itineraryItem = itineraryItems.find(item => item.wishlistItemId === wishlistItemId);
    if (!itineraryItem) return null;
    
    return {
      item: itineraryItem,
      travelTime: itineraryItem.travelTimeFromPrevious || 0,
      transportation: itineraryItem.transportationMethod || "Walk"
    };
  };

  const handleAddLocation = () => {
    if (!newLocation.trim() || !newLocationData) {
      toast({
        title: t('step3.error'),
        description: t('step3.selectValidLocation'),
        variant: "destructive",
      });
      return;
    }

    const wishlistItemData = {
      name: newLocationData.name,
      location: newLocationData.address,
      latitude: newLocationData.latitude.toString(),
      longitude: newLocationData.longitude.toString(),
      type: newLocationType,
      priority: 1,
      estimatedDuration: getEstimatedDuration(newLocationType),
    };

    addItemMutation.mutate(wishlistItemData);
  };

  const getEstimatedDuration = (type: LocationType): number => {
    switch (type) {
      case 'restaurant': return 90;
      case 'tourist_spot': return 120;
      case 'activity': return 180;
      case 'shopping': return 120;
      default: return 120;
    }
  };

  const getTypeIcon = (type: string) => {
    const typeConfig = LOCATION_TYPES.find(t => t.value === type);
    return typeConfig?.icon || 'fas fa-map-marker-alt';
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'tourist_spot': return 'bg-primary/10 text-primary';
      case 'restaurant': return 'bg-secondary/10 text-secondary';
      case 'activity': return 'bg-accent/10 text-accent';
      case 'shopping': return 'bg-purple-100 text-purple-600';
      default: return 'bg-gray-100 text-gray-600';
    }
  };

  const getLocationStats = () => {
    const stats = {
      tourist_spot: 0,
      restaurant: 0,
      activity: 0,
      shopping: 0,
    };

    wishlistItems.forEach(item => {
      if (item.type in stats) {
        stats[item.type as keyof typeof stats]++;
      }
    });

    return stats;
  };

  const stats = getLocationStats();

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
      {/* Wishlist Form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">{t('step3.title')}</CardTitle>
          <p className="text-neutral-500 text-sm">{t('step3.subtitle')}</p>
        </CardHeader>
        <CardContent>
          {/* Add New Location */}
          <div className="mb-6 border border-gray-200 rounded-xl p-4">
            <div className="flex items-center space-x-4 mb-4">
              <div className="w-10 h-10 bg-accent/10 rounded-full flex items-center justify-center">
                <i className="fas fa-plus text-accent"></i>
              </div>
              <div>
                <div className="font-medium">{t('step3.addNewLocation')}</div>
                <div className="text-sm text-neutral-500">{t('step3.addLocationDesc')}</div>
              </div>
            </div>
            <div className="space-y-4">
              <LocationInput
                value={newLocation}
                onChange={setNewLocation}
                onLocationSelect={setNewLocationData}
                placeholder={t('step3.searchPlaceholder')}
                showLocationButton={false}
              />
              <div className="flex space-x-2">
                <Select value={newLocationType} onValueChange={(value: LocationType) => setNewLocationType(value)}>
                  <SelectTrigger className="w-40" data-testid="select-location-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LOCATION_TYPES.map((type) => (
                      <SelectItem key={type.value} value={type.value}>
                        <div className="flex items-center space-x-2">
                          <i className={`${type.icon} text-sm`}></i>
                          <span>{type.label}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button 
                  onClick={handleAddLocation}
                  disabled={addItemMutation.isPending || !newLocation.trim()}
                  className="bg-primary hover:bg-primary/90"
                  data-testid="button-add-location"
                >
                  {addItemMutation.isPending ? (
                    <i className="fas fa-spinner fa-spin"></i>
                  ) : (
                    t('step3.addLocation')
                  )}
                </Button>
              </div>
            </div>
          </div>

          {/* Wishlist Items */}
          <div className="space-y-4 mb-6">
            {wishlistItems.length === 0 ? (
              <div className="text-center py-8 text-neutral-500">
                <i className="fas fa-map-marked-alt text-4xl mb-4 opacity-50"></i>
                <p>{t('step3.noLocations')}</p>
                <p className="text-sm">{t('step3.startAdding')}</p>
              </div>
            ) : (
              wishlistItems.map((item) => (
                <div key={item.id} className="border border-gray-200 rounded-xl p-4 hover:border-primary/30 transition-colors">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-4">
                      <div className={`w-12 h-12 rounded-lg flex items-center justify-center ${getTypeColor(item.type)}`}>
                        <i className={getTypeIcon(item.type)}></i>
                      </div>
                      <div>
                        <div className="font-medium text-neutral-800">{item.name}</div>
                        <div className="text-sm text-neutral-500">
                          {LOCATION_TYPES.find(t => t.value === item.type)?.label} • {item.location}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Button 
                        variant="ghost" 
                        size="sm"
                        className="text-neutral-400 hover:text-neutral-600"
                        data-testid="button-edit-location"
                      >
                        <i className="fas fa-edit"></i>
                      </Button>
                      <Button 
                        variant="ghost" 
                        size="sm"
                        className="text-neutral-400 hover:text-red-500"
                        onClick={() => deleteItemMutation.mutate(item.id)}
                        disabled={deleteItemMutation.isPending}
                        data-testid="button-delete-location"
                      >
                        <i className="fas fa-trash"></i>
                      </Button>
                    </div>
                  </div>
                  
                  {/* Display travel info */}
                  {(() => {
                    const travelInfo = getTravelInfoForWishlistItem(item.id);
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
                            setEditingWishlistId(item.id);
                            setEditTravelTime(travelInfo.travelTime.toString());
                            setEditTransportation(travelInfo.transportation);
                          }}
                          className="flex items-center gap-1 px-2 py-1 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded transition-colors"
                          data-testid={`button-edit-travel-${item.id}`}
                          type="button"
                        >
                          <i className="fas fa-edit"></i>
                          {t('step4.editTravelTime')}
                        </button>
                      </div>
                    );
                  })()}
                </div>
              ))
            )}
          </div>

          {/* Navigation Buttons */}
          <div className="flex space-x-4">
            <Button 
              variant="outline"
              onClick={() => onStepBack(3)}
              className="flex-1"
              data-testid="button-back"
            >
              <i className="fas fa-arrow-left mr-2"></i>
              {t('step3.back')}
            </Button>
            <Button 
              onClick={() => onStepComplete(3)}
              disabled={wishlistItems.length === 0}
              className="flex-1 bg-primary hover:bg-primary/90"
              data-testid="button-optimize"
            >
              <span>{t('step3.optimizeSchedule')}</span>
              <i className="fas fa-magic ml-2"></i>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Wishlist Summary */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('step3.wishlistSummary')}</CardTitle>
        </CardHeader>
        <CardContent>
          {/* Stats */}
          <div className="grid grid-cols-2 gap-4 mb-6">
            <div className="text-center">
              <div className="text-2xl font-bold text-primary">{stats.tourist_spot}</div>
              <div className="text-sm text-neutral-500">{t('step3.touristSpots')}</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold text-secondary">{stats.restaurant}</div>
              <div className="text-sm text-neutral-500">{t('step3.restaurants')}</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold text-accent">{stats.activity}</div>
              <div className="text-sm text-neutral-500">{t('step3.activities')}</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold text-purple-600">{stats.shopping}</div>
              <div className="text-sm text-neutral-500">{t('step3.shopping')}</div>
            </div>
          </div>

          {/* Location Distribution */}
          <div className="mb-6">
            <h4 className="font-medium text-neutral-800 mb-3">{t('step3.totalLocations')}</h4>
            <div className="text-center">
              <div className="text-3xl font-bold text-primary mb-2">{wishlistItems.length}</div>
              <div className="text-sm text-neutral-500">{t('step3.placesToVisit')}</div>
            </div>
          </div>

          {/* Efficiency Tip */}
          {wishlistItems.length > 0 && (
            <div className="bg-gradient-to-r from-accent/5 to-primary/5 rounded-xl p-4 border border-accent/10">
              <div className="flex items-start space-x-3">
                <div className="w-8 h-8 bg-accent/10 rounded-full flex items-center justify-center mt-0.5">
                  <i className="fas fa-lightbulb text-accent text-sm"></i>
                </div>
                <div>
                  <div className="font-medium text-neutral-800 mb-1">{t('step3.readyForOptimization')}</div>
                  <div className="text-sm text-neutral-600">
                    {t('step3.optimizationMessage', { count: wishlistItems.length.toString() })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Travel Time Dialog */}
      <Dialog open={editingWishlistId !== null} onOpenChange={(open) => !open && setEditingWishlistId(null)}>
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
                onClick={() => setEditingWishlistId(null)}
                className="flex-1"
                data-testid="button-cancel-edit-travel"
              >
                {t('btn.cancel')}
              </Button>
              <Button
                onClick={() => {
                  const travelInfo = editingWishlistId !== null ? getTravelInfoForWishlistItem(editingWishlistId) : null;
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
