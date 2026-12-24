# Dashboard appearance review — C850-138, C850-178, C850-189, C850-193

**Review type:** Read-only source and test mapping  
**Repository ref:** codex/account-synced-display-studio  
**Decision boundary:** All four requirements remain proposals. This review records current evidence only; it does not authorize runtime implementation or owner acceptance.

## Scope

- **C850-138:** Document rollback for Independent portfolio and dashboard customization.
- **C850-178:** Specify the contract for Independent dashboard and portfolio backgrounds.
- **C850-189:** Define evidence for Dashboard functionality.
- **C850-193:** Specify the contract for Dashboard functionality.

## Appearance source map

| Area | Current implementation | Evidence / limit |
| --- | --- | --- |
| Scope contract | src/lib/product/appearance-contract.ts defines dashboard, portfolio, public and preview appearance scopes; the account override model is in src/lib/product/account-appearance.ts. | Source inspection. Scope types exist; runtime isolation needs browser verification. |
| Resolution and precedence | src/lib/product/appearance-resolver.ts resolves system, global, preset, account, context and preview layers, with accessibility, capability and performance adaptations. | Source inspection; precedence and conflict outcomes are not fully exercised here. |
| Account preferences | src/components/appearance/PersonalAppearanceProvider.tsx reads account-local appearance settings, distinguishes dashboard from portfolio controls, and warns when local storage is unavailable. | Source inspection; preferences are device-local. This does not establish cross-device sync. |
| Dashboard widget layout | DashboardWidgetStudio stores dashboard widget layout/visibility/order in its own account-keyed local storage key. | Source inspection and tests/product-dashboard-widgets.test.mjs. Appearance and widget preferences are separate state paths. |
| Display Studio settings | src/lib/display-studio-preferences.ts defines bounded visual/accessibility preferences and defaults. | Source inspection; this is not evidence that every setting persists across devices. |
| Atmosphere route | src/app/dashboard/display-studio/atmosphere/page.tsx requires a signed-in user and passes that user's ID and locale/timezone context to the studio. | Source inspection; one account route boundary only. |

## Tests found

- tests/appearance-control-wiring.test.mjs checks palette and glass independence, spacing wiring, performance-profile constraints, unsupported optical rendering disclosure, storage-unavailable messaging and scoped glass defaults/custom optics.
- tests/product-dashboard-widgets.test.mjs checks account-scoped widget preference storage and sanitation.

These tests were inspected in source but not executed for this review. No test found here proves cross-device appearance synchronization, full dashboard/portfolio isolation in a browser, rollback after a failed write, or no-flash behavior during account switching.

## Contract and rollback assessment

- **Dashboard/portfolio independence:** The code has distinct scope names and separate account overrides. The dashboard widget preference key is also separate from appearance preference storage. Exact behavior when one scope inherits defaults while the other has an override needs direct runtime verification.
- **Persistence boundary:** Appearance settings report browser storage unavailability and state that changes can be previewed but not retained on that device. This is a useful failure disclosure, but a failure after a successful read/write sequence and recovery on reload were not tested.
- **Rollback boundary:** Source inspection identifies account-local preference state and a default configuration. The review has not established a documented user-visible rollback workflow, a verified reset-to-inherited action for each scope, nor restoration after malformed or partially written data.
- **Dashboard evidence:** The previous dashboard review maps page authentication, lead scoping, widget metrics, navigation and notification behavior. This review adds appearance scope and persistence paths; route-by-route API ownership and browser acceptance remain outstanding.

## Next evidence required

1. In one browser session, set different dashboard and portfolio appearance values; verify each scope renders only its own values after navigation and reload.
2. Switch between two authorized test accounts and verify neither appearance nor widget settings flash from the previous account before the new account context is loaded.
3. Verify reset/inherit and rollback behavior for both scopes, including storage blocked, malformed preference data, and a failed write. Confirm a reload restores the documented state.
4. Run appearance wiring and account-preference tests, recording command and result. Add route/account isolation tests if the existing suite does not cover them.
5. Capture desktop/mobile keyboard and reduced-transparency/high-contrast checks for both dashboard and public portfolio surfaces.

## Status

This is partial source evidence, not a pass. C850-138, C850-178, C850-189 and C850-193 remain **OPEN / UNVERIFIED / OWNER ACCEPTANCE PENDING** in the canonical register. No runtime code or register status was changed.
