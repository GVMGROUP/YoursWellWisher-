with ranked_pending_payments as (
  select id,row_number() over(partition by user_id order by created_at desc,id desc) as position
  from public.payments
  where status='PENDING'
)
update public.payments
set status='EXPIRED',updated_at=now()
where id in (
  select id from ranked_pending_payments where position>1
);

create unique index if not exists payments_one_pending_per_user
on public.payments(user_id)
where status='PENDING';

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

  period_start := now();
  period_end := case
    when payment_row.metadata->>'billing'='yearly' then period_start + interval '1 year'
    else period_start + interval '1 month'
  end;

  update public.payments
  set status='SUCCESS',
      cashfree_payment_id=coalesce(p_cashfree_payment_id,cashfree_payment_id),
      updated_at=period_start
  where id=payment_row.id;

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

create or replace function public.expire_subscriptions()
returns integer
language plpgsql
security definer
set search_path=public
as $$
declare
  expired_row record;
  expired_count integer := 0;
begin
  for expired_row in
    update public.subscriptions
    set status='expired',updated_at=now()
    where status in ('trial','active','cancelled')
      and current_period_end is not null
      and current_period_end <= now()
    returning id,user_id,plan,current_period_end
  loop
    insert into public.notifications(user_id,type,title,body,data)
    values(
      expired_row.user_id,
      'subscription_expired',
      case when expired_row.plan='trial' then 'Your free trial has ended' else 'Your subscription has expired' end,
      'Choose a plan to continue using subscription features.',
      jsonb_build_object(
        'subscription_id',expired_row.id,
        'plan',expired_row.plan,
        'ended_at',expired_row.current_period_end
      )
    );
    expired_count := expired_count + 1;
  end loop;

  return expired_count;
end;
$$;

insert into public.notifications(user_id,type,title,body,data)
select
  subscriptions.user_id,
  'subscription_expired',
  case when subscriptions.plan='trial' then 'Your free trial has ended' else 'Your subscription has expired' end,
  'Choose a plan to continue using subscription features.',
  jsonb_build_object(
    'subscription_id',subscriptions.id,
    'plan',subscriptions.plan,
    'ended_at',subscriptions.current_period_end
  )
from public.subscriptions
where subscriptions.status='expired'
  and subscriptions.current_period_end is not null
  and subscriptions.current_period_end <= now()
  and not exists (
    select 1
    from public.notifications
    where notifications.user_id=subscriptions.user_id
      and notifications.type='subscription_expired'
      and notifications.data->>'subscription_id'=subscriptions.id::text
  );

revoke all on function public.confirm_cashfree_payment(text,text) from public,anon,authenticated;
revoke all on function public.expire_subscriptions() from public,anon,authenticated;
grant execute on function public.confirm_cashfree_payment(text,text) to service_role;
grant execute on function public.expire_subscriptions() to service_role;

notify pgrst,'reload schema';
