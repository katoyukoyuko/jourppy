import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { setupAuth, isAuthenticated } from "./auth";
import { insertTripSchema, insertAccommodationSchema, insertWishlistItemSchema, insertItineraryItemSchema, insertTripShareSchema } from "@shared/schema";
import { googleMapsService } from "./services/googleMaps";
import { openaiService } from "./services/openai";
import { nanoid } from "nanoid";

export async function registerRoutes(app: Express): Promise<Server> {
  // Auth middleware
  await setupAuth(app);

  // Auth routes
  app.get('/api/auth/user', async (req: any, res) => {
    try {
      if (!req.isAuthenticated()) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      // User is already attached by passport
      res.json(req.user);
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  // Trip routes
  app.get("/api/trips", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub;
      const trips = await storage.getTripsByUser(userId);
      res.json(trips);
    } catch (error) {
      console.error("Error fetching trips:", error);
      res.status(500).json({ message: "Failed to fetch trips" });
    }
  });

  app.post("/api/trips", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub;
      const tripData = {
        ...req.body,
        userId,
      };
      const validatedData = insertTripSchema.parse(tripData);
      const newTrip = await storage.createTrip(validatedData);
      res.json(newTrip);
    } catch (error) {
      console.error("Error creating trip:", error);
      res.status(500).json({ message: "Failed to create trip" });
    }
  });

  app.get("/api/trips/:id", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.id);
      const userId = req.user?.claims?.sub;
      const trip = await storage.getTrip(tripId);
      
      if (!trip) {
        return res.status(404).json({ message: "Trip not found" });
      }
      
      // Check if user owns the trip or has access through sharing
      if (trip.userId !== userId) {
        // TODO: Check if user has access through sharing
        return res.status(403).json({ message: "Access denied" });
      }
      
      res.json(trip);
    } catch (error) {
      console.error("Error fetching trip:", error);
      res.status(500).json({ message: "Failed to fetch trip" });
    }
  });

  app.put("/api/trips/:id", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.id);
      const userId = req.user?.claims?.sub;
      const trip = await storage.getTrip(tripId);
      
      if (!trip || trip.userId !== userId) {
        return res.status(404).json({ message: "Trip not found" });
      }
      
      const validatedUpdates = insertTripSchema.partial().parse(req.body);
      const updatedTrip = await storage.updateTrip(tripId, validatedUpdates);
      res.json(updatedTrip);
    } catch (error) {
      console.error("Error updating trip:", error);
      res.status(500).json({ message: "Failed to update trip" });
    }
  });

  app.patch("/api/trips/:id", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.id);
      const userId = req.user?.claims?.sub;
      const trip = await storage.getTrip(tripId);
      
      if (!trip || trip.userId !== userId) {
        return res.status(404).json({ message: "Trip not found" });
      }
      
      const validatedUpdates = insertTripSchema.partial().parse(req.body);
      const updatedTrip = await storage.updateTrip(tripId, validatedUpdates);
      res.json(updatedTrip);
    } catch (error) {
      console.error("Error updating trip:", error);
      res.status(500).json({ message: "Failed to update trip" });
    }
  });

  // Update optimization metadata (final destination travel info)
  app.patch("/api/trips/:id/optimization-metadata", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.id);
      const userId = req.user?.claims?.sub;
      const trip = await storage.getTrip(tripId);
      
      if (!trip || trip.userId !== userId) {
        return res.status(404).json({ message: "Trip not found" });
      }
      
      const { finalDestinationTravelTime, finalDestinationTransportationMethod } = req.body;
      
      // Update optimization metadata
      const currentOptimizationData: any = trip.optimizationData || { metadata: {}, itinerary: [] };
      const updatedOptimizationData = {
        ...currentOptimizationData,
        metadata: {
          ...(currentOptimizationData.metadata || {}),
          finalDestinationTravelTime,
          finalDestinationTransportationMethod,
        }
      };
      
      const updatedTrip = await storage.updateTrip(tripId, { optimizationData: updatedOptimizationData });
      res.json(updatedTrip);
    } catch (error) {
      console.error("Error updating optimization metadata:", error);
      res.status(500).json({ message: "Failed to update optimization metadata" });
    }
  });

  // Accommodation routes
  app.get("/api/trips/:tripId/accommodations", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.tripId);
      const accommodations = await storage.getAccommodationsByTrip(tripId);
      res.json(accommodations);
    } catch (error) {
      console.error("Error fetching accommodations:", error);
      res.status(500).json({ message: "Failed to fetch accommodations" });
    }
  });

  app.post("/api/trips/:tripId/accommodations", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.tripId);
      const accommodationData = insertAccommodationSchema.parse({ ...req.body, tripId });
      const newAccommodation = await storage.createAccommodation(accommodationData);
      res.json(newAccommodation);
    } catch (error) {
      console.error("Error creating accommodation:", error);
      res.status(500).json({ message: "Failed to create accommodation" });
    }
  });

  app.patch("/api/trips/:tripId/accommodations/:id", isAuthenticated, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id);
      const tripId = parseInt(req.params.tripId);
      const userId = req.user?.claims?.sub;
      
      // Verify trip ownership
      const trip = await storage.getTrip(tripId);
      if (!trip || trip.userId !== userId) {
        return res.status(404).json({ message: "Trip not found" });
      }
      
      // Verify accommodation belongs to this trip
      const accommodations = await storage.getAccommodationsByTrip(tripId);
      const accommodation = accommodations.find(acc => acc.id === id);
      if (!accommodation) {
        return res.status(404).json({ message: "Accommodation not found in this trip" });
      }
      
      // Parse and force tripId to match route parameter
      const updates = insertAccommodationSchema.partial().parse({
        ...req.body,
        tripId // Force tripId to prevent reassignment
      });
      
      const updatedAccommodation = await storage.updateAccommodation(id, updates);
      res.json(updatedAccommodation);
    } catch (error) {
      console.error("Error updating accommodation:", error);
      res.status(500).json({ message: "Failed to update accommodation" });
    }
  });

  app.delete("/api/trips/:tripId/accommodations/:id", isAuthenticated, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id);
      const tripId = parseInt(req.params.tripId);
      const userId = req.user?.claims?.sub;
      
      // Verify trip ownership
      const trip = await storage.getTrip(tripId);
      if (!trip || trip.userId !== userId) {
        return res.status(404).json({ message: "Trip not found" });
      }
      
      // Verify accommodation belongs to this trip
      const accommodations = await storage.getAccommodationsByTrip(tripId);
      const accommodation = accommodations.find(acc => acc.id === id);
      if (!accommodation) {
        return res.status(404).json({ message: "Accommodation not found in this trip" });
      }
      
      await storage.deleteAccommodation(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting accommodation:", error);
      res.status(500).json({ message: "Failed to delete accommodation" });
    }
  });

  // Wishlist routes
  app.get("/api/trips/:tripId/wishlist", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.tripId);
      const wishlistItems = await storage.getWishlistItemsByTrip(tripId);
      res.json(wishlistItems);
    } catch (error) {
      console.error("Error fetching wishlist:", error);
      res.status(500).json({ message: "Failed to fetch wishlist" });
    }
  });

  // Wishlist routes
  app.get("/api/trips/:tripId/wishlist", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.tripId);
      const wishlistItems = await storage.getWishlistItemsByTrip(tripId);
      res.json(wishlistItems);
    } catch (error) {
      console.error("Error fetching wishlist items:", error);
      res.status(500).json({ message: "Failed to fetch wishlist items" });
    }
  });

  app.post("/api/trips/:tripId/wishlist", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.tripId);
      const wishlistData = insertWishlistItemSchema.parse({ ...req.body, tripId });
      const newItem = await storage.createWishlistItem(wishlistData);
      res.json(newItem);
    } catch (error) {
      console.error("Error creating wishlist item:", error);
      res.status(500).json({ message: "Failed to create wishlist item" });
    }
  });

  app.delete("/api/trips/:tripId/wishlist/:id", isAuthenticated, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id);
      await storage.deleteWishlistItem(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting wishlist item:", error);
      res.status(500).json({ message: "Failed to delete wishlist item" });
    }
  });

  // Itinerary routes
  app.get("/api/trips/:tripId/itinerary", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.tripId);
      const itineraryItems = await storage.getItineraryItemsByTrip(tripId);
      res.json(itineraryItems);
    } catch (error) {
      console.error("Error fetching itinerary:", error);
      res.status(500).json({ message: "Failed to fetch itinerary" });
    }
  });

  app.patch("/api/trips/:tripId/itinerary/:id", isAuthenticated, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id);
      const { 
        scheduledTime, 
        scheduledDate, 
        duration, 
        travelTimeFromPrevious, 
        transportationMethod,
        orderIndex,
        notes 
      } = req.body;
      
      if (process.env.NODE_ENV === 'development') {
        console.log(`[PATCH /itinerary/${id}] Request body:`, JSON.stringify(req.body, null, 2));
      }
      
      // Build update object with only provided fields
      const updates: any = {};
      if (scheduledTime !== undefined) updates.scheduledTime = scheduledTime;
      if (scheduledDate !== undefined) updates.scheduledDate = scheduledDate; // Keep as string
      if (duration !== undefined) updates.duration = duration;
      if (travelTimeFromPrevious !== undefined) updates.travelTimeFromPrevious = travelTimeFromPrevious;
      if (transportationMethod !== undefined) updates.transportationMethod = transportationMethod;
      if (orderIndex !== undefined) updates.orderIndex = orderIndex;
      if (notes !== undefined) updates.notes = notes;
      
      if (process.env.NODE_ENV === 'development') {
        console.log(`[PATCH /itinerary/${id}] Updates object:`, JSON.stringify(updates, null, 2));
      }
      
      const updatedItem = await storage.updateItineraryItem(id, updates);
      
      if (process.env.NODE_ENV === 'development') {
        console.log(`[PATCH /itinerary/${id}] Updated item:`, JSON.stringify(updatedItem, null, 2));
      }
      
      res.json(updatedItem);
    } catch (error) {
      console.error("Error updating itinerary item:", error);
      res.status(500).json({ message: "Failed to update itinerary item" });
    }
  });

  // Helper function: Convert Date to date string (YYYY-MM-DD)
  // With DATE column type, DB returns strings directly
  const toLocalDateString = (date: Date | string): string => {
    if (typeof date === 'string') {
      return date.split('T')[0];
    }
    // Fallback for Date objects (should not occur with DATE column)
    return date.toISOString().slice(0, 10);
  };

  // Helper function: Convert time string (HH:MM) to minutes since midnight
  const timeToMinutes = (timeStr: string): number => {
    const [hours, minutes] = timeStr.split(':').map(Number);
    return hours * 60 + minutes;
  };
  
  // Helper function: Convert minutes since midnight to time string (HH:MM)
  // Clamps to 23:59 to ensure times stay within the same day
  const minutesToTime = (minutes: number): string => {
    const clampedMinutes = Math.min(minutes, 23 * 60 + 59); // Max 23:59
    const hours = Math.floor(clampedMinutes / 60);
    const mins = clampedMinutes % 60;
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  };
  
  // Helper function: Check if two time ranges overlap
  const timeRangesOverlap = (
    start1: string, duration1: number,
    start2: string, duration2: number
  ): boolean => {
    const start1Min = timeToMinutes(start1);
    const end1Min = start1Min + duration1;
    const start2Min = timeToMinutes(start2);
    const end2Min = start2Min + duration2;
    
    // Ranges overlap if one starts before the other ends
    return start1Min < end2Min && start2Min < end1Min;
  };

  // Create new itinerary item (direct add without wishlist)
  app.post("/api/trips/:tripId/itinerary", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.tripId);
      const {
        name,
        location,
        latitude,
        longitude,
        scheduledDate,
        scheduledTime,
        duration: rawDuration,
        travelTimeFromPrevious,
        transportationMethod,
        orderIndex,
        notes,
        type
      } = req.body;
      
      // Validate and default duration to prevent NaN in overlap calculations
      const duration = rawDuration !== undefined && rawDuration > 0 ? rawDuration : 60; // Default 60 minutes
      
      // Get all existing items for this trip
      const allExistingItems = await storage.getItineraryItemsByTrip(tripId);
      
      // Filter items on the same day as the new item
      const newItemDate = toLocalDateString(scheduledDate);
      const sameDayItems = allExistingItems.filter(item => {
        const itemDate = toLocalDateString(item.scheduledDate);
        return itemDate === newItemDate;
      }).sort((a, b) => timeToMinutes(a.scheduledTime) - timeToMinutes(b.scheduledTime));
      
      // Check for time conflicts and adjust existing items
      let adjustedItems: { id: number; scheduledTime: string }[] = [];
      
      if (sameDayItems.length > 0) {
        const newStartMin = timeToMinutes(scheduledTime);
        const newEndMin = newStartMin + duration;
        
        let currentTime = newEndMin; // Start adjusting from the end of the new item
        let foundConflict = false;
        
        for (let i = 0; i < sameDayItems.length; i++) {
          const item = sameDayItems[i];
          const itemStartMin = timeToMinutes(item.scheduledTime);
          const itemEndMin = itemStartMin + (item.duration || 0);
          
          // Check if this item conflicts with the new item or needs to be shifted
          if (timeRangesOverlap(scheduledTime, duration, item.scheduledTime, item.duration || 0) || foundConflict) {
            foundConflict = true;
            
            // Shift this item to start at currentTime
            const newItemTime = minutesToTime(currentTime);
            adjustedItems.push({
              id: item.id,
              scheduledTime: newItemTime
            });
            
            // Update currentTime for the next item (add buffer time for travel)
            currentTime = currentTime + (item.duration || 0) + (item.travelTimeFromPrevious || 0);
            
            console.log(`[Time Adjustment] Item ${item.id} moved from ${item.scheduledTime} to ${newItemTime}`);
          }
        }
        
        // Apply time adjustments to conflicting items
        for (const adjustment of adjustedItems) {
          await storage.updateItineraryItem(adjustment.id, {
            scheduledTime: adjustment.scheduledTime
          });
        }
      }
      
      // If orderIndex is specified, shift existing items to make room for insertion
      if (orderIndex !== undefined) {
        const itemsToUpdate = allExistingItems.filter(item => item.orderIndex >= orderIndex);
        
        // Shift items with order_index >= insertion point by +1
        for (const item of itemsToUpdate) {
          await storage.updateItineraryItem(item.id, { orderIndex: item.orderIndex + 1 });
        }
      }
      
      // Create a custom wishlist item for this location
      const wishlistItem = await storage.createWishlistItem({
        tripId,
        name,
        location,
        latitude,
        longitude,
        type: type || 'tourist_spot',
        priority: 1,
        estimatedDuration: duration
      });
      
      // Calculate travel time from previous item if not provided
      let calculatedTravelTime = travelTimeFromPrevious || 0;
      let finalTransportMethod = transportationMethod || 'Walk';
      
      if (!travelTimeFromPrevious || travelTimeFromPrevious === 0) {
        // Find the previous item based on orderIndex
        const previousItem = allExistingItems
          .filter(item => item.orderIndex < (orderIndex || 999999))
          .sort((a, b) => b.orderIndex - a.orderIndex)[0];
        
        let fromLocation: { latitude: number; longitude: number } | null = null;
        
        if (previousItem) {
          // Get location from previous wishlist item
          if (previousItem.wishlistItemId) {
            const prevWishlist = await storage.getWishlistItemsByTrip(tripId);
            const prevWishlistItem = prevWishlist.find(w => w.id === previousItem.wishlistItemId);
            if (prevWishlistItem) {
              fromLocation = {
                latitude: Number(prevWishlistItem.latitude),
                longitude: Number(prevWishlistItem.longitude)
              };
            }
          }
        } else {
          // No previous item, check for accommodation on previous day or trip start location
          const trip = await storage.getTrip(tripId);
          const accommodations = await storage.getAccommodationsByTrip(tripId);
          
          // Try to find accommodation on previous day
          const newItemDateObj = new Date(newItemDate);
          const prevDay = new Date(newItemDateObj);
          prevDay.setDate(prevDay.getDate() - 1);
          const prevDayStr = toLocalDateString(prevDay);
          
          const prevAccommodation = accommodations.find(acc => {
            const accDate = toLocalDateString(acc.date);
            return accDate === prevDayStr;
          });
          
          if (prevAccommodation && prevAccommodation.latitude && prevAccommodation.longitude) {
            fromLocation = {
              latitude: Number(prevAccommodation.latitude),
              longitude: Number(prevAccommodation.longitude)
            };
          } else if (trip) {
            // Use trip start location
            fromLocation = {
              latitude: Number(trip.startLatitude),
              longitude: Number(trip.startLongitude)
            };
          }
        }
        
        // Calculate travel time if we have a from location
        if (fromLocation) {
          const { calculateTravelTimeBetweenLocationsWithAPI } = await import('./utils/travelTime');
          const result = await calculateTravelTimeBetweenLocationsWithAPI(
            fromLocation,
            { latitude: Number(latitude), longitude: Number(longitude) },
            finalTransportMethod
          );
          calculatedTravelTime = result.travelTime;
          finalTransportMethod = result.transportMethod;
          console.log(`[Manual Add] Calculated travel time: ${calculatedTravelTime}min (${finalTransportMethod})`);
        }
      }
      
      // Create the itinerary item
      const newItem = await storage.createItineraryItem({
        tripId,
        wishlistItemId: wishlistItem.id,
        scheduledDate, // Keep as string (YYYY-MM-DD)
        scheduledTime,
        duration,
        travelTimeFromPrevious: calculatedTravelTime,
        transportationMethod: finalTransportMethod,
        orderIndex,
        notes,
        isManuallyAdded: true // Mark as manually added
      });
      
      // After creating the new item, recalculate orderIndex for all same-day items
      // to maintain chronological order based on scheduledTime
      const updatedSameDayItems = await storage.getItineraryItemsByTrip(tripId);
      const itemsToReorder = updatedSameDayItems.filter(item => {
        const itemDate = toLocalDateString(item.scheduledDate);
        return itemDate === newItemDate;
      }).sort((a, b) => timeToMinutes(a.scheduledTime) - timeToMinutes(b.scheduledTime));
      
      // Find the base orderIndex from the first item in this day
      // Filter out undefined/null/invalid orderIndex values to prevent NaN from Math.min
      const validOrderIndices = itemsToReorder
        .map(item => item.orderIndex)
        .filter(idx => idx !== undefined && idx !== null && Number.isFinite(idx));
      
      const baseOrderIndex = validOrderIndices.length > 0 ? 
        Math.min(...validOrderIndices) : 
        (orderIndex !== undefined ? orderIndex : 1);
      
      // Reassign orderIndex sequentially based on time order
      for (let i = 0; i < itemsToReorder.length; i++) {
        const correctOrderIndex = baseOrderIndex + i;
        if (itemsToReorder[i].orderIndex !== correctOrderIndex) {
          await storage.updateItineraryItem(itemsToReorder[i].id, {
            orderIndex: correctOrderIndex
          });
          console.log(`[OrderIndex Recalc] Item ${itemsToReorder[i].id} orderIndex: ${itemsToReorder[i].orderIndex} → ${correctOrderIndex}`);
        }
      }
      
      res.json(newItem);
    } catch (error) {
      console.error("Error creating itinerary item:", error);
      res.status(500).json({ message: "Failed to create itinerary item" });
    }
  });
  
  // Reorder multiple itinerary items
  app.patch("/api/trips/:tripId/itinerary/reorder", isAuthenticated, async (req: any, res) => {
    try {
      const { items } = req.body; // Array of { id, orderIndex, scheduledDate }
      
      if (!Array.isArray(items)) {
        return res.status(400).json({ message: "Items must be an array" });
      }
      
      // Update each item's order index (and optionally date)
      const updatePromises = items.map(item => {
        const updates: any = { orderIndex: item.orderIndex };
        if (item.scheduledDate) {
          updates.scheduledDate = item.scheduledDate; // Keep as string (YYYY-MM-DD)
        }
        return storage.updateItineraryItem(item.id, updates);
      });
      
      await Promise.all(updatePromises);
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error reordering itinerary items:", error);
      res.status(500).json({ message: "Failed to reorder itinerary items" });
    }
  });

  app.delete("/api/trips/:tripId/itinerary/:id", isAuthenticated, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id);
      const tripId = parseInt(req.params.tripId);
      
      // Get the item before deletion to track its wishlist ID
      const item = await storage.getItineraryItemById(id);
      
      if (item && item.wishlistItemId) {
        // Add to deleted wishlist IDs to prevent reappearance during re-optimization
        const trip = await storage.getTrip(tripId);
        if (trip) {
          const deletedIds = trip.deletedWishlistItemIds || [];
          if (!deletedIds.includes(item.wishlistItemId)) {
            await storage.updateTrip(tripId, {
              deletedWishlistItemIds: [...deletedIds, item.wishlistItemId],
            });
          }
        }
      }
      
      await storage.deleteItineraryItem(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting itinerary item:", error);
      res.status(500).json({ message: "Failed to delete itinerary item" });
    }
  });

  app.post("/api/trips/:tripId/optimize", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.tripId);
      const trip = await storage.getTrip(tripId);
      const allWishlistItems = await storage.getWishlistItemsByTrip(tripId);
      const accommodations = await storage.getAccommodationsByTrip(tripId);
      
      if (!trip) {
        return res.status(404).json({ message: "Trip not found" });
      }
      
      // Get manually added items before clearing
      const existingItinerary = await storage.getItineraryItemsByTrip(tripId);
      const manuallyAddedItems = existingItinerary.filter(item => item.isManuallyAdded);
      
      // Get wishlist IDs that are already placed manually
      const manuallyPlacedWishlistIds = new Set(
        manuallyAddedItems
          .map(item => item.wishlistItemId)
          .filter((id): id is number => id !== null && id !== undefined)
      );
      
      // Get deleted wishlist IDs from trip
      const deletedWishlistIds = new Set(trip.deletedWishlistItemIds || []);
      
      // Filter wishlist items to exclude manually placed and deleted ones
      const wishlistItems = allWishlistItems.filter(
        item => !manuallyPlacedWishlistIds.has(item.id) && !deletedWishlistIds.has(item.id)
      );
      
      // Build fixed schedule from manually added items
      const wishlistMap = new Map(allWishlistItems.map(item => [item.id, item]));
      const fixedSchedule = manuallyAddedItems.map(item => {
        const wishlist = item.wishlistItemId ? wishlistMap.get(item.wishlistItemId) : null;
        
        return {
          name: wishlist?.name || 'Unknown',
          location: wishlist?.location || 'Unknown',
          scheduledDate: toLocalDateString(item.scheduledDate),
          scheduledTime: item.scheduledTime,
          duration: item.duration
        };
      });
      
      console.log(`[Optimization] Protecting ${manuallyAddedItems.length} manually added items`);
      console.log(`[Optimization] Optimizing ${wishlistItems.length} wishlist items (${allWishlistItems.length - wishlistItems.length} already placed)`);
      
      // Clear existing itinerary (will be restored after optimization)
      await storage.clearItinerary(tripId);
      
      // Generate optimized itinerary using OpenAI (only for unplaced items)
      // AI will avoid the fixed schedule time slots
      const optimizedItinerary = await openaiService.optimizeItinerary({
        trip,
        wishlistItems,
        accommodations,
        fixedSchedule, // Pass manually added items as fixed schedule
      });
      
      // Validate no duplicate wishlist items across the entire trip
      const wishlistIds = optimizedItinerary.items.map(item => item.wishlistItemId);
      const uniqueWishlistIds = new Set(wishlistIds);
      if (wishlistIds.length !== uniqueWishlistIds.size) {
        // Find and remove duplicates, keeping only the first occurrence
        const seenIds = new Set<number>();
        optimizedItinerary.items = optimizedItinerary.items.filter(item => {
          if (seenIds.has(item.wishlistItemId)) {
            console.log(`Removing duplicate wishlist item: ${item.wishlistItemId}`);
            return false;
          }
          seenIds.add(item.wishlistItemId);
          return true;
        });
        console.log('Removed duplicate items from optimized itinerary');
      }
      
      // Validate all items have travelTimeFromPrevious > 0
      const invalidItems = optimizedItinerary.items.filter(
        item => !item.travelTimeFromPrevious || item.travelTimeFromPrevious <= 0
      );
      
      if (invalidItems.length > 0) {
        console.error('Items missing travelTimeFromPrevious:', invalidItems.map(item => ({
          wishlistItemId: item.wishlistItemId,
          scheduledDate: item.scheduledDate,
          travelTimeFromPrevious: item.travelTimeFromPrevious
        })));
        throw new Error('AIの応答が不完全です。一部のアイテムに移動時間が含まれていません。もう一度お試しください。');
      }
      
      // Combine AI-generated and manually added items
      const allItems = [
        ...optimizedItinerary.items.map(item => ({
          ...item,
          isManuallyAdded: false,
          source: 'ai' as const
        })),
        ...manuallyAddedItems.map(item => ({
          wishlistItemId: item.wishlistItemId ?? null, // Preserve null
          scheduledDate: toLocalDateString(item.scheduledDate),
          scheduledTime: item.scheduledTime,
          duration: item.duration,
          travelTimeFromPrevious: item.travelTimeFromPrevious,
          transportationMethod: item.transportationMethod || 'Walk',
          orderIndex: item.orderIndex,
          notes: item.notes || undefined,
          isManuallyAdded: true,
          source: 'manual' as const
        }))
      ];
      
      // Sort by date and time
      allItems.sort((a, b) => {
        const dateA = new Date(`${a.scheduledDate}T${a.scheduledTime}`);
        const dateB = new Date(`${b.scheduledDate}T${b.scheduledTime}`);
        return dateA.getTime() - dateB.getTime();
      });
      
      // Recalculate orderIndex based on chronological order
      allItems.forEach((item, index) => {
        item.orderIndex = index + 1;
      });
      
      console.log(`[Optimization] Merged ${optimizedItinerary.items.length} AI items + ${manuallyAddedItems.length} manual items = ${allItems.length} total`);
      
      // Save all items
      const savedItems = [];
      for (const item of allItems) {
        const savedItem = await storage.createItineraryItem({
          tripId,
          wishlistItemId: item.wishlistItemId,
          scheduledDate: item.scheduledDate, // Keep as string (YYYY-MM-DD)
          scheduledTime: item.scheduledTime,
          duration: item.duration,
          travelTimeFromPrevious: item.travelTimeFromPrevious,
          transportationMethod: item.transportationMethod,
          orderIndex: item.orderIndex,
          notes: item.notes,
          isManuallyAdded: item.isManuallyAdded,
        });
        savedItems.push(savedItem);
      }
      
      // Update trip with optimization data
      await storage.updateTrip(tripId, {
        status: "optimized",
        optimizationData: optimizedItinerary.metadata,
      });
      
      res.json({
        items: savedItems,
        conflicts: optimizedItinerary.conflicts,
        metadata: optimizedItinerary.metadata,
      });
    } catch (error: any) {
      console.error("Error optimizing itinerary:", error);
      
      // Check if it's an OpenAI quota error
      if (error.status === 429 || error.code === 'insufficient_quota') {
        return res.status(429).json({ 
          message: "OpenAI APIのクォータ不足です。APIキーの使用制限を確認してください。",
          code: "QUOTA_EXCEEDED"
        });
      }
      
      // Check if it's a validation error from OpenAI service
      if (error.message && error.message.includes("metadata")) {
        return res.status(500).json({ 
          message: "AIの応答が不完全でした。もう一度お試しください。",
          code: "INCOMPLETE_AI_RESPONSE"
        });
      }
      
      res.status(500).json({ message: "スケジュール最適化に失敗しました。もう一度お試しください。" });
    }
  });

  // Google Places API routes
  app.get("/api/places/autocomplete", async (req, res) => {
    try {
      const { input } = req.query;
      if (!input || typeof input !== 'string') {
        return res.status(400).json({ message: "Input parameter required" });
      }
      
      const suggestions = await googleMapsService.getPlacesAutocomplete(input);
      res.json(suggestions);
    } catch (error) {
      console.error("Error getting place suggestions:", error);
      res.status(500).json({ message: "Failed to get place suggestions" });
    }
  });

  app.get("/api/places/details", async (req, res) => {
    try {
      const { placeId } = req.query;
      if (!placeId || typeof placeId !== 'string') {
        return res.status(400).json({ message: "Place ID required" });
      }
      
      const details = await googleMapsService.getPlaceDetails(placeId);
      res.json(details);
    } catch (error) {
      console.error("Error getting place details:", error);
      res.status(500).json({ message: "Failed to get place details" });
    }
  });

  // Trip sharing routes
  app.post("/api/trips/:tripId/share", isAuthenticated, async (req: any, res) => {
    try {
      const tripId = parseInt(req.params.tripId);
      const userId = req.user?.claims?.sub;
      const trip = await storage.getTrip(tripId);
      
      if (!trip || trip.userId !== userId) {
        return res.status(404).json({ message: "Trip not found" });
      }
      
      const { permission, sharedWithUserId } = req.body;
      const shareToken = nanoid(32);
      
      const shareData = insertTripShareSchema.parse({
        tripId,
        sharedWithUserId: sharedWithUserId || null,
        shareToken,
        permission,
      });
      
      const newShare = await storage.createTripShare(shareData);
      res.json(newShare);
    } catch (error) {
      console.error("Error creating trip share:", error);
      res.status(500).json({ message: "Failed to share trip" });
    }
  });

  app.get("/api/shared/:token", async (req, res) => {
    try {
      const { token } = req.params;
      const trip = await storage.getTripByShareToken(token);
      
      if (!trip) {
        return res.status(404).json({ message: "Shared trip not found" });
      }
      
      res.json(trip);
    } catch (error) {
      console.error("Error fetching shared trip:", error);
      res.status(500).json({ message: "Failed to fetch shared trip" });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
