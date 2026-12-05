create or replace function public.has_role(required_role app_role)
returns boolean language sql stable security definer set search_path=public
as $$
  select exists(select 1 from public.profiles where id=auth.uid() and role=required_role);
$$;

create policy "admin profiles manage" on public.profiles for all using(public.has_role('admin')) with check(public.has_role('admin'));
create policy "admin posts manage" on public.posts for all using(public.has_role('admin')) with check(public.has_role('admin'));
create policy "admin comments manage" on public.comments for all using(public.has_role('admin')) with check(public.has_role('admin'));
create policy "admin reports manage" on public.reports for all using(public.has_role('admin')) with check(public.has_role('admin'));
create policy "admin guides manage" on public.guide_profiles for all using(public.has_role('admin')) with check(public.has_role('admin'));
create policy "admin subscriptions manage" on public.subscriptions for all using(public.has_role('admin')) with check(public.has_role('admin'));
create policy "admin payments manage" on public.payments for all using(public.has_role('admin')) with check(public.has_role('admin'));

create or replace function public.can_use_premium()
returns boolean language sql stable security definer set search_path=public
as $$
  select exists(
    select 1 from public.subscriptions
    where user_id=auth.uid()
      and plan='premium'
      and status='active'
      and current_period_end > now()
  );
$$;

create policy "premium guide request member" on public.guide_requests
for insert with check(auth.uid()=user_id and public.can_use_premium());

create policy "premium guide conversation create" on public.conversations
for insert with check(
  public.can_use_premium()
  and auth.uid()=participant_a
);

drop policy if exists "guide request member create" on public.guide_requests;
