import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

function json(response,status,data) {
  response.status(status).json(data);
}

export default async function handler(request,response) {
  if (request.method !== 'POST') return json(response,405,{error:'Method not allowed'});
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const appId = process.env.CASHFREE_APP_ID;
  const secret = process.env.CASHFREE_SECRET_KEY;
  if (!url || !serviceKey || !appId || !secret) return json(response,503,{error:'Payment provider is not configured'});

  const authorization = request.headers.authorization || '';
  const token = authorization.replace(/^Bearer\s+/i,'');
  if (!token) return json(response,401,{error:'Authentication required'});

  const supabase = createClient(url,serviceKey);
  const { data:{user}, error } = await supabase.auth.getUser(token);
  if (error || !user) return json(response,401,{error:'Invalid session'});

  const { plan, customerPhone } = request.body || {};
  const planConfig = {
    standard_monthly:{plan:'standard',amount:9900,billing:'monthly'},
    standard_yearly:{plan:'standard',amount:99900,billing:'yearly'},
    premium_monthly:{plan:'premium',amount:29900,billing:'monthly'}
  };
  if (!planConfig[plan]) return json(response,400,{error:'Invalid plan'});
  if (!/^[6-9]\d{9}$/.test(String(customerPhone || ''))) return json(response,400,{error:'A valid 10-digit Indian mobile number is required'});

  const stalePendingCutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const {error:stalePaymentError}=await supabase.from('payments')
    .update({status:'EXPIRED',updated_at:new Date().toISOString()})
    .eq('user_id',user.id)
    .eq('status','PENDING')
    .lt('created_at',stalePendingCutoff);
  if(stalePaymentError)return json(response,500,{error:'Could not check pending payments'});

  const {data:pendingPayment,error:pendingPaymentError}=await supabase.from('payments')
    .select('id')
    .eq('user_id',user.id)
    .eq('status','PENDING')
    .maybeSingle();
  if(pendingPaymentError)return json(response,500,{error:'Could not check pending payments'});
  if(pendingPayment)return json(response,409,{error:'A payment is already awaiting confirmation. Please wait a few minutes or try again later.'});

  const {data:currentSubscription,error:subscriptionError}=await supabase
    .from('subscriptions')
    .select('status,current_period_end')
    .eq('user_id',user.id)
    .maybeSingle();
  if(subscriptionError)return json(response,500,{error:'Could not check current subscription'});
  if(currentSubscription?.status==='active' && new Date(currentSubscription.current_period_end).getTime()>Date.now()){
    return json(response,409,{error:'You already have an active subscription. It must expire before another plan is purchased.'});
  }

  const customerId = `yww_${crypto.createHash('sha256').update(user.id).digest('hex').slice(0,20)}`;
  const orderId = `yww_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const environment = process.env.CASHFREE_ENVIRONMENT === 'production' ? 'api.cashfree.com' : 'sandbox.cashfree.com';
  const amount = planConfig[plan].amount / 100;

  const returnUrl = new URL(process.env.CASHFREE_RETURN_URL || 'https://yourswellwisher.vercel.app/');
  returnUrl.pathname = '/';
  returnUrl.search = '';
  returnUrl.searchParams.set('order_id',orderId);

  const {error:paymentError} = await supabase.from('payments').insert({
    user_id:user.id,
    cashfree_order_id:orderId,
    plan:planConfig[plan].plan,
    amount_paise:planConfig[plan].amount,
    status:'PENDING',
    metadata:{billing:planConfig[plan].billing}
  });
  if (paymentError) {
    if(paymentError.code==='23505')return json(response,409,{error:'A payment is already awaiting confirmation. Please wait a few minutes or try again later.'});
    return json(response,500,{error:'Could not record payment'});
  }

  let orderResponse;
  try {
    orderResponse = await fetch(`https://${environment}/pg/orders`,{
    method:'POST',
    headers:{
      'content-type':'application/json',
      'x-api-version':'2023-08-01',
      'x-client-id':appId,
      'x-client-secret':secret
    },
    body:JSON.stringify({
      order_id:orderId,
      order_amount:amount,
      order_currency:'INR',
      customer_details:{
        customer_id:customerId,
        customer_name:'Anonymous Member',
        customer_email:user.email,
        customer_phone:String(customerPhone)
      },
      order_meta:{return_url:returnUrl.toString()}
    })
    });
  } catch {
    return json(response,502,{error:'Cashfree could not be reached. Please try again later.'});
  }

  let order;
  try {
    order = await orderResponse.json();
  } catch {
    return json(response,502,{error:'Cashfree returned an invalid order response'});
  }
  if (!orderResponse.ok) {
    const {error:updateError}=await supabase.from('payments').update({status:'FAILED',updated_at:new Date().toISOString()}).eq('cashfree_order_id',orderId);
    if(updateError)return json(response,500,{error:'Cashfree order failed and payment status could not be updated'});
    return json(response,502,{error:'Payment order could not be created',provider:order.message || undefined});
  }

  return json(response,200,{
    order_id:orderId,
    payment_session_id:order.payment_session_id,
    cashfree_environment:environment
  });
}
