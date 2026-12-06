import './styles.css';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseKey
  ? createClient(supabaseUrl, supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

const toast = document.getElementById('toast');
let toastTimer;
let session = null;
let profile = null;
let subscription = null;
let pendingDialog = null;
let pendingPlan = null;
let lastSubscriptionNotice = null;
let paymentReturnOrder = null;
let aiChatHistory = [];
let aiProviderConsent = false;
let aiChatOwnerUserId = null;

function pageFromLocation() {
  if(location.hash==='#/app')return 'dashboard';
  if(location.hash==='#/login')return 'login';
  return 'home';
}

function renderPage(page) {
  const changed=document.body.dataset.page!==page;
  const isHome=page==='home';
  document.getElementById('site-header').hidden=!isHome;
  document.getElementById('landing-page').hidden=!isHome;
  document.getElementById('site-footer').hidden=!isHome;
  document.getElementById('login-page').hidden=page!=='login';
  document.getElementById('dashboard-page').hidden=page!=='dashboard';
  document.body.dataset.page=page;
  if(changed)window.scrollTo(0,0);
  updateBackToTopVisibility();
}

const backToTopButton=document.getElementById('back-to-top');
const dashboardScroller=document.getElementById('dashboard-main');
function updateBackToTopVisibility(){
  const dashboardVisible=!document.getElementById('dashboard-page').hidden;
  backToTopButton.hidden=dashboardVisible
    ? dashboardScroller.scrollTop<160
    : window.scrollY<160;
}
window.addEventListener('scroll',updateBackToTopVisibility,{passive:true});
dashboardScroller.addEventListener('scroll',updateBackToTopVisibility,{passive:true});
backToTopButton.addEventListener('click',()=>{
  const behavior=window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
  if(!document.getElementById('dashboard-page').hidden){
    dashboardScroller.scrollTo({top:0,behavior});
  }else{
    window.scrollTo({top:0,behavior});
  }
});

function navigateToPage(page,replace=false) {
  document.querySelectorAll('dialog[open]').forEach((dialog)=>dialog.close());
  const hash=page==='login'?'#/login':page==='dashboard'?'#/app':'';
  if(location.hash!==hash){
    const url=`${location.pathname}${location.search}${hash}`;
    if(replace)history.replaceState({},document.title,url);
    else history.pushState({},document.title,url);
  }
  renderPage(page);
}

async function handleLocationRoute() {
  const page=pageFromLocation();
  if(page==='login'&&supabase){
    const {data:{session:currentSession},error}=await supabase.auth.getSession();
    if(error){
      renderPage('login');
      showToast(error.message);
      return;
    }
    session=currentSession;
    if(session){
      navigateToPage('dashboard',true);
      await renderOverview();
      return;
    }
  }
  if(page==='dashboard'){
    if(!supabase){
      navigateToPage('login',true);
      showToast('Backend setup is required. Add the Supabase environment variables.');
      return;
    }
    const {data:{session:currentSession},error}=await supabase.auth.getSession();
    if(error){
      navigateToPage('login',true);
      showToast(error.message);
      return;
    }
    session=currentSession;
    if(!session){
      navigateToPage('login',true);
      showToast('Please log in to open your private space.');
      return;
    }
    renderPage('dashboard');
    await renderOverview();
    return;
  }
  renderPage(page);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3500);
}

function openDialog(name) {
  const ids = {
    journal:'journal-dialog',
    booking:'booking-dialog', 'support-picker':'support-picker-dialog'
  };
  if(name==='account'){
    navigateToPage('login');
    if(!supabase)showToast('Backend setup is required. Add the Supabase environment variables.');
    return;
  }
  if(name==='dashboard'){
    navigateToPage('dashboard');
    return;
  }
  const dialog = document.getElementById(ids[name]);
  if (!dialog) return;
  document.querySelectorAll('dialog[open]').forEach((item) => item.close());
  if (name !== 'dashboard' && !supabase) {
    showToast('Backend setup is required. Add the Supabase environment variables.');
  }
  dialog.showModal();
}

async function requireAuth() {
  if (!supabase) {
    showToast('Backend setup is required. Add the Supabase environment variables.');
    navigateToPage('login');
    return false;
  }
  const {data:{session:currentSession},error}=await supabase.auth.getSession();
  if(error){
    showToast(error.message);
    return false;
  }
  session=currentSession;
  if (!session) {
    navigateToPage('login');
    showToast('Please log in or create an account to continue.');
    return false;
  }
  return true;
}

document.querySelectorAll('[data-open]').forEach((element) => {
  element.addEventListener('click', async (event) => {
    event.preventDefault();
    const name = element.dataset.open;
    if(name==='dashboard'){
      await openDashboard();
      return;
    }
    if(name==='account'){
      const {data:{session:currentSession},error}=await supabase?.auth.getSession() || {data:{session:null},error:null};
      if(error){showToast(error.message);return;}
      session=currentSession;
      if(session)await openDashboard();
      else openDialog('account');
      return;
    }
    if (['support-picker','journal','booking'].includes(name)) {
      if (!await requireSupabase()) {
        openDialog('account');
        return;
      }
      const {data:{session:currentSession},error} = await supabase.auth.getSession();
      if(error){showToast(error.message);return;}
      session = currentSession;
      if (!session) {
        pendingDialog = name;
        openDialog('account');
        showToast('Please log in or create an account to continue.');
        return;
      }
    }
    openDialog(name);
    if (name === 'journal') await renderJournal();
  });
});
document.querySelectorAll('[data-ai-companion]').forEach(button=>{
  button.addEventListener('click',openAICompanion);
});
document.querySelectorAll('[data-plan-buy]').forEach((button) => {
  button.addEventListener('click', async () => {
    const plan = button.dataset.planBuy;
    if (!await requireSupabase()) {
      openDialog('account');
      return;
    }
    const {data:{session:currentSession},error} = await supabase.auth.getSession();
    if(error){showToast(error.message);return;}
    session = currentSession;
    if (!session) {
      pendingPlan = plan;
      openDialog('account');
      showToast('Log in or create an account to continue to secure checkout.');
      return;
    }
    await createPayment(plan);
  });
});
document.querySelectorAll('[data-close]').forEach((button) => {
  button.addEventListener('click', () => button.closest('dialog').close());
});
document.querySelectorAll('[data-home]').forEach((button) => {
  button.addEventListener('click', (event) => {
    event.preventDefault();
    navigateToPage('home');
  });
});
document.querySelectorAll('dialog').forEach((dialog) => {
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
});

const authMode = document.getElementById('auth-mode');
const displayNameField = document.getElementById('display-name-field');
const ageConsent = document.getElementById('age-consent');
const accountAge = document.getElementById('account-age');
const authSubmit = document.getElementById('auth-submit');

document.querySelectorAll('[data-auth-mode]').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('[data-auth-mode]').forEach((item) => item.classList.remove('active'));
    button.classList.add('active');
    const mode = button.dataset.authMode;
    authMode.value = mode;
    displayNameField.hidden = mode !== 'register';
    ageConsent.hidden = mode !== 'register';
    authSubmit.textContent = mode === 'register' ? 'Create account' : 'Log in';
    document.getElementById('account-title').textContent = mode === 'register' ? 'Create your private space' : 'Welcome back';
  });
});

function escapeHtml(value) {
  const element = document.createElement('span');
  element.textContent = String(value ?? '');
  return element.innerHTML;
}

async function loadAccount() {
  if (!supabase) return;
  const {data:{session:currentSession}} = await supabase.auth.getSession();
  session = currentSession;
  const userId=currentSession?.user?.id||null;
  if(aiChatOwnerUserId!==userId){
    aiChatHistory=[];
    aiProviderConsent=false;
    aiChatOwnerUserId=userId;
  }
  if (!session) {
    profile = null;
    subscription = null;
    document.querySelectorAll('[data-account-nav][data-open="dashboard"]').forEach((item) => {
      item.dataset.open = 'account';
      item.textContent = item.dataset.guestLabel || 'Log in';
    });
    return;
  }
  const [{data:profileRow},{data:subscriptionRow}] = await Promise.all([
    supabase.from('profiles').select('*').eq('id',session.user.id).maybeSingle(),
    supabase.from('subscriptions').select('*').eq('user_id',session.user.id).maybeSingle()
  ]);
  profile = profileRow;
  subscription = subscriptionRow;
  await updateAccountNavigation();
  notifySubscriptionStatus();
}

async function updateAccountNavigation() {
  if (!profile) return;
  document.querySelectorAll('[data-account-nav][data-open="account"]').forEach((button) => {
    button.textContent = 'My space';
    button.dataset.open = 'dashboard';
  });
  const username = profile.anonymous_username || 'Member';
  document.getElementById('dashboard-name').textContent = username;
  document.getElementById('dashboard-header-name').textContent = username;
  const initial = username.slice(0,1).toUpperCase();
  ['dashboard-avatar-fallback','dashboard-sidebar-avatar-fallback'].forEach(id=>{
    document.getElementById(id).textContent = initial;
  });
  const images = [document.getElementById('dashboard-avatar'),document.getElementById('dashboard-sidebar-avatar')];
  if (!profile.avatar_url) {
    images.forEach(image=>{image.hidden=true;image.removeAttribute('src');});
    document.getElementById('dashboard-avatar-fallback').hidden = false;
    document.getElementById('dashboard-sidebar-avatar-fallback').hidden = false;
    return;
  }
  const {data,error}=await supabase.storage.from('profile-avatars').createSignedUrl(profile.avatar_url,3600);
  if(error){
    images.forEach(image=>{image.hidden=true;image.removeAttribute('src');});
    document.getElementById('dashboard-avatar-fallback').hidden = false;
    document.getElementById('dashboard-sidebar-avatar-fallback').hidden = false;
    showToast(`Profile photo could not be loaded: ${error.message}`);
    return;
  }
  images.forEach(image=>{
    image.src=data.signedUrl;
    image.hidden=false;
    image.onerror=()=>{
      image.hidden=true;
      image.removeAttribute('src');
      document.getElementById(image.id==='dashboard-avatar'?'dashboard-avatar-fallback':'dashboard-sidebar-avatar-fallback').hidden=false;
    };
  });
  document.getElementById('dashboard-avatar-fallback').hidden = true;
  document.getElementById('dashboard-sidebar-avatar-fallback').hidden = true;
}

const profileMenuToggle=document.getElementById('profile-menu-toggle');
const profileMenuPanel=document.getElementById('profile-menu-panel');
function closeProfileMenu(){
  profileMenuPanel.hidden=true;
  profileMenuToggle.setAttribute('aria-expanded','false');
}
profileMenuToggle.addEventListener('click',()=>{
  const open=profileMenuPanel.hidden;
  profileMenuPanel.hidden=!open;
  profileMenuToggle.setAttribute('aria-expanded',String(open));
});
document.addEventListener('click',event=>{
  if(!event.target.closest('.profile-menu'))closeProfileMenu();
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape')closeProfileMenu();
});
profileMenuPanel.addEventListener('click',async event=>{
  const button=event.target.closest('[data-profile-action]');
  if(!button)return;
  closeProfileMenu();
  const action=button.dataset.profileAction;
  if(action==='profile'||action==='privacy'){
    document.querySelector(`[data-panel="${action}"]`).click();
  }else if(action==='logout'){
    await logOutAccount();
  }else if(action==='delete-account'){
    await deleteAccount();
  }
});

function notifySubscriptionStatus() {
  if (!subscription?.current_period_end) return;
  const end = new Date(subscription.current_period_end);
  if (Number.isNaN(end.getTime())) return;
  const now = Date.now();
  const remaining = end.getTime() - now;
  const isTrial = subscription.plan === 'trial';
  let message = '';
  if (subscription.status === 'expired' || remaining <= 0) {
    message = isTrial ? 'Your free trial has ended. Choose a plan to continue.' : 'Your subscription has expired. Choose a plan to renew.';
  } else if (remaining <= 3 * 24 * 60 * 60 * 1000) {
    const days = Math.max(1, Math.ceil(remaining / (24 * 60 * 60 * 1000)));
    message = `${isTrial ? 'Your free trial' : 'Your subscription'} ends in ${days} day${days === 1 ? '' : 's'}.`;
  }
  const noticeKey = `${subscription.id}:${subscription.status}:${subscription.current_period_end}`;
  if (message && noticeKey !== lastSubscriptionNotice) {
    lastSubscriptionNotice = noticeKey;
    showToast(message);
  }
}

function hasPremiumAccess() {
  return subscription?.plan === 'premium'
    && subscription.status === 'active'
    && new Date(subscription.current_period_end).getTime() > Date.now();
}

document.getElementById('account-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!await requireSupabase()) return;
  const errorElement = document.getElementById('auth-error');
  errorElement.textContent = '';
  const email = document.getElementById('account-email').value.trim();
  const password = document.getElementById('account-password').value;
  try {
    let signedIn = false;
    if (authMode.value === 'register') {
      if (!accountAge.checked) {
        errorElement.textContent = 'Please confirm that you are 18 or older.';
        return;
      }
      const {error}=await supabase.auth.signUp({
        email,password,
        options:{emailRedirectTo:`${location.origin}/`}
      });
      if (error) throw error;
      showToast('Account created. Check your email to verify your address.');
    } else {
      const {data,error}=await supabase.auth.signInWithPassword({email,password});
      if (error) throw error;
      session = data.session;
      signedIn = true;
      showToast('Welcome back.');
    }
    const purchasePlan = signedIn ? pendingPlan : null;
    const destination = signedIn ? pendingDialog : null;
    if (signedIn) {
      pendingDialog = null;
      pendingPlan = null;
      await loadAccount();
      navigateToPage('dashboard');
      await renderOverview();
    }
    if (purchasePlan) {
      await createPayment(purchasePlan);
      return;
    } else if (signedIn && destination) {
      openDialog(destination);
      if (destination === 'journal') await renderJournal();
    }
  } catch (error) {
    errorElement.textContent = error.message || 'Authentication failed.';
  }
});

async function requireSupabase() {
  if (!supabase) {
    showToast('Backend setup is required. Add the Supabase environment variables.');
    return false;
  }
  return true;
}

document.getElementById('forgot-password').addEventListener('click', async () => {
  if (!await requireSupabase()) return;
  const email=document.getElementById('account-email').value.trim();
  if (!email) {
    document.getElementById('auth-error').textContent='Enter your email first.';
    return;
  }
  const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:`${location.origin}/`});
  showToast(error ? error.message : 'Password reset instructions have been sent.');
});

if (supabase) {
  supabase.auth.onAuthStateChange(async (event) => {
    await loadAccount();
    if(event==='SIGNED_OUT'&&pageFromLocation()==='dashboard')navigateToPage('home',true);
    await processPaymentReturn();
  });
}
window.addEventListener('hashchange',()=>handleLocationRoute().catch(error=>showToast(error.message)));
async function initializeApplication(){
  await loadAccount();
  await handleLocationRoute();
  await processPaymentReturn();
}
initializeApplication().catch(error=>showToast(error.message));

async function processPaymentReturn() {
  const orderId=new URLSearchParams(location.search).get('order_id');
  if(!supabase||!orderId||paymentReturnOrder===orderId)return;
  const {data:{session:currentSession},error:sessionError}=await supabase.auth.getSession();
  if(sessionError){showToast(sessionError.message);return;}
  if(!currentSession)return;
  paymentReturnOrder=orderId;
  try{
    const response=await fetch(`/api/payment-status?order_id=${encodeURIComponent(orderId)}`,{
      headers:{authorization:`Bearer ${currentSession.access_token}`}
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Payment status could not be verified');
    if(result.status==='SUCCESS'){
      showToast('Payment verified. Your subscription is active.');
      await loadAccount();
      await openDashboard();
      const returnUrl=new URL(location.href);
      returnUrl.searchParams.delete('order_id');
      history.replaceState({},document.title,returnUrl.toString());
    }else if(result.status==='FAILED'||result.status==='CANCELLED'){
      showToast('Payment was not completed. You can choose a plan and try again.');
      const returnUrl=new URL(location.href);
      returnUrl.searchParams.delete('order_id');
      history.replaceState({},document.title,returnUrl.toString());
    }else{
      showToast('Your payment is still processing. We will update your subscription once Cashfree confirms it.');
    }
  }catch(error){
    paymentReturnOrder=null;
    showToast(error.message);
  }
}

async function openDashboard() {
  if (!await requireAuth()) return;
  openDialog('dashboard');
  await renderOverview();
}

document.getElementById('dash-nav').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-panel]');
  if (!button) return;
  document.querySelectorAll('[data-panel]').forEach((item)=>item.classList.remove('active'));
  button.classList.add('active');
  const panel=button.dataset.panel;
  if (panel==='overview') await renderOverview();
  if (panel==='ai') await renderAIChat();
  if (panel==='community') await renderCommunity();
  if (panel==='plans') await renderPlans();
  if (panel==='guides') await renderGuides();
  if (panel==='messages') await renderMessages();
  if (panel==='profile') await renderProfileSettings();
  if (panel==='privacy') await renderPrivacy();
});

async function renderOverview() {
  const content=document.getElementById('dashboard-content');
  const trialEnd=subscription?.plan==='trial' ? new Date(subscription.current_period_end).toLocaleDateString() : null;
  const planLabel=subscription?.plan==='premium'?'Premium Guidance':subscription?.plan==='standard'?'Standard':subscription?.plan==='trial'?'Free Trial':'Trial';
  const {data:notifications,error:notificationError}=await supabase.from('notifications')
    .select('id,title,body,created_at')
    .eq('user_id',session.user.id)
    .order('created_at',{ascending:false})
    .limit(10);
  document.getElementById('dashboard-plan').textContent=planLabel;
  content.innerHTML=`
    <div class="overview-welcome">
      <div><span class="tiny-label">YOUR PRIVATE SPACE</span><h3>Welcome, ${escapeHtml(profile?.anonymous_username || 'Member')}</h3><p>Choose the kind of support that feels right for you today.</p></div>
      <span class="plan-chip">${escapeHtml(planLabel)}${trialEnd?` · ends ${escapeHtml(trialEnd)}`:''}</span>
    </div>
    <h3 class="overview-section-title">Your next step</h3>
    <div class="dashboard-actions">
      <article class="dashboard-action"><span aria-hidden="true">♡</span><h4>Share your feelings</h4><p>Post anonymously and connect through supportive community replies.</p><button class="btn btn-primary" type="button" data-overview-panel="community">Open community</button></article>
      <article class="dashboard-action"><span aria-hidden="true">✧</span><h4>AI wellbeing companion</h4><p>Talk through everyday feelings and get thoughtful reflection and coping ideas.</p><button class="btn btn-primary" type="button" data-overview-panel="ai">Start a conversation</button></article>
      <article class="dashboard-action"><span aria-hidden="true">✎</span><h4>Private journal</h4><p>Write for yourself. Journal entries are not shown in the community.</p><button class="btn btn-soft" type="button" data-overview-journal>Open journal</button></article>
      <article class="dashboard-action"><span aria-hidden="true">✧</span><h4>Find a mentor</h4><p>Browse verified guides when your plan includes guidance access.</p><button class="btn btn-soft" type="button" data-overview-panel="guides">View guides</button></article>
      <article class="dashboard-action"><span aria-hidden="true">☏</span><h4>Request a listening session</h4><p>Send an unconfirmed request to an approved guide. Live calling is not available yet.</p><button class="btn btn-soft" type="button" data-overview-booking>View request options</button></article>
      <article class="dashboard-action"><span aria-hidden="true">◇</span><h4>Manage your plan</h4><p>See available subscriptions and your current trial or plan status.</p><button class="btn btn-soft" type="button" data-overview-panel="plans">View plans</button></article>
    </div>
    <div class="status-card"><strong>AI wellbeing companion</strong>AI suggestions are for everyday wellbeing, not diagnosis, therapy, or emergency support.</div>
    <div class="status-card"><strong>Stranger connections are not available yet</strong>Matching and private stranger chat are not live, so no connection request can be sent.</div>
    <div class="status-card"><strong>Privacy reminder</strong>Messages are retained for no more than six months. You can delete your account at any time.</div>
    <div class="status-card"><strong>Support notice</strong>Motivational guidance is not psychotherapy, psychiatric care, or emergency support.</div>
    ${notificationError?`<div class="status-card"><strong>Notifications unavailable</strong>${escapeHtml(notificationError.message)}</div>`:''}
    ${notifications?.length?`<div class="notification-list" aria-label="Recent notifications"><h3>Notifications</h3>${notifications.map(item=>`<div class="status-card"><strong>${escapeHtml(item.title)}</strong>${escapeHtml(item.body||'')}<small>${new Date(item.created_at).toLocaleString()}</small></div>`).join('')}</div>`:''}
  `;
  content.querySelectorAll('[data-overview-panel]').forEach(button=>button.addEventListener('click',()=>{
    document.querySelector(`[data-panel="${button.dataset.overviewPanel}"]`)?.click();
  }));
  content.querySelector('[data-overview-journal]').addEventListener('click',async()=>{
    openDialog('journal');
    await renderJournal();
  });
  content.querySelector('[data-overview-booking]').addEventListener('click',()=>openDialog('booking'));
}

async function openAICompanion(){
  if(!await requireAuth())return;
  await openDashboard();
  document.querySelector('[data-panel="ai"]')?.click();
}

function appendAIChatMessage(transcript,role,text,options={}){
  const message=document.createElement('div');
  message.className=`ai-chat-message${role==='user'?' user':''}${options.crisis?' crisis':''}${options.error?' error':''}`;
  message.setAttribute('role','listitem');
  message.textContent=text;
  transcript.appendChild(message);
  transcript.scrollTop=transcript.scrollHeight;
}

async function renderAIChat(){
  const content=document.getElementById('dashboard-content');
  content.innerHTML=`
    <h3>AI wellbeing companion</h3>
    <p class="profile-editor-note">A supportive AI for reflection and everyday coping ideas. It is not a therapist, doctor, or emergency service.</p>
    <div class="ai-chat">
      <div class="ai-chat-transcript" id="ai-chat-transcript" role="list" aria-live="polite" aria-label="AI conversation"></div>
      <div class="ai-chat-disclosure">
        Your messages are sent to Cloudflare Workers AI to generate replies. Cloudflare says standard inference prompts and replies are not retained after processing or used to train models. The free daily allowance is shared across this application and may run out. Avoid names, contact details, and information you would not want processed by a provider.
        <a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/" target="_blank" rel="noopener noreferrer">Read Cloudflare's data-use details</a>.
        <label class="ai-chat-consent"><input id="ai-provider-consent" type="checkbox"> I understand that my messages are processed by Cloudflare and want to continue.</label>
      </div>
      <form class="ai-chat-composer" id="ai-chat-form">
        <textarea id="ai-chat-input" maxlength="1500" placeholder="What would you like to talk through?" aria-label="Message the AI wellbeing companion" required></textarea>
        <button class="btn btn-primary" id="ai-chat-send" type="submit">Send</button>
      </form>
      <div class="profile-editor-note">Up to 20 messages per account each UTC day. AI is not a substitute for professional care. If you may be in immediate danger, contact local emergency services or a trusted person now.</div>
      <button class="link-btn" id="ai-chat-new" type="button">Start a new chat</button>
    </div>
  `;
  const transcript=document.getElementById('ai-chat-transcript');
  if(aiChatHistory.length){
    aiChatHistory.forEach(item=>appendAIChatMessage(transcript,item.role,item.content));
  }else{
    const emptyState=document.createElement('p');
    emptyState.className='empty-state';
    emptyState.textContent='Start with anything on your mind. Share only what feels comfortable.';
    transcript.appendChild(emptyState);
  }
  const consent=document.getElementById('ai-provider-consent');
  consent.checked=aiProviderConsent;
  consent.addEventListener('change',()=>{aiProviderConsent=consent.checked;});
  document.getElementById('ai-chat-new').addEventListener('click',()=>{
    aiChatHistory=[];
    renderAIChat();
  });
  document.getElementById('ai-chat-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const input=document.getElementById('ai-chat-input');
    const message=input.value.trim();
    if(!message)return;
    if(!aiProviderConsent){
      showToast('Please review and accept the AI provider notice before sending.');
      return;
    }
    const {data:{session:currentSession},error:sessionError}=await supabase.auth.getSession();
    if(sessionError){showToast(sessionError.message);return;}
    if(!currentSession){
      navigateToPage('login');
      showToast('Please log in to continue.');
      return;
    }
    session=currentSession;
    const sendButton=document.getElementById('ai-chat-send');
    sendButton.disabled=true;
    sendButton.textContent='Thinking…';
    input.disabled=true;
    appendAIChatMessage(transcript,'user',message);
    try{
      const response=await fetch('/api/ai-chat',{
        method:'POST',
        headers:{
          'content-type':'application/json',
          authorization:`Bearer ${currentSession.access_token}`
        },
        body:JSON.stringify({message,history:aiChatHistory.slice(-10),consent:aiProviderConsent})
      });
      let result;
      try{result=await response.json();}catch{throw new Error('The AI service returned an invalid response.');}
      if(!response.ok)throw new Error(result.error||'The AI companion could not reply.');
      if(!transcript.isConnected)return;
      appendAIChatMessage(transcript,'assistant',result.message,{crisis:result.crisis});
      if(result.crisis){
        aiChatHistory=[];
      }else{
        aiChatHistory.push({role:'user',content:message},{role:'assistant',content:result.message});
        aiChatHistory=aiChatHistory.slice(-10);
      }
      input.value='';
    }catch(error){
      if(transcript.isConnected)appendAIChatMessage(transcript,'assistant',error.message||'The AI companion could not reply. Please try again.',{error:true});
    }finally{
      sendButton.disabled=false;
      sendButton.textContent='Send';
      input.disabled=false;
      input.focus();
    }
  });
}

async function renderCommunity() {
  const content=document.getElementById('dashboard-content');
  content.innerHTML=`
    <h3>Anonymous community</h3>
    <form class="post-composer" id="post-composer">
      <textarea id="post-body" maxlength="3000" required placeholder="Share what you're carrying—your email and name will not appear."></textarea>
      <div class="composer-options">
        <label><input id="allow-comments" type="checkbox" checked> Allow supportive comments</label>
        <select id="post-visibility" aria-label="Sharing visibility"><option value="community">Public anonymous post</option><option value="private">Private journal entry</option></select>
        <button class="btn btn-primary" type="submit">Share anonymously</button>
      </div>
    </form>
    <div id="community-feed"><p>Loading community…</p></div>
  `;
  document.getElementById('post-composer').addEventListener('submit', async (event)=>{
    event.preventDefault();
    const body=document.getElementById('post-body').value.trim();
    if(!body)return;
    const {error}=await supabase.from('posts').insert({
      author_id:session.user.id,
      body,
      visibility:document.getElementById('post-visibility').value,
      allow_comments:document.getElementById('allow-comments').checked
    });
    if(error)showToast(error.message);
    else{showToast('Your post was shared.');await renderCommunity();}
  });
  await loadCommunityFeed();
}

async function loadCommunityFeed() {
  const feed=document.getElementById('community-feed');
  const {data,error}=await supabase.rpc('get_community_feed',{p_limit:30});
  if(error){feed.innerHTML=`<p>${escapeHtml(error.message)}</p>`;return;}
  if(!data?.length){feed.innerHTML='<div class="empty-state">No community posts yet. A gentle first share would be welcome.</div>';return;}
  feed.innerHTML=data.map(post=>`
    <article class="feed-post" data-post-id="${post.post_id}">
      <div class="post-meta"><strong>${escapeHtml(post.author_username||'Anonymous member')}</strong><span>${new Date(post.created_at).toLocaleString()}</span></div>
      <div class="post-body">${escapeHtml(post.body)}</div>
      <div class="post-actions">
        <button type="button" data-reaction="care">♡ Care</button>
        <button type="button" data-report="${post.post_id}">Report</button>
        ${post.is_mine?'':`<button type="button" data-block-user="${escapeHtml(post.author_username)}">Block member</button>`}
        ${post.is_mine?'<button type="button" data-delete-post="'+post.post_id+'">Delete</button>':''}
      </div>
      <div class="comment-list" id="comments-${post.post_id}"></div>
      ${post.allow_comments?`<form class="chat-form comment-form" data-post="${post.post_id}"><input name="comment" maxlength="1000" placeholder="Write a supportive response…" required><button class="btn btn-primary" type="submit">Reply</button></form>`:''}
    </article>
  `).join('');

  feed.querySelectorAll('[data-delete-post]').forEach(button=>button.addEventListener('click',async()=>{
    if(!confirm('Delete this post?'))return;
    const {error}=await supabase.from('posts').delete().eq('id',button.dataset.deletePost);
    if(error){showToast(error.message);return;}
    await renderCommunity();
  }));
  feed.querySelectorAll('[data-reaction]').forEach(button=>button.addEventListener('click',async()=>{
    const postId=button.closest('[data-post-id]').dataset.postId;
    const {error}=await supabase.from('reactions').upsert({post_id:postId,user_id:session.user.id,kind:'care'});
    showToast(error?error.message:'Care reaction added.');
  }));
  feed.querySelectorAll('[data-report]').forEach(button=>button.addEventListener('click',async()=>{
    const reason=prompt('Why are you reporting this post?');
    if(!reason)return;
    const {error}=await supabase.from('reports').insert({reporter_id:session.user.id,target_type:'post',target_id:button.dataset.report,reason});
    showToast(error?error.message:'Report submitted for moderation.');
  }));
  feed.querySelectorAll('[data-block-user]').forEach(button=>button.addEventListener('click',async()=>{
    if(!confirm(`Block ${button.dataset.blockUser}? Their community posts and comments will be hidden from you, and yours from them.`))return;
    const {data,error}=await supabase.rpc('block_community_user',{p_anonymous_username:button.dataset.blockUser});
    if(error){showToast(error.message);return;}
    if(!data){showToast('That member could not be blocked.');return;}
    showToast('Member blocked.');
    await loadCommunityFeed();
  }));
  feed.querySelectorAll('.comment-form').forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();
    const input=form.querySelector('input');
    const {error}=await supabase.from('comments').insert({post_id:form.dataset.post,author_id:session.user.id,body:input.value.trim()});
    if(error)showToast(error.message);else{input.value='';await loadCommunityFeed();}
  }));

  const {data:comments,error:commentsError}=await supabase.rpc('get_community_comments',{
    p_post_ids:data.map(post=>post.post_id)
  });
  if(commentsError){showToast(commentsError.message);return;}
  for(const comment of comments||[]){
    const list=document.getElementById(`comments-${comment.post_id}`);
    if(list)list.insertAdjacentHTML('beforeend',`<div class="comment-row"><small>${escapeHtml(comment.author_username||'Anonymous')}</small><p>${escapeHtml(comment.body)}</p>${comment.is_mine?`<button class="link-btn" type="button" data-delete-comment="${comment.comment_id}">Delete</button>`:`<button class="link-btn" type="button" data-block-user="${escapeHtml(comment.author_username)}">Block member</button>`}</div>`);
  }
  feed.querySelectorAll('.comment-row [data-block-user]').forEach(button=>button.addEventListener('click',async()=>{
    if(!confirm(`Block ${button.dataset.blockUser}? Their community posts and comments will be hidden from you, and yours from them.`))return;
    const {data,error}=await supabase.rpc('block_community_user',{p_anonymous_username:button.dataset.blockUser});
    if(error){showToast(error.message);return;}
    if(!data){showToast('That member could not be blocked.');return;}
    showToast('Member blocked.');
    await loadCommunityFeed();
  }));
  feed.querySelectorAll('[data-delete-comment]').forEach(button=>button.addEventListener('click',async()=>{
    if(!confirm('Delete this comment?'))return;
    const {error}=await supabase.from('comments').delete().eq('id',button.dataset.deleteComment);
    if(error){showToast(error.message);return;}
    await loadCommunityFeed();
  }));
}

async function renderPlans() {
  const content=document.getElementById('dashboard-content');
  content.innerHTML=`
    <h3>Subscriptions</h3>
    <div class="status-card"><strong>Current status</strong>${escapeHtml(subscription?.status||'trial')} · ${escapeHtml(subscription?.plan||'trial')}</div>
    <div class="plan-grid">
      <article class="plan-card"><h4>Free Trial</h4><div class="price">₹0</div><p>30 days</p><ul><li>Anonymous sharing</li><li>Community interactions</li></ul></article>
      <article class="plan-card"><h4>Standard</h4><div class="price">₹99/month</div><p>or ₹999/year</p><ul><li>Anonymous community</li><li>Comments and reactions</li></ul><button class="btn btn-primary" data-buy="standard_monthly">Choose monthly</button><button class="btn btn-soft" data-buy="standard_yearly" style="margin-top:7px">Choose yearly</button></article>
      <article class="plan-card featured"><h4>Premium Guidance</h4><div class="price">₹299/month</div><ul><li>Everything in Standard</li><li>Verified guide selection</li><li>Private text guidance</li><li>Optional audio sessions</li></ul><button class="btn btn-primary" data-buy="premium_monthly">Choose premium</button></article>
    </div>
    <p class="safety-note">Premium guidance is motivational support, not psychotherapy or emergency care. Cancellation stops renewal at the end of the paid period.</p>
  `;
  content.querySelectorAll('[data-buy]').forEach(button=>button.addEventListener('click',()=>createPayment(button.dataset.buy)));
}

async function createPayment(plan) {
  if(!await requireAuth())return;
  const {data:{session:currentSession}}=await supabase.auth.getSession();
  const phone=prompt('Enter your 10-digit Indian mobile number to continue to Cashfree checkout.');
  if(!phone)return;
  if(!/^[6-9]\d{9}$/.test(phone.trim())){showToast('Enter a valid 10-digit Indian mobile number.');return;}
  try{
    const response=await fetch('/api/payment-order',{
      method:'POST',
      headers:{'content-type':'application/json','authorization':`Bearer ${currentSession.access_token}`},
      body:JSON.stringify({plan,customerEmail:currentSession.user.email,customerPhone:phone.trim()})
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Payment could not be started');
    await loadCashfreeSdk();
    if(!window.Cashfree)throw new Error('Cashfree checkout did not load');
    const cashfree=window.Cashfree({mode:result.cashfree_environment.includes('sandbox')?'sandbox':'production'});
    await cashfree.checkout({paymentSessionId:result.payment_session_id,redirectTarget:'_self'});
  }catch(error){showToast(error.message);}
}

function loadCashfreeSdk(){
  return new Promise((resolve,reject)=>{
    if(window.Cashfree)return resolve();
    const script=document.createElement('script');
    script.src='https://sdk.cashfree.com/js/v3/cashfree.js';
    script.onload=resolve;
    script.onerror=()=>reject(new Error('Cashfree checkout could not load'));
    document.head.appendChild(script);
  });
}

async function renderGuides(){
  const content=document.getElementById('dashboard-content');
  content.innerHTML='<h3>Verified guides</h3><p>Loading guides…</p>';
  if(!hasPremiumAccess()){
    content.innerHTML='<h3>Verified guides</h3><div class="status-card"><strong>Premium required</strong>Choose Premium Guidance to browse and contact verified guides.</div>';
    return;
  }
  const {data,guidesError}=await supabase.from('guide_profiles').select('*,profiles:id(anonymous_username)').eq('verification_status','approved');
  if(guidesError){content.innerHTML=`<p>${escapeHtml(guidesError.message)}</p>`;return;}
  content.innerHTML='<h3>Verified guides</h3>'+((data||[]).map(guide=>`
    <article class="guide-card"><h4>${escapeHtml(guide.profiles?.anonymous_username||'Verified Guide')}</h4>
    <p>${escapeHtml((guide.expertise||[]).join(', ')||'General motivational support')}</p>
    <p>Languages: ${escapeHtml((guide.languages||[]).join(', ')||'Not listed')} · Rating: ${guide.rating||'New'}</p>
    <button class="btn btn-primary" data-request-guide="${guide.id}">Request guidance</button></article>
  `).join(''))||'<div class="empty-state">No approved guides are available right now.</div>';
  content.querySelectorAll('[data-request-guide]').forEach(button=>button.addEventListener('click',async()=>{
    const topic=prompt('Briefly describe what you would like support with');
    if(!topic)return;
    const {error}=await supabase.from('guide_requests').insert({user_id:session.user.id,guide_id:button.dataset.requestGuide,topic});
    showToast(error?error.message:'Guide request submitted.');
  }));
}

async function renderMessages(){
  const content=document.getElementById('dashboard-content');
  content.innerHTML='<h3>Private conversations</h3><div class="status-card"><strong>No open conversation selected</strong>Choose a verified guide after an approved guidance request.</div>';
  if(!hasPremiumAccess())return;
  const {data:conversations}=await supabase.from('conversations').select('*').or(`participant_a.eq.${session.user.id},participant_b.eq.${session.user.id}`).is('deleted_at',null);
  if(!conversations?.length)return;
  content.innerHTML='<h3>Private conversations</h3>'+conversations.map(conversation=>`
    <article class="guide-card"><strong>Guidance conversation</strong><button class="btn btn-soft" data-open-conversation="${conversation.id}" style="margin-top:8px">Open</button></article>
  `).join('');
  content.querySelectorAll('[data-open-conversation]').forEach(button=>button.addEventListener('click',()=>openConversation(button.dataset.openConversation)));
}

async function openConversation(conversationId){
  const content=document.getElementById('dashboard-content');
  content.innerHTML='<h3>Private conversation</h3><div class="chat" id="private-chat"></div><form class="chat-form" id="private-chat-form"><input id="private-message" maxlength="5000" required placeholder="Write privately…"><button class="btn btn-primary">Send</button></form><p class="safety-note">Messages are retained for six months and can be deleted from Privacy.</p>';
  const chat=document.getElementById('private-chat');
  async function loadMessages(){
    const {data}=await supabase.from('messages').select('*').eq('conversation_id',conversationId).is('deleted_at',null).order('created_at');
    chat.innerHTML=(data||[]).map(message=>`<div class="chat-message ${message.sender_id===session.user.id?'user':''}">${escapeHtml(message.body)}<br><small>${new Date(message.created_at).toLocaleTimeString()}</small></div>`).join('');
    chat.scrollTop=chat.scrollHeight;
  }
  await loadMessages();
  document.getElementById('private-chat-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const input=document.getElementById('private-message');
    const body=input.value.trim();
    if(!body)return;
    const {error}=await supabase.from('messages').insert({conversation_id:conversationId,sender_id:session.user.id,body});
    if(error)showToast(error.message);else{input.value='';await loadMessages();}
  });
  supabase.channel(`conversation-${conversationId}`).on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:`conversation_id=eq.${conversationId}`},loadMessages).subscribe();
}

async function renderPrivacy(){
  const content=document.getElementById('dashboard-content');
  content.innerHTML=`
    <h3>Privacy and account</h3>
    <div class="status-card"><strong>Anonymous identity</strong>${escapeHtml(profile?.anonymous_username||'Member')} — your email is never displayed to users or guides.</div>
    <div class="status-card"><strong>Retention</strong>Chat messages expire after six months. Account deletion removes profile-owned data and deactivates authentication.</div>
    <h4>Blocked community members</h4>
    <div id="blocked-users"><p>Loading blocked members…</p></div>
  `;
  const {data:blockedUsers,error:blocksError}=await supabase.rpc('get_blocked_community_users');
  const blockedList=document.getElementById('blocked-users');
  if(blocksError){
    blockedList.innerHTML=`<div class="empty-state">${escapeHtml(blocksError.message)}</div>`;
  }else if(!blockedUsers?.length){
    blockedList.innerHTML='<div class="empty-state">You have not blocked anyone.</div>';
  }else{
    blockedList.innerHTML=blockedUsers.map(user=>`
      <div class="status-card blocked-user"><strong>${escapeHtml(user.anonymous_username)}</strong><small>Blocked ${new Date(user.blocked_at).toLocaleDateString()}</small><button class="link-btn" type="button" data-unblock-user="${escapeHtml(user.anonymous_username)}">Unblock</button></div>
    `).join('');
    blockedList.querySelectorAll('[data-unblock-user]').forEach(button=>button.addEventListener('click',async()=>{
      const {data,error}=await supabase.rpc('unblock_community_user',{p_anonymous_username:button.dataset.unblockUser});
      if(error){showToast(error.message);return;}
      if(!data){showToast('Member is not currently blocked.');return;}
      showToast('Member unblocked.');
      await renderPrivacy();
    }));
  }
  if(profile?.role==='admin'){
    const button=document.createElement('button');
    button.className='btn btn-soft';
    button.textContent='Open admin tools';
    button.style.marginLeft='8px';
    button.addEventListener('click',renderAdmin);
    content.appendChild(button);
  }
}

async function renderProfileSettings(){
  const content=document.getElementById('dashboard-content');
  const avatarMarkup=profile?.avatar_url
    ? `<img id="profile-editor-image" alt="Your profile photo" src="">`
    : `<span id="profile-editor-fallback" aria-hidden="true">${escapeHtml((profile?.anonymous_username||'Y').slice(0,1).toUpperCase())}</span>`;
  content.innerHTML=`
    <h3>Profile &amp; settings</h3>
    <p class="profile-editor-note">Your public identity remains anonymous. Your email and these profile settings are not shown to community members.</p>
    <form id="profile-settings-form">
      <div class="profile-editor">
        <div class="profile-editor-avatar">
          <span class="profile-avatar">${avatarMarkup}</span>
          <label class="btn btn-soft" for="profile-avatar-file">Upload photo</label>
          <input id="profile-avatar-file" type="file" accept="image/jpeg,image/png,image/webp" hidden>
        </div>
        <div class="profile-editor-fields">
          <label>Anonymous username<input value="${escapeHtml(profile?.anonymous_username||'Member')}" disabled></label>
          <label>Display name<input name="display_name" maxlength="50" value="${escapeHtml(profile?.display_name||'')}" placeholder="Optional; private to your account"></label>
          <label>About you<textarea name="bio" maxlength="300" placeholder="Optional note, visible only in your account settings">${escapeHtml(profile?.bio||'')}</textarea></label>
          <p class="profile-editor-note">Profile photos are stored in a private bucket and are not included in public community posts.</p>
          <button class="btn btn-primary" type="submit">Save settings</button>
        </div>
      </div>
    </form>
  `;
  if(profile?.avatar_url){
    const {data,error}=await supabase.storage.from('profile-avatars').createSignedUrl(profile.avatar_url,3600);
    if(error){
      showToast(`Profile photo could not be loaded: ${error.message}`);
    }else{
      const image=document.getElementById('profile-editor-image');
      image.src=data.signedUrl;
      image.onerror=()=>image.remove();
    }
  }
  const avatarInput=document.getElementById('profile-avatar-file');
  avatarInput.addEventListener('change',async()=>{
    const file=avatarInput.files?.[0];
    if(file)await uploadProfileAvatar(file);
    avatarInput.value='';
  });
  document.getElementById('profile-settings-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const displayName=String(form.get('display_name')||'').trim();
    const bio=String(form.get('bio')||'').trim();
    const {data,error}=await supabase.from('profiles')
      .update({display_name:displayName||null,bio:bio||null})
      .eq('id',session.user.id)
      .select('*')
      .single();
    if(error){showToast(`Settings could not be saved: ${error.message}`);return;}
    profile=data;
    await updateAccountNavigation();
    showToast('Profile settings saved.');
  });
}

async function uploadProfileAvatar(file){
  const allowedTypes={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
  if(!allowedTypes[file.type]){
    showToast('Choose a JPG, PNG, or WebP image.');
    return;
  }
  if(file.size>5*1024*1024){
    showToast('Choose an image smaller than 5 MB.');
    return;
  }
  const oldPath=profile?.avatar_url;
  const path=`${session.user.id}/${crypto.randomUUID()}.${allowedTypes[file.type]}`;
  const bucket=supabase.storage.from('profile-avatars');
  const {error:uploadError}=await bucket.upload(path,file,{
    cacheControl:'3600',
    contentType:file.type,
    upsert:false
  });
  if(uploadError){
    showToast(`Photo upload failed: ${uploadError.message}`);
    return;
  }
  const {data,error:profileError}=await supabase.from('profiles')
    .update({avatar_url:path})
    .eq('id',session.user.id)
    .select('*')
    .single();
  if(profileError){
    const {error:cleanupError}=await bucket.remove([path]);
    showToast(cleanupError
      ? `Photo could not be saved and temporary file cleanup failed: ${profileError.message}; ${cleanupError.message}`
      : `Photo could not be saved: ${profileError.message}`);
    return;
  }
  profile=data;
  await updateAccountNavigation();
  if(oldPath&&oldPath!==path){
    const {error:removeError}=await bucket.remove([oldPath]);
    if(removeError){
      showToast(`Photo updated, but the previous file could not be removed: ${removeError.message}`);
      await renderProfileSettings();
      return;
    }
  }
  await renderProfileSettings();
  showToast('Profile photo updated.');
}

async function logOutAccount(){
  const {error}=await supabase.auth.signOut();
  if(error){showToast(`Could not log out: ${error.message}`);return;}
  navigateToPage('home');
  showToast('You have been logged out.');
}

async function deleteAccount(){
  if(!confirm('Permanently delete your account and associated data?'))return;
  try{
    const {data:{session:currentSession},error:sessionError}=await supabase.auth.getSession();
    if(sessionError)throw sessionError;
    if(!currentSession)throw new Error('Your session expired. Log in again before deleting your account.');
    const response=await fetch('/api/account-delete',{method:'POST',headers:{authorization:`Bearer ${currentSession.access_token}`}});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Account deletion could not be completed.');
    navigateToPage('home');
    const {error:signOutError}=await supabase.auth.signOut({scope:'local'});
    if(signOutError){
      showToast('Account deleted. Please close this tab because the local session could not be cleared.');
      return;
    }
    showToast('Account deleted.');
  }catch(error){
    showToast(error.message||'Account deletion could not be completed.');
  }
}

async function renderAdmin(){
  const content=document.getElementById('dashboard-content');
  content.innerHTML='<h3>Admin moderation</h3><p>Loading reports…</p>';
  const {data:reports,error}=await supabase.from('reports').select('*').eq('status','open').order('created_at',{ascending:false});
  if(error){content.innerHTML=`<p>${escapeHtml(error.message)}</p>`;return;}
  content.innerHTML='<h3>Admin moderation</h3>'+((reports||[]).length?(reports.map(report=>`
    <article class="status-card"><strong>${escapeHtml(report.target_type)} report</strong><p>${escapeHtml(report.reason)}</p><button class="btn btn-soft" data-dismiss-report="${report.id}">Dismiss</button></article>
  `).join('')):'<div class="empty-state">No open reports.</div>');
  content.querySelectorAll('[data-dismiss-report]').forEach(button=>button.addEventListener('click',async()=>{
    await supabase.from('reports').update({status:'dismissed',resolved_at:new Date().toISOString()}).eq('id',button.dataset.dismissReport);
    await renderAdmin();
  }));
}

const journalForm=document.getElementById('journal-form');
if(journalForm){
  journalForm.addEventListener('submit',async(event)=>{
    event.preventDefault();
    if(!await requireAuth())return;
    const text=document.getElementById('journal-text').value.trim();
    if(!text)return;
    const {error}=await supabase.from('posts').insert({
      author_id:session.user.id,
      body:text,
      visibility:'private',
      allow_comments:false
    });
    if(error)showToast(error.message);
    else{
      document.getElementById('journal-text').value='';
      showToast('Private journal entry saved.');
      await renderJournal();
    }
  });
}

async function renderJournal(){
  const list=document.getElementById('journal-list');
  if(!session||!list)return;
  const {data,error}=await supabase.rpc('get_private_journal');
  if(error){list.innerHTML=`<div class="empty-state">${escapeHtml(error.message)}</div>`;return;}
  document.getElementById('entry-count').textContent=`${data?.length||0} ${(data?.length||0)===1?'entry':'entries'}`;
  list.innerHTML=(data||[]).length?(data||[]).map(entry=>`
    <article class="journal-entry"><small>${new Date(entry.created_at).toLocaleString()}</small><p>${escapeHtml(entry.body)}</p>
    <button class="link-btn" data-delete-journal="${entry.post_id}">Delete</button></article>
  `).join(''):'<div class="empty-state">No entries yet. Write only what feels okay to write.</div>';
  list.querySelectorAll('[data-delete-journal]').forEach(button=>button.addEventListener('click',async()=>{
    if(!confirm('Delete this private entry?'))return;
    const {error:deleteError}=await supabase.from('posts').delete().eq('id',button.dataset.deleteJournal);
    if(deleteError){showToast(deleteError.message);return;}
    await renderJournal();
  }));
}
document.querySelectorAll('[data-open="journal"]').forEach(button=>button.addEventListener('click',()=>{if(session)setTimeout(renderJournal,100)}));

const bookingForm=document.getElementById('booking-form');
if(bookingForm){
  const date=document.getElementById('booking-date');
  date.min=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  document.querySelectorAll('.slot').forEach(slot=>slot.addEventListener('click',()=>{
    document.querySelectorAll('.slot').forEach(item=>item.classList.remove('selected'));
    slot.classList.add('selected');
    document.getElementById('booking-time').value=slot.dataset.time;
  }));
  bookingForm.addEventListener('submit',async(event)=>{
    event.preventDefault();
    if(!await requireAuth())return;
    if(!hasPremiumAccess()){showToast('An active Premium Guidance subscription is required for audio session requests.');return;}
    const time=document.getElementById('booking-time').value;
    if(!time){showToast('Please choose a time.');return;}
    const [clock,meridiem]=time.split(' ');
    let [hours,minutes]=clock.split(':').map(Number);
    if(meridiem==='PM'&&hours!==12)hours+=12;
    if(meridiem==='AM'&&hours===12)hours=0;
    const scheduledAt=new Date(`${date.value}T${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:00`).toISOString();
    const {data:guides}=await supabase.from('guide_profiles').select('id').eq('verification_status','approved').limit(1);
    if(!guides?.length){showToast('No approved guide is available for scheduling.');return;}
    const {error}=await supabase.from('audio_sessions').insert({
      user_id:session.user.id,
      guide_id:guides[0].id,
      scheduled_at:scheduledAt,
      consent_user:true
    });
    if(error){showToast(error.message);return;}
    bookingForm.hidden=true;
    document.getElementById('booking-success-detail').textContent=`${new Date(scheduledAt).toLocaleDateString()} at ${time}`;
    document.getElementById('booking-success').hidden=false;
  });
}
document.getElementById('booking-close-success')?.addEventListener('click',()=>document.getElementById('booking-dialog').close());


