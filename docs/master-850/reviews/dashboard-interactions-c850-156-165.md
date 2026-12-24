# Dashboard interaction review — C850-156 to C850-165

**Review type:** Read-only source and test mapping  
**Repository ref:** codex/account-synced-display-studio  
**Decision boundary:** The requirements below remain proposals. This review records evidence and a concrete UI mismatch; it does not authorize a code change or requirement acceptance.

## Scope

- C850-156 contextual actions
- C850-157 loading states
- C850-158 empty states
- C850-159 error states
- C850-160 forms
- C850-163 popovers in the dashboard experience
- C850-164 feedback messages
- C850-165 responsive navigation

## Source evidence

- DashboardWidgetStudio.tsx supports widget selection, visibility, ordering, layout selection and reset. Optional live widgets track loading, ready and error states. Metric regions use role=status. Empty widgets can show “No matching records returned”; an empty dashboard shows a separate all-widgets-hidden prompt.
- ContextualGreeting.tsx includes contextual greeting data loading and a retry action when sources are unavailable. Its settings panel includes apply/cancel controls and a status notice.
- NotificationBell.tsx renders a labelled non-modal notification dialog and offers refresh, mark-read and mark-all-read interactions. The component has Escape and outside-click closing and restores trigger focus.
- DashboardTopNav.tsx has a mobile navigation button with expanded state, closes on Escape, focuses the first link when opened, and returns focus to its trigger when closed.
- The dashboard page includes empty lead copy and a link to the portfolio when a portfolio exists.

## Concrete mismatch: widget error recovery

DashboardWidgetStudio displays “Source unavailable. Open the workspace to retry.” when a live source fails. Its Open workspace link is rendered only when live.metric exists. In the error state, the metric is absent, so the widget does not render that link. The inspected widget code contains no per-widget retry control. This makes the recovery instruction unavailable from the error state. Add or identify a real retry path and update the message to match it before treating the error recovery criterion as satisfied.

## Evidence gaps

- Tests/product-dashboard-widgets.test.mjs covers registry/layout/preference sanitation and metric calculations, but does not exercise the visible loading, empty or failed-fetch interaction states.
- No dashboard interaction test was found for the widget error retry path, notification dialog placement/focus, mobile navigation with keyboard, or screen-reader announcements.
- The tests directory contains greeting preference/message tests, but the contextual retry state was not established as covered by those files.
- C850-160 is only partially mapped: dashboard widget customization uses controls and a settings editor exists for greetings; this review does not establish validation, persistence failure recovery, or keyboard error association for a dashboard form workflow.
- Notification behavior is a dialog, not proof of a general popover contract. The observed control does have Escape/outside dismissal and focus restoration; browser positioning and viewport collision behavior remain untested.

## Recommended next action

Fix the widget error instruction by providing a retry button that re-runs only the failed source group, or replace the text with an accurate destination link that is always rendered. Then add focused tests for loading → ready, loading → error → retry → ready, empty results, failed preference storage, and navigation/dialog keyboard behavior. Keep source-specific data failures isolated so a failed widget does not remove unrelated dashboard content.

## Status

C850-156, C850-157, C850-158, C850-159, C850-160, C850-163, C850-164 and C850-165 remain **OPEN / UNVERIFIED / OWNER ACCEPTANCE PENDING**. The error-state instruction mismatch is a source finding. It has not been fixed in this documentation-only review.
