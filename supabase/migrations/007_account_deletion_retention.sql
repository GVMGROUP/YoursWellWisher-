alter table public.payments
  alter column user_id drop not null;

alter table public.payments
  drop constraint if exists payments_user_id_fkey;

alter table public.payments
  add constraint payments_user_id_fkey
  foreign key(user_id) references public.profiles(id) on delete set null;

update public.cashfree_webhook_events
set payload=jsonb_strip_nulls(jsonb_build_object(
  'type',payload->'type',
  'event_time',payload->'event_time',
  'order_id',payload#>'{data,order,order_id}',
  'order_amount',payload#>'{data,order,order_amount}',
  'order_currency',payload#>'{data,order,order_currency}',
  'payment_id',payload#>'{data,payment,cf_payment_id}',
  'payment_status',payload#>'{data,payment,payment_status}',
  'payment_amount',payload#>'{data,payment,payment_amount}',
  'payment_currency',payload#>'{data,payment,payment_currency}'
));

create or replace function public.confirm_cashfree_payment(
  p_order_id text,
  p_cashfree_payment_id text default null
)
returns boolean
language plpgsql
security definer
set search_path=public
as $$
declare
  payment_row public.payments%rowtype;
  period_start timestamptz;
  period_end timestamptz;
begin
  select * into payment_row
  from public.payments
  where cashfree_order_id=p_order_id
  for update;

  if not found then
    return false;
  end if;

  if payment_row.status='SUCCESS' then
    return true;
  end if;

  update public.payments
  set status='SUCCESS',
      cashfree_payment_id=coalesce(p_cashfree_payment_id,cashfree_payment_id),
      updated_at=now()
  where id=payment_row.id;

  if payment_row.user_id is null then
    return true;
  end if;

  period_start := now();
  period_end := case
    when payment_row.metadata->>'billing'='yearly' then period_start + interval '1 year'
    else period_start + interval '1 month'
  end;

  update public.subscriptions
  set plan=payment_row.plan,
      status='active',
      provider_subscription_id=p_order_id,
      current_period_start=period_start,
      current_period_end=period_end,
      updated_at=period_start
  where user_id=payment_row.user_id;

  if not found then
    insert into public.subscriptions(
      user_id,plan,status,provider_subscription_id,current_period_start,current_period_end
    ) values (
      payment_row.user_id,payment_row.plan,'active',p_order_id,period_start,period_end
    );
  end if;

  return true;
end;
$$;

revoke all on function public.confirm_cashfree_payment(text,text) from public,anon,authenticated;
grant execute on function public.confirm_cashfree_payment(text,text) to service_role;

notify pgrst,'reload schema';
