import {
  pgTable,
  text,
  varchar,
  timestamp,
  jsonb,
  index,
  serial,
  boolean,
  numeric,
  integer,
  date,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { relations } from "drizzle-orm";

// Session storage table.
// (IMPORTANT) This table is mandatory for Replit Auth, don't drop it.
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// User storage table.
// (IMPORTANT) This table is mandatory for Replit Auth, don't drop it.
export const users = pgTable("users", {
  id: varchar("id").primaryKey().notNull(),
  email: varchar("email").unique().notNull(),
  passwordHash: varchar("password_hash"), // For local authentication
  googleId: varchar("google_id").unique(), // For Google OAuth
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const trips = pgTable("trips", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id),
  title: varchar("title").notNull(),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date").notNull(),
  startLocation: varchar("start_location").notNull(),
  startLatitude: numeric("start_latitude").notNull(),
  startLongitude: numeric("start_longitude").notNull(),
  startTime: varchar("start_time"), // HH:MM format
  endLocation: varchar("end_location").notNull(),
  endLatitude: numeric("end_latitude").notNull(),
  endLongitude: numeric("end_longitude").notNull(),
  endTime: varchar("end_time"), // HH:MM format
  status: varchar("status").notNull().default("draft"), // draft, optimized, completed
  optimizationData: jsonb("optimization_data"),
  deletedWishlistItemIds: integer("deleted_wishlist_item_ids").array().default([]),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const accommodations = pgTable("accommodations", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  date: timestamp("date").notNull(),
  name: varchar("name"),
  location: varchar("location"),
  latitude: varchar("latitude"),
  longitude: varchar("longitude"),
  placeId: varchar("place_id"),
  isRecommendation: boolean("is_recommendation").default(false),
  arrivalTime: varchar("arrival_time"), // HH:MM format
  departureTime: varchar("departure_time"), // HH:MM format
  travelTimeToAccommodation: integer("travel_time_to_accommodation").default(0), // Travel time from last activity to accommodation in minutes
  transportationMethodToAccommodation: varchar("transportation_method_to_accommodation"), // Walk, Train, Airplane, Car, Bus
  createdAt: timestamp("created_at").defaultNow(),
});

export const wishlistItems = pgTable("wishlist_items", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  name: varchar("name").notNull(),
  location: varchar("location").notNull(),
  latitude: numeric("latitude").notNull(),
  longitude: numeric("longitude").notNull(),
  type: varchar("type").notNull(), // tourist_spot, restaurant, activity, shopping
  priority: integer("priority").default(1),
  estimatedDuration: integer("estimated_duration"), // in minutes
  createdAt: timestamp("created_at").defaultNow(),
});

export const itineraryItems = pgTable("itinerary_items", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  wishlistItemId: integer("wishlist_item_id").references(() => wishlistItems.id),
  scheduledDate: date("scheduled_date").notNull(), // Changed from timestamp to date
  scheduledTime: varchar("scheduled_time").notNull(),
  duration: integer("duration").notNull(), // in minutes
  travelTimeFromPrevious: integer("travel_time_from_previous").default(0),
  transportationMethod: varchar("transportation_method"), // Walk, Train, Airplane, Car, Bus
  orderIndex: integer("order_index").notNull(),
  notes: text("notes"),
  isManuallyAdded: boolean("is_manually_added").default(false), // Track manually added items
  createdAt: timestamp("created_at").defaultNow(),
});

export const tripShares = pgTable("trip_shares", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  sharedWithUserId: varchar("shared_with_user_id").references(() => users.id),
  shareToken: varchar("share_token").unique(), // for public links
  permission: varchar("permission").notNull(), // view, edit
  createdAt: timestamp("created_at").defaultNow(),
});

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  trips: many(trips),
  tripShares: many(tripShares),
}));

export const tripsRelations = relations(trips, ({ one, many }) => ({
  user: one(users, {
    fields: [trips.userId],
    references: [users.id],
  }),
  accommodations: many(accommodations),
  wishlistItems: many(wishlistItems),
  itineraryItems: many(itineraryItems),
  shares: many(tripShares),
}));

export const accommodationsRelations = relations(accommodations, ({ one }) => ({
  trip: one(trips, {
    fields: [accommodations.tripId],
    references: [trips.id],
  }),
}));

export const wishlistItemsRelations = relations(wishlistItems, ({ one, many }) => ({
  trip: one(trips, {
    fields: [wishlistItems.tripId],
    references: [trips.id],
  }),
  itineraryItems: many(itineraryItems),
}));

export const itineraryItemsRelations = relations(itineraryItems, ({ one }) => ({
  trip: one(trips, {
    fields: [itineraryItems.tripId],
    references: [trips.id],
  }),
  wishlistItem: one(wishlistItems, {
    fields: [itineraryItems.wishlistItemId],
    references: [wishlistItems.id],
  }),
}));

export const tripSharesRelations = relations(tripShares, ({ one }) => ({
  trip: one(trips, {
    fields: [tripShares.tripId],
    references: [trips.id],
  }),
  sharedWithUser: one(users, {
    fields: [tripShares.sharedWithUserId],
    references: [users.id],
  }),
}));

// Insert schemas
export const insertTripSchema = createInsertSchema(trips, {
  startDate: z.union([z.string(), z.date()]).transform((val) => new Date(val)),
  endDate: z.union([z.string(), z.date()]).transform((val) => new Date(val)),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertAccommodationSchema = createInsertSchema(accommodations, {
  date: z.coerce.date(),
}).omit({
  id: true,
  createdAt: true,
});

export const insertWishlistItemSchema = createInsertSchema(wishlistItems).omit({
  id: true,
  createdAt: true,
});

export const insertItineraryItemSchema = createInsertSchema(itineraryItems).omit({
  id: true,
  createdAt: true,
});

export const insertTripShareSchema = createInsertSchema(tripShares).omit({
  id: true,
  createdAt: true,
});

// Types
export type UpsertUser = typeof users.$inferInsert;
export type User = typeof users.$inferSelect;
export type Trip = typeof trips.$inferSelect;
export type InsertTrip = z.infer<typeof insertTripSchema>;
export type Accommodation = typeof accommodations.$inferSelect;
export type InsertAccommodation = z.infer<typeof insertAccommodationSchema>;
export type WishlistItem = typeof wishlistItems.$inferSelect;
export type InsertWishlistItem = z.infer<typeof insertWishlistItemSchema>;
export type ItineraryItem = typeof itineraryItems.$inferSelect;
export type InsertItineraryItem = z.infer<typeof insertItineraryItemSchema>;
export type TripShare = typeof tripShares.$inferSelect;
export type InsertTripShare = z.infer<typeof insertTripShareSchema>;
