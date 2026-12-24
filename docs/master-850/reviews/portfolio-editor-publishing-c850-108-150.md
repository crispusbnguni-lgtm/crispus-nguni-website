# Portfolio editor, publishing and content lifecycle review — C850-108 and C850-139 to C850-150

**Review type:** Read-only route, component, model and test inventory  
**Repository ref:** codex/account-synced-display-studio  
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
| Content sections and custom sections | PortfolioEditor renders fixed managers for Services, Experience, Skills, Projects, Testimonials, Insights, Posts, Consultations and Availability. It explicitly states Awards, separate Publications, Community involvement, Recommendations separate from Testimonials, and custom sections have no saved content fields in this version. | Fixed known-section management exists. Arbitrary custom content sections and several named professional content types are not represented in this editor. |
| Lazy loading | DeferredPortfolioSection mounts manager content after its disclosure is opened. | The demand-loading test asserts this source contract; test not run here. |
| Draft and publish | Editor shows unpublished/published state and visibility choice. The profile API PUT updates portfolio data and can change published and visibility; the public route at /p/[slug] returns not-found for drafts. | API and public behavior tests cover representative policy cases by source; not run here. |
| Public vs unlisted | Editor describes PUBLIC as discoverable/indexable and UNLISTED as available to anyone with exact link, not password protection. Public route permits published unlisted portfolios by exact slug; metadata is indexable only for PUBLIC. | Public route/tests are source evidence. Browser crawl/index behavior was not exercised. |
| Profile save/persistence | Unpublished profile edits use PUT /api/portfolio; success replaces current and persisted state. Failure and missing-response states are shown. Discard restores last saved state. API applies same-origin validation, authenticated owner or SUPER_ADMIN targeting, 64KB JSON limit, field limits, IANA timezone checks, safe URLs/backgrounds, and template/theme allow-lists. | Source mapping in portfolio-profile-input-c850-051-076.md; tests not run. |
| Published profile edit boundary | Editor rejects profile Save while portfolio is published, saying draft-safe saving is unavailable and edit is not sent. Publishing toggles submit current payload; unpublishing is blocked while local edits are dirty. | Source inspection only; no visible draft-edit path for already published profiles. |
| Visibility and section organization | PortfolioSite stores visibility flags for Hero, About, Contact, Education, Experience, Insights, Projects, Services, Skills and Testimonials. Editor content area presents manager disclosures; it does not show arbitrary section creation or section ordering. | Schema flags do not prove active controls or persistence. Verify each flag from editor through API to public rendering. |
| Preview, sharing and export | Published portfolios link to /p/{slug}; design area has appearance preview and template gallery. The separate /dashboard/portfolio/professional-tools route includes vCard download, copy-link, QR download, and print CV using one of four layouts. Contact and CV selections are session-only; durable preferences are unavailable. A PDF download action is not evidenced by inspected component. | PortfolioEditor.tsx, professional-tools page and ProfessionalTools.tsx. Source inspection only; downloads, print rendering and QR flow were not browser-tested. |
| Validation and errors | Main profile API enforces required name/title and max lengths (name 120, title 180, bio 10,000, location 160), validates timezone, URL/background and template/theme values. Main form uses polite status messages. | API/source review only. Client allows text beyond server limits; field-level invalid states and recovery need browser checks. |

## Tests found (not executed)

- portfolio-api.test.mjs: owner identity/cross-account selection denial, cross-origin mutation rejection, unsafe links/backgrounds/malformed bodies, owner update and allow-listed templates.
- portfolio-public.test.mjs: slug boundaries, safe URL handling, public/unlisted versus draft route, metadata indexing, Explore and sitemap scope.
- portfolio-editor-demand-loading.test.mjs: managers mount after opening.
- portfolio-content-request.test.mjs: bounded JSON and invalid body handling.
- portfolio-content-origin-guard.test.mjs: same-origin guards for content mutation routes.

Test names indicate coverage intent only. No results are claimed.

## Findings that block completion

1. Draft-safe updates for published profiles are missing; no editable draft snapshot or clear draft workflow is shown.
2. Custom sections and some professional content types are explicitly unsupported in the current editor.
3. Section controls need a full source-to-render mapping before visibility and recovery claims.
4. Export and sharing are partly implemented, with limits. vCard and QR downloads, copy-link, and print CV exist in Professional Studio. Selections are session-only; no PDF download, browser print output or QR scan was verified.
5. Persistence and error recovery are source-described, not runtime-verified.
6. Generic AC02/AC03 criteria remain unverified. Source evidence can partially support AC01; normal/boundary behavior and security, privacy, accessibility, resource and recovery evidence require test/runtime execution.

## Required next verification

- Map each visibility flag from editor control to PUT payload to public rendering, including hidden empty sections, keyboard operation and failed-save recovery.
- Exercise unpublished create/edit/save/reload and invalid/oversized inputs; test network and malformed-response failure without losing recoverable local edits.
- Verify cross-account GET/PUT and SUPER_ADMIN flows with non-production test accounts; check draft and public/unlisted access through the public route.
- Verify publish/unpublish with clean and dirty local state, confirming unsaved edits never appear publicly.
- Confirm owner decisions for custom sections, publication taxonomy, recommendations, award/community content, draft-safe editing, export and unlisted visibility.
- Run listed tests and record exact results before marking verification criteria passed.

## Status

C850-108 and C850-139 through C850-150 remain **OPEN / UNVERIFIED / OWNER ACCEPTANCE PENDING**. This is source mapping, not test verification or implementation completion. No code or canonical checklist status changed.
