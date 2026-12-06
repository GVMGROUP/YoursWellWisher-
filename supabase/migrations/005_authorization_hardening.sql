revoke update on public.profiles from anon,authenticated;
grant update(display_name,avatar_url,bio) on public.profiles to authenticated;

drop policy if exists "guide profile owner manage" on public.guide_profiles;
create policy "guide profile owner read" on public.guide_profiles
for select using(auth.uid()=id);
create policy "guide profile owner insert pending" on public.guide_profiles
for insert with check(auth.uid()=id and verification_status='pending');
create policy "guide profile owner update" on public.guide_profiles
for update using(auth.uid()=id) with check(auth.uid()=id);
create policy "guide profile owner delete" on public.guide_profiles
for delete using(auth.uid()=id);

revoke insert,update,delete on public.guide_profiles from anon,authenticated;
grant insert(id,expertise,languages,availability,intro) on public.guide_profiles to authenticated;
grant update(expertise,languages,availability,intro) on public.guide_profiles to authenticated;
grant delete on public.guide_profiles to authenticated;

create or replace function public.prevent_guide_review_field_changes()
returns trigger
language plpgsql
security definer
set search_path=public
as $$
begin
  if auth.role()='service_role' or public.has_role('admin') then
    return new;
  end if;

  if tg_op='INSERT' then
    if new.verification_status<>'pending' or new.rating is not null or new.rating_count<>0 then
      raise exception 'Guide verification and ratings are managed by administrators';
    end if;
  elsif new.verification_status is distinct from old.verification_status
     or new.rating is distinct from old.rating
     or new.rating_count is distinct from old.rating_count then
    raise exception 'Guide verification and ratings are managed by administrators';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_guide_review_fields on public.guide_profiles;
create trigger protect_guide_review_fields
before insert or update on public.guide_profiles
for each row execute function public.prevent_guide_review_field_changes();

drop policy if exists "notifications owner" on public.notifications;
create policy "notifications owner read" on public.notifications
for select using(auth.uid()=user_id);
create policy "notifications owner update" on public.notifications
for update using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy "notifications owner delete" on public.notifications
for delete using(auth.uid()=user_id);

revoke insert,update,delete on public.notifications from anon,authenticated;
grant update(read_at),delete on public.notifications to authenticated;

drop policy if exists "audio member create" on public.audio_sessions;
create policy "premium member request approved guide audio" on public.audio_sessions
for insert with check(
  auth.uid()=user_id
  and consent_user=true
  and public.can_use_premium()
  and exists(
    select 1
    from public.guide_profiles
    where guide_profiles.id=guide_id
      and guide_profiles.verification_status='approved'
  )
);

drop policy if exists "comment insert" on public.comments;
create policy "comment insert on enabled community post" on public.comments
for insert with check(
  auth.uid()=author_id
  and exists(
    select 1
    from public.posts
    where posts.id=post_id
      and posts.visibility='community'
      and posts.allow_comments=true
      and posts.moderation_status='approved'
  )
);

notify pgrst,'reload schema';
