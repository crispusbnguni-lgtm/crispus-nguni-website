# Portfolio content-input review — C850-087 to C850-097

**Review type:** Read-only source and data-model mapping  
**Repository ref:** `codex/account-synced-display-studio`  
**Decision boundary:** These checklist items remain proposals. No implementation or acceptance is authorized by this review.

## Scope and current evidence

| Requirement | Source evidence | Finding / status |
| --- | --- | --- |
| C850-087 — Achievements | Project manager copy invites users to showcase “achievements”; Project model has title, description, image, link, category, technologies, featured and sort order. | Achievement is currently an implied use of a project narrative, not a distinct schema field or manager in the inspected sources. No evidence-upload/review contract was found. AC01 partial; AC02/03 blocked on owner definition and runtime tests. |
| C850-088 — Awards | Inspected dashboard manager and API listings expose no award-specific manager or route; project type has no award issuer/date/evidence fields. | No dedicated award model surfaced in the bounded source inventory. Define proof, consent, visibility, and retention before adding or claiming support. AC01 partial; runtime/security evidence absent. |
| C850-089 — Publications | Insights and Posts are separate existing content paths. Insight includes title, slug, excerpt, content, cover image, category, publication state/date, featured and ordering. Posts support caption, media IDs, draft/published visibility, and up to 20 media IDs in the route. | These could represent professional publications but the product taxonomy is not established. Do not silently relabel either. AC01 partial; publication taxonomy and end-to-end validation remain open. |
| C850-090 — Testimonials | Testimonial model and manager include name, role, company, message, image, rating, featured and sort order. API requires name/message, validates rating as an integer 1–5, scopes record lookup by portfolio, and supports CRUD/reorder. | Consent/authenticity proof and public-use controls are not represented in the inspected model. Same-origin is required for mutations; access isolation still needs runtime verification. AC01 partial; AC02/03 not verified. |
| C850-091 — Professional memberships | No dedicated manager/route/model surfaced in inspected dashboard and portfolio API listings. | Existing behavior and rollback cannot be confirmed from the inspected sources. Treat as unsupported/unverified pending wider search and owner definition. |
| C850-092 — Services | Service model has title, description, icon, price, link and sort order. Manager supports load/create/edit/delete/reorder. API requires title; targets owner portfolio and uses same-origin mutation guard. Create and reorder use the portfolio-order transaction helper; update wraps the service and lead-score invalidation in a Prisma transaction. | Reorder helper has rollback/concurrency unit evidence; no CRUD runtime test was executed here. Limits and public visibility/error/reload behavior need test evidence. |
| C850-093 — Case studies | Projects manager says projects, professional work, case studies and achievements can be showcased. Project schema offers one image and one external link with a free-form description. | No dedicated case-study stages, outcomes/metrics, client consent, media gallery or review workflow surfaced in the inspected model. Need owner review conditions before publishing guidance. |
| C850-094 — Professional interests | No dedicated manager/route/model surfaced in the inspected dashboard/API listings. | Inputs, public/private visibility and boundary cases are undefined in current source inventory. |
| C850-095 — External links | Main portfolio profile exposes website/social/contact links; project/service records have links. Main portfolio route has safe URL validation; individual manager/API validation must be checked field by field before claiming equivalent handling. | Source-level safety is present in the profile API. Individual content links and browser validation were not fully tested in this pass. |
| C850-096 — Social profiles | PortfolioSite schema has LinkedIn, Instagram, Facebook, YouTube, TikTok and WhatsApp fields in addition to phone/website. Profile editor review C850-051–076 maps those user inputs and the main API URL checks. | Account ownership/persistence was source-mapped; browser and field-specific URL boundary tests remain outstanding. |
| C850-097 — Custom content sections | PortfolioSite has fixed section visibility flags (About, Contact, Education, Experience, Hero, Insights, Projects, Services, Skills and Testimonials). No arbitrary user-defined section schema was found in the inspected model/listings. | The current contract is fixed known sections, not demonstrated arbitrary custom-section authoring. Confirm whether the requirement means visibility/order of fixed sections or user-created schema before proposing implementation. |

## Shared findings

- Portfolio content routes resolve the signed-in user’s portfolio. A supplied `adminUserId` is allowed only for SUPER_ADMIN; mutating requests check same-origin. Existing content-origin tests list education, experience, insights, projects, services, skills and testimonials. These are source/test-file observations; the tests were not run.
- Portfolio content models are related to PortfolioSite and generally cascade on owner portfolio deletion. This does not prove that deleting one item can be restored or that uploaded storage objects are cleaned up safely.
- `tests/portfolio-content-order.test.mjs` models serialized ordering, transaction rollback on synthetic failure, and lock release. This is evidence for order-helper behavior only, not a test of all CRUD routes or browser flows.
- The media upload route validates accepted media type, size and file structure, scopes upload to a portfolio owner or SUPER_ADMIN target, and attempts cleanup/reconciliation when database persistence fails after storage upload. Project manager inspected here binds only one image field; posts use multiple media IDs.
- Client managers update local state after successful responses and display failure messages. We did not execute create/edit/delete, reload, network loss, concurrent edits, accessibility, or cross-account scenarios.

## Requirement coverage discovered elsewhere in MASTER-850

These are related portfolio-content requirement families that need their own evidence passes; this document does not mark them complete:

- C850-051–076: portfolio editor, creation/editing, draft/publish, biography/contact, experience, education, skills, certifications and projects. A source mapping for this group exists at `portfolio-profile-input-c850-051-076.md`.
- C850-077–086: galleries, achievements, awards, publications, testimonials, memberships, services, case studies, interests. The immediately preceding source mapping is `portfolio-content-input-c850-077-086.md`.
- C850-095–097 and C850-108: external links, social profiles and custom content sections.
- C850-098–138: template preservation, audience fit, typography, media presentation, accessibility, template selection/persistence and independent dashboard/portfolio appearance.
- C850-139–150: export/sharing, content creation/editing, section organization/visibility, draft handling, validation, publishing integration, persistence and profile content.
- C850-283–332: dataset preparation and inference/application integration for portfolio improvement recommendations, including professional content quality assistance.
- C850-354–427: portfolio completeness and professional presentation assessment.
- C850-751–785: public portfolio presentation/discovery, services, client testimonials, case studies, documents/export, analytics, professional inquiries/insights and credibility.

## Acceptance blockers and next evidence

1. Confirm with the owner whether Projects, Insights and Posts should serve as case studies, publications and achievements, or whether distinct content types are expected.
2. Specify consent and evidence policy for testimonials, awards, achievements, memberships and case-study client/material attribution.
3. Run the existing tests and browser/API boundary scenarios before recording AC02 or AC03 as passed. No tests were run for this review.
4. Verify owner isolation, SUPER_ADMIN targeting and media cleanup/retention in failure paths with test evidence.
5. Check all content link inputs for server-side scheme/host constraints and rendered-link protections; the main portfolio API’s safe URL validation does not prove manager APIs use the same rules.
6. Record persistence, rollback, empty, invalid, network-error and concurrent behavior for every manager. Where the repository has no feature, record the owner-approved scope decision as the blocker rather than marking a criterion passed.

## Status

C850-087 through C850-097 remain **OPEN / UNVERIFIED / OWNER ACCEPTANCE PENDING**. Source mapping is partial; no canonical checklist statuses were changed, no application code/data was changed, and no test or browser workflow was executed.
