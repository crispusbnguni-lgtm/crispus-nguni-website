# Portfolio editor, publishing and content lifecycle review — C850-108 and C850-139 to C850-150

**Review type:** Read-only route, component, model and test inventory  
**Repository ref:** `codex/account-synced-display-studio`  
**Decision boundary:** These items remain proposals and implementation is not authorized. This report records source evidence and blockers; no application code or canonical checklist state was changed.

## Scope

- C850-108 — Inventory current behavior for Custom content sections
- C850-139 — Inventory current behavior for Existing editor functionality — Export, sharing and presentation quality
- C850-140 — Specify the contract for Content creation
- C850-141 — Validate boundary cases for Content editing
- C850-142 — Preserve existing behavior in Section organization
- C850-143 — Test failure recovery for Section visibility
- C850-144 — Verify authorization for Draft handling
- C850-145 — Define evidence for Validation
- C850-146 — Inventory current behavior for Publishing — Portfolio integration and verification
- C850-147 — Specify the contract for Persistence
- C850-148 — Validate boundary cases for Professional introduction
- C850-149 — Preserve existing behavior in Biography
- C850-150 — Test failure recovery for Professional summary

## Observed source behavior

| Concern | Source evidence | Assessment |
| --- | --- | --- |
| Content sections and custom sections | `src/app/dashboard/portfolio/PortfolioEditor.tsx` renders fixed managers for Services, Experience, Expertise/Skills, Projects, Testimonials, Insights, Posts, Consultations and Availability. It explicitly states Awards, separate Publications, Community involvement, Recommendations separate from Testimonials, and custom sections have no saved content fields in this version. | Fixed known-section management exists. Arbitrary custom content sections and several named professional content types are not represented in this editor. C850-108 is source-mapped; owner must define if fixed section visibility/order is enough. |
| Lazy loading | `DeferredPortfolioSection` mounts manager content after its disclosure is opened. | `tests/portfolio-editor-demand-loading.test.mjs` asserts this source contract. Test was not run in this review. This limits initial work but does not demonstrate that every manager handles a failed load or retry. |
| Draft and publish | Editor shows unpublished/published state and visibility choice. The profile API PUT updates portfolio data and can change `published` and `visibility`; the public route at `/p/[slug]` returns not-found for drafts. | API tests in `tests/portfolio-api.test.mjs` and public behavior tests in `tests/portfolio-public.test.mjs` cover representative policy cases by source. They were not run here. |
| Public vs unlisted | Editor describes PUBLIC as discoverable/indexable and UNLISTED as available to anyone with the exact link, not password protection. Public route permits published unlisted portfolios by exact slug; metadata is indexable only for PUBLIC. | `src/app/p/[slug]/page.tsx` and `tests/portfolio-public.test.mjs`. Browser crawl/index behavior was not exercised. Unlisted must not be described as private or access-controlled. |
| Profile save/persistence | Unpublished profile edits use PUT `/api/portfolio`; successful responses replace current and persisted state. Failure and missing-response states are shown. Discard restores last saved state. API uses same-origin validation, authenticated owner or SUPER_ADMIN target, a bounded 64KB JSON body, field lengths, IANA timezone checks, safe URLs/backgrounds, and allow-listed template/theme values. | Source mapping in `portfolio-profile-input-c850-051-076.md`; exact API checks in `src/app/api/portfolio/route.ts` and `tests/portfolio-api.test.mjs`. Boundary tests were not run. |
| Published profile edit boundary | Editor rejects profile Save while the portfolio is published, saying draft-safe saving is unavailable and the edit is not sent. The public version remains unchanged. Publishing toggles submit the current editor payload, and the editor blocks unpublishing while local edits are dirty. | Source inspection in `PortfolioEditor.tsx`. This preserves the public version but leaves no visible draft-edit path for already published profiles. Test and browser behavior are unverified. |
| Visibility and section organization | PortfolioSite stores visibility flags for Hero, About, Contact, Education, Experience, Insights, Projects, Services, Skills and Testimonials. The editor’s current content area presents manager disclosures; the inspected text did not show controls for arbitrary section creation or section ordering. | `prisma/schema.prisma`, `PortfolioEditor.tsx`. A flag existing in the model does not establish that every flag has an active editor control or that changes persist. Verify each flag call site and public rendering before marking C850-142/143 passed. |
| Preview and sharing | Published portfolios show a link to `/p/{slug}`; the design area includes an appearance preview and registered template gallery. The inspected editor has no explicit export/download action or custom share management beyond the public/unlisted link. | `PortfolioEditor.tsx`, `src/app/p/[slug]/page.tsx`. This is a bounded source inventory. No browser preview, export or share workflow was performed. |
| Validation and errors | Main profile API enforces required name/title and max lengths (name 120, title 180, bio 10,000, location 160), validates timezone, URL/background and template/theme values. The main form uses polite status messages for errors/success. | API/source review only. Fields can accept over-limit text in the client before save; field-level validation and recovery need browser boundary checks. |

## Exact tests found (not executed)

- `tests/portfolio-api.test.mjs`: owner identity and cross-account selection denial; cross-origin mutation rejection; unsafe links/backgrounds/malformed bodies; valid owner update; allow-listed templates.
- `tests/portfolio-public.test.mjs`: slug boundaries; safe URL handling; public/unlisted versus draft route; metadata indexing; Explore and sitemap scope.
- `tests/portfolio-editor-demand-loading.test.mjs`: manager sections mount only after opening.
- `tests/portfolio-content-request.test.mjs`: bounded JSON body and invalid encoding/object handling.
- `tests/portfolio-content-origin-guard.test.mjs`: same-origin guard for portfolio content mutation route families.

These names establish test coverage intent only. No test results are claimed.

## Findings that block completion

1. **Draft-safe updates for published profiles are missing.** Users cannot save profile changes while published. The public state stays unchanged, but no editable draft snapshot or clear draft workflow is shown.
2. **Custom sections and some professional content types are explicitly unsupported.** Awards, separate publications, community involvement, recommendations distinct from testimonials and custom content sections have no saved editor fields in this version.
3. **Section controls need a full source-to-render mapping.** Schema flags exist, but their active editor controls, save contract and public render effect were not all demonstrated. This blocks section visibility and recovery claims.
4. **Export and sharing are not fully established.** A published URL and visibility selector exist. An export/download flow was not observed in the inspected editor/route tree; confirm scope rather than treating the public URL as export support.
5. **Persistence/error recovery is source-described, not runtime-verified.** No save, refresh, offline, server error, concurrent edit, draft-to-published or published-to-unpublished browser scenario was run.
6. **The requirements’ generic AC02/AC03 criteria remain unverified.** Source evidence can partially support AC01. Normal/boundary behavior, security/privacy, accessibility, resource and recovery evidence require test/runtime execution and explicit blockers where no feature exists.

## Required next verification

- Map each schema visibility flag from editor control to PUT payload to public render, including hidden empty sections, keyboard operation and failed save recovery.
- Exercise unpublished creation/edit/save/reload and invalid/oversized inputs; test failed network and malformed server response without losing recoverable local edits.
- Verify cross-account GET/PUT and SUPER_ADMIN flows against non-production test accounts; check draft and public/unlisted access through the public route.
- Verify publish/unpublish behavior with clean and dirty local state, and confirm the published page never reflects unsaved local changes.
- Confirm owner decisions for custom sections, publication taxonomy, recommendations, award/community content, draft-safe editing, export, and what “unlisted” promises.
- Run the listed tests and record exact results before marking any verification criterion passed.

## Status

C850-108 and C850-139 through C850-150 remain **OPEN / UNVERIFIED / OWNER ACCEPTANCE PENDING**. This report is source mapping, not verification or completion of implementation criteria. No code or canonical MASTER-850 statuses changed.
