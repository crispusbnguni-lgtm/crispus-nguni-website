# CRISPUS MASTER-850 atmosphere review: highlights and reflections

Review date: 2026-12-24
Repository: crispus-nguni-website
Base: release/crispus-20261217-113959
Review branch: codex/account-synced-display-studio
Scope: source mapping and available evidence for C850-557 and C850-558. Both remain proposals; this note does not accept them or claim full atmosphere completion.

## C850-557 — Highlights

Source mapping:
- appearance-contract.ts defines bounded surface.highlightOpacity and optical specular values.
- appearance-glass-adapter.ts maps surface highlight opacity to an inset one-pixel highlight and maps optical specular to the installed glass adapter when supported.
- appearance-resolver.ts resolves configuration precedence and accessibility/performance adaptations.
- tests/appearance-glass-adapter.test.mjs covers legacy optics, the Ocean Glass reference mapping, and plain-surface fallback. It does not assert highlight output or the full highlight boundary range.

Evidence and disposition:
- AC01: Mapped. Contract, resolver, rendering adapter, and relevant adapter tests are identified.
- AC02: Partial. Highlight opacity is bounded and the adapter produces a CSS inset highlight. Visual correctness at zero and maximum, on light and dark surfaces, and when surfaces overlap is not demonstrated by the inspected tests.
- AC03: Partial. Reduced transparency and unsupported optical rendering select a plain-surface fallback. Focus/contrast behavior and low-power rendering costs for highlights have not been measured.

## C850-558 — Reflections

Source mapping:
- appearance-contract.ts exposes bounded reflection-related v2 optics including dispersion, specular, and sheen settings; legacy configuration retains reflectionLevel.
- appearance-glass-adapter.ts maps the v2 optical values to installed glass props. In legacy compatibility mode it derives dispersion, specular, and sheen from reflectionLevel; fallback removes optical props and suppresses legacy reflection effects.
- tests/appearance-glass-adapter.test.mjs verifies legacy reflection-derived optics and confirms fallback has no vendor optical props. It does not test all reflection boundaries or browser rendering.

Evidence and disposition:
- AC01: Mapped. Contract, compatibility mapping, fallback, and related tests are identified.
- AC02: Partial. Legacy reflection mapping and fallback are asserted. Visual outcomes at minimum/maximum reflection, with different backgrounds and browsers, are not recorded.
- AC03: Partial. Reduced-transparency/unsupported-capability fallback removes optical effects. No cross-browser screenshots, measured GPU/frame-time data, or recovery evidence for reflection artifacts are recorded.

## Follow-up

1. Add focused adapter assertions for highlight opacity at 0 and 1 and reflection-related optical boundaries, including fallback values.
2. Verify highlights and reflections on light/dark presets, stacked surfaces, and supported browsers; record screenshots and contrast/focus observations.
3. Measure frame time and GPU impact on a representative low-power phone before claiming performance coverage.

No runtime code, database migration, or production setting is changed by this review.
