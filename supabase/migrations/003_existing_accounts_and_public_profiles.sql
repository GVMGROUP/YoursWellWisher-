insert into public.profiles(id,anonymous_username,trial_started_at,trial_ends_at)
select
  users.id,
  'WellWisher_' || substr(replace(users.id::text,'-',''),1,8),
  users.created_at,
  users.created_at + interval '30 days'
from auth.users users
on conflict(id) do nothing;

insert into public.subscriptions(user_id,plan,status,current_period_start,current_period_end)
select
  profiles.id,
  'trial',
  case when profiles.trial_ends_at > now() then 'trial'::subscription_status else 'expired'::subscription_status end,
  profiles.trial_started_at,
  profiles.trial_ends_at
from public.profiles
left join public.subscriptions on subscriptions.user_id=profiles.id
where subscriptions.id is null;

create or replace view public.public_profiles
with (security_barrier=true)
as
select id,anonymous_username
from public.profiles;

grant select on public.public_profiles to anon,authenticated;

notify pgrst,'reload schema';
