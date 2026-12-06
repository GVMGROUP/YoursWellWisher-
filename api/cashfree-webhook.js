import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

export const config = { api: { bodyParser: false } };

async function readRawBody(request) {
  if (Buffer.isBuffer(request.body)) return request.body;
  if (typeof request.body === 'string') return Buffer.from(request.body);
  if (request.rawBody) return Buffer.isBuffer(request.rawBody) ? request.rawBody : Buffer.from(request.rawBody);
  const chunks = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

export default async function handler(request,response) {
  if (request.method !== 'POST') return response.status(405).json({error:'Method not allowed'});
  const secret = process.env.CASHFREE_WEBHOOK_SECRET;
  if (!secret || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return response.status(503).json({error:'Webhook processing is not configured'});
  }

  const rawBody = await readRawBody(request);
  const timestamp = request.headers['x-webhook-timestamp'];
  const signature = request.headers['x-webhook-signature'];
  const expected = crypto.createHmac('sha256',secret).update(`${timestamp}${rawBody.toString('utf8')}`).digest();
  const received = Buffer.from(String(signature || ''),'base64');
  if (!timestamp || !signature || received.length !== expected.length || !crypto.timingSafeEqual(received,expected)) {
    return response.status(401).json({error:'Invalid webhook signature'});
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return response.status(400).json({error:'Invalid webhook payload'});
  }

  const orderId = payload?.data?.order?.order_id;
  const paymentId = payload?.data?.payment?.cf_payment_id?.toString() || null;
  const paymentStatus = payload?.type === 'PAYMENT_SUCCESS_WEBHOOK' ? 'SUCCESS'
    : payload?.type === 'PAYMENT_FAILED_WEBHOOK' ? 'FAILED'
    : payload?.type === 'PAYMENT_USER_DROPPED' ? 'CANCELLED' : null;
  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const supabase = createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);

  const {data:existingEvent,error:lookupError} = await supabase.from('cashfree_webhook_events')
    .select('id,processed')
    .eq('payload_hash',payloadHash)
    .maybeSingle();
  if (lookupError) return response.status(500).json({error:'Could not check webhook event'});
  if (existingEvent?.processed) return response.status(200).json({received:true});

  if (!existingEvent) {
    const {error:insertError} = await supabase.from('cashfree_webhook_events').insert({
      provider_event_id:payload?.event_id || orderId || null,
      payload_hash:payloadHash,
      payload:{
        type:payload?.type || null,
        event_time:payload?.event_time || null,
        order_id:orderId || null,
        order_amount:payload?.data?.order?.order_amount || null,
        order_currency:payload?.data?.order?.order_currency || null,
        payment_id:paymentId,
        payment_status:payload?.data?.payment?.payment_status || null,
        payment_amount:payload?.data?.payment?.payment_amount || null,
        payment_currency:payload?.data?.payment?.payment_currency || null
      }
    });
    if (insertError && insertError.code !== '23505') return response.status(500).json({error:'Could not record webhook event'});
  }

  if (orderId && paymentStatus) {
    const {data:payment,error:paymentLookupError} = await supabase.from('payments')
      .select('id,status')
      .eq('cashfree_order_id',orderId)
      .maybeSingle();
    if (paymentLookupError) return response.status(500).json({error:'Could not find payment record'});
    if (payment) {
      if (paymentStatus === 'SUCCESS') {
        const {data:confirmed,error:confirmationError} = await supabase.rpc('confirm_cashfree_payment',{
          p_order_id:orderId,
          p_cashfree_payment_id:paymentId
        });
        if (confirmationError || !confirmed) return response.status(500).json({error:'Could not activate subscription'});
      } else if (payment.status !== 'SUCCESS') {
        const {error:updateError} = await supabase.from('payments')
          .update({cashfree_payment_id:paymentId,status:paymentStatus,updated_at:new Date().toISOString()})
          .eq('id',payment.id)
          .neq('status','SUCCESS');
        if (updateError) return response.status(500).json({error:'Could not update payment record'});
      }
    }
  }

  const {error:processedError} = await supabase.from('cashfree_webhook_events')
    .update({processed:true,processed_at:new Date().toISOString()})
    .eq('payload_hash',payloadHash);
  if (processedError) return response.status(500).json({error:'Could not finish webhook processing'});
  return response.status(200).json({received:true});
}
