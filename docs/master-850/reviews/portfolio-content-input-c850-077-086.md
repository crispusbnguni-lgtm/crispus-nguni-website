# Portfolio content-input review — C850-077 to C850-086

**Review type:** Read-only source mapping  
**Repository ref:** codex/account-synced-display-studio  
**Decision boundary:** MASTER-850 requirements remain proposals. This review records observed behavior and gaps; it does not authorize implementation or acceptance.

## Scope

- C850-077 — Verify authorization for Project galleries
- C850-078 — Define evidence for Achievements
- C850-079 — Define evidence for Awards
- C850-080 — Measure a baseline for Publications
- C850-081 — Measure a baseline for Testimonials
- C850-082 — Document rollback for Professional memberships
- C850-083 — Document rollback for Services
- C850-084 — Set Owner review conditions for Case studies
- C850-085 — Set Owner review conditions for Professional interests
- C850-086 — Inventory current behavior for Project galleries

## Source map

| Area | Observed behavior | Evidence and limit |
| --- | --- | --- |
| Projects and gallery-like media | Projects have title, description, image, link, category, technologies, featured and ordering fields. The manager supports create, update, delete with confirmation, and reorder. Its description says projects, case studies and achievements can be showcased. | `src/components/dashboard/ProjectsManager.tsx`, `src/app/api/projects/route.ts`. A separate multi-image gallery field was not found in the project type/form inspected; this is not evidence that a gallery is absent elsewhere. |
| Project authorization | API resolves the target portfolio from the signed-in user. A supplied `adminUserId` is rejected unless the caller is SUPER_ADMIN. Mutations require same-origin. Records are queried/mutated against the resolved portfolio. | `src/app/api/projects/route.ts`; source inspection only. Existing content-origin tests cover shared route protections, but project-specific cross-account runtime behavior was not exercised in this review. |
| Testimonials | Fields include name, role, company, message, image, rating, featured and sort order. Manager supports create/update/delete confirmation and reorder. | `src/components/dashboard/TestimonialsManager.tsx`, `src/app/api/testimonials/route.ts`. No independent baseline measurement or browser workflow was run. |
| Services | Fields include title, description, icon, price and link. The manager exposes load, create/edit, delete and ordering actions with status feedback. | `src/components/dashboard/ServicesManager.tsx`, `src/app/api/services/route.ts`. Transaction helper tests indicate order mutations can be rolled back on failure; ordinary CRUD rollback and user-visible recovery were not established here. |
| Publications | No dedicated publication manager or API route appeared in the inspected dashboard component and API directory listings. Insights and posts are separate content types. | Directory listing and source inspection. Do not equate Insights or Posts with publications without an owner-approved definition. |
| Achievements and awards | Projects copy explicitly mentions achievements, but the inspected project schema/form has no dedicated evidence attachment or award fields. No dedicated achievements/awards route appeared in the inspected API directory listing. | Projects manager and API directory listing. This is a bounded inventory, not proof that no implementation exists in other parts of the repository. |
| Professional memberships and interests | No dedicated manager or API route appeared in the inspected dashboard/API listings. | Bounded directory listing. Owner should define evidence and visibility before these are treated as supported fields. |
| Case studies | Project descriptions can carry narrative text and projects can have a link/image; no dedicated case-study data model or review workflow was observed in the inspected project manager. | Projects manager and route. Owner review conditions remain a product decision. |

## Findings and gaps

1. **Access control has a clear source-level boundary, but needs account-isolation verification.** Project and testimonial/service routes resolve the portfolio from the authenticated user and reserve cross-user targeting for SUPER_ADMIN. Mutations also enforce same-origin. A two-account browser/API test was not run.
2. **Project media is narrower than a full gallery in the inspected manager.** The form has one `image` field and one project link. If C850-077/086 requires multiple images, captions, ordering, alt text per item, or evidence attachments, that requirement is not demonstrated by this component.
3. **The named content types are not all independently modeled in the inspected dashboard.** Achievements appear as project copy; no dedicated fields for awards, publications, professional memberships or professional interests were found in the inspected listings. Their owner-approved data shape and public/private visibility need definition.
4. **Baseline and rollback evidence is incomplete.** Existing UI state updates after successful responses and displays errors, while ordering has a transaction helper and tests. No measured baseline, recovery exercise, or end-to-end test result was produced in this pass.
5. **Owner review criteria remain open.** Case-study publication, testimonial authenticity, award proof, and membership evidence need owner-defined review and privacy rules before acceptance.

## Verification still required

- Run the existing project, testimonial, service, media-validation, content-origin and content-order tests; record exact commands and results.
- Verify signed-in owner CRUD and cross-account denial for project media and each content route; verify SUPER_ADMIN targeting separately.
- In a browser, verify project create/edit/delete/reorder, image upload failure/retry, form state after server errors, refresh persistence, keyboard access and responsive layout.
- Establish current counts and workflow baseline for each content type before proposing migrations.
- Confirm whether “Project gallery” means one cover image or multiple ordered media items, and define per-item alt text, evidence, visibility, delete/rollback and publication rules.
- Obtain owner decisions for award/evidence authenticity, testimonial consent, case-study review, memberships/interests visibility, and publication taxonomy.

## Status

C850-077 through C850-086 remain **OPEN / UNVERIFIED / OWNER ACCEPTANCE PENDING**. This pass is a bounded source inventory, not test verification. No application code, data, or canonical requirement status was changed.
