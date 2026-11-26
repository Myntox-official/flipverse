# Flipverse Frontend (`flipbook-saas-frontend`)

The client application for **Flipverse**, built with **React 18**, **TypeScript**, **Vite 8**, **Tailwind CSS 3**, **Zustand**, **Framer Motion**, **Clerk Auth (`@clerk/react`)**, and **PDF.js (`pdfjs-dist`)**.

---

## Design System

- **Light-Mode Brand Palette:**
  - Primary Accent: Electric Blue (`#0145F2`, hover `#0037C8`, soft tint `#EEF3FF`, hairline `#D6E2FF`)
  - Canvas Surface: Canvas Cloud (`#EDF1F5`)
  - Elevated Cards & Drawers: Crisp White (`#FFFFFF`) with hairline slate borders (`border-slate-200/80`)
  - Ink Hierarchy: Primary `#0F172A`, Secondary `#475569`, Muted `#64748B`
- **Geometry & Accessibility:** Uniform `rounded-lg` radius across cards, buttons, pills, inputs, and modals; `tabular-nums` on telemetry counters; `prefers-reduced-motion` support inside reveal-on-scroll primitives (`ScrollReveal`, `StaggerReveal`) and `HeroInteractivePreview`.

---

## Directory Structure

```text
frontend/src/
├── App.tsx                        Client router state machine & Clerk/RBAC shell
├── constants/routes.ts            Canonical URL paths (/pricing, /billing, /dashboard, /account, /s/:token)
├── components/
│   ├── Analytics/                 Publication telemetry charts & heatmap views
│   ├── Billing/                   Subscription dunning banners (`BillingDunningBanner`)
│   ├── Dashboard/                 Floating `WorkspaceSidebar`, `DashboardView`, `WorkspaceStatsBar`, `FlipbookGrid`, `FlipbookTable`, `CardActionMenu`
│   ├── Editor/                    Split-view `EditorStudio` (themes, hotspots, branding)
│   ├── FlipbookViewer/            Interactive 3D page-turn reader, thumbnails, search, audio synth
│   ├── InteractiveBook/           Standalone 3D Physics Workbench (`InteractiveBookDemo`) & `PagePeelCorner`
│   ├── Org/                       `OrgSwitcher`, `TeamMembersPanel`, `DeveloperPortalPanel`
│   ├── Publishing/                `PublishModal` (QR code generator, `/s/:token` share links, passcode & lead gates)
│   ├── SaaS/                      `PricingModal` (Razorpay checkout trigger)
│   ├── flipbook/                  `FlipbookStage`, `UploadDropzone` (PDF-to-image conversion UI)
│   ├── layout/                    `Navbar`, `Footer`, `SectionContainer`
│   ├── motion/                    `ScrollReveal`, `StaggerReveal` (IntersectionObserver reveal engine)
│   ├── ui/                        `BrandLogo`, `Badge`, `Button`, `Toggle`
│   └── watermelon/                `card-split-accordian.tsx` split-card FAQ component
├── features/
│   ├── auth/                      `useRbacContext.tsx`, `useProfile.ts`, `AccountPrivacyPanel.tsx`, `ProtectedRoute.tsx`, `SignInPage.tsx`, `SignUpPage.tsx`, `AuthModal.tsx`
│   └── home/                      `HomePage` & modular landing sections (`HeroSection`, `HeroInteractivePreview`, `LiveShowcase`, `FeaturesSection`, `HowItWorksSection`, `RoleBreakdownSection`, `PricingSection`, `FaqSection`, `CtaSection`)
├── hooks/                         `useAccessControl`, `useRazorpayCheckout`, `useDebounce`
├── lib/                           `supabase.ts` (Clerk token exchange + `service_role` guard), `env.ts`
├── pages/                         `LandingPage`, `PricingPage`, `BillingPage`, `BillingSuccessPage`, `ShareReaderPage`
├── services/                      `api.ts` (REST client), `rbacApi.ts` (`authFetch` + org header injection), `pdfService.ts`
├── stores/                        Zustand `useEditorStore` (atomic `useShallow` selectors)
└── types/                         Shared TypeScript interfaces (`Flipbook`, `AccessSnapshot`, `DynamicPlanRecord`)
```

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
