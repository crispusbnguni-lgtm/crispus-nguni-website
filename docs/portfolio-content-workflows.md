# Portfolio content workflows

## Included

- Education editing is available in the portfolio editor alongside the existing experience, skills, projects, services and testimonial managers.
- Published profile and section visibility edits are saved as a private profile draft. The owner explicitly publishes saved profile changes. Revision checks reject stale saves.
- Additional content supports certifications, achievements, awards, publications, memberships, case studies, interests, custom sections and project gallery images.
- Gallery images must refer to a project owned by the target portfolio and include alternative text. Public source links are HTTPS. Entries are private by default until marked visible.
- Studio export preferences are saved to the signed-in account. Public page-load counts are opt-in, aggregated by UTC day, and may include bots or repeat visits.
- The review panel provides a deterministic checklist based on saved content. It does not train a model or verify credentials with issuers.

## Publication boundaries

Profile drafts cover profile fields and section visibility. Existing content managers and additional entries save independently. Editing an already visible entry can change the public page immediately. The editor explains this boundary. A full versioned content workflow remains a separate implementation task.

## Deployment

Review and back up the target database before applying the additive migration. Run Prisma migration status against the same database used by the deployment, then deploy the committed migration using the project's configured direct connection and TLS settings. Generate the Prisma client and run the full verification workflow before deploying the application. Existing published rows retain their content and visibility. Analytics remains disabled by default.

## Verification

Run the portfolio API and workflow tests, the migration integrity checks, TypeScript checks and the application build. Verify owner isolation, gallery access, public visibility, draft publication, keyboard and mobile behavior against a non-production database before enabling the change in production. The checklist does not constitute formal MASTER-850 acceptance.
