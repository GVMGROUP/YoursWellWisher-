import { createClient } from '@supabase/supabase-js';

export default async function handler(request,response) {
  if (request.method !== 'POST') return response.status(405).json({error:'Method not allowed'});
  const token = (request.headers.authorization || '').replace(/^Bearer\s+/i,'');
  if (!token) return response.status(401).json({error:'Authentication required'});
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return response.status(503).json({error:'Account service is not configured'});

  const supabase = createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
  const {data:{user},error}=await supabase.auth.getUser(token);
  if (error || !user) return response.status(401).json({error:'Invalid session'});

  const {data:profile,error:profileError}=await supabase.from('profiles').select('avatar_url').eq('id',user.id).maybeSingle();
  if(profileError)return response.status(500).json({error:'Account profile could not be loaded'});
  if(profile?.avatar_url?.startsWith(`${user.id}/`)){
    const {error:avatarError}=await supabase.storage.from('profile-avatars').remove([profile.avatar_url]);
    if(avatarError)return response.status(500).json({error:'Profile photo could not be deleted; account was not removed'});
  }

  const {error:deleteError}=await supabase.auth.admin.deleteUser(user.id);
  if (deleteError) {
    if(profile?.avatar_url?.startsWith(`${user.id}/`)){
      const {error:profileUpdateError}=await supabase.from('profiles').update({avatar_url:null}).eq('id',user.id);
      if(profileUpdateError)return response.status(500).json({error:'Account could not be deleted and the removed profile photo could not be cleared'});
    }
    return response.status(500).json({error:'Account could not be deleted'});
  }
  return response.status(200).json({deleted:true});
}
