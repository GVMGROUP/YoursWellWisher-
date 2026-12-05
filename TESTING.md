# Testing checklist

## Configuration
- [ ] Supabase migrations complete without errors.
- [ ] Email confirmation and password reset redirects use the production domain.
- [ ] Public environment variables are set.
- [ ] Service-role and Cashfree secrets exist only in Vercel server environment.
- [ ] Vercel cron is configured and `CRON_SECRET` or Vercel Cron authentication is used.

## Authentication
- [ ] Registration creates a profile and 30-day trial.
- [ ] Registration requires an age/consent checkbox.
- [ ] Email verification is required or otherwise configured.
- [ ] Login and logout work in a new browser session.
- [ ] Password reset sends a reset email.
- [ ] Anonymous username is shown instead of email.
- [ ] Account deletion removes auth and associated server data.

## Community
- [ ] Public posts appear anonymously.
- [ ] Private posts are visible only to their author.
- [ ] Comment controls work for posts that allow responses.
- [ ] Comment and post delete controls remove only owned content.
- [ ] Care reactions cannot create duplicate entitlements or records.
- [ ] Reports reach the database and admin moderation view.
- [ ] Block and moderation controls are tested after launch infrastructure is complete.

## Payments
- [ ] Cashfree sandbox order is created only by the server.
- [ ] Browser cannot activate a subscription directly through database state.
- [ ] `/api/payment-status` verifies with Cashfree server-side.
- [ ] Signed webhook updates payment and subscription once.
- [ ] Duplicate webhook deliveries are ignored.
- [ ] Replaying a successful payment status or webhook does not extend the subscription period twice.
- [ ] A user cannot create overlapping pending Cashfree orders.
- [ ] Returning from Cashfree verifies the order and opens the dashboard only after server confirmation.
- [ ] Failed payments do not activate entitlements.
- [ ] Monthly and annual periods have correct expiry dates.
- [ ] Daily expiry job marks ended trials/subscriptions expired and creates a dashboard notification once.

## Guidance
- [ ] Only approved guide profiles appear publicly.
- [ ] Only premium active subscribers can submit guide requests.
- [ ] Guide role and verification require server/database approval.
- [ ] Participants cannot access other conversations.
- [ ] Messages insert timestamps and delivery states.
- [ ] Real-time updates work across two authenticated browsers.
- [ ] Audio requests require user consent and premium entitlement.

## Privacy
- [ ] Message cleanup replaces body content after six months.
- [ ] Conversation deletion controls delete or anonymize content.
- [ ] Account deletion flow is tested.
- [ ] Supabase logs and backups are reviewed for retention behavior.
- [ ] Payment and auth secrets are absent from browser bundles and source.

## Security
- [ ] Direct table calls test RLS as anonymous, member, guide, and admin.
- [ ] Other users cannot read private posts or private conversations.
- [ ] Service-role key is never placed in `VITE_` variables.
- [ ] Webhook signature verification is tested with real Cashfree headers.
- [ ] Rate limits and abuse controls are enabled at the public edge.
