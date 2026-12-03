---
version: 1.0
name: Flipverse-Design-System
description: Light-first tactile SaaS design system for Flipverse — Electric Blue (#0145F2), Canvas Cloud (#EDF1F5), crisp White (#FFFFFF) surfaces, rounded-lg geometry, Plus Jakarta Sans / DM Sans typography, 1.75px animated Lucide icons, and motion/react spring physics.

colors:
  primary: "#0145F2"
  primary-hover: "#0035C0"
  primary-soft: "#EEF3FF"
  primary-tint: "#E0E8FF"
  primary-border: "#D6E2FF"
  canvas: "#EDF1F5"
  surface: "#FFFFFF"
  surface-subtle: "#F8FAFC"
  ink: "#0A1128"
  ink-strong: "#0F172A"
  ink-secondary: "#475569"
  ink-muted: "#5A657D"
  ink-subtle: "#94A3B8"
  hairline: "#E2E8F0"
  hairline-alt: "#DCE3EC"
  success: "#059669"
  warning: "#D97706"
  danger: "#E11D48"

typography:
  heading:
    fontFamily: "'Plus Jakarta Sans', 'DM Sans', system-ui, sans-serif"
    fontWeight: 700
  body:
    fontFamily: "'DM Sans', system-ui, -apple-system, sans-serif"
    fontFeatureSettings: '"cv02", "cv03", "cv04", "cv11"'
  numeric:
    fontVariantNumeric: "tabular-nums"

radii:
  control: "0.5rem"   # rounded-lg (triggers, modals, cards, popovers)
  option: "0.375rem"  # rounded-md (menu rows, inline pills)
  pill: "9999px"      # rounded-full (status & quota badges)

elevation:
  card: "0 1px 3px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04)"
  popover: "0 14px 34px -8px rgba(15, 23, 42, 0.14), 0 4px 12px -4px rgba(15, 23, 42, 0.06)"
  modal: "0 24px 60px -15px rgba(15, 23, 42, 0.22)"

motion:
  icon-spring: { type: "spring", stiffness: 340, damping: 24, mass: 0.7 }
  popover-spring: { type: "spring", stiffness: 420, damping: 28, mass: 0.7 }
  reduced-motion: "Always respect useReducedMotion() and fall back to opacity-only transitions."
---

# Flipverse Design System (`DESIGN.md`)

This file is the **single source of truth** for Flipverse UI work. Read it before creating or refactoring any component, modal, page, or Tailwind class list.

## 1. Visual Identity & Surfaces
- **Light-Only SaaS Aesthetic:** Root canvas is Canvas Cloud (`#EDF1F5`), elevated cards/modals/inputs sit on crisp White (`#FFFFFF`), and subtle headers/toolbars use `#F8FAFC`.
- **Electric Blue Accent (`#0145F2`):** Primary CTAs, active tabs, selected states, checkmarks, and soft focus rings (`ring-2 ring-[#0145F2]/15`). Hover shifts to `#0035C0`.
- **Hairline Borders:** `1px solid #E2E8F0` (or `#DCE3EC`), never heavy high-contrast black borders.

## 2. Typography & Numbers
- Headings (`h1`–`h4`) use `'Plus Jakarta Sans'`; body and controls use `'DM Sans'`.
- All counters, view metrics, daily share quotas (`0/200 today`), and timestamps MUST apply `tabular-nums`.

## 3. Core Component Conventions
- **Dropdowns & Pickers:** Always use `<FlipverseSelect />` (`frontend/src/components/ui/FlipverseSelect.tsx`, `createPortal` at `z-[120]`, `rounded-lg`, `motion/react` hover pill + animated checkmark). Never use raw native `<select>` elements.
- **Icons:** Unified `1.75px` stroke width Lucide icons or `motion/react` imperative animated icons (`components/icons/motion-icon-kit.tsx` with `useAnimatedIcon`).
- **Feedback & Confirmations:** Always use `<FeedbackProvider />` (`notify.success`, `notify.error`, `useConfirm`, `StatusBanner`). Never use `window.alert`, `window.confirm`, or `window.prompt`.
- **Folders:** Use `<TactileFolderIcon />` with the curated palette (`blue`, `emerald`, `amber`, `teal`, `coral`, `tangerine`).

## 4. Explicit Guardrails (Do / Don't)
- **DO:** Maintain WCAG AA contrast (`#0F172A` / `#475569` on white), `rounded-lg` geometry, Tailwind-only styling, and `prefers-reduced-motion` fallbacks.
- **DON'T:** Introduce dark mode (`dark:` classes or dark theme toggles), purple/violet color schemes, standalone `.css` files for components, raw `<select>` tags, or unimplemented UI promises.
