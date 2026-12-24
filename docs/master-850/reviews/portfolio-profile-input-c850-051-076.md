# Portfolio profile input review — C850-051, C850-066, C850-069 to C850-076

**Review type:** Read-only editor/API/test mapping  
**Repository ref:** codex/account-synced-display-studio  
**Decision boundary:** These MASTER-850 items remain proposals. This review records current evidence and gaps; it does not authorize implementation or acceptance.

## Scope

- C850-051 — Existing portfolio editor functionality
- C850-066 — Publishing and professional content sections
- C850-069 — Biography
- C850-070 — Professional summary
- C850-071 — Contact information
- C850-072 — Work experience
- C850-073 — Education
- C850-074 — Skills
- C850-075 — Certifications
- C850-076 — Projects

## Source map

| Concern | Current implementation | Evidence |
| --- | --- | --- |
| Personal dashboard route | src/app/dashboard/portfolio/page.tsx requires a signed-in user and wraps the editor in the portfolio appearance scope. | Source inspection. |
| Profile identity/details | src/app/dashboard/portfolio/PortfolioEditor.tsx loads the owner portfolio with GET /api/portfolio and presents full name, professional title, bio, location, booking timezone, profile photo, contact/social links, theme/template and separate dashboard/site backgrounds. | Source inspection. Name and title are browser-required; the server trims and validates core fields. |
| Save and discard | Main profile form sends PUT /api/portfolio. Successful responses replace both current and persisted state. Failed requests show a status message. A discard control restores the last persisted portfolio state. | Source inspection. No browser save/failure simulation was performed. |
| Content sections | Separate managers handle services, work experience, skills, projects, testimonials, insights, posts, consultation types and availability. PortfolioEditor defers mounting section managers until the relevant section is opened. | Source inspection and tests/portfolio-editor-demand-loading.test.mjs. |
| Owner boundary | src/app/api/portfolio/route.ts selects the portfolio by authenticated user ID. An adminUserId target is allowed only for SUPER_ADMIN. PUT requires a same-origin request. | Source inspection and tests/portfolio-api.test.mjs. |
| Input validation | API limits JSON body to 64 KB; requires name/title; limits name to 120, title to 180, bio to 10,000 and location to 160 characters; validates IANA timezone, registered templates/themes and safe external/social/media URLs. | Source inspection and tests/portfolio-api.test.mjs for owner, origin, malformed body, unsafe URLs and template allow-list. |
| Content mutation protections | Individual content routes check same-origin before session lookup or mutation. Content-order service tests exercise commit/rollback behavior. | Source inspection and tests/portfolio-content-origin-guard.test.mjs and tests/portfolio-content-order.test.mjs. |

## Findings for user-entered details

1. **Published profile edits are blocked.** The editor calls canSaveThroughLegacyPortfolioEndpoint before submitting. If the portfolio is published, it shows that draft-safe saving is not available and does not send the edit. This protects the current public version, but it means users cannot update profile details while published until a draft workflow exists.
2. **Client and server limits differ.** The main name/title/bio/location controls do not expose maxLength limits or field-level invalid state. The API enforces limits and returns a general portfolio validation message. A user can type beyond the accepted length and discover the limit only at save time.
3. **Persistence feedback exists but is not browser-verified here.** The editor uses a status message, distinguishes missing server response and network failure, and offers a discard-local-edits action. We did not test reload persistence, concurrent edits, or failure recovery in the browser.
4. **Section isolation is partly covered.** Demand-loading is tested, and several content routes have same-origin tests. This review does not prove each manager’s required fields, edit/delete behavior, long text limits, media replacement or account ownership end-to-end.

## Verification gaps

- Run existing portfolio API, content-origin, content-order and editor-demand-loading tests and record the exact command/result.
- Exercise normal and boundary values for each core field, including whitespace-only required fields, maximum length and just-over-limit values, invalid timezone, unsafe social URL, failed media upload and network failure.
- Verify a second signed-in account cannot read or mutate the first account’s portfolio or its content-manager records. Confirm admin targeting fails for non-SUPER_ADMIN users.
- Browser-check unsaved-change discard, save status announcements, keyboard labels/focus, and persistence after reload.
- Decide and implement a draft-safe edit path for published portfolios before treating published profile editing as complete.

## Status

This is partial source and test mapping, not a verification pass. C850-051, C850-066 and C850-069 through C850-076 remain **OPEN / UNVERIFIED / OWNER ACCEPTANCE PENDING**. No application code or canonical register status was changed.
