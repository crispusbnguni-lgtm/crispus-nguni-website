# CRISPUS MASTER-850 atmosphere review: visual hierarchy and dialog surfaces

Review date: 2026-12-24
Repository: crispus-nguni-website
Base: release/crispus-20261217-113959
Review branch: codex/account-synced-display-studio
Scope: read-only source mapping and available evidence for C850-561 and C850-562. Both remain proposals; this note does not accept them or claim full atmosphere completion.

## C850-561 — Visual hierarchy

Source mapping:
- src/components/appearance/PersonalAppearanceProvider.tsx resolves scoped appearance and wraps the content in an account-scoped container, exposing preset, density, spacing, color, and reduced-motion/transparency state through CSS variables and context.
- The provider renders PersonalAppearanceControlPanel inside CrispusGlassSurface and separates appearance controls into labelled sections, fieldsets, preview cards, and action controls. Focus-visible rings and semantic headings/labels are present in the inspected source.
- src/components/ui/CrispusGlassSurface.tsx is the shared mapping boundary. It applies resolved geometry and styles and selects a solid div fallback when optical rendering is unavailable or disabled.
- Existing appearance contract, resolver, adapter, performance, and preference-state tests cover data mapping and some fallback behavior. The inspected sources do not provide a full page-level hierarchy or responsive keyboard audit.

Evidence and disposition:
- AC01: Mapped. Scoped provider, shared surface boundary, configuration contract/resolver, and related test files are identified.
- AC02: Partial. Semantic grouping, spacing controls, visible focus styles, and solid fallback are implemented. No recorded browser check establishes hierarchy at narrow widths, zoom/reflow, long localized text, and maximum density.
- AC03: Partial. Reduced motion/transparency and non-optical fallback paths exist. Focus order, contrast, and rendering cost for complete page compositions remain unverified.

## C850-562 — Dialog surfaces

Source mapping:
- The inspected appearance implementation uses section, fieldset, details/summary, and CrispusGlassSurface for its control panel and preview cards; it does not establish a dedicated dialog component or dialog-specific appearance contract.
- CrispusGlassSurface can wrap arbitrary content, but its existence alone does not prove correct modal semantics, focus containment, escape/close behavior, or safe fallback for dialogs.
- No focused dialog-surface test was identified in the inspected appearance and shared UI files. Specific dialog consumers and ownership remain to be inventoried before a reliable end-to-end statement can be made.

Evidence and disposition:
- AC01: Partial. The reusable surface boundary is mapped, but dialog owners/consumers and the dialog contract remain unknown.
- AC02: Blocked. No verified normal/boundary dialog case, keyboard/focus lifecycle, stacking behavior, or optical fallback case is available in the inspected evidence.
- AC03: Blocked. Security/privacy applicability, focus restoration, screen-reader announcement, high-contrast/reduced-transparency behavior, and rendering resource/recovery checks for dialogs are not evidenced.

## Follow-up

1. Inventory actual dialog consumers and identify their shared owner/primitive before changing or claiming dialog styling.
2. Verify hierarchy with keyboard-only navigation, visible focus, zoom/reflow, narrow viewport, and maximum density.
3. For dialogs, check semantic role/name, focus entry/containment/restoration, escape and close paths, stacked surfaces, and solid fallback under reduced transparency; add focused tests where applicable.

No runtime code, database migration, or production setting is changed by this review.
