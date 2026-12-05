import { createClient } from '@supabase/supabase-js';

export default async function handler(request,response) {
  if(request.method!=='GET')return response.status(405).json({error:'Method not allowed'});
  const orderId=request.query.order_id;
  const token=(request.headers.authorization||'').replace(/^Bearer\s+/i,'');
  if(!orderId||!token)return response.status(400).json({error:'Order and session required'});
  if(!process.env.SUPABASE_URL||!process.env.SUPABASE_SERVICE_ROLE_KEY||!process.env.CASHFREE_APP_ID||!process.env.CASHFREE_SECRET_KEY){
    return response.status(503).json({error:'Payment service is not configured'});
  }
  const supabase=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
  const {data:{user},error}=await supabase.auth.getUser(token);
  if(error||!user)return response.status(401).json({error:'Invalid session'});
  const {data:payment}=await supabase.from('payments').select('*').eq('cashfree_order_id',orderId).eq('user_id',user.id).maybeSingle();
  if(!payment)return response.status(404).json({error:'Payment record not found'});

  const environment=process.env.CASHFREE_ENVIRONMENT==='production'?'api.cashfree.com':'sandbox.cashfree.com';
  const providerResponse=await fetch(`https://${environment}/pg/orders/${encodeURIComponent(orderId)}`,{
    headers:{
      'x-api-version':'2023-08-01',
      'x-client-id':process.env.CASHFREE_APP_ID,
      'x-client-secret':process.env.CASHFREE_SECRET_KEY
    }
  });
  const provider=await providerResponse.json();
  if(!providerResponse.ok)return response.status(502).json({error:'Could not verify payment'});
  const status=provider.order_status==='PAID'?'SUCCESS':provider.order_status==='ACTIVE'?'PENDING':'FAILED';
  await supabase.from('payments').update({status,updated_at:new Date().toISOString()}).eq('id',payment.id);

  if(status==='SUCCESS'){
    const periodEnd=payment.metadata?.billing==='yearly'?new Date():new Date();
    if(payment.metadata?.billing==='yearly')periodEnd.setFullYear(periodEnd.getFullYear()+1);else periodEnd.setMonth(periodEnd.getMonth()+1);
    await supabase.from('subscriptions').update({
      plan:payment.plan,status:'active',provider_subscription_id:orderId,
      current_period_start:new Date().toISOString(),current_period_end:periodEnd.toISOString(),updated_at:new Date().toISOString()
    }).eq('user_id',user.id);
  }
  return response.status(200).json({status,provider_order_status:provider.order_status});
}
