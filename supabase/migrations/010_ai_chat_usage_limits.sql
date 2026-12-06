create table if not exists public.ai_chat_usage(
  user_id uuid primary key references public.profiles(id) on delete cascade,
  usage_date date not null,
  request_count integer not null default 0 check(request_count between 0 and 20)
);

alter table public.ai_chat_usage enable row level security;
revoke all on public.ai_chat_usage from public,anon,authenticated;

create or replace function public.consume_ai_chat_quota()
returns boolean
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare updated_count integer;
begin
  if auth.uid() is null then
    return false;
  end if;

  insert into public.ai_chat_usage(user_id,usage_date,request_count)
  values(auth.uid(),(now() at time zone 'utc')::date,1)
  on conflict(user_id) do update
    set usage_date=excluded.usage_date,
        request_count=case
          when public.ai_chat_usage.usage_date=excluded.usage_date
            then public.ai_chat_usage.request_count+1
          else 1
        end
    where public.ai_chat_usage.usage_date<>excluded.usage_date
       or public.ai_chat_usage.request_count<20
  returning request_count into updated_count;

  return updated_count is not null;
end;
$$;

revoke all on function public.consume_ai_chat_quota() from public,anon,authenticated;
grant execute on function public.consume_ai_chat_quota() to authenticated;

notify pgrst,'reload schema';
