# YourSwellWisher implementation plan

Audit date: 2026-12-06

## Current architecture

- **Frontend:** Vite-built, vanilla JavaScript single-page application. `index.html` holds the landing page and dialogs; `src/app.js` handles navigation, Supabase calls, and dashboard sections; `src/styles.css` extends the existing theme.
- **Authentication and data:** `@supabase/supabase-js` uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the browser. The browser accesses PostgreSQL directly and therefore depends on Supabase RLS being correct.
- **Server:** Vercel Node serverless handlers under `api/` use `SUPABASE_SERVICE_ROLE_KEY` for account deletion, Cashfree payments/webhooks, and daily cleanup.
- **Deployment:** `vercel.json` enables clean URLs and one daily cron (`/api/cleanup`). No Vercel project credentials or remote Supabase database connection are available in this workspace, so the live database and deployment cannot be inspected or changed here.
- **Database:** Four ordered SQL migrations create profiles, trials/subscriptions, payments, community posts/comments/reactions, reports/blocks, guides/requests, conversations/messages, audio request records, notifications, and audit events. There is no migration runner or automated database test suite in the repository.
- **Dependencies:** Supabase JS and Vite only. No router, UI framework, or test runner is configured. AI uses the Cloudflare Workers AI REST API without a new package; matching/signaling and audio SDKs are absent.
- **Environment:** `.env.local` is ignored by Git. It contains only the two Vite public Supabase variable names; secret values were not inspected. `.env.example` lists server-side Supabase and Cashfree settings.

## Existing capabilities

- The original landing-page design, plan cards, login/signup screen, hash-based `#/login` and `#/app` views, and a private dashboard shell.
- Supabase email/password signup, login, reset-email request, session persistence, anonymous username generation, and trial creation are wired in the client/database trigger. Email verification behavior depends on Supabase Auth project settings.
- A database-backed community feed, post/comment/reaction/report calls, journal entries stored as private posts, guide listings/requests, guidance conversations, and audio-session request records are present. Their real usability depends on applying the migrations and enforcing the policies below.
- Cashfree order creation, order status lookup, signed webhook handling, subscription activation, and expiry notifications have server-side paths. They cannot be tested end-to-end without configured Supabase/Cashfree services and a deployed Vercel environment.
- Message expiry and daily cleanup code exist. Supabase backup retention remains provider-controlled.
- Build validation is available through `npm run build`; no test or lint script is defined.

## Incomplete, demo-only, or absent

- AI companion now uses a server-side Cloudflare Workers AI endpoint, explicit provider consent, a per-account daily quota, crisis-resource handling, and in-memory-only chat history. It requires Cloudflare credentials and migration 010; it is not medical or emergency care.
- Stranger matching, queueing, accepted matches, and anonymous stranger messaging are not implemented.
- Audio UI only saves a preferred time as an `audio_sessions` row; the page explicitly says it does not dispatch a listener. There is no signaling, WebRTC, or call transport.
- Guide selection is a basic profile list/request. Guide verification, acceptance-to-conversation workflow, availability, ratings, mentor dashboard, and real session delivery are incomplete.
- Dashboard now has a responsive action-focused overview for existing features, profile settings with private profile photo uploads, and a profile menu for settings, privacy, logout, and account deletion. Mood tracking, reward ledger/redemption, activity sections, and notification management are still absent.
- Subscription cancellation, renewal automation, grace periods, invoices/receipts, and a complete payment-history UX are absent. Cashfree one-time order integration is not a recurring billing implementation.
- Community now supports owner deletion and username-based blocking with server-side feed/comment/reaction enforcement. Search/categories, robust moderation workflow, spam controls, block-aware reports, and real-time interaction safeguards remain.
- AI still requires Cloudflare setup and deployed validation. Stranger matching and real audio must not be represented as operational until implemented and tested.

## Security and reliability findings

- **Critical, addressed first:** self-update policies on `profiles` let a user try to change `role` or `is_suspended`; the owner-wide `guide_profiles` policy lets a guide try to approve their own verification; owner-wide notification access permits forged notifications. Migration 005 narrows these permissions.
- **Critical, addressed first:** cleanup previously allowed anyone to invoke the cron when `CRON_SECRET` was unset (or spoof a cron header). It now requires an exact `Authorization: Bearer <CRON_SECRET>` match; configure the same secret in Vercel so scheduled cleanup continues to work.
- Migration 006 and the community UI now use restricted RPC projections for public posts/comments and private journal reads. They omit author Auth UUIDs and the public profile view is removed. Apply the migration before deploying this frontend. Other areas (notably guide and conversation data) still need review for identifier exposure.
- Current policies do not consistently enforce business rules server-side (for example audio entitlement/approved-guide checks, comment opt-in, and guide request state changes). Frontend checks alone are bypassable.
- Migration 007 keeps payment reconciliation rows but detaches their user foreign key on account deletion, scrubs PII from stored Cashfree webhook payloads, and only activates a payment for an account that still exists. Account deletion now relies on database cascades rather than ignoring intermediate update failures. Apply the migration before relying on this behavior.
- Several frontend database operations omit error handling. The app can show a successful action when a database request failed.
- Current API handlers need shared request validation, consistent provider/network error handling, and abuse/rate controls. No edge rate limiter is configured.
- Payment configuration, webhook behavior, RLS, account deletion, and data retention have not been verified against the live Supabase/Vercel projects.

## Required database work

1. Apply all migrations `001`–`009` once, in numeric order, if none have been run. If `001`–`004` have already succeeded, apply `005`–`009` in order. Run each complete file in Supabase Dashboard → SQL Editor and wait for success before the next.
2. Apply migration 006 and verify that community and journal flows use the privacy-preserving RPC projections; then review guide and conversation data for identifier exposure.
3. Add normalized journal, moods, stranger queue/match, conversation lifecycle, reward ledger/redemption, and mentor workflow tables only as their associated server-authorized features are implemented.
4. Add transactional database functions for atomic matching and reward operations; add RLS tests using separate member/guide/admin identities.
5. Confirm account-deletion cascades and payment anonymization on the live Supabase project; define backup and audit retention before promising complete erasure.

## Implementation sequence

1. **Audit and permission baseline:** document existing behavior, remove privilege escalation paths, fail closed for scheduled jobs, and add regression checks.
2. **Identity and authorization:** harden public anonymous projections, profile settings, verification, role boundaries, auth routing, and account deletion. Verify Auth settings manually in the correct Supabase project.
3. **Dashboard foundation:** turn the overview into a useful, responsive authenticated home using only real account data and working routes.
4. **Subscription and payment lifecycle:** finish server-side entitlement checks, payment history/receipts, cancellation/refund disclosures, and provider-tested webhook workflows.
5. **Community and private journal:** enforce visibility, comments, report/block rules, moderation, input limits, and ownership with RLS and focused tests.
6. **AI support:** configure Cloudflare Workers AI credentials, apply the server-enforced usage migration, and validate safety and privacy behavior in a deployed staging environment.
7. **Mentor workflow:** implement applications/verification, approval, requests, participant-safe conversations, schedules, and feedback.
8. **Stranger matching:** create an atomic matchmaking queue and short-lived session workflow before exposing live chat.
9. **Audio:** only after real signaling/WebRTC and consent flows exist; document TURN and other possible service costs.
10. **Rewards:** implement an immutable, transactionally updated ledger, server-side eligibility/daily limits, and controlled benefit redemption; points are not cash.
11. **Admin and operations:** protected server-side moderation, verification, subscription, redemption, and audit tools; retention monitoring and rate limits.
12. **Release verification:** exercise multi-account RLS tests, auth, payments, retention, matching concurrency, and audio in the deployed staging environment before describing those features as production-ready.

## Initial implementation status

- [x] Repository inventory and architecture/data-flow audit.
- [x] Document known implementation gaps and security concerns.
- [x] Add migration 005 for profile, guide verification, notification, comment, and audio authorization hardening.
- [x] Require a configured secret for the cleanup endpoint.
- [x] Remove scripted fake AI replies and add an honest action-focused dashboard using existing flows.
- [x] Route community and journal reads through projections that omit Auth UUIDs.
- [x] Preserve minimal payment records while removing their account link and sanitizing webhook payloads on account deletion.
- [x] Add community block/unblock and enforce blocks in database-backed community reads and reactions.
- [x] Add private profile-photo storage with owner-only policies, profile settings, and account-deletion cleanup.
- [x] Replace the dashboard website-return button with profile actions and clearly mark rewards points as unavailable until a real ledger exists.
- [x] Add an AI wellbeing chat to the overview with provider disclosure/consent, server-side inference, a 20-message daily database quota, and immediate-risk guidance.
- [x] Add a floating back-to-top control for the dashboard's independently scrolling content and landing page.
- [ ] Apply migration 005 to the Supabase project (requires manual SQL Editor access).
- [ ] Apply migration 006 before deploying the updated community frontend.
- [ ] Apply migration 007 before testing account deletion.
- [ ] Apply migration 008 before testing community blocking.
- [ ] Apply migration 009 before enabling profile-photo uploads.
- [ ] Apply migration 010 and configure Cloudflare Workers AI credentials before enabling AI chat.
- [ ] Run deployed integration tests (requires project credentials and provider test accounts).
