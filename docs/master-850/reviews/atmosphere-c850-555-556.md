# CRISPUS MASTER-850 atmosphere review: optical depth and borders

Review date: 2026-12-24
Repository: `crispus-nguni-website`
Base: `release/crispus-20261217-113959`
Review branch: `codex/account-synced-display-studio`
Scope: source mapping and available evidence for C850-555 and C850-556. Both remain proposals; this note does not accept them or claim full atmosphere completion.

## C850-555 — Optical depth

Source mapping:
- `src/lib/product/appearance-contract.ts` defines the v2 optical depth range as [0, 1] and rejects invalid values without coercion.
- `src/lib/product/appearance-resolver.ts` resolves depth with capability and performance adaptations.
- `src/lib/product/appearance-glass-adapter.ts` maps compatible legacy depth values into the v2 rendering path.
- `tests/appearance-contract.test.mjs`, `tests/appearance-glass-adapter.test.mjs`, and `tests/appearance-performance-profile.test.mjs` cover validation, legacy adaptation, and profile fallback.

Evidence and disposition:
- AC01: **Mapped.** Contract, adapter, resolver and tests are identified.
- AC02: **Partial.** Range validation and safe performance fallback exist. The tests do not demonstrate visible depth at both 0 and 1 across browsers; interaction with radius, blur and refraction needs runtime confirmation.
- AC03: **Partial.** Efficient and essential profiles limit optical cost and a no-optics fallback exists. No representative low-power hardware measurements or user-visible recovery evidence are recorded.

## C850-556 — Borders

Source mapping:
- `src/lib/product/appearance-contract.ts` defines bounded `surface.borderOpacity` and `surface.highlightOpacity` values.
- `src/lib/product/appearance-resolver.ts` tracks layered configuration provenance and preserves explicit zero values.
- `src/components/appearance/PersonalAppearanceProvider.tsx` supplies the resolved scoped configuration to surfaces.
- `tests/appearance-contract.test.mjs` verifies explicit zero border opacity is accepted; `tests/appearance-resolver.test.mjs` covers source precedence, preview isolation and accessibility adaptations.

Evidence and disposition:
- AC01: **Mapped.** Contract, resolver, consumer and related tests are identified.
- AC02: **Partial.** Boundary values and explicit zero are validated. Visual checks for border visibility against light/dark presets, high contrast, and overlapping glass surfaces are not recorded.
- AC03: **Partial.** High contrast and reduced transparency force an opaque fallback, and configuration validation rejects invalid values. Focus outlines, contrast measurements, and layered-border recovery behavior still need verification.

## Follow-up

1. Verify optical depth at 0, normal, and 1 with and without refraction across supported browsers.
2. Measure rendering performance on a representative low-power phone.
3. Check border contrast and focus indicators under light, dark, high-contrast, and stacked-surface cases.

No runtime code, database migration, or production setting is changed by this review.
