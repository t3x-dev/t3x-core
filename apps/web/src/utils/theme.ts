/**
 * T3X Design System - Theme Tokens
 *
 * Token Authority: This file is Priority 2 (Mapping Layer).
 * It MUST only reference CSS variables or Tailwind tokens.
 * Final truth for runtime values lives in globals.css (Priority 1).
 * See: frontend-art-template.md §1.0
 *
 * Graphite is the one T3X color. See docs/design.md, Color and tokens.
 */

// =============================================================================
// GLASS COMPOSABLE CLASSES (Adaptive: Light + Dark)
// =============================================================================

/**
 * Glass-morphism class helpers.
 * Consume CSS variables from the four-layer surface system.
 * Light mode: opaque surfaces, no blur, subtle shadows.
 * Dark mode: semi-transparent surfaces, backdrop blur, glass effect.
 */
export const glass = {
  /** Panel layer — semi-transparent + blur + border */
  panelBase:
    'bg-[var(--surface-panel)] backdrop-blur-[var(--fx-blur-panel)] border border-[var(--stroke-default)]',
  /** Card layer — semi-transparent + blur + border */
  cardBase:
    'bg-[var(--surface-card)] backdrop-blur-[var(--fx-blur-card)] border border-[var(--stroke-default)]',
  /** Node-specific card — no blur (performance), alpha + shadow only */
  cardNode: 'bg-[var(--surface-card)] border border-[var(--stroke-default)]',
  /** Elevated layer — popovers, dropdowns */
  elevatedBase: 'bg-[var(--surface-elevated)] border border-[var(--stroke-strong)]',
  /** Inset highlight — top bright / bottom dark edge */
  highlight: 'shadow-[var(--fx-highlight-inset)]',
  /** Hover effect — shadow lift + background brighten */
  hover: 'hover:shadow-[var(--fx-shadow-hover)] hover:bg-[var(--hover-bg)]',
  /** Focus ring */
  focus: 'focus-visible:ring-1 focus-visible:ring-[var(--ring)]/50',
  /** Reading surface — reduced blur, higher opacity, for text-dense areas (Diff, Output) */
  reading:
    'bg-[var(--glass-bg-reading)] backdrop-blur-[var(--glass-blur-reading)] border border-[var(--stroke-strong)] shadow-[var(--shadow-reading)]',
  /** Reading surface soft — slightly more transparent, for secondary text areas */
  readingSoft:
    'bg-[var(--glass-bg-reading-soft)] backdrop-blur-[var(--glass-blur-reading)] border border-[var(--stroke-default)] shadow-[var(--shadow-reading)]',
} as const;

// =============================================================================
// SPACING — Semantic layout rhythm helpers
// =============================================================================

export const spacing = {
  /** Page-level padding — 24px */
  page: 'p-[var(--space-page)]',
  pagePx: 'px-[var(--space-page)]',
  pagePy: 'py-[var(--space-page)]',
  /** Between major sections — 24px */
  section: 'gap-[var(--space-section)]',
  sectionMb: 'mb-[var(--space-section)]',
  sectionMt: 'mt-[var(--space-section)]',
  /** Between related items — 16px */
  group: 'gap-[var(--space-group)]',
  groupMb: 'mb-[var(--space-group)]',
  /** Between tightly coupled elements — 8px */
  item: 'gap-[var(--space-item)]',
  itemMb: 'mb-[var(--space-item)]',
} as const;

// =============================================================================
// ELEVATION — Interactive shadow states
// =============================================================================

export const elevation = {
  /** Flat — no shadow */
  flat: 'elevation-0',
  /** Resting card — subtle shadow */
  card: 'elevation-1',
  /** Raised — hovered/active card */
  raised: 'elevation-2',
  /** Floating — popovers, dropdowns */
  floating: 'elevation-3',
  /** Hover lift pattern — card goes from 1 → 2 on hover */
  cardHover: 'elevation-1 elevation-hover',
} as const;

// =============================================================================
// TONE GLOW (Dark Mode — shadow only, never bg)
// =============================================================================

export const toneGlow = {
  commit: '0 0 12px oklch(0.65 0.15 260 / 10%)',
  pending: '0 0 12px oklch(0.70 0.14 55 / 10%)',
  branch: '0 0 12px oklch(0.70 0.12 80 / 10%)',
  leaf: '0 0 12px oklch(0.65 0.14 155 / 10%)',
} as const;
