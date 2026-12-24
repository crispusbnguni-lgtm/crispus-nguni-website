# CRISPUS MASTER-850 atmosphere review: transparency and layering

Review date: 2026-12-24
Repository: `crispus-nguni-website`
Base: `release/crispus-20261217-113959`
Review branch: `codex/account-synced-display-studio`
Scope: source mapping and available evidence for C850-553 and C850-554. Both remain proposals; this note does not accept them or claim full atmosphere completion.

## C850-553 — Transparency

Source mapping:
- `src/lib/product/appearance-contract.ts` defines bounded surface opacity/transparency fields and validates values in [0, 1].
- `src/lib/product/appearance-resolver.ts` forces opaque surfaces and removes blur/refraction when reduced transparency or high contrast applies.
- `src/lib/display-studio-preferences.ts` defines global transparency and reduced-transparency preferences.
- `src/components/appearance/PersonalAppearanceProvider.tsx` combines global and scoped preference values for rendering.

Evidence and disposition:
- AC01: **Mapped.** Contract, resolver, preference and consumer are identified.
- AC02: **Partial.** The numeric contract has explicit bounds and the resolver contains an accessibility boundary. A visual test proving the full opacity range and saved-versus-preview behavior at both bounds is not recorded.
- AC03: **Partial.** High contrast/reduced transparency force an opaque surface and remove blur/refraction. No documented per-browser fallback matrix or measured performance limit is recorded.

## C850-554 — Surface layering

Source mapping:
- `src/lib/product/appearance-contract.ts` defines surface variants (subtle, medium, strong), geometry, surface and optical fields.
- `src/lib/product/appearance-resolver.ts` establishes precedence for system, global, preset, account, context and preview layers, and reports per-field sources and adaptations.
- `src/components/appearance/PersonalAppearanceProvider.tsx` supplies the account scope and preview layer to the resolver.
- `src/components/ui/LensGlass.tsx` consumes resolved scoped settings unless explicit custom optics are supplied.

Evidence and disposition:
- AC01: **Mapped.** Contract, precedence resolver and rendering consumer are identified.
- AC02: **Partial.** Source precedence is implemented, and the merged PR #7 wiring check covers scoped glass and preservation of custom optics. Cross-surface stacking order and overlapping-dialog/overlay boundary behavior still lack visual evidence.
- AC03: **Partial.** Accessibility and performance adaptation are present in the resolver. Overlay recovery, focus behavior while layered surfaces open/close, and low-power performance evidence remain outstanding.

## Follow-up

1. Add runtime checks for transparency at 0 and 1 and confirm preview/apply/reset behavior.
2. Capture overlap and stacking evidence for dashboard and portfolio scopes, including dialogs and reduced-motion/high-contrast settings.
3. Record browser fallback and mobile performance evidence before marking either proposal verified.

No runtime code, database migration, or production setting is changed by this review.
