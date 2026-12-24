# CRISPUS MASTER-850 atmosphere review: shadows and gradients

Review date: 2026-12-24
Repository: crispus-nguni-website
Base: release/crispus-20261217-113959
Review branch: codex/account-synced-display-studio
Scope: read-only source mapping and available evidence for C850-559 and C850-560. Both remain proposals; this note does not accept them or claim full atmosphere completion.

## C850-559 — Shadows

Source mapping:
- src/components/appearance/DashboardAtmosphere.tsx renders the dashboard atmosphere as an aria-hidden, pointer-events-none decorative layer and selects scene/intensity from the scoped appearance configuration.
- src/components/appearance/DashboardAtmosphere.module.css contains vignette and imageShade overlays. These are darkening overlays, not a dedicated configurable shadow token or shadow component.
- tests/atmosphere-settings.test.mjs checks scene/intensity sanitization, account-local persistence, disabled/zero-intensity vignette behavior, and preview sharing of the atmosphere styles.
- No focused shadow failure-recovery test or dedicated shadow contract was identified in the inspected files.

Evidence and disposition:
- AC01: Partial. Dashboard atmosphere component, CSS, configuration sanitizer, and related tests are identified. A dedicated shadow contract/owner is not present in the inspected evidence.
- AC02: Partial. Existing vignette/imageShade overlays and scene fallbacks are present, and tests assert disabled and zero-intensity behavior. Shadow appearance boundaries, layering with content, and recovery from style/render failure are not tested.
- AC03: Blocked. No evidence covers shadow-specific accessibility/contrast, browser failure recovery, or resource impact. The component is decorative and aria-hidden; this alone does not establish adequate contrast or rendering safety.

## C850-560 — Gradients

Source mapping:
- src/components/appearance/DashboardAtmosphere.module.css defines radial-gradient scene lights and a linear-gradient vignette for default, ocean, and studio scenes. Motion is a bounded CSS drift animation and is disabled by the reduced-motion media query.
- src/components/appearance/DashboardAtmosphere.tsx gates the scene to none under reduced transparency/high contrast, suppresses motion in those states, and passes intensity as a CSS custom property.
- tests/atmosphere-settings.test.mjs checks scene sanitization and bounds, account-local save/reload, zero/none behavior, and shared preview style wiring.
- The inspected tests do not simulate stylesheet/gradient rendering failure or verify all gradient stop boundaries in browsers.

Evidence and disposition:
- AC01: Mapped. Scene configuration, rendering component/CSS, and related test file are identified.
- AC02: Partial. Supported scenes and intensity boundaries have unit coverage; reduced-motion and reduced-transparency behavior are represented in CSS/component logic. Cross-browser visual checks for gradient banding, overlap, and scene-transition failure are not recorded.
- AC03: Partial. Reduced-motion and high-contrast/reduced-transparency paths are present. No measured low-power rendering evidence or explicit gradient rendering recovery test is recorded.

## Follow-up

1. Define the intended shadow behavior and its component/token owner before asserting that the darkening overlays satisfy C850-559.
2. Add focused failure-path tests for invalid or unavailable scene styles and verify a readable no-atmosphere fallback.
3. Check gradient banding, layering, contrast and motion on supported browsers and a representative low-power phone; record screenshots and frame-time evidence.

No runtime code, database migration, or production setting is changed by this review.
