import { createClient } from '@supabase/supabase-js';

export default async function handler(request,response) {
  if (request.headers['x-vercel-cron'] !== '1' && process.env.CRON_SECRET && request.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return response.status(401).json({error:'Unauthorized'});
  }
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return response.status(503).json({error:'Retention service is not configured'});
  const supabase=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
  const {data:expiredSubscriptions,error:expiryError}=await supabase.rpc('expire_subscriptions');
  if (expiryError) return response.status(500).json({error:'Subscription expiry processing failed'});
  const cutoff=new Date().toISOString();
  const {error}=await supabase.from('messages').update({body:'[deleted]',deleted_at:cutoff}).lte('expires_at',cutoff).is('deleted_at',null);
  if (error) return response.status(500).json({error:'Cleanup failed'});
  return response.status(200).json({cleaned:true,expired_subscriptions:expiredSubscriptions,cutoff});
}
