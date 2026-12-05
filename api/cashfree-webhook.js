import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

export default async function handler(request,response) {
  if (request.method !== 'POST') return response.status(405).json({error:'Method not allowed'});
  const secret = process.env.CASHFREE_WEBHOOK_SECRET;
  if (!secret) return response.status(503).json({error:'Webhook verification is not configured'});

  const rawBody = typeof request.body === 'string' ? request.body : JSON.stringify(request.body || {});
  const timestamp = request.headers['x-webhook-timestamp'];
  const signature = request.headers['x-webhook-signature'];
  const expected = crypto.createHmac('sha256',secret).update(`${timestamp}.${rawBody}`).digest('base64');
  if (!timestamp || !signature || !crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(expected))) {
    return response.status(401).json({error:'Invalid webhook signature'});
  }

  const payload = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
  const providerEventId = payload?.data?.order?.order_id || payload?.event_id || null;
  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const supabase = createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);

  const { data:existing } = await supabase.from('cashfree_webhook_events').select('id').eq('payload_hash',payloadHash).maybeSingle();
  if (existing) return response.status(200).json({received:true});

  const orderId = payload?.data?.order?.order_id;
  const paymentId = payload?.data?.payment?.cf_payment_id?.toString() || null;
  const paymentStatus = payload?.type === 'PAYMENT_SUCCESS_WEBHOOK' ? 'SUCCESS'
    : payload?.type === 'PAYMENT_FAILED_WEBHOOK' ? 'FAILED'
    : payload?.type === 'PAYMENT_USER_DROPPED' ? 'CANCELLED' : 'PENDING';

  await supabase.from('cashfree_webhook_events').insert({
    provider_event_id:providerEventId,
    payload_hash:payloadHash,
    payload
  });

  if (!orderId) return response.status(200).json({received:true});
  const { data:payment } = await supabase.from('payments').select('*').eq('cashfree_order_id',orderId).maybeSingle();
  if (!payment) return response.status(200).json({received:true});

  await supabase.from('payments').update({
    cashfree_payment_id:paymentId,
    status:paymentStatus,
    updated_at:new Date().toISOString()
  }).eq('id',payment.id);

  if (paymentStatus === 'SUCCESS') {
    const periodEnd = new Date();
    if (payment.metadata?.billing === 'yearly') periodEnd.setFullYear(periodEnd.getFullYear()+1);
    else periodEnd.setMonth(periodEnd.getMonth() + 1);
    await supabase.from('subscriptions').update({
      plan:payment.plan,
      status:'active',
      provider_subscription_id:orderId,
      current_period_start:new Date().toISOString(),
      current_period_end:periodEnd.toISOString(),
      updated_at:new Date().toISOString()
    }).eq('user_id',payment.user_id);
  }

  await supabase.from('cashfree_webhook_events').update({
    processed:true,
    processed_at:new Date().toISOString()
  }).eq('payload_hash',payloadHash);

  return response.status(200).json({received:true});
}
