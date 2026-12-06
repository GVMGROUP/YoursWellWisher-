create or replace function public.get_community_feed(p_limit integer default 30)
returns table(
  post_id uuid,
  body text,
  allow_comments boolean,
  created_at timestamptz,
  author_username text,
  is_mine boolean
)
language sql
stable
security definer
set search_path=public
as $$
  select
    posts.id,
    posts.body,
    posts.allow_comments,
    posts.created_at,
    profiles.anonymous_username,
    posts.author_id=auth.uid()
  from public.posts
  join public.profiles on profiles.id=posts.author_id
  where posts.visibility='community'
    and posts.moderation_status='approved'
    and not exists(
      select 1 from public.blocks
      where (blocks.blocker_id=auth.uid() and blocks.blocked_id=posts.author_id)
         or (blocks.blocker_id=posts.author_id and blocks.blocked_id=auth.uid())
    )
  order by posts.created_at desc
  limit greatest(1,least(coalesce(p_limit,30),50));
$$;

create or replace function public.get_community_comments(p_post_ids uuid[])
returns table(
  comment_id uuid,
  post_id uuid,
  body text,
  created_at timestamptz,
  author_username text,
  is_mine boolean
)
language sql
stable
security definer
set search_path=public
as $$
  select
    comments.id,
    comments.post_id,
    comments.body,
    comments.created_at,
    profiles.anonymous_username,
    comments.author_id=auth.uid()
  from public.comments
  join public.profiles on profiles.id=comments.author_id
  join public.posts on posts.id=comments.post_id
  where comments.post_id=any(coalesce(p_post_ids,'{}'::uuid[]))
    and comments.moderation_status='approved'
    and posts.visibility='community'
    and posts.moderation_status='approved'
    and not exists(
      select 1 from public.blocks
      where (blocks.blocker_id=auth.uid() and blocks.blocked_id=comments.author_id)
         or (blocks.blocker_id=comments.author_id and blocks.blocked_id=auth.uid())
         or (blocks.blocker_id=auth.uid() and blocks.blocked_id=posts.author_id)
         or (blocks.blocker_id=posts.author_id and blocks.blocked_id=auth.uid())
    )
  order by comments.created_at asc
  limit 300;
$$;

create or replace function public.can_comment_on_community_post(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path=public
as $$
  select exists(
    select 1
    from public.posts
    where posts.id=p_post_id
      and posts.visibility='community'
      and posts.allow_comments=true
      and posts.moderation_status='approved'
      and posts.author_id<>auth.uid()
      and not exists(
        select 1 from public.blocks
        where (blocks.blocker_id=auth.uid() and blocks.blocked_id=posts.author_id)
           or (blocks.blocker_id=posts.author_id and blocks.blocked_id=auth.uid())
      )
  );
$$;

create or replace function public.block_community_user(p_anonymous_username text)
returns boolean
language plpgsql
security definer
set search_path=public
as $$
declare target_id uuid;
begin
  if auth.uid() is null or char_length(trim(coalesce(p_anonymous_username,''))) not between 1 and 40 then
    return false;
  end if;

  select id into target_id
  from public.profiles
  where anonymous_username=trim(p_anonymous_username)
    and id<>auth.uid();

  if target_id is null then
    return false;
  end if;

  insert into public.blocks(blocker_id,blocked_id)
  values(auth.uid(),target_id)
  on conflict(blocker_id,blocked_id) do nothing;
  return true;
end;
$$;

create or replace function public.unblock_community_user(p_anonymous_username text)
returns boolean
language plpgsql
security definer
set search_path=public
as $$
declare removed_count integer;
begin
  if auth.uid() is null then
    return false;
  end if;

  delete from public.blocks
  using public.profiles
  where blocks.blocker_id=auth.uid()
    and blocks.blocked_id=profiles.id
    and profiles.anonymous_username=trim(coalesce(p_anonymous_username,''));
  get diagnostics removed_count=row_count;
  return removed_count>0;
end;
$$;

create or replace function public.get_blocked_community_users()
returns table(anonymous_username text,blocked_at timestamptz)
language sql
stable
security definer
set search_path=public
as $$
  select profiles.anonymous_username,blocks.created_at
  from public.blocks
  join public.profiles on profiles.id=blocks.blocked_id
  where blocks.blocker_id=auth.uid()
  order by blocks.created_at desc;
$$;

create or replace function public.can_react_to_community_post(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path=public
as $$
  select auth.uid() is not null and exists(
    select 1
    from public.posts
    where posts.id=p_post_id
      and posts.visibility='community'
      and posts.moderation_status='approved'
      and not exists(
        select 1 from public.blocks
        where (blocks.blocker_id=auth.uid() and blocks.blocked_id=posts.author_id)
           or (blocks.blocker_id=posts.author_id and blocks.blocked_id=auth.uid())
      )
  );
$$;

drop policy if exists "reaction all owner" on public.reactions;
create policy "reaction owner read" on public.reactions
for select using(auth.uid()=user_id);
create policy "reaction on visible community post" on public.reactions
for insert with check(
  auth.uid()=user_id
  and public.can_react_to_community_post(post_id)
);
create policy "reaction owner update visible community post" on public.reactions
for update using(auth.uid()=user_id)
with check(
  auth.uid()=user_id
  and public.can_react_to_community_post(post_id)
);
create policy "reaction owner delete" on public.reactions
for delete using(auth.uid()=user_id);

revoke all on function public.block_community_user(text) from public,anon,authenticated;
revoke all on function public.unblock_community_user(text) from public,anon,authenticated;
revoke all on function public.get_blocked_community_users() from public,anon,authenticated;
revoke all on function public.can_react_to_community_post(uuid) from public,anon,authenticated;
grant execute on function public.block_community_user(text) to authenticated;
grant execute on function public.unblock_community_user(text) to authenticated;
grant execute on function public.get_blocked_community_users() to authenticated;
grant execute on function public.can_react_to_community_post(uuid) to authenticated;

notify pgrst,'reload schema';
