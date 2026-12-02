<div align="center">
  <img src="../docs/assets/flipverse-logo.svg" alt="Flipverse" width="320" />
</div>

# Flipverse Frontend (`flipbook-saas-frontend`)

The browser client for **Flipverse**, built on **React 18**, **TypeScript 5.6**, **Vite 8.3**, **Tailwind CSS 3.4**, **Zustand 5**, **Framer Motion**, **Clerk (`@clerk/react`)**, and **PDF.js (`pdfjs-dist`)**.

---

## Design System

- **Light-Mode Brand Palette:**
  - Primary Accent: Electric Blue (`#0145F2`, hover `#0037C8`, soft tint `#EEF3FF`, hairline `#D6E2FF`)
  - Canvas Surface: Canvas Cloud (`#EDF1F5`)
  - Elevated Cards & Drawers: Crisp White (`#FFFFFF`) with hairline slate borders (`border-slate-200/80`)
  - Ink Hierarchy: Primary `#0F172A`, Secondary `#475569`, Muted `#64748B`
- **Geometry & Accessibility:** Uniform `rounded-lg` radius across cards, buttons, pills, inputs, and modals; `tabular-nums` on telemetry counters; `prefers-reduced-motion` support inside reveal-on-scroll primitives (`ScrollReveal`, `StaggerReveal`) and `HeroInteractivePreview`; route/app `ErrorBoundaries` and canonical `ErrorPages`.

---

## Frontend Module Structure

![Flipverse Frontend Module Tree](../docs/diagrams/flipverse-frontend-tree.svg)

*Interactive viewer: [Flipverse Frontend Module Tree (Archify)](../docs/diagrams/flipverse-frontend-tree.html)*

- **Entry & Routing:** `src/App.tsx`, `src/constants/routes.ts`, `src/pages/` (`LandingPage`, `PricingPage`, `BillingPage`, `BillingSuccessPage`, `ShareReaderPage`, `InviteAcceptPage`)
- **Feature Domains:** `src/features/auth/` (`useRbacContext.tsx`, `useProfile.ts`, `AccountPrivacyPanel.tsx`, `ProtectedRoute.tsx`, `SignInPage.tsx`, `SignUpPage.tsx`, `AuthModal.tsx`), `src/features/home/` (`HomePage`, `HeroInteractivePreview`, modular landing sections)
- **Workspace & 3D Studio:** `src/components/Dashboard/` (`WorkspaceSidebar`, `DashboardView`, `WorkspaceStatsBar`, `FlipbookGrid`, `FlipbookTable`, `CardActionMenu`), `Editor/` (`EditorStudio`), `FlipbookViewer/` (`FlipbookViewer`, `BookPageTurnStage`), `InteractiveBook/` (`InteractiveBookDemo`, `PagePeelCorner`), `Org/`, `Publishing/` (`PublishModal`), `Analytics/` (`AnalyticsView`, `AnalyticsCharts`), `Errors/` (`ErrorBoundaries`, `ErrorPages`), `SaaS/`, `ui/` (`Dropdown`, `RangeSlider`, `Toggle`, `Accordion`, `BrandLogo`)
- **Networking, State & Guards:** `src/services/httpClient.ts` (single-flight 401 refresh, bounded GET retries, `AbortController`, RFC 9457 error normalization), `src/services/api.ts`, `src/services/rbacApi.ts`, `src/services/pdfService.ts`, `src/hooks/` (`useNetworkSync`, `useUnsavedChanges`, `useRazorpayCheckout`), `src/stores/` (`useEditorStore`), `src/lib/errors/`

---

## Views & Routes

| View / Path | Component | Access |
| :--- | :--- | :--- |
| `/` | `LandingPage` -> `HomePage` | Public |
| `/s/:token` & `/read/:token` | `ShareReaderPage` | Zero-login public link or passcode/lead/org-gated reader |
| `/invite/accept` | `InviteAcceptPage` | Authenticated workspace invitation acceptance |
| `/dashboard` | `DashboardView` | Authenticated (`ProtectedRoute`) |
| `/pricing` | `PricingPage` | Public catalog (`GET /api/plans`) + Razorpay checkout |
| `/billing` & `/billing/success` | `BillingPage`, `BillingSuccessPage` | Authenticated (`ProtectedRoute`) |
| `/account` | `AccountPrivacyPanel` | Authenticated (`ProtectedRoute`) |
| `/sign-in` & `/sign-up` | `SignInPage`, `SignUpPage` | Clerk hosted/embedded auth views |
| `3d-book` view | `InteractiveBookDemo` | Physics & Geometry studio + live catalog preview |

---

## Development & Scripts

`vite.config.ts` proxies `/api/*` and `/uploads/*` requests during development to the Go backend at `http://localhost:3001` (with `503` JSON fallback if offline).

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `npm run dev` | `vite` | Runs dev server on `http://localhost:5173` |
| `npm run build` | `tsc && vite build` | Typechecks and builds production assets to `dist/` |
| `npm run preview` | `vite preview` | Previews compiled production build |
| `npm test` | `jiti` test runner | Runs all `10` unit/resilience/security suites in `test/` |

### Environment Variables (`frontend/.env`)
See [`frontend/.env.example`](.env.example):
- `VITE_CLERK_PUBLISHABLE_KEY` — Clerk publishable key (required for auth UI).
- `VITE_APP_ORIGIN` — Canonical app origin (`http://localhost:5173` in local dev).
- `VITE_RAZORPAY_KEY_ID` — Public Razorpay Checkout Key ID (optional; never place secret keys in `frontend/`).
- `VITE_TURNSTILE_SITE_KEY` — Public Cloudflare Turnstile site key (optional).

### Verified Build & Test Metrics
- **Production Bundle (`npm --prefix frontend run build`):** `tsc` + Vite `v8.3.8` transforms `2848` modules in `697ms`.
- **Test Suites (`npm --prefix frontend test`):** `10 / 10` suites passing (`dropdown`, `editor_zoom`, `home_utils`, `lazy_window`, `resilience_and_errors`, `security`, `share_access`, `slider`, `spread_layout`, `telemetry_charts`).
