# YoursWellWisher

A Vite-powered emotional-wellness community and guidance platform. The original landing-page design is preserved; Supabase provides authentication and database services, and Cashfree provides verified Indian payments.

## Important setup

This application requires real Supabase and Cashfree credentials. No credentials are committed or invented.

1. Copy `.env.example` to `.env.local`.
2. Create a Supabase project.
3. Run all SQL migration files in `supabase/migrations` in numeric order using the Supabase SQL editor.
4. In Supabase Auth, enable email/password and configure the production site URL and redirect URLs (including the password-reset redirect).
5. Set the public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` values.
6. Set server-only `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, Cashfree, webhook, and `CRON_SECRET` values in Vercel Project Settings. Vercel uses `CRON_SECRET` to authorize the scheduled cleanup request; use a long random value and never expose it with a `VITE_` prefix.
7. Create a Cashfree sandbox account for testing.
8. Register `/api/cashfree-webhook` as the Cashfree webhook URL.
9. Deploy to Vercel.

## Database setup

Execute in order:

- `supabase/migrations/001_initial_schema.sql`
- `supabase/migrations/002_admin_and_entitlements.sql`
- `supabase/migrations/003_existing_accounts_and_public_profiles.sql`
- `supabase/migrations/004_subscription_lifecycle.sql`
- `supabase/migrations/005_authorization_hardening.sql`
- `supabase/migrations/006_private_anonymous_community_reads.sql`
- `supabase/migrations/007_account_deletion_retention.sql`
- `supabase/migrations/008_community_block_controls.sql`
- `supabase/migrations/009_private_profile_avatars.sql`
- `supabase/migrations/010_ai_chat_usage_limits.sql`

The schema creates profiles, trials, subscriptions, payments, community content, guide workflows, conversations, messages, audio requests, reports, blocks, notifications, AI usage limits, and audit records. Row Level Security is enabled. The third migration backfills accounts created before setup and exposes anonymous usernames for public community rendering. The fourth migration makes Cashfree payment confirmation idempotent and expires trials/subscriptions with a persistent notification from the daily Vercel cron. The fifth migration prevents member self-promotion, guide self-verification, forged notifications, comments on posts that disallow replies, and unauthorized audio-session requests. The sixth removes direct public reads of post/comment author IDs and replaces them with authenticated projections containing anonymous usernames only. The seventh anonymizes retained payment ownership on account deletion and removes customer details from webhook event records. The eighth adds username-based blocking and applies block rules to community feeds, comments, and reactions. The ninth creates a private profile-photo bucket with per-user storage policies. The tenth adds a server-enforced daily AI message limit without storing conversation text.

Run each migration once, in numeric order, in Supabase Dashboard → SQL Editor. If migrations 001–004 already ran successfully, run migrations 005–010 in order. If migrations 001–009 are already applied, run only 010. Do not rerun earlier files that create types/tables unless you know they are safe to rerun.

The dashboard profile menu includes Profile & settings, Privacy, Log out, and Delete account. Profile photos are optional, limited to 5 MB (JPG/PNG/WebP), stored privately, and only accessible to their owner. The header's points marker says “Points not active yet” because a rewards ledger and redemption feature are not implemented; it does not display a fabricated balance.

## AI wellbeing companion

The overview and sidebar link to a real AI chat powered server-side by Cloudflare Workers AI (`@cf/meta/llama-3.1-8b-instruct`). Users must be logged in and explicitly consent to the provider notice before sending a message. Conversation content stays in browser memory and is not saved by this application; an account-only daily usage counter is stored to enforce a limit of 20 messages per account per UTC day. The endpoint asks the model not to diagnose or prescribe and includes a direct crisis-resource response for explicit self-harm language. The feature is not psychotherapy, medical care, or emergency support.

To configure the free-tier provider:

1. Create/sign in to a Cloudflare account and open **Workers AI** in the dashboard.
2. Use **Use REST API** to create a Workers AI API token with **Workers AI - Read and Edit** permissions and copy your Cloudflare Account ID.
3. Add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as server-only environment variables in Vercel. Never use a `VITE_` prefix.
4. Apply `010_ai_chat_usage_limits.sql` after migrations 001–009 and redeploy.

Cloudflare currently documents a shared free allocation of 10,000 Neurons per day for Workers AI; the feature may become unavailable when the platform-wide allocation or provider rate limits are reached. On Workers Free, requests above the allocation fail; paid usage above the free allocation can incur charges if the Cloudflare account is upgraded to a paid plan. Keep the Cloudflare account on its Free plan to avoid usage-based AI charges. Cloudflare says standard inference inputs and outputs are not retained after processing and are not used to train models; its terms and limited exceptions still apply. The UI links users to the current data-use terms.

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
