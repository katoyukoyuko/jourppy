import OpenAI from "openai";
import type { Trip, WishlistItem, Accommodation } from "@shared/schema";
import { calculateTravelTimeBetweenLocations, calculateTravelTimeBetweenLocationsWithAPI } from "../utils/travelTime";

// Using GPT-4o-mini by default for cost efficiency (17x cheaper than GPT-4o)
// Can be overridden with OPENAI_MODEL environment variable
const apiKey = process.env.OPENAI_API_KEY || process.env.OPENAI_KEY || process.env.API_KEY;

if (!apiKey) {
  console.warn('OpenAI API key not found. Itinerary optimization will not work.');
}

const openai = apiKey ? new OpenAI({ apiKey }) : null;

interface FixedScheduleItem {
  name: string;
  location: string;
  scheduledDate: string;
  scheduledTime: string;
  duration: number;
}

interface OptimizationInput {
  trip: Trip;
  wishlistItems: WishlistItem[];
  accommodations: Accommodation[];
  fixedSchedule?: FixedScheduleItem[]; // Manually added items to preserve
  
  // Step4 で削除した wishlistItem の ID 一覧
  excludedWishlistIds?: number[];
  // Step4 でユーザーが時間などを手動編集して「固定」した予定
  lockedItineraryItems?: {
    wishlistItemId: number;
    scheduledDate: string;   // "YYYY-MM-DD"
    scheduledTime: string;   // "HH:MM"
    duration: number;        // 分
  }[];
}

interface OptimizedItineraryItem {
  wishlistItemId: number;
  scheduledDate: string;
  scheduledTime: string;
  duration: number;
  travelTimeFromPrevious: number;
  transportationMethod?: string; // Walk, Train, Airplane, Car, Bus
  orderIndex: number;
  notes?: string;
}

interface ScheduleConflict {
  type: 'time_overlap' | 'travel_time_insufficient' | 'location_unreachable';
  severity: 'low' | 'medium' | 'high';
  description: string;
  suggestedFix?: string;
  affectedItems: number[];
}

interface DailyAccommodationTravel {
  date: string; // YYYY-MM-DD
  toAccommodation: number; // Travel time in minutes from last activity to accommodation
}

interface OptimizedItinerary {
  items: OptimizedItineraryItem[];
  conflicts: ScheduleConflict[];
  metadata: {
    totalTravelTime: number;
    efficiencyScore: number;
    optimizationNotes: string[];
    finalDestinationTravelTime: number; // Travel time from last activity to end location (REQUIRED)
    finalDestinationTransportationMethod?: string; // Transportation method to final destination
    dailyAccommodationTravelTimes: DailyAccommodationTravel[]; // Travel time to accommodations (REQUIRED)
  };
}

class OpenAIService {
  async optimizeItinerary(input: OptimizationInput): Promise<OptimizedItinerary> {
    if (!openai) {
      throw new Error('OpenAI API key not configured');
    }

    const {
      trip,
      wishlistItems,
      accommodations,
      fixedSchedule = [],
      excludedWishlistIds = [],
      lockedItineraryItems = [],
    } = input;

    // Filter out excluded wishlist items (deleted by user in Step4)
    const availableWishlistItems = wishlistItems.filter(
      (item) => !excludedWishlistIds.includes(item.id)
    );

    // Calculate trip duration in days
    const startDate = new Date(trip.startDate);
    const endDate = new Date(trip.endDate);
    const durationDays = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));

    const prompt = `
あなたは経路最適化、旅行ロジスティクス、コスト効率の高いスケジューリングに関する深い知識を持つ、専門の旅行プランナーです。

# ルール
下記の条件を加味して全体の移動料金と移動時間の両方の合計が最小になるようにスケジュールを最適化して作成してください。
もし移動時間が45分を超える場合は移動時間を優先、45分未満の場合は移動料金を優先してください。

旅行詳細:
- 開始場所: ${trip.startLocation} (${trip.startLatitude}, ${trip.startLongitude})
- 終了場所: ${trip.endLocation} (${trip.endLatitude}, ${trip.endLongitude})
- 期間: ${durationDays} 日間
- 開始日: ${trip.startDate}
- 終了日: ${trip.endDate}

滞在先（固定 - 変更不可）:
${accommodations.map(acc => `- ${acc.date}: ${acc.name || '未定'} at ${acc.location || '未定'} (${acc.latitude}, ${acc.longitude})`).join('\n')}
注意: 滞在先は予約済みで固定です。最適化の対象ではありません。
下記の訪問希望リストのみを最適化してください。
重要: 各日の最後の活動からその日の滞在先までの移動時間を必ず計算してください。
重要: 活動がない日については、前日の滞在先から当日の滞在先までの移動時間を計算してください。

${fixedSchedule.length > 0 ? `
固定スケジュール（ユーザーが手動で追加した場所 - 変更不可）:
${fixedSchedule.map(item => 
  `- ${item.scheduledDate} ${item.scheduledTime}: ${item.name} at ${item.location} (${item.duration}分)`
).join('\n')}
重要: 上記の固定スケジュールはユーザーが手動で指定したものです。これらの時間帯は絶対に避けてください。
重要: 同じ場所を訪問希望リストに含めないでください。既に訪問予定です。
` : ''}

${lockedItineraryItems.length > 0 ? `
ユーザーがすでに時間を調整済みの「固定予定」は次の通りです（変更してはいけません）:
${lockedItineraryItems.map(item =>
  `- ID ${item.wishlistItemId}: ${item.scheduledDate} ${item.scheduledTime}（${item.duration}分）`
).join('\n')}

重要:
- 上記の固定予定は、日時を絶対に変更してはいけません。
- これらをそのまま残した上で、残りの訪問希望リストを埋める形で最適化してください。
- 固定予定と時間が重なるような新しい予定を入れてはいけません。
` : ''}

訪問希望リスト（最適化対象）:
${availableWishlistItems.map(item => 
  `- ID ${item.id}: ${item.name} (${item.type}) at ${item.location} (${item.latitude}, ${item.longitude})`
).join('\n')}

重要: 上記の各訪問希望地点には固有のIDがあります。各IDは正確に1回のみ使用してください。複数の項目で同じIDを繰り返さないでください。

＜スケジュール作成の基準＞

・日ごとの計画：各日について、開始・終了の具体的な時間を明記してください。

・滞在先と行き先の移動：滞在先と訪問地の間のすべての移動を含める。

・余裕をもった移動：空港や主要駅での移動手続き時間を考慮して、余裕を持つ。

・最終日の逆算：最終日は旅行終了時間と終了場所から逆算してスケジュールを立てる。

・フリータイムの条件：各日のスケジュールに余裕（例：移動・滞在時間に余裕が90分以上ある場合）が認められる場合、フリータイムとして記載してください。

・訪問できない場所：スケジュールに余裕がない場合、訪問できなかった場所は別途『未訪問リスト』としてoptimizationNotesに記載する

・すべての訪問地の「移動時間・滞在時間・次の移動手段」を埋める

＜禁止事項＞
・指定した訪問先以外の観光地、立ち寄り地、食事の提案は一切しないこと。
・各訪問希望地点は旅行全体で1回のみ使用可能（異なる日に重複不可）

＜移動手段の優先順位＞
・公共交通機関（電車、バス）を基本とし、以下の場合は車（タクシー、レンタカーなど）を利用してください。
  1. 公共交通機関の移動時間が通常より著しく長い場合
  2. 目的地への直通ルートが車での移動に限られる場合

＜宿泊について＞
・連泊の優先：同じ地域にいる間は連泊を基本とする。
・新しい滞在先が必要な場合：前後のスケジュールを考慮し、おすすめの宿泊エリアを記載する。おすすめのエリアは利便性を優先して宿泊サイトで検索しやすいエリアにしてください。

＜最適化要件＞
1. 重要: 訪問希望リストの地点のみを最適化してください。滞在先は旅程項目に含めないでください。
2. 重要: 各訪問希望地点は旅行全体で最大1回のみ使用してください。同じ場所を複数の日にスケジュールしないでください。
3. 開始地点: 旅行は${trip.startLocation}から開始します。1日目の最初の活動はこの開始地点からの移動時間を考慮してください。
4. 終了地点: 旅行は${trip.endLocation}で終了します。最終日の最後の活動はこの目的地に到達するための移動時間を考慮してください。
5. 移動コストと移動時間の両方を最小化（45分の基準に基づいて優先順位付け）
6. 近くの場所は可能な限り同じ日にまとめる
7. 異なる場所タイプの一般的な営業時間を考慮する
8. 各活動に適切な時間を確保（レストラン: 1-2時間、観光地: 2-3時間、アクティビティ: 種類により異なる）
9. 移動時間について:
   - あなたが返す travelTimeFromPrevious は参考値で構いません。
   - 最終的な移動時間はサーバ側で別途計算し、上書きされます。
10. 各日の活動をその日の滞在先の近くで終了させ、ホテルへの移動を最小化
11. デフォルトで公共交通機関を使用。必要な場合のみ車を使用（移動手段の優先順位を参照）
12. スケジュールの競合や物流上の問題を特定
13. 経路とコスト最適化に基づく効率スコア（0-100）を提供
14. 交通手段は次のいずれかを使用: "徒歩" (Walk), "電車" (Train), "飛行機" (Airplane), "車" (Car), "バス" (Bus)

＜移動手段の記載ルール＞
・「徒歩」「電車」「飛行機」「車」「バス」のいずれかを記載する。
・車はタクシー、レンタカーなどの利用を含む

Please respond with a JSON object containing the optimized itinerary with the following structure:
{
  "items": [
    {
      "wishlistItemId": number (MUST be unique across all items - use each wishlist ID only once),
      "scheduledDate": "YYYY-MM-DD",
      "scheduledTime": "HH:MM",
      "duration": number (minutes),
      "travelTimeFromPrevious": number (minutes) - OPTIONAL, サーバ側で上書きされるので 0 でも構いません,
      "transportationMethod": "Walk|Train|Airplane|Car|Bus (REQUIRED for every destination)",
      "orderIndex": number,
      "notes": "optional additional scheduling notes"
    }
  ],
  "conflicts": [
    {
      "type": "time_overlap|travel_time_insufficient|location_unreachable",
      "severity": "low|medium|high", 
      "description": "description of the conflict",
      "suggestedFix": "how to resolve this conflict",
      "affectedItems": [wishlistItemIds]
    }
  ],
  "metadata": {
    "totalTravelTime": number (minutes) - REQUIRED,
    "efficiencyScore": number (0-100) - REQUIRED,
    "optimizationNotes": ["note1", "note2", "Unvisited List: location1, location2 (if any)"],
    "finalDestinationTravelTime": number (minutes from last activity to trip end location) - REQUIRED,
    "finalDestinationTransportationMethod": "Walk|Train|Airplane|Car|Bus" - REQUIRED,
    "dailyAccommodationTravelTimes": [
      {
        "date": "YYYY-MM-DD",
        "toAccommodation": number (minutes from last activity to accommodation) - REQUIRED
      }
    ] - REQUIRED for each day with accommodation
  }
}

CRITICAL REQUIREMENTS:
1. Every item MUST include transportationMethod
2. metadata.finalDestinationTravelTime is REQUIRED (参考値で可、サーバ側で上書きされます)
3. metadata.dailyAccommodationTravelTimes is REQUIRED for each day (参考値で可、サーバ側で上書きされます)
4. travelTimeFromPrevious は 0 でも構いません（サーバ側で正確な値に上書きされます）
5. 各訪問希望地点は旅行全体で最大1回のみ使用してください
`;

    try {
      // Use GPT-4o-mini for cost efficiency (17x cheaper than GPT-4o)
      // Can be changed to "gpt-4o" for maximum quality
      const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
      
      const response = await openai.chat.completions.create({
        model,
        messages: [
          {
            role: "system",
            content: "あなたは地理、交通システムに関する深い知識を持つ、専門の旅行最適化AIです。常に要求された構造と正確に一致する有効なJSONで応答してください。移動時間はサーバ側で別途計算されるため、参考値を返すか0を返しても構いません。主な役割は、訪問順序、日程配分、交通手段の選択を最適化することです。"
          },
          {
            role: "user", 
            content: prompt
          }
        ],
        response_format: { type: "json_object" },
        temperature: 0, // Deterministic output for consistent, accurate calculations
      });

      const result = JSON.parse(response.choices[0].message.content || '{}');
      
      // Strict validation - no defaults
      if (!result.items || !Array.isArray(result.items)) {
        throw new Error('Invalid optimization response: missing or invalid items array');
      }

      // CRITICAL: Recalculate all travel times using accurate distance calculations
      // This overrides AI-generated times with deterministic, accurate values
      console.log('Recalculating travel times with accurate distance-based calculations...');
      
      // Sort items by date and time to process in chronological order
      const sortedItems = [...result.items].sort((a, b) => {
        const dateTimeA = new Date(`${a.scheduledDate}T${a.scheduledTime}`);
        const dateTimeB = new Date(`${b.scheduledDate}T${b.scheduledTime}`);
        return dateTimeA.getTime() - dateTimeB.getTime();
      });

      // Group accommodations and wishlist items by ID for quick lookup
      const accommodationMap = new Map(accommodations.map(acc => [acc.id, acc]));
      const wishlistMap = new Map(wishlistItems.map(item => [item.id, item]));

      // Track previous location for each day
      let previousLocation: { latitude: number; longitude: number } | null = null;
      let currentDate: string | null = null;

      for (const item of sortedItems) {
        const wishlistItem = wishlistMap.get(item.wishlistItemId);
        if (!wishlistItem) {
          console.warn(`Wishlist item ${item.wishlistItemId} not found`);
          continue;
        }

        // Determine the starting location for this item
        let fromLocation: { latitude: number; longitude: number };

        // Check if this is a new day
        if (item.scheduledDate !== currentDate) {
          currentDate = item.scheduledDate;
          
          // For first item of the day, check if there's accommodation for previous day
          const currentDateObj = new Date(item.scheduledDate);
          const prevDayDate = new Date(currentDateObj);
          prevDayDate.setDate(prevDayDate.getDate() - 1);
          const prevDayDateStr = prevDayDate.toISOString().split('T')[0];
          
          const prevDayAccommodation = accommodations.find(acc => {
            const accDate = new Date(acc.date);
            return accDate.toISOString().split('T')[0] === prevDayDateStr;
          });
          
          if (prevDayAccommodation && prevDayAccommodation.latitude && prevDayAccommodation.longitude) {
            // Start from previous day's accommodation
            fromLocation = {
              latitude: parseFloat(prevDayAccommodation.latitude),
              longitude: parseFloat(prevDayAccommodation.longitude),
            };
          } else if (previousLocation) {
            // Use last activity from previous day
            fromLocation = previousLocation;
          } else {
            // First day, first item - start from trip start location
            fromLocation = {
              latitude: parseFloat(trip.startLatitude),
              longitude: parseFloat(trip.startLongitude),
            };
          }
        } else {
          // Same day - use previous activity location
          if (previousLocation) {
            fromLocation = previousLocation;
          } else {
            // First item of first day
            fromLocation = {
              latitude: parseFloat(trip.startLatitude),
              longitude: parseFloat(trip.startLongitude),
            };
          }
        }

        // Calculate accurate travel time from previous location using Google Distance Matrix API
        const toLocation = {
          latitude: parseFloat(wishlistItem.latitude),
          longitude: parseFloat(wishlistItem.longitude),
        };

        const { travelTime, transportMethod, source } = await calculateTravelTimeBetweenLocationsWithAPI(
          fromLocation,
          toLocation,
          item.transportationMethod // Use AI's suggested method if available, or auto-determine
        );

        // Override AI's travel time with accurate calculation
        const originalTravelTime = item.travelTimeFromPrevious;
        item.travelTimeFromPrevious = travelTime;
        item.transportationMethod = transportMethod;

        console.log(`Item ${item.wishlistItemId}: ${originalTravelTime}min → ${travelTime}min (${transportMethod}) [${source}]`);

        // Update previous location for next iteration
        previousLocation = toLocation;
      }

      // Recalculate metadata travel times
      let totalTravelTime = 0;
      const recalculatedDailyTimes: DailyAccommodationTravel[] = [];

      // Group items by date
      const itemsByDate = new Map<string, typeof sortedItems>();
      for (const item of sortedItems) {
        if (!itemsByDate.has(item.scheduledDate)) {
          itemsByDate.set(item.scheduledDate, []);
        }
        itemsByDate.get(item.scheduledDate)!.push(item);
      }

      // Generate all dates in the trip range
      const startDate = new Date(trip.startDate);
      const endDate = new Date(trip.endDate);
      const allDates: string[] = [];
      
      for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
        allDates.push(d.toISOString().split('T')[0]);
      }

      // Track the last location (either activity or accommodation)
      let lastKnownLocation: { latitude: number; longitude: number } | null = null;

      // Calculate daily accommodation travel times for ALL days (including rest days)
      for (const date of allDates) {
        const items = itemsByDate.get(date) || [];
        const accommodation = accommodations.find(acc => {
          const accDate = new Date(acc.date);
          return accDate.toISOString().split('T')[0] === date;
        });

        // Determine the starting location for this day
        let fromLocation: { latitude: number; longitude: number } | null = null;

        if (items.length > 0) {
          // Day has activities - calculate from last activity to accommodation
          const lastItem = items[items.length - 1];
          const lastWishlist = wishlistMap.get(lastItem.wishlistItemId);
          
          if (lastWishlist) {
            fromLocation = {
              latitude: parseFloat(lastWishlist.latitude),
              longitude: parseFloat(lastWishlist.longitude),
            };
            // Update last known location
            lastKnownLocation = fromLocation;
          }

          // Add travel times for all activities on this day
          for (const item of items) {
            totalTravelTime += item.travelTimeFromPrevious;
          }
        } else if (lastKnownLocation) {
          // Day has no activities (rest day) - calculate from last known location to accommodation
          fromLocation = lastKnownLocation;
        } else {
          // First day with no activities - start from trip start location
          fromLocation = {
            latitude: parseFloat(trip.startLatitude),
            longitude: parseFloat(trip.startLongitude),
          };
        }

        // Calculate travel to accommodation if both locations are available
        if (fromLocation && accommodation && accommodation.latitude && accommodation.longitude) {
          const toAccommodation = {
            latitude: parseFloat(accommodation.latitude),
            longitude: parseFloat(accommodation.longitude),
          };

          const { travelTime } = await calculateTravelTimeBetweenLocationsWithAPI(
            fromLocation,
            toAccommodation
          );

          recalculatedDailyTimes.push({
            date,
            toAccommodation: travelTime,
          });

          totalTravelTime += travelTime;

          // Update last known location to this accommodation
          lastKnownLocation = toAccommodation;
        } else if (accommodation && accommodation.latitude && accommodation.longitude) {
          // No previous location, but accommodation exists - update last known location
          lastKnownLocation = {
            latitude: parseFloat(accommodation.latitude),
            longitude: parseFloat(accommodation.longitude),
          };
        }
      }

      // Calculate final destination travel time from last known location
      // (either last activity or last accommodation)
      if (lastKnownLocation) {
        const { travelTime, transportMethod } = await calculateTravelTimeBetweenLocationsWithAPI(
          lastKnownLocation,
          { latitude: parseFloat(trip.endLatitude), longitude: parseFloat(trip.endLongitude) }
        );

        result.metadata.finalDestinationTravelTime = travelTime;
        result.metadata.finalDestinationTransportationMethod = transportMethod;
        totalTravelTime += travelTime;
        console.log(`Final destination travel time: ${travelTime}min via ${transportMethod} (from last known location)`);
      } else if (sortedItems.length > 0) {
        // Fallback: use last activity if lastKnownLocation is somehow null
        const lastItem = sortedItems[sortedItems.length - 1];
        const lastWishlist = wishlistMap.get(lastItem.wishlistItemId);
        
        if (lastWishlist) {
          const { travelTime, transportMethod } = await calculateTravelTimeBetweenLocationsWithAPI(
            { latitude: parseFloat(lastWishlist.latitude), longitude: parseFloat(lastWishlist.longitude) },
            { latitude: parseFloat(trip.endLatitude), longitude: parseFloat(trip.endLongitude) }
          );

          result.metadata.finalDestinationTravelTime = travelTime;
          result.metadata.finalDestinationTransportationMethod = transportMethod;
          totalTravelTime += travelTime;
          console.log(`Final destination travel time: ${travelTime}min via ${transportMethod} (from last activity)`);
        }
      }

      // Update metadata with recalculated values
      result.metadata.totalTravelTime = totalTravelTime;
      result.metadata.dailyAccommodationTravelTimes = recalculatedDailyTimes;

      console.log(`Total travel time recalculated: ${totalTravelTime}min`);


      if (!result.conflicts || !Array.isArray(result.conflicts)) {
        result.conflicts = [];
      }

      if (!result.metadata) {
        throw new Error('Invalid optimization response: missing metadata object');
      }

      // Validate required metadata fields
      if (typeof result.metadata.totalTravelTime !== 'number') {
        throw new Error('Invalid optimization response: metadata.totalTravelTime is required');
      }

      if (typeof result.metadata.efficiencyScore !== 'number') {
        throw new Error('Invalid optimization response: metadata.efficiencyScore is required');
      }

      if (typeof result.metadata.finalDestinationTravelTime !== 'number') {
        throw new Error('Invalid optimization response: metadata.finalDestinationTravelTime is required');
      }

      if (!Array.isArray(result.metadata.dailyAccommodationTravelTimes)) {
        throw new Error('Invalid optimization response: metadata.dailyAccommodationTravelTimes is required');
      }

      // Validate each item has required fields
      for (const item of result.items) {
        if (typeof item.travelTimeFromPrevious !== 'number' || item.travelTimeFromPrevious <= 0) {
          throw new Error(`Invalid optimization response: item ${item.wishlistItemId} has invalid travelTimeFromPrevious (${item.travelTimeFromPrevious}). Must be > 0.`);
        }
        if (!item.transportationMethod) {
          throw new Error(`Invalid optimization response: item ${item.wishlistItemId} missing transportationMethod`);
        }
      }

      return result as OptimizedItinerary;

    } catch (error) {
      console.error('Error optimizing itinerary:', error);
      // Re-throw the error without providing a fallback
      // The frontend should handle this and prompt the user to retry
      throw error;
    }
  }

  async detectScheduleConflicts(itineraryItems: OptimizedItineraryItem[]): Promise<ScheduleConflict[]> {
    const conflicts: ScheduleConflict[] = [];
    
    // Sort items by date and time
    const sortedItems = [...itineraryItems].sort((a, b) => {
      const dateTimeA = new Date(`${a.scheduledDate}T${a.scheduledTime}`);
      const dateTimeB = new Date(`${b.scheduledDate}T${b.scheduledTime}`);
      return dateTimeA.getTime() - dateTimeB.getTime();
    });

    for (let i = 0; i < sortedItems.length - 1; i++) {
      const current = sortedItems[i];
      const next = sortedItems[i + 1];
      
      const currentEnd = new Date(`${current.scheduledDate}T${current.scheduledTime}`);
      currentEnd.setMinutes(currentEnd.getMinutes() + current.duration);
      
      const nextStart = new Date(`${next.scheduledDate}T${next.scheduledTime}`);
      nextStart.setMinutes(nextStart.getMinutes() - next.travelTimeFromPrevious);

      // Check for time overlap
      if (currentEnd > nextStart) {
        conflicts.push({
          type: 'time_overlap',
          severity: 'high',
          description: `Activity ${current.wishlistItemId} ends after activity ${next.wishlistItemId} should start`,
          suggestedFix: 'Adjust timing or reduce activity duration',
          affectedItems: [current.wishlistItemId, next.wishlistItemId]
        });
      }

      // Check for insufficient travel time (if travel time seems too short)
      const timeBetween = (nextStart.getTime() - currentEnd.getTime()) / (1000 * 60);
      if (timeBetween < next.travelTimeFromPrevious && next.travelTimeFromPrevious > 0) {
        conflicts.push({
          type: 'travel_time_insufficient',
          severity: 'medium', 
          description: `Insufficient travel time between activities ${current.wishlistItemId} and ${next.wishlistItemId}`,
          suggestedFix: 'Increase travel time or reschedule activities',
          affectedItems: [current.wishlistItemId, next.wishlistItemId]
        });
      }
    }

    return conflicts;
  }
}

export const openaiService = new OpenAIService();
