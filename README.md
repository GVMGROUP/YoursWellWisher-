# YoursWellWisher

A Vite-powered emotional-wellness community and guidance platform. The original landing-page design is preserved; Supabase provides authentication and database services, and Cashfree provides verified Indian payments.

## Important setup

This application requires real Supabase and Cashfree credentials. No credentials are committed or invented.

1. Copy `.env.example` to `.env.local`.
2. Create a Supabase project.
3. Run all SQL migration files in `supabase/migrations` in numeric order using the Supabase SQL editor.
4. In Supabase Auth, enable email/password and configure the site URL and redirect URLs.
5. Set the public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` values.
6. Set server-only `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, Cashfree, and webhook values in Vercel Project Settings.
7. Create a Cashfree sandbox account for testing.
8. Register `/api/cashfree-webhook` as the Cashfree webhook URL.
9. Deploy to Vercel.

## Database setup

Execute in order:

- `supabase/migrations/001_initial_schema.sql`
- `supabase/migrations/002_admin_and_entitlements.sql`
- `supabase/migrations/003_existing_accounts_and_public_profiles.sql`
- `supabase/migrations/004_subscription_lifecycle.sql`

The schema creates profiles, trials, subscriptions, payments, community content, guide workflows, conversations, messages, audio requests, reports, blocks, notifications, and audit records. Row Level Security is enabled. The third migration backfills accounts created before setup and exposes only anonymous usernames for public community rendering. The fourth migration makes Cashfree payment confirmation idempotent and expires trials/subscriptions with a persistent notification from the daily Vercel cron.

To create the first admin, update the profile directly in Supabase after the account exists:

```sql
update public.profiles set role = 'admin' where id = 'AUTH_USER_UUID';
```

To approve a guide, set both the profile role and guide verification status:

```sql
update public.profiles set role = 'guide' where id = 'GUIDE_AUTH_USER_UUID';
update public.guide_profiles
set verification_status = 'approved'
where id = 'GUIDE_AUTH_USER_UUID';
```

## Payment setup

Create Cashfree orders only through `/api/payment-order`. Payment success is never trusted directly from browser state. The server creates orders and verifies server-side status through `/api/payment-status` and signed webhook events.

Cashfree webhook secrets must match the secret configured for the webhook in the Cashfree dashboard. Configure `CASHFREE_WEBHOOK_SECRET` with that secret. The Cashfree return page checks order status server-side; webhooks provide the asynchronous confirmation path. Production payments have processing fees and settlement terms determined by Cashfree.

## Local development

```bash
npm install
npm run dev
```

Build validation:

```bash
npm run build
```

## Retention

Messages use `expires_at` set to six months after creation. Vercel cron calls `/api/cleanup` daily and replaces expired message body content. Delete conversation support and account deletion endpoints are included. Supabase backups may retain data according to their own lifecycle; backups are not promised to be deleted immediately.

## Audio limitations

The MVP includes consented audio-session requests and scheduling records. Provider audio signaling infrastructure is not included. The free-cost deployment can use WebRTC between consenting participants, but production NAT traversal may require a TURN service, which can introduce a cost. Do not enable audio live until signaling, TURN, recording policy, consent, and guide availability are deployed.

## Security checklist

- Never expose `SUPABASE_SERVICE_ROLE_KEY`, `CASHFREE_SECRET_KEY`, or webhook secrets to the browser.
- Require HTTPS in production.
- Review all RLS policies against real test accounts.
- Add rate limiting at Vercel/Supabase edge infrastructure before public launch.
- Moderate community content and reports.
- Require guide identity and qualification documents outside the public database.
- Do not claim anonymity beyond the application's infrastructure and administrator access.
- Use logs that exclude message content and payment secrets.
