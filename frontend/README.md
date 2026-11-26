<div align="center">
  <img src="../docs/assets/flipverse-logo.svg" alt="Flipverse" width="320" />
</div>

# Flipverse Frontend (`flipbook-saas-frontend`)

The browser client for **Flipverse** (`112` TypeScript/React modules), built on **React 18**, **TypeScript 5.6**, **Vite 8.3**, **Tailwind CSS 3.4**, **Zustand 5**, **Framer Motion 14**, **Clerk (`@clerk/react`)**, and **PDF.js (`pdfjs-dist`)**.

---

## Design System

- **Light-Mode Brand Palette:**
  - Primary Accent: Electric Blue (`#0145F2`, hover `#0037C8`, soft tint `#EEF3FF`, hairline `#D6E2FF`)
  - Canvas Surface: Canvas Cloud (`#EDF1F5`)
  - Elevated Cards & Drawers: Crisp White (`#FFFFFF`) with hairline slate borders (`border-slate-200/80`)
  - Ink Hierarchy: Primary `#0F172A`, Secondary `#475569`, Muted `#64748B`
- **Geometry & Accessibility:** Uniform `rounded-lg` radius across cards, buttons, pills, inputs, and modals; `tabular-nums` on telemetry counters; `prefers-reduced-motion` support inside reveal-on-scroll primitives (`ScrollReveal`, `StaggerReveal`) and `HeroInteractivePreview`.

---

## Frontend Module Structure

![Flipverse Frontend Module Tree](../docs/diagrams/flipverse-frontend-tree.svg)

*Interactive viewer: [Flipverse Frontend Module Tree (Archify)](../docs/diagrams/flipverse-frontend-tree.html)*

- Entry & Routing: `src/App.tsx`, `src/constants/routes.ts`, `src/pages/` (`LandingPage`, `PricingPage`, `BillingPage`, `BillingSuccessPage`, `ShareReaderPage`)
- Feature Domains: `src/features/auth/` (`useRbacContext.tsx`, `useProfile.ts`, `AccountPrivacyPanel.tsx`, `ProtectedRoute.tsx`, `SignInPage.tsx`, `SignUpPage.tsx`, `AuthModal.tsx`), `src/features/home/` (`HomePage`, `HeroInteractivePreview`, modular landing sections)
- Workspace & 3D Studio Components: `src/components/Dashboard/` (`WorkspaceSidebar`, `DashboardView`, `WorkspaceStatsBar`, `FlipbookGrid`, `FlipbookTable`, `CardActionMenu`), `Editor/` (`EditorStudio`), `FlipbookViewer/`, `InteractiveBook/` (`InteractiveBookDemo`, `PagePeelCorner`), `Org/`, `Publishing/` (`PublishModal`), `SaaS/`, `layout/` (`Navbar`, `Footer`), `motion/` (`ScrollReveal`, `StaggerReveal`), `ui/` (`BrandLogo`)
- State, Hooks & Guards: `src/hooks/` (`useAccessControl`, `useRazorpayCheckout`, `useDebounce`), `src/stores/` (`useEditorStore` with `useShallow`), `src/services/` (`api.ts`, `rbacApi.ts`, `pdfService.ts`), `src/lib/` (`env.ts`, `supabase.ts`)

---

## Views & Routes

| View / Path | Component | Access |
| :--- | :--- | :--- |
| `/` | `LandingPage` -> `HomePage` | Public (Hero upload redirects unauthenticated users to auth) |
| `/s/:token` & `/read/:token` | `ShareReaderPage` | Zero-login public link or passcode/lead/org-gated reader |
| `/dashboard` | `DashboardView` | Authenticated (`ProtectedRoute`) |
| `/pricing` | `PricingPage` | Public catalog (`GET /api/billing/plans`) + Razorpay checkout |
| `/billing` & `/billing/success` | `BillingPage`, `BillingSuccessPage` | Authenticated (`ProtectedRoute`) |
| `/account` | `AccountPrivacyPanel` | Authenticated (`ProtectedRoute`) |
| `/sign-in` & `/sign-up` | `SignInPage`, `SignUpPage` | Clerk hosted/embedded auth views |
| `3d-book` view | `InteractiveBookDemo` | Physics & Geometry studio + live catalog preview |

---

## Development & Scripts

`vite.config.ts` proxies `/api/*` and `/uploads/*` requests during development to `http://localhost:3001` (with `503` JSON fallback if the backend is offline).

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `npm run dev` | Vite dev server | Runs on `http://localhost:5173` |
| `npm run build` | `tsc && vite build` | Typechecks and builds chunked production assets to `dist/` |
| `npm run preview` | Vite preview server | Previews compiled production build |
| `npm test` | `tsx` test runner | Runs `home_utils.test.ts`, `security.test.ts`, and `lazy_window.test.ts` |

### Environment Variables (`frontend/.env`)
- `VITE_CLERK_PUBLISHABLE_KEY` — Clerk publishable key (required for auth UI).
- `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` — Client Supabase config (`lib/supabase.ts` blocks any JWT carrying `role: "service_role"` from loading in browser code).
- `VITE_RAZORPAY_KEY_ID` — Public Razorpay Checkout Key ID only. Secret keys must never be placed in frontend env files.
- `VITE_TURNSTILE_SITE_KEY` — Public Cloudflare Turnstile CAPTCHA site key (optional).
- `VITE_APP_ORIGIN` — Canonical app origin (`http://localhost:5173` in local dev).

### Verified Build & Test Metrics
- **Production Bundle (`npm --prefix frontend run build`):** `tsc` + Vite `v8.3.8` transforms `2831` modules in `706ms` (`dist/index.html` `2.32 kB`, CSS `77.27 kB`, core bundle `241.35 kB`, split vendor chunks).
- **Test Suites (`npm --prefix frontend test`):** `3 / 3` suites passing (`51` assertions across `home_utils.test.ts`, `security.test.ts`, and `lazy_window.test.ts`).
