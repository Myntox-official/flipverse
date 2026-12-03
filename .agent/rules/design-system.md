# Flipverse Design System Rule

Before designing, generating, or refactoring any UI component, page, or stylesheet in this repository:

1. Read `./DESIGN.md` in full and treat it as the single source of truth for Flipverse colors, typography, radii, elevation, motion, and component primitives.
2. Preserve Flipverse's strict light-only Electric Blue (`#0145F2`) + Canvas Cloud (`#EDF1F5`) + White (`#FFFFFF`) palette, `rounded-lg` geometry, and `motion/react` spring physics.
3. Never introduce dark mode, purple color schemes, raw native `<select>` elements (use `<FlipverseSelect />`), or native browser dialogs (`alert`/`confirm`/`prompt`; use `<FeedbackProvider />`).
