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

  const { plan, customerName, customerEmail, customerPhone } = request.body || {};
  const planConfig = {
    standard_monthly:{plan:'standard',amount:9900,billing:'monthly'},
    standard_yearly:{plan:'standard',amount:99900,billing:'yearly'},
    premium_monthly:{plan:'premium',amount:29900,billing:'monthly'}
  };
  if (!planConfig[plan]) return json(response,400,{error:'Invalid plan'});
  if (customerPhone && !/^\d{10}$/.test(String(customerPhone))) return json(response,400,{error:'A valid 10-digit Indian mobile number is required'});

  const customerId = `yww_${crypto.createHash('sha256').update(user.id).digest('hex').slice(0,20)}`;
  const orderId = `yww_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const environment = process.env.CASHFREE_ENVIRONMENT === 'production' ? 'api.cashfree.com' : 'sandbox.cashfree.com';
  const amount = planConfig[plan].amount / 100;

  const orderResponse = await fetch(`https://${environment}/pg/orders`,{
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
        customer_name:(customerName || 'Anonymous Member').slice(0,80),
        customer_email:customerEmail || user.email,
        customer_phone:String(customerPhone || '9999999999')
      },
      order_meta:{return_url:process.env.CASHFREE_RETURN_URL || 'https://yourswellwisher.vercel.app/dashboard'}
    })
  });

  const order = await orderResponse.json();
  if (!orderResponse.ok) return json(response,502,{error:'Payment order could not be created',provider:order.message || undefined});

  const { error:paymentError } = await supabase.from('payments').insert({
    user_id:user.id,
    cashfree_order_id:orderId,
    plan:planConfig[plan].plan,
    amount_paise:planConfig[plan].amount,
    status:'PENDING',
    metadata:{billing:planConfig[plan].billing}
  });
  if (paymentError) return json(response,500,{error:'Could not record payment'});

  return json(response,200,{
    order_id:orderId,
    payment_session_id:order.payment_session_id,
    cashfree_environment:environment
  });
}
