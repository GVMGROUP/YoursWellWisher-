create extension if not exists pgcrypto;

create type app_role as enum ('member','guide','admin');
create type subscription_status as enum ('trial','active','cancelled','expired','past_due');
create type plan_code as enum ('trial','standard','premium');
create type moderation_status as enum ('pending','approved','removed');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  anonymous_username text unique not null,
  display_name text,
  role app_role not null default 'member',
  avatar_url text,
  bio text,
  is_suspended boolean not null default false,
  trial_started_at timestamptz not null default now(),
  trial_ends_at timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan plan_code not null,
  status subscription_status not null,
  provider_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  cashfree_order_id text unique not null,
  cashfree_payment_id text,
  plan plan_code not null,
  amount_paise integer not null check(amount_paise >= 0),
  currency text not null default 'INR',
  status text not null,
  invoice_url text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.cashfree_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider_event_id text,
  payload_hash text unique not null,
  payload jsonb not null,
  processed boolean not null default false,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check(char_length(body) between 1 and 3000),
  visibility text not null default 'community' check(visibility in ('community','private')),
  allow_comments boolean not null default true,
  moderation_status moderation_status not null default 'approved',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check(char_length(body) between 1 and 1000),
  moderation_status moderation_status not null default 'approved',
  created_at timestamptz not null default now()
);

create table public.reactions (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check(kind in ('support','care','hug')),
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);

create table public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(blocker_id,blocked_id),
  check(blocker_id <> blocked_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check(target_type in ('post','comment','message','guide','user')),
  target_id uuid not null,
  reason text not null check(char_length(reason) between 3 and 1000),
  status text not null default 'open' check(status in ('open','investigating','resolved','dismissed')),
  resolution text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.guide_profiles (
  id uuid primary key references public.profiles(id) on delete cascade,
  verification_status text not null default 'pending' check(verification_status in ('pending','approved','rejected','suspended')),
  expertise text[] not null default '{}',
  languages text[] not null default '{}',
  availability jsonb not null default '{}',
  intro text,
  rating numeric(3,2) check(rating between 0 and 5),
  rating_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.guide_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  guide_id uuid not null references public.guide_profiles(id) on delete cascade,
  status text not null default 'pending' check(status in ('pending','accepted','declined','cancelled','completed')),
  topic text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check(kind in ('community','guidance')),
  participant_a uuid not null references public.profiles(id) on delete cascade,
  participant_b uuid references public.profiles(id) on delete cascade,
  guide_request_id uuid references public.guide_requests(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check(char_length(body) between 1 and 5000),
  delivery_status text not null default 'sent' check(delivery_status in ('sent','delivered','read')),
  expires_at timestamptz not null default (now() + interval '6 months'),
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.audio_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  guide_id uuid not null references public.guide_profiles(id) on delete cascade,
  status text not null default 'requested' check(status in ('requested','accepted','declined','scheduled','live','completed','cancelled')),
  scheduled_at timestamptz,
  consent_user boolean not null default false,
  consent_guide boolean not null default false,
  room_token_hash text,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  data jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text,
  target_id uuid,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index posts_community_idx on public.posts(created_at desc) where moderation_status='approved' and visibility='community';
create index comments_post_idx on public.comments(post_id,created_at);
create index messages_conversation_idx on public.messages(conversation_id,created_at);
create index messages_expiry_idx on public.messages(expires_at) where deleted_at is null;
create index reports_status_idx on public.reports(status,created_at);
create index payments_user_idx on public.payments(user_id,created_at desc);
create index subscriptions_status_idx on public.subscriptions(status,current_period_end);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public as $$
declare suffix text;
begin
  suffix := substr(replace(gen_random_uuid()::text,'-',''),1,8);
  insert into public.profiles(id,anonymous_username)
  values(new.id,'WellWisher_' || suffix);
  insert into public.subscriptions(user_id,plan,status,current_period_start,current_period_end)
  values(new.id,'trial','trial',now(),now()+interval '30 days');
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.subscriptions enable row level security;
alter table public.payments enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.reactions enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.guide_profiles enable row level security;
alter table public.guide_requests enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.audio_sessions enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_events enable row level security;

create policy "profiles readable by owner" on public.profiles for select using(auth.uid()=id);
create policy "profiles update owner" on public.profiles for update using(auth.uid()=id) with check(auth.uid()=id);
create policy "subscriptions owner read" on public.subscriptions for select using(auth.uid()=user_id);
create policy "payments owner read" on public.payments for select using(auth.uid()=user_id);

create policy "community posts read" on public.posts for select using(
  moderation_status='approved' and (visibility='community' or author_id=auth.uid())
);
create policy "post insert member" on public.posts for insert with check(auth.uid()=author_id);
create policy "post delete owner" on public.posts for delete using(auth.uid()=author_id);
create policy "post update owner" on public.posts for update using(auth.uid()=author_id);

create policy "comment read" on public.comments for select using(moderation_status='approved');
create policy "comment insert" on public.comments for insert with check(auth.uid()=author_id);
create policy "comment delete owner" on public.comments for delete using(auth.uid()=author_id);

create policy "reaction all owner" on public.reactions for all using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy "blocks owner" on public.blocks for all using(auth.uid()=blocker_id) with check(auth.uid()=blocker_id);
create policy "reports insert" on public.reports for insert with check(auth.uid()=reporter_id);
create policy "reports owner read" on public.reports for select using(auth.uid()=reporter_id);

create policy "guide profile public approved" on public.guide_profiles for select using(verification_status='approved');
create policy "guide profile owner manage" on public.guide_profiles for all using(auth.uid()=id) with check(auth.uid()=id);
create policy "guide requests participant" on public.guide_requests for select using(auth.uid()=user_id or auth.uid()=guide_id);
create policy "guide request member create" on public.guide_requests for insert with check(auth.uid()=user_id);

create policy "conversation participants" on public.conversations for select using(auth.uid()=participant_a or auth.uid()=participant_b);
create policy "messages participants" on public.messages for select using(
  exists(select 1 from public.conversations c where c.id=conversation_id and (c.participant_a=auth.uid() or c.participant_b=auth.uid()))
);
create policy "message insert participants" on public.messages for insert with check(
  auth.uid()=sender_id and exists(select 1 from public.conversations c where c.id=conversation_id and (c.participant_a=auth.uid() or c.participant_b=auth.uid()))
);

create policy "audio participant" on public.audio_sessions for select using(auth.uid()=user_id or auth.uid()=guide_id);
create policy "audio member create" on public.audio_sessions for insert with check(auth.uid()=user_id);
create policy "notifications owner" on public.notifications for all using(auth.uid()=user_id) with check(auth.uid()=user_id);
