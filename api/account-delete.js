import { createClient } from '@supabase/supabase-js';

export default async function handler(request,response) {
  if (request.method !== 'POST') return response.status(405).json({error:'Method not allowed'});
  const token = (request.headers.authorization || '').replace(/^Bearer\s+/i,'');
  if (!token) return response.status(401).json({error:'Authentication required'});
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return response.status(503).json({error:'Account service is not configured'});

  const supabase = createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
  const {data:{user},error}=await supabase.auth.getUser(token);
  if (error || !user) return response.status(401).json({error:'Invalid session'});

  await supabase.from('notifications').delete().eq('user_id',user.id);
  await supabase.from('conversations').update({deleted_at:new Date().toISOString()}).or(`participant_a.eq.${user.id},participant_b.eq.${user.id}`);
  await supabase.from('messages').update({deleted_at:new Date().toISOString()}).eq('sender_id',user.id);

  const {error:deleteError}=await supabase.auth.admin.deleteUser(user.id);
  if (deleteError) return response.status(500).json({error:'Account could not be deleted'});
  return response.status(200).json({deleted:true});
}
