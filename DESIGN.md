---
version: 2.2
name: Flipverse-Design-System
description: Light-first tactile SaaS design system for Flipverse — temperature-locked 214°–226° Cool Electric Blue (#0145F2) & Slate system, WCAG AA contrast-verified semantic status ramps, sharp 6px/4px geometry, Plus Jakarta Sans / DM Sans / JetBrains Mono typography, 1.75px animated Lucide icons, .fv-shimmer skeletons, and calibrated motion/react spring physics.
colors:
  primary: "#0145F2"
  primary-hover: "#0035C0"
  primary-active: "#002CA3"
  primary-soft: "#EEF3FF"
  primary-tint: "#E0E8FF"
  primary-border: "#D6E2FF"
  canvas: "#EDF1F5"
  surface: "#FFFFFF"
  surface-subtle: "#F8FAFC"
  surface-inverse: "#0F172A"
  ink: "#0A1128"
  ink-strong: "#0F172A"
  ink-secondary: "#475569"
  ink-muted: "#5A657D"
  ink-subtle: "#94A3B8"
  hairline: "#E2E8F0"
  hairline-alt: "#DCE3EC"
  success: "#047857"
  success-accent: "#059669"
  success-soft: "#ECFDF5"
  success-border: "#A7F3D0"
  warning: "#B45309"
  warning-accent: "#D97706"
  warning-soft: "#FFFBEB"
  warning-border: "#FDE68A"
  danger: "#E11D48"
  danger-hover: "#BE123C"
  danger-soft: "#FFF1F2"
  danger-border: "#FECDD3"
typography:
  heading:
    fontFamily: "'Plus Jakarta Sans', 'DM Sans', system-ui, sans-serif"
    fontWeight: 700
  body:
    fontFamily: "'DM Sans', system-ui, -apple-system, sans-serif"
    fontFeatureSettings: '"cv02", "cv03", "cv04", "cv11"'
  mono:
    fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace"
  numeric:
    fontVariantNumeric: "tabular-nums"
radii:
  control: "0.375rem" # 6px — rounded-lg (cards, modals, drawers, buttons, inputs, popovers)
  option: "0.25rem"   # 4px — rounded-md / rounded (menu rows, badges, inline chips, inner wells)
  pill: "9999px"      # rounded-full (circular status dots, avatars, toggles, circular icon wells only)
elevation:
  card: "0 1px 3px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04)"
  popover: "0 14px 34px -8px rgba(15, 23, 42, 0.14), 0 4px 12px -4px rgba(15, 23, 42, 0.06)"
  modal: "0 24px 60px -15px rgba(15, 23, 42, 0.22)"
  cta: "0 1px 2px rgba(1, 69, 242, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)"
zIndex:
  base: 0
  sticky: 10
  overlay: 20
  toolbar: 30
  floating: 40
  modal: 50
  portal: 120
motion:
  icon-spring: { type: "spring", stiffness: 340, damping: 24, mass: 0.7 }
  popover-spring: { type: "spring", stiffness: 420, damping: 28, mass: 0.7 }
  drawer-spring: { type: "spring", stiffness: 380, damping: 34 }
  reduced-motion: "Root <MotionConfig reducedMotion=\"user\"> + useReducedMotion() + @media (prefers-reduced-motion: reduce)."
---

# Flipverse Design System (`DESIGN.md`)

This document is the **single source of truth** for Flipverse frontend architecture, visual tokens, component primitives, loading skeletons, and motion choreography. Read it before designing, creating, or refactoring any component, page, modal, or Tailwind class list.

---

## 1. Visual Philosophy & Surface Hierarchy

Flipverse is built on a **Light-First Tactile SaaS Aesthetic** inspired by physical paper, crisp editorial typography, and precision publishing tools:

- **Canvas Cloud (`#EDF1F5`):** Application background and recessed reader/preview stages.
- **Elevated Surface (`#FFFFFF`):** Primary cards, modals, forms, tables, and popovers separated by `1px` hairline borders rather than heavy drop shadows.
- **Subtle Surface (`#F8FAFC`):** Table headers, accordion sub-bars, secondary toolbars, and inactive segmented tracks.
- **Soft Electric Tint (`#EEF3FF` / `#E0E8FF`):** Selected rows, active tabs, badge chips, and secondary CTA fills.
- **Transient Inverse Utility (`#0F172A`):** Reserved strictly for ephemeral floating docks (such as the dashboard bulk-selection action bar) with `#FFFFFF` primary text and `#CBD5E1` secondary labels. Never introduce a dark theme or `dark:` mode.

---

## 2. Three-Layer Token Architecture

Tokens follow a **Primitive → Semantic → Component** pipeline in [frontend/src/index.css](file:///Users/abby/Flipbook/frontend/src/index.css) and [frontend/tailwind.config.js](file:///Users/abby/Flipbook/frontend/tailwind.config.js):
- **Layer 1 (Primitives):** `--fv-blue-*`, `--fv-slate-*`, `--fv-navy-950`, `--fv-emerald-600`, `--fv-amber-600`, `--fv-rose-600`
- **Layer 2 (Semantics):** `--bg-canvas`, `--bg-surface`, `--bg-surface-subtle`, `--bg-surface-inverse`, `--bg-tint`, `--bg-primary-soft`, `--brand-primary`, `--brand-hover`, `--brand-border`, `--text-primary`, `--text-strong`, `--text-secondary`, `--text-muted`, `--text-subtle`, `--border-hairline`, `--border-subtle`, `--status-success`, `--status-warning`, `--status-danger` (exposed in Tailwind as `canvas`, `surface.*`, `brand.*`, `ink.*`, `edge.*`, `status.*`)
- **Layer 3 (Component & Elevation):** `--radius-std` (`0.375rem`), `--radius-option` (`0.25rem`), `--radius-sm` (`0.125rem`), `--shadow-card`, `--shadow-popover`, `--shadow-modal`, `--shadow-cta` (exposed in Tailwind as `rounded-lg`, `rounded-md`, `rounded-sm`, `shadow-card`, `shadow-popover`, `shadow-modal`, `shadow-cta`)

Prefer Tailwind semantic tokens or exact `DESIGN.md` hex values rather than introducing new arbitrary colors or inline shadow strings.

### 2.1 Color Science & WCAG AA Token Matrix

Flipverse uses a **temperature-locked cool slate-blue system (`214°–226°` hue)** paired with perceptually balanced, WCAG AA contrast-verified semantic status ramps:

| Role | Token | Value | Contrast & Usage Rules |
|---|---|---|---|
| Brand Primary | `primary` | `#0145F2` | `6.70:1` vs `#FFFFFF`, `5.90:1` vs `#EDF1F5` — primary CTAs, active tabs, checkmarks, brand rings |
| Brand Hover / Active | `primary-hover` / `primary-active` | `#0035C0` / `#002CA3` | `9.25:1` / `11.12:1` vs `#FFFFFF` — hover and pressed states |
| Brand Soft / Tint / Border | `primary-soft` / `primary-tint` / `primary-border` | `#EEF3FF` / `#E0E8FF` / `#D6E2FF` | Progressive `222°` luminance steps (`L:97%` → `94%` → `92%`) for active pills and soft CTAs |
| Canvas | `canvas` | `#EDF1F5` | `210°` cool canvas backdrop and recessed reader/preview wells |
| Surface / Subtle | `surface` / `surface-subtle` | `#FFFFFF` / `#F8FAFC` | Elevated cards/modals/inputs and subtle table headers/toolbars |
| Ink Primary | `ink` / `ink-strong` | `#0A1128` / `#0F172A` | `18.69:1` / `17.85:1` vs `#FFFFFF` — headings, body copy, button labels |
| Ink Secondary | `ink-secondary` | `#475569` | `7.58:1` vs `#FFFFFF`, `6.68:1` vs `#EDF1F5` — secondary descriptions, table copy |
| Ink Muted | `ink-muted` | `#5A657D` | `5.85:1` vs `#FFFFFF`, `5.15:1` vs `#EDF1F5` — captions, helper text, inactive labels |
| Ink Subtle (Non-Text) | `ink-subtle` | `#94A3B8` | `2.56:1` vs `#FFFFFF` — **strictly placeholders, disabled states, and decorative icons** (never readable text) |
| Hairline | `hairline` / `hairline-alt` | `#E2E8F0` / `#DCE3EC` | `1px solid` borders and dividers — never high-contrast black borders |
| Success | `success` / `success-accent` | `#047857` / `#059669` | `#047857` (`5.48:1` vs `#FFF`, `5.20:1` vs `#ECFDF5`) for text/CTAs; `#059669` for large bars/dots; tint `#ECFDF5`, border `#A7F3D0` |
| Warning | `warning` / `warning-accent` | `#B45309` / `#D97706` | `#B45309` (`5.02:1` vs `#FFF`, `4.82:1` vs `#FFFBEB`) for text/CTAs; `#D97706` for large dots/bars; tint `#FFFBEB`, border `#FDE68A` |
| Danger | `danger` / `danger-hover` | `#E11D48` / `#BE123C` | Cool `345°–350°` crimson-rose harmonized with `223°` blue: `#E11D48` (`4.70:1` vs `#FFF`) for solid CTAs; `#BE123C` (`6.29:1` vs `#FFF`, `5.73:1` vs `#FFF1F2`) for text/hover; tint `#FFF1F2`, border `#FECDD3` (never warm `0°` `red-*` / `#FEF2F2` / `#B91C1C`) |

### 2.2 Geometry, Elevation & Z-Index Scale

- **Radii (Less-Rounded SaaS Geometry):**
  - `rounded-lg` (`0.375rem` / `6px` via `--radius-std`): Cards, modals, buttons, inputs, popovers, drawers, thumbnails.
  - `rounded-md` / `rounded` (`0.25rem` / `4px` via `--radius-option`): Dropdown option rows, badges, quota tags, segmented control active pills, inner wells.
  - `rounded-full` (`9999px`): Reserved strictly for circular status dots, progress tracks, `<Toggle />` thumbs, and circular icon wells — never rectangular text badges or cards.
  - Avoid `rounded-xl`, `rounded-2xl`, or `rounded-3xl` on app chrome.
- **Elevation:**
  - `shadow-card`: `0 1px 3px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04)`
  - `shadow-popover`: `0 14px 34px -8px rgba(15, 23, 42, 0.14), 0 4px 12px -4px rgba(15, 23, 42, 0.06)`
  - `shadow-modal`: `0 24px 60px -15px rgba(15, 23, 42, 0.22)`
  - `shadow-cta`: `0 1px 2px rgba(1, 69, 242, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)`
- **Z-Index Layers:**
  - `z-0`: Base stage content
  - `z-10`: Sticky table columns and elevated card headers
  - `z-20`: Reader page overlays (bookmarks, corner curls, hotspot pins)
  - `z-30`: Reader navigation arrows and bottom control bars
  - `z-40`: Non-modal floating panels (TOC, search, thumbnails, bulk-action bar, workspace popovers)
  - `z-50`: Modal dialogs, AI drawer, mobile navigation/folder drawers
  - `z-[120]`: Portaled `<FlipverseSelect />` menus, `<ConfirmDialogProvider />`, and `<FlipverseToaster />`

---

## 3. Typography & Numeric Discipline

- **Display & Headings (`h1`–`h4`):** `'Plus Jakarta Sans', 'DM Sans', system-ui, sans-serif`, `font-weight: 700–800`, tight tracking (`tracking-tight`).
- **Body & Controls:** `'DM Sans', system-ui, -apple-system, sans-serif` with OpenType features `"cv02", "cv03", "cv04", "cv11"`. Never fall back to `Inter` or `Geist Variable`.
- **Monospace:** `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace` for request IDs, API keys, embed snippets, and telemetry axis ticks.
- **Mandatory `tabular-nums`:** Apply `tabular-nums` (`font-variant-numeric: tabular-nums`) to **every** live counter, view/page metric, table numeric cell, daily share quota (`0/200`), storage gauge, price figure, and timestamp to prevent horizontal jitter.

---

## 4. Layout, Spacing & Touch Targets

- **Spacing Rhythm:** Use `4px` / `8px` multiples (`gap-2`, `gap-3`, `gap-4`, `p-4`, `p-6`).
- **Container Widths:** Landing sections and footer shells cap at `max-w-[1440px]`; analytics and pricing views cap at `max-w-7xl`; FAQ sections cap at `max-w-5xl`; centered auth, invite, and error cards cap at `max-w-md` (`28rem`) or `max-w-lg` (`32rem`).
- **Minimum Hit Targets:** Standard desktop controls use `min-h-10` (`40px`); primary CTAs, form inputs, and mobile interactive rows/buttons use `min-h-11` (`44px`). Expand hit areas with padding on icon-only controls rather than shrinking tap targets.

---

## 5. Core Component Specifications

### 5.1 `<Button />` (`frontend/src/components/ui/Button.tsx`)
Use `<Button />` as the standard interactive button primitive instead of duplicating inline Tailwind class strings:
- **Variants:** `primary` (alias `default`), `secondary`, `outline`, `ghost`, `danger` (alias `destructive`), `link`.
- **Sizes:** `xs` (`min-h-7`), `sm` (`min-h-8`), `md` / `default` (`min-h-10`), `lg` (`min-h-12`), `icon` (`h-9 w-9 p-0`).
- **Behavior:** Defaults `type="button"` (pass `type="submit"` explicitly inside forms); supports `isLoading`, `loadingText`, `leftIcon`, and `rightIcon`; sets `aria-busy={isLoading || undefined}`; uses `active:scale-[0.98]` without altering layout bounds.

### 5.2 `<FlipverseSelect />` (`frontend/src/components/ui/FlipverseSelect.tsx`)
All dropdowns and pickers MUST use `<FlipverseSelect />` (portaled at `z-[120]`, `rounded-lg` shell, `rounded-md` option rows and option badges, placement-aware `origin-top` / `origin-bottom`, `POPOVER_SPRING`, `id`, `align`, `fullWidth`, `minMenuWidth`, keyboard navigation, and optional `searchable` filter). Never use raw `<select>` elements; the legacy `SelectDropdown` (`Dropdown.tsx`) has been retired.

### 5.3 `<FeedbackProvider />` & `notify` (`frontend/src/components/feedback/`)
Use `notify.success`, `notify.error`, `useConfirm`, and `<StatusBanner />` for all user feedback and destructive confirmations. Never call `window.alert`, `window.confirm`, or `window.prompt`.

### 5.4 Loading Skeletons (`frontend/src/components/ui/Skeletons.tsx`)
Every async surface should render a layout-matched `.fv-shimmer` skeleton (`role="status"`, `aria-busy="true"`, `.sr-only` status text) rather than bare `"Loading..."` strings or full-page spinners:
- Available components: `DashboardGridSkeleton`, `DashboardTableSkeleton`, `ViewerSkeleton`, `EditorSkeleton`, `AnalyticsSkeleton`, `PricingSkeleton`, `BillingSkeleton`, `InviteSkeleton`, `TeamRosterSkeleton`, and `AuthSkeleton`.
- `.fv-shimmer` animates `background-position` on `#E2E8F0` → `#F1F5F9` → `#E2E8F0` and automatically disables animation under `@media (prefers-reduced-motion: reduce)`.

### 5.5 Icons & Folders
- **Icons:** Unified `1.75px` stroke width (`strokeWidth={1.75}`) Lucide icons or `motion/react` imperative animated icons from `components/icons/motion-icon-kit.tsx` (`useAnimatedIcon`) and `components/icons/animated.tsx`.
- **Folders:** Use `<TactileFolderIcon />` (`components/collections/TactileFolderIcon.tsx`) with `TACTILE_FOLDER_PALETTE` (`blue`, `coral`, `tangerine`, `rose`, `amber`, `blush`, `sand`, `emerald`, `teal`, `slate`; `#DC2626` is reserved strictly for the `coral` folder swatch, never UI danger states).

### 5.6 Focus, Hover & Disabled States
- **Text Inputs:** `border-[#DCE3EC] focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/15 focus:outline-none`.
- **Buttons & Clickable Controls:** `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-offset-2`.
- **Disabled:** `disabled:opacity-50 disabled:pointer-events-none` with native `disabled` attribute.
- **Hover-Revealed Card Actions:** Pair `group-hover:opacity-100` with `group-focus-within:opacity-100 group-focus-within:pointer-events-auto` so keyboard users have full parity.

---

## 6. Motion & Animation System (`motion/react`)

- **Single Library:** Always import `motion`, `AnimatePresence`, `MotionConfig`, and `useReducedMotion` from `'motion/react'` — never `'framer-motion'`.
- **Reduced Motion:** `frontend/src/main.tsx` wraps `<App />` in `<MotionConfig reducedMotion="user">`. Components with custom imperative animations (`useAnimation`), CSS keyframes, or `ScrollReveal` / `StaggerReveal` must also check `useReducedMotion()` or `prefers-reduced-motion`.
- **Calibrated Curves (`frontend/src/lib/motion.ts`):**
  Import shared transition presets from `frontend/src/lib/motion.ts` (re-exported by `components/icons/types.ts` and `components/icons/motion-icon-kit.tsx` for icon wrappers):
  - `ICON_SPRING`: `{ type: 'spring', stiffness: 340, damping: 24, mass: 0.7 }` (micro-icons, folder lifts).
  - `POPOVER_SPRING`: `{ type: 'spring', stiffness: 420, damping: 28, mass: 0.7 }` (menus, popovers, modals, segmented tabs).
  - `DRAWER_SPRING`: `{ type: 'spring', stiffness: 380, damping: 34 }` (slide-in sidebars and AI drawer).
  - `ICON_FAST_EASE` / `ICON_SMOOTH`: `[0.22, 1, 0.36, 1]` (`0.2s` / `0.22s`).
- **Choreography Rules:**
  - Always wrap mount/unmount overlays, drawers, and popovers in `<AnimatePresence>` so exits animate cleanly (slightly faster/tighter than enters).
  - Set `transformOrigin` (`origin-top` / `origin-bottom` / `origin-top-right`) to match the trigger edge.
  - Keep scroll reveals (`ScrollReveal`, `StaggerReveal`) subtle (`12px` travel, `520ms` duration, `55ms` stagger cap).

---

## 7. Accessibility & Security Hygiene

- **Contrast:** Maintain WCAG AA contrast (`>= 4.5:1` for normal text, `>= 3:1` for large text, icons, and control borders).
- **Semantics:**
  - Never put `onClick` on `<div>` or `<span>` without native `<button>` semantics or full keyboard/ARIA support.
  - Add `aria-hidden="true"` to decorative icons next to visible text; add descriptive `aria-label` (and `title`) to every icon-only button.
  - Always provide `alt` attributes on `<img>` elements (`alt=""` for purely decorative thumbnails paired with adjacent text).
- **Security:**
  - Sanitize user-supplied URLs via `sanitizeUrl` before rendering `href`, `src`, or `window.open`.
  - Pair every `target="_blank"` link with `rel="noreferrer"` (or `noopener,noreferrer`).
  - Escape dynamic strings before interpolating into HTML print/export templates (`win.document.write`).

---

## 8. Explicit Guardrails (Do / Don't)

- **DO:**
  - Use Tailwind v3.4-compatible utilities (`tailwindcss: ^3.4.15` — e.g., `shadow-sm`, `w-12`/`w-14` or explicit `w-[52px]`, `motion/react` for transitions).
  - Check `tsc --noEmit`, `npm test`, and `npm run build` after UI/token changes.
  - Keep loading states layout-stable with `.fv-shimmer` skeletons and `tabular-nums` metrics.
- **DON'T:**
  - Introduce dark mode (`dark:` classes, `.dark` CSS blocks, or theme toggles).
  - Use purple, violet, or indigo palettes (`purple-*`, `violet-*`, `indigo-*`, `#8B5CF6`).
  - Use Tailwind v4-only or uninstalled plugin classes (`shadow-xs`, `w-13`/`h-13`, `animate-in`, `slide-in-from-*`, `fade-in`, `zoom-in`).
  - Import from `'framer-motion'`, create standalone `.css` files for components, use raw `<select>` tags, call `window.alert`/`confirm`/`prompt`, or leave placeholder/mock media URLs in production code.
