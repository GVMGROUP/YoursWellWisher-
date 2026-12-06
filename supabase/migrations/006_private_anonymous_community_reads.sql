revoke select on public.public_profiles from anon,authenticated;
drop view public.public_profiles;

revoke select on public.posts,public.comments from public,anon,authenticated;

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
  order by comments.created_at asc
  limit 300;
$$;

create or replace function public.get_private_journal()
returns table(post_id uuid,body text,created_at timestamptz)
language sql
stable
security definer
set search_path=public
as $$
  select posts.id,posts.body,posts.created_at
  from public.posts
  where posts.author_id=auth.uid()
    and posts.visibility='private'
  order by posts.created_at desc
  limit 500;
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
  );
$$;

drop policy if exists "comment insert on enabled community post" on public.comments;
create policy "comment insert on enabled community post" on public.comments
for insert with check(
  auth.uid()=author_id
  and public.can_comment_on_community_post(post_id)
);

revoke all on function public.get_community_feed(integer) from public,anon,authenticated;
revoke all on function public.get_community_comments(uuid[]) from public,anon,authenticated;
revoke all on function public.get_private_journal() from public,anon,authenticated;
revoke all on function public.can_comment_on_community_post(uuid) from public,anon,authenticated;
grant execute on function public.get_community_feed(integer) to authenticated;
grant execute on function public.get_community_comments(uuid[]) to authenticated;
grant execute on function public.get_private_journal() to authenticated;
grant execute on function public.can_comment_on_community_post(uuid) to authenticated;

notify pgrst,'reload schema';
