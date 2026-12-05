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
}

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
    companion:'companion-dialog', journal:'journal-dialog',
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
    if (['support-picker','companion','journal','booking'].includes(name)) {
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
  updateAccountNavigation();
  notifySubscriptionStatus();
}

function updateAccountNavigation() {
  if (!profile) return;
  document.querySelectorAll('[data-account-nav][data-open="account"]').forEach((button) => {
    button.textContent = 'My space';
    button.dataset.open = 'dashboard';
  });
  const name = document.getElementById('dashboard-name');
  if (name) name.textContent = profile.anonymous_username;
}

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
  if (panel==='community') await renderCommunity();
  if (panel==='plans') await renderPlans();
  if (panel==='guides') await renderGuides();
  if (panel==='messages') await renderMessages();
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
    <h3>Welcome, ${escapeHtml(profile?.anonymous_username || 'Member')}</h3>
    <div class="status-card"><strong>${planLabel}</strong>${trialEnd?`Free trial ends ${trialEnd}.`:'Manage or renew your subscription from Plans.'}</div>
    <div class="status-card"><strong>Privacy reminder</strong>Messages are retained for no more than six months. You can delete your account at any time.</div>
    <div class="status-card"><strong>Support notice</strong>Motivational guidance is not psychotherapy, psychiatric care, or emergency support.</div>
    ${notificationError?`<div class="status-card"><strong>Notifications unavailable</strong>${escapeHtml(notificationError.message)}</div>`:''}
    ${notifications?.length?`<div class="notification-list" aria-label="Recent notifications"><h3>Notifications</h3>${notifications.map(item=>`<div class="status-card"><strong>${escapeHtml(item.title)}</strong>${escapeHtml(item.body||'')}<small>${new Date(item.created_at).toLocaleString()}</small></div>`).join('')}</div>`:''}
  `;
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
  const {data,error}=await supabase.from('posts').select('*').eq('visibility','community').eq('moderation_status','approved').order('created_at',{ascending:false}).limit(30);
  if(error){feed.innerHTML=`<p>${escapeHtml(error.message)}</p>`;return;}
  if(!data?.length){feed.innerHTML='<div class="empty-state">No community posts yet. A gentle first share would be welcome.</div>';return;}
  const authorIds=[...new Set(data.map(post=>post.author_id))];
  const {data:authors,error:authorsError}=await supabase.from('public_profiles').select('id,anonymous_username').in('id',authorIds);
  if(authorsError){feed.innerHTML=`<p>${escapeHtml(authorsError.message)}</p>`;return;}
  const authorNames=new Map((authors||[]).map(author=>[author.id,author.anonymous_username]));
  feed.innerHTML=data.map(post=>`
    <article class="feed-post" data-post-id="${post.id}">
      <div class="post-meta"><strong>${escapeHtml(authorNames.get(post.author_id)||'Anonymous member')}</strong><span>${new Date(post.created_at).toLocaleString()}</span></div>
      <div class="post-body">${escapeHtml(post.body)}</div>
      <div class="post-actions">
        <button type="button" data-reaction="care">♡ Care</button>
        <button type="button" data-report="${post.id}">Report</button>
        ${post.author_id===session.user.id?'<button type="button" data-delete-post="'+post.id+'">Delete</button>':''}
      </div>
      <div class="comment-list" id="comments-${post.id}"></div>
      ${post.allow_comments?`<form class="chat-form comment-form" data-post="${post.id}"><input name="comment" maxlength="1000" placeholder="Write a supportive response…" required><button class="btn btn-primary" type="submit">Reply</button></form>`:''}
    </article>
  `).join('');

  feed.querySelectorAll('[data-delete-post]').forEach(button=>button.addEventListener('click',async()=>{
    if(!confirm('Delete this post?'))return;
    await supabase.from('posts').delete().eq('id',button.dataset.deletePost);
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
    await supabase.from('reports').insert({reporter_id:session.user.id,target_type:'post',target_id:button.dataset.report,reason});
    showToast('Report submitted for moderation.');
  }));
  feed.querySelectorAll('.comment-form').forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();
    const input=form.querySelector('input');
    const {error}=await supabase.from('comments').insert({post_id:form.dataset.post,author_id:session.user.id,body:input.value.trim()});
    if(error)showToast(error.message);else{input.value='';await loadCommunityFeed();}
  }));

  for(const post of data){
    const list=document.getElementById(`comments-${post.id}`);
    if(!list)continue;
    const {data:comments,error:commentsError}=await supabase.from('comments').select('*').eq('post_id',post.id).eq('moderation_status','approved').order('created_at');
    if(commentsError){list.innerHTML=`<p>${escapeHtml(commentsError.message)}</p>`;continue;}
    const commentAuthorIds=[...new Set((comments||[]).map(comment=>comment.author_id))];
    const {data:commentAuthors,error:commentAuthorsError}=commentAuthorIds.length
      ? await supabase.from('public_profiles').select('id,anonymous_username').in('id',commentAuthorIds)
      : {data:[],error:null};
    if(commentAuthorsError){list.innerHTML=`<p>${escapeHtml(commentAuthorsError.message)}</p>`;continue;}
    const commentAuthorNames=new Map((commentAuthors||[]).map(author=>[author.id,author.anonymous_username]));
    list.innerHTML=(comments||[]).map(comment=>`<div class="comment-row"><small>${escapeHtml(commentAuthorNames.get(comment.author_id)||'Anonymous')}</small><p>${escapeHtml(comment.body)}</p></div>`).join('');
  }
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
    <button class="btn btn-soft" id="logout-button">Log out</button>
    <button class="btn danger-btn" id="delete-account-button" style="margin-left:8px">Delete account</button>
  `;
  document.getElementById('logout-button').addEventListener('click',async()=>{
    await supabase.auth.signOut();
    navigateToPage('home');
    showToast('You have been logged out.');
  });
  document.getElementById('delete-account-button').addEventListener('click',async()=>{
    if(!confirm('Permanently delete your account and associated data?'))return;
    const {data:{session:currentSession}}=await supabase.auth.getSession();
    const response=await fetch('/api/account-delete',{method:'POST',headers:{authorization:`Bearer ${currentSession.access_token}`}});
    if(!response.ok){showToast('Account deletion could not be completed.');return;}
    navigateToPage('home');
    showToast('Account deleted.');
  });
  if(profile?.role==='admin'){
    const button=document.createElement('button');
    button.className='btn btn-soft';
    button.textContent='Open admin tools';
    button.style.marginLeft='8px';
    button.addEventListener('click',renderAdmin);
    content.appendChild(button);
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
  const {data,error}=await supabase.from('posts').select('*').eq('visibility','private').eq('author_id',session.user.id).order('created_at',{ascending:false});
  if(error){list.innerHTML=`<div class="empty-state">${escapeHtml(error.message)}</div>`;return;}
  document.getElementById('entry-count').textContent=`${data?.length||0} ${(data?.length||0)===1?'entry':'entries'}`;
  list.innerHTML=(data||[]).length?(data||[]).map(entry=>`
    <article class="journal-entry"><small>${new Date(entry.created_at).toLocaleString()}</small><p>${escapeHtml(entry.body)}</p>
    <button class="link-btn" data-delete-journal="${entry.id}">Delete</button></article>
  `).join(''):'<div class="empty-state">No entries yet. Write only what feels okay to write.</div>';
  list.querySelectorAll('[data-delete-journal]').forEach(button=>button.addEventListener('click',async()=>{
    if(!confirm('Delete this private entry?'))return;
    await supabase.from('posts').delete().eq('id',button.dataset.deleteJournal);
    await renderJournal();
  }));
}
document.querySelectorAll('[data-open="journal"]').forEach(button=>button.addEventListener('click',()=>{if(session)setTimeout(renderJournal,100)}));

const chatForm=document.getElementById('chat-form');
if(chatForm){
  chatForm.addEventListener('submit',async(event)=>{
    event.preventDefault();
    if(!await requireAuth()){
      pendingDialog='companion';
      return;
    }
    const input=document.getElementById('chat-input');
    const message=input.value.trim();
    if(!message)return;
    const chat=document.getElementById('chat-messages');
    chat.insertAdjacentHTML('beforeend',`<div class="chat-message user">${escapeHtml(message)}</div>`);
    input.value='';
    const lower=message.toLowerCase();
    let reply='We can stay with this for a moment. What part feels most important to you right now?';
    if(/suicid|kill myself|end my life|hurt myself|self-harm/.test(lower)){
      reply='I am sorry you are carrying this. If you may hurt yourself or are in immediate danger, contact local emergency services or a trusted person now. A crisis line or emergency responder can stay with you.';
    }else if(/anxious|panic|worried|stress/.test(lower)){
      reply='That sounds intense. Try a slow breath in for four counts and out for six. What is one small, safe thing within reach right now?';
    }
    window.setTimeout(()=>{
      chat.insertAdjacentHTML('beforeend',`<div class="chat-message">${escapeHtml(reply)}</div>`);
      chat.scrollTop=chat.scrollHeight;
    },300);
  });
}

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


