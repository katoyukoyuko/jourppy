# Design Guidelines: Jourppy Itinerary Editor (Step 4)

## Design Approach

**Reference-Based + System Hybrid**: Drawing from Linear's clean productivity interface, Notion's inline editing patterns, and Airbnb's travel-focused card aesthetics. Primary inspiration: Linear for typography hierarchy and spatial relationships, Notion for editing interactions, Airbnb for destination presentation.

**Design Principles**:
- Immediate editability: Every element should feel clickable/editable on sight
- Visual clarity over decoration: Information hierarchy guides the eye
- Responsive feedback: All interactions provide instant visual confirmation
- Multi-language first: Accommodates variable text lengths gracefully

---

## Color Implementation (Brand Colors)

**Primary Palette**:
- Turquoise: Primary actions, active states, progress indicators, time indicators
- Dark Gray: Primary text, headers, structural elements, sidebar background
- Supporting: White/off-white backgrounds, light gray borders, success green, warning amber

**Application**:
- Active editing states: Turquoise borders/highlights
- Drag handles and reorder indicators: Turquoise accents
- Time-related elements: Turquoise badges/icons
- Primary CTAs: Turquoise backgrounds with white text
- Dark gray: Navigation sidebar, section headers, body text

---

## Typography System

**Font Stack**: Inter for UI elements (via Google Fonts CDN), system fonts as fallback for multi-language support

**Hierarchy**:
- H1 (Page Title): 32px, 700 weight, dark gray
- H2 (Day Headers): 24px, 600 weight, dark gray
- H3 (Location Names): 18px, 600 weight, dark gray
- Body (Descriptions): 15px, 400 weight, medium gray
- Small (Times/Metadata): 13px, 500 weight, dark gray
- Micro (Helper Text): 12px, 400 weight, light gray

---

## Layout System

**Spacing Primitives**: Tailwind units of 2, 3, 4, 6, 8, 12, 16 for consistent rhythm
- Component padding: p-4 to p-6
- Section gaps: space-y-6 to space-y-8
- Card spacing: p-6 internally
- Icon-to-text gaps: gap-3
- Tight groupings: gap-2

**Grid Structure**:
- Sidebar (left): Fixed 280px width, dark gray background
- Main editor area: Flexible, max-w-5xl centered
- Timeline gutter (left of cards): 60px width for visual timeline
- Card width: Full width within constraints, min-width prevents crushing

---

## Core Interface Structure

**Left Sidebar Navigation**:
- Trip overview card (collapsed itinerary, dates, destination count)
- Step indicator (Steps 1-5 with Step 4 highlighted in turquoise)
- Quick actions: "Add Destination", "Optimize Route", "Export PDF"
- Language selector dropdown (bottom)

**Main Editing Canvas**:
- Header bar: Trip title (editable inline), date range, "Save Changes" CTA (turquoise)
- Day-by-day accordion structure with drag handles
- Each day shows: Date header, total duration, activity count, expand/collapse toggle
- Timeline visualization running down left margin with time markers

**Itinerary Card Components** (per destination/activity):
- Drag handle icon (left edge, turquoise on hover)
- Timeline dot connector (visual continuity between cards)
- Location image thumbnail (120px × 80px, rounded corners)
- Location name (H3, inline editable)
- Time range badge (turquoise background, white text, "9:00 AM - 11:00 AM")
- Duration indicator (small, "2h 30min")
- Travel time to next location (collapsed by default, expandable)
- Description text (inline editable, truncated with "Show more")
- Action menu (three-dot kebab): Edit, Duplicate, Delete, Move to different day

---

## Component Library

**Inline Editing States**:
- Default: Text appears static with subtle hover underline
- Hover: Turquoise border outline appears around editable field
- Active editing: Turquoise border, white background, shadow elevation
- Saving: Subtle pulse animation on turquoise border

**Drag-and-Drop Feedback**:
- Drag handle: Six-dot grid icon, dark gray default, turquoise on hover
- Dragging state: Card lifts with strong shadow, 95% opacity, slight rotation (2deg)
- Drop zones: Turquoise dashed border appears between valid drop locations
- Invalid drop: Red border flash on drop zone

**Date/Time Pickers**:
- Click time badge triggers inline picker
- Calendar dropdown: Compact, turquoise highlights for selected dates
- Time scrubber: Visual slider for duration adjustments (turquoise track)
- Duration calculator: Auto-updates travel times when locations reordered

**Add New Location Button**:
- Prominent placement between each day section
- Dashed border card outline, "+" icon centered, turquoise on hover
- Click reveals: Search autocomplete + manual entry option
- Search powered by location API (shows suggestions as cards)

**Visual Feedback Indicators**:
- Unsaved changes: Orange dot next to "Save Changes" button
- Auto-save status: "Saved 2 minutes ago" (small text, fades in/out)
- Optimization suggestions: Subtle turquoise badge "AI suggests reordering" with info icon
- Conflict warnings: Amber background highlight if times overlap

---

## Multi-Language Considerations

**Text Expansion Handling**:
- All containers use min-height, not fixed height
- Button labels: min-width with padding-x to accommodate longer translations
- Cards: Flexible heights, consistent padding regardless of content length
- Navigation items: Truncate with ellipsis if exceeding container, show full text on hover tooltip

**RTL Support Preparation**:
- Use logical properties (start/end vs left/right) in spacing guidelines
- Mirror drag handles and timeline to right side for RTL languages
- Maintain consistent component structure across directions

---

## Animations & Micro-interactions

**Minimal, Purposeful Motion**:
- Card reordering: Smooth 200ms ease-out transition
- Inline edit focus: 150ms border color transition
- Drag lift: 100ms transform + shadow transition
- Save confirmation: Subtle checkmark fade-in (500ms), then fade-out
- Accordion expand/collapse: 300ms height transition with ease-in-out

**No Animations**:
- Avoid parallax, scroll-triggered effects, or decorative animations
- Skip loading spinners unless operation exceeds 2 seconds

---

## Images Section

**Location Thumbnails**: Each itinerary card includes a destination image (120px × 80px)
- Examples: Eiffel Tower for Paris entry, Temple for Kyoto, Beach for coastal locations
- Placement: Left side of each card, aligned with location name
- Treatment: Rounded corners (8px), subtle border, object-fit: cover
- Fallback: Turquoise placeholder with location pin icon if no image available

**Empty State Illustration** (when no itinerary items exist):
- Centered in main canvas area
- Illustration of map/compass (approx 240px × 180px)
- Below image: "Start building your perfect itinerary" heading + CTA button

**No Hero Image**: This is a utility interface, not a marketing page—focus on functional clarity over visual drama.

---

## Accessibility & Interaction Design

- Keyboard navigation: Tab order follows visual hierarchy, Enter to edit, Escape to cancel
- Focus indicators: 3px turquoise outline on all interactive elements
- ARIA labels: All drag handles, edit icons, and action buttons properly labeled
- Color contrast: Ensure turquoise meets WCAG AA against both light and dark backgrounds
- Touch targets: Minimum 44px × 44px for mobile responsiveness
- Screen reader announcements: Confirm actions ("Item moved to Day 2", "Duration updated to 3 hours")