import { createClient } from '@supabase/supabase-js';

const MODEL = '@cf/meta/llama-3.1-8b-instruct';
const MAX_MESSAGE_LENGTH = 1500;
const MAX_HISTORY_MESSAGES = 10;

const SYSTEM_PROMPT = `You are YourSwellWisher's AI wellbeing companion. Be warm, respectful, culturally sensitive, concise, and non-judgmental. Help the person reflect and suggest simple, low-risk coping steps. Ask one gentle question when it helps. You are an AI, not a human, therapist, doctor, or emergency service. Never diagnose, prescribe, promise confidentiality, or encourage dependence. Do not claim to replace professional help. If a person may be in immediate danger or at risk of self-harm, encourage them to contact local emergency services and a trusted person nearby now.`;

function reply(response,status,body) {
  return response.status(status).json(body);
}

function parseBody(body) {
  if (typeof body==='string') {
    try { return JSON.parse(body); } catch { return null; }
  }
  return body&&typeof body==='object' ? body : null;
}

function hasImmediateRiskLanguage(message) {
  return /\b(kill myself|suicid(?:e|al)|end my life|hurt myself|harm myself|self[- ]harm|want to die|overdose|cut myself)\b/i.test(message);
}

export default async function handler(request,response) {
  if(request.method!=='POST')return reply(response,405,{error:'Method not allowed'});

  const accountId=process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken=process.env.CLOUDFLARE_API_TOKEN;
  const supabaseUrl=process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL;
  const supabaseAnonKey=process.env.SUPABASE_ANON_KEY||process.env.VITE_SUPABASE_ANON_KEY;
  if(!accountId||!apiToken||!supabaseUrl||!supabaseAnonKey||!/^[a-f0-9]{32}$/i.test(accountId)){
    return reply(response,503,{error:'AI chat is not configured. Please try again later.'});
  }

  const token=(request.headers.authorization||'').replace(/^Bearer\s+/i,'');
  if(!token)return reply(response,401,{error:'Please log in to use the AI companion.'});

  const userClient=createClient(supabaseUrl,supabaseAnonKey,{
    auth:{persistSession:false,autoRefreshToken:false},
    global:{headers:{Authorization:`Bearer ${token}`}}
  });
  const {data:{user},error:authError}=await userClient.auth.getUser(token);
  if(authError||!user)return reply(response,401,{error:'Your session has expired. Please log in again.'});

  const payload=parseBody(request.body);
  const message=typeof payload?.message==='string'?payload.message.trim():'';
  const history=payload?.history;
  if(payload?.consent!==true||!message||message.length>MAX_MESSAGE_LENGTH||!Array.isArray(history)||history.length>MAX_HISTORY_MESSAGES){
    return reply(response,400,{error:'Message or conversation history is invalid.'});
  }
  if(history.some(item=>!item||!['user','assistant'].includes(item.role)||typeof item.content!=='string'||!item.content.trim()||item.content.length>MAX_MESSAGE_LENGTH)){
    return reply(response,400,{error:'Conversation history is invalid.'});
  }

  const {data:profile,error:profileError}=await userClient.from('profiles')
    .select('is_suspended')
    .eq('id',user.id)
    .maybeSingle();
  if(profileError)return reply(response,500,{error:'Your account status could not be checked.'});
  if(!profile||profile.is_suspended)return reply(response,403,{error:'This account cannot use the AI companion.'});

  if(hasImmediateRiskLanguage(message)){
    return reply(response,200,{
      message:'I’m really sorry you’re facing this. If you may act on thoughts of suicide or self-harm now, contact your local emergency number or go to the nearest emergency department. If you are in India, call 112; Tele-MANAS is available at 14416. Please contact someone you trust nearby and do not stay alone. Are you in immediate danger right now?',
      crisis:true
    });
  }

  const {data:withinLimit,error:quotaError}=await userClient.rpc('consume_ai_chat_quota');
  if(quotaError)return reply(response,500,{error:'The free AI message limit could not be checked.'});
  if(!withinLimit)return reply(response,429,{error:'You have reached the free daily limit of 20 AI messages. Please try again after the daily reset.'});

  let upstream;
  try{
    upstream=await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${MODEL}`,{
      method:'POST',
      headers:{
        Authorization:`Bearer ${apiToken}`,
        'Content-Type':'application/json'
      },
      body:JSON.stringify({
        messages:[
          {role:'system',content:SYSTEM_PROMPT},
          ...history.map(item=>({role:item.role,content:item.content})),
          {role:'user',content:message}
        ],
        max_tokens:350
      }),
      signal:AbortSignal.timeout(25000)
    });
  }catch{
    return reply(response,502,{error:'The AI companion could not be reached. Please try again.'});
  }

  let result;
  try{result=await upstream.json();}catch{
    return reply(response,502,{error:'The AI provider returned an invalid response.'});
  }
  const answer=result?.result?.response;
  if(!upstream.ok||result?.success===false||typeof answer!=='string'||!answer.trim()){
    return reply(response,upstream.status===429?503:502,{
      error:upstream.status===429
        ?'The shared free AI capacity is temporarily unavailable. Please try again later.'
        :'The AI companion could not generate a response. Please try again.'
    });
  }

  return reply(response,200,{message:answer.trim().slice(0,5000),crisis:false});
}
