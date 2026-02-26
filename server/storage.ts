import {
  users,
  trips,
  accommodations,
  wishlistItems,
  itineraryItems,
  tripShares,
  type User,
  type UpsertUser,
  type Trip,
  type InsertTrip,
  type Accommodation,
  type InsertAccommodation,
  type WishlistItem,
  type InsertWishlistItem,
  type ItineraryItem,
  type InsertItineraryItem,
  type TripShare,
  type InsertTripShare,
} from "@shared/schema";
import { db } from "./db";
import { eq, and, desc } from "drizzle-orm";

// Interface for storage operations
export interface IStorage {
  // User operations
  // (IMPORTANT) these user operations are mandatory for Replit Auth.
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: Partial<User>): Promise<User>;
  updateUser(id: string, updates: Partial<User>): Promise<User>;
  upsertUser(user: UpsertUser): Promise<User>;
  
  // Trip operations
  createTrip(trip: InsertTrip): Promise<Trip>;
  getTrip(id: number): Promise<Trip | undefined>;
  getTripsByUser(userId: string): Promise<Trip[]>;
  updateTrip(id: number, updates: Partial<InsertTrip>): Promise<Trip>;
  deleteTrip(id: number): Promise<void>;
  
  // Accommodation operations
  createAccommodation(accommodation: InsertAccommodation): Promise<Accommodation>;
  getAccommodationsByTrip(tripId: number): Promise<Accommodation[]>;
  updateAccommodation(id: number, updates: Partial<InsertAccommodation>): Promise<Accommodation>;
  deleteAccommodation(id: number): Promise<void>;
  
  // Wishlist operations
  createWishlistItem(item: InsertWishlistItem): Promise<WishlistItem>;
  getWishlistItemsByTrip(tripId: number): Promise<WishlistItem[]>;
  updateWishlistItem(id: number, updates: Partial<InsertWishlistItem>): Promise<WishlistItem>;
  deleteWishlistItem(id: number): Promise<void>;
  
  // Itinerary operations
  createItineraryItem(item: InsertItineraryItem): Promise<ItineraryItem>;
  getItineraryItemById(id: number): Promise<ItineraryItem | undefined>;
  getItineraryItemsByTrip(tripId: number): Promise<ItineraryItem[]>;
  updateItineraryItem(id: number, updates: Partial<InsertItineraryItem>): Promise<ItineraryItem>;
  deleteItineraryItem(id: number): Promise<void>;
  clearItinerary(tripId: number): Promise<void>;
  
  // Sharing operations
  createTripShare(share: InsertTripShare): Promise<TripShare>;
  getTripShares(tripId: number): Promise<TripShare[]>;
  getTripByShareToken(token: string): Promise<Trip | undefined>;
  deleteTripShare(id: number): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  // User operations
  // (IMPORTANT) these user operations are mandatory for Replit Auth.
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  }

  async createUser(userData: Partial<User>): Promise<User> {
    const id = userData.id || `user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const [user] = await db
      .insert(users)
      .values({
        id,
        email: userData.email!,
        passwordHash: userData.passwordHash,
        googleId: userData.googleId,
        firstName: userData.firstName,
        lastName: userData.lastName,
        profileImageUrl: userData.profileImageUrl,
      })
      .returning();
    return user;
  }

  async updateUser(id: string, updates: Partial<User>): Promise<User> {
    const [user] = await db
      .update(users)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();
    return user;
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    // Use onConflictDoUpdate to handle upsert by ID
    const [user] = await db
      .insert(users)
      .values(userData)
      .onConflictDoUpdate({
        target: users.id,
        set: {
          email: userData.email,
          firstName: userData.firstName,
          lastName: userData.lastName,
          updatedAt: new Date(),
        },
      })
      .returning();
    return user;
  }
  
  // Trip operations
  async createTrip(trip: InsertTrip): Promise<Trip> {
    const [newTrip] = await db.insert(trips).values(trip).returning();
    return newTrip;
  }
  
  async getTrip(id: number): Promise<Trip | undefined> {
    const [trip] = await db.select().from(trips).where(eq(trips.id, id));
    return trip;
  }
  
  async getTripsByUser(userId: string): Promise<Trip[]> {
    return await db
      .select()
      .from(trips)
      .where(eq(trips.userId, userId))
      .orderBy(desc(trips.createdAt));
  }
  
  async updateTrip(id: number, updates: Partial<InsertTrip>): Promise<Trip> {
    const [trip] = await db
      .update(trips)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(trips.id, id))
      .returning();
    return trip;
  }
  
  async deleteTrip(id: number): Promise<void> {
    await db.delete(trips).where(eq(trips.id, id));
  }
  
  // Accommodation operations
  async createAccommodation(accommodation: InsertAccommodation): Promise<Accommodation> {
    const [newAccommodation] = await db
      .insert(accommodations)
      .values(accommodation)
      .returning();
    return newAccommodation;
  }
  
  async getAccommodationsByTrip(tripId: number): Promise<Accommodation[]> {
    return await db
      .select()
      .from(accommodations)
      .where(eq(accommodations.tripId, tripId));
  }
  
  async updateAccommodation(id: number, updates: Partial<InsertAccommodation>): Promise<Accommodation> {
    const [accommodation] = await db
      .update(accommodations)
      .set(updates)
      .where(eq(accommodations.id, id))
      .returning();
    return accommodation;
  }
  
  async deleteAccommodation(id: number): Promise<void> {
    await db.delete(accommodations).where(eq(accommodations.id, id));
  }
  
  // Wishlist operations
  async createWishlistItem(item: InsertWishlistItem): Promise<WishlistItem> {
    const [newItem] = await db.insert(wishlistItems).values(item).returning();
    return newItem;
  }
  
  async getWishlistItemsByTrip(tripId: number): Promise<WishlistItem[]> {
    return await db
      .select()
      .from(wishlistItems)
      .where(eq(wishlistItems.tripId, tripId));
  }
  
  async updateWishlistItem(id: number, updates: Partial<InsertWishlistItem>): Promise<WishlistItem> {
    const [item] = await db
      .update(wishlistItems)
      .set(updates)
      .where(eq(wishlistItems.id, id))
      .returning();
    return item;
  }
  
  async deleteWishlistItem(id: number): Promise<void> {
    await db.delete(wishlistItems).where(eq(wishlistItems.id, id));
  }
  
  // Itinerary operations
  async createItineraryItem(item: InsertItineraryItem): Promise<ItineraryItem> {
    const [newItem] = await db.insert(itineraryItems).values(item).returning();
    return newItem;
  }
  
  async getItineraryItemById(id: number): Promise<ItineraryItem | undefined> {
    const [item] = await db
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.id, id));
    return item;
  }
  
  async getItineraryItemsByTrip(tripId: number): Promise<ItineraryItem[]> {
    return await db
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId));
  }
  
  async updateItineraryItem(id: number, updates: Partial<InsertItineraryItem>): Promise<ItineraryItem> {
    const [item] = await db
      .update(itineraryItems)
      .set(updates)
      .where(eq(itineraryItems.id, id))
      .returning();
    return item;
  }
  
  async deleteItineraryItem(id: number): Promise<void> {
    await db.delete(itineraryItems).where(eq(itineraryItems.id, id));
  }
  
  async clearItinerary(tripId: number): Promise<void> {
    await db.delete(itineraryItems).where(eq(itineraryItems.tripId, tripId));
  }
  
  // Sharing operations
  async createTripShare(share: InsertTripShare): Promise<TripShare> {
    const [newShare] = await db.insert(tripShares).values(share).returning();
    return newShare;
  }
  
  async getTripShares(tripId: number): Promise<TripShare[]> {
    return await db.select().from(tripShares).where(eq(tripShares.tripId, tripId));
  }
  
  async getTripByShareToken(token: string): Promise<Trip | undefined> {
    const [share] = await db
      .select()
      .from(tripShares)
      .innerJoin(trips, eq(tripShares.tripId, trips.id))
      .where(eq(tripShares.shareToken, token));
    return share?.trips;
  }
  
  async deleteTripShare(id: number): Promise<void> {
    await db.delete(tripShares).where(eq(tripShares.id, id));
  }
}

export const storage = new DatabaseStorage();
