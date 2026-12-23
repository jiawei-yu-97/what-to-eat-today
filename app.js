"use strict";
const el = id => document.getElementById(id), city = el('city'), pick = el('pick'), status = el('status'), results = el('results'), dialog = el('dialog');
const LOCAL = ['127.0.0.1','localhost'].includes(location.hostname), SITE_KEY = '6Lfs_00uAAAAAFWcgPTp9-xNHayohXICAVD69MDP';
const API = LOCAL ? '' : 'https://wte-api-q4lxklcdsq-uc.a.run.app', KEY = 'wte-google-quota-v1';
const GRANT_KEY = 'wte-quota-grant', STANDARD_LIMIT = 15, UNLOCKED_LIMIT = 75;
let places = [], last = new Set(), generation = 0;
const options = ['Chinese','Japanese','Korean','Thai','Indian','Italian','Mexican','Vietnamese','Greek','French','Middle Eastern','Caribbean'];
for (const cuisine of options) { const label = document.createElement('label'), input = document.createElement('input'); input.type='checkbox'; input.value=cuisine; input.defaultChecked=true; label.append(input,cuisine); el('cuisines').append(label); }
for (const [id,checked] of [['select-cuisines',true],['unselect-cuisines',false]]) {
  el(id).onclick=()=>{
    for (const input of document.querySelectorAll('#cuisines input')) input.checked=checked;
  };
}
const day = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(new Date());
function readGrant() {
  try {
    const access=JSON.parse(localStorage.getItem(GRANT_KEY));
    if (!LOCAL && access?.day===day() && /^[\w-]{43}$/.test(access.grant)) return access.grant;
  } catch {}
  return '';
}
const dailyLimit = () => readGrant() ? UNLOCKED_LIMIT : STANDARD_LIMIT;
function readQuota() { const raw=localStorage.getItem(KEY); if (!raw) return {day:day(),used:0,last:0}; const q=JSON.parse(raw); if (q.day!==day()) return {day:day(),used:0,last:0}; if (!Number.isInteger(q.used)||q.used<0||q.used>UNLOCKED_LIMIT||!Number.isFinite(q.last)) throw Error('Quota storage unavailable'); return q; }
function showQuota() {
  try {
    const cap=dailyLimit();
    el('quota').textContent=`${Math.max(0,cap-readQuota().used)} of ${cap} Google requests left today (Pacific time)`;
    el('unlock-open').hidden=LOCAL || cap===UNLOCKED_LIMIT;
  } catch { el('quota').textContent='Google requests unavailable'; }
}
async function captchaToken(action) {
  if (LOCAL) return '';
  try {
    const captcha=window.grecaptcha?.enterprise;
    if (!captcha) throw Error();
    const token=await Promise.race([
      new Promise((resolve,reject)=>captcha.ready(()=>captcha.execute(SITE_KEY,{action}).then(resolve,reject))),
      new Promise((_,reject)=>setTimeout(()=>reject(Error()),10000))
    ]);
    if (token) return token;
  } catch {}
  throw Error('Security verification unavailable. Please try again later.');
}
async function call(path, body) {
  if (!navigator.locks || !localStorage) throw Error('Your browser cannot safely track the daily limit.');
  return navigator.locks.request(KEY, async () => {
    let q=readQuota(); if (q.used+3>dailyLimit()) throw Error('Daily Google request limit reached.');
    const delay=3000-(Date.now()-q.last); if (delay>0) await new Promise(resolve=>setTimeout(resolve,delay));
    const token=await captchaToken(path.slice(1)), grant=readGrant();
    q=readQuota();
    if (q.used+3>(grant ? UNLOCKED_LIMIT : STANDARD_LIMIT)) throw Error('Daily Google request limit reached.');
    q.used+=3; q.last=Date.now(); localStorage.setItem(KEY,JSON.stringify(q)); showQuota();
    const response=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json',...(token ? {'X-Recaptcha-Token':token} : {}),...(grant ? {'X-Quota-Grant':grant} : {})},signal:AbortSignal.timeout(45000),body:JSON.stringify(body)});
    const refund = () => {
      localStorage.setItem(KEY,JSON.stringify({...q,used:q.used-3}));
      showQuota();
    };
    if (response.status===401 && grant) {
      if (readGrant()===grant) localStorage.removeItem(GRANT_KEY);
      refund();
      throw Error('Extra picks expired. Unlock again to continue.');
    }
    if (!response.ok) {
      const limit=await response.json().catch(()=>({}));
      if (limit.placesReserved===0) refund();
      const messages={
        rate:'Too many requests this minute. Try again in about a minute.',
        'client-day':'Your daily limit has been reached. Try after midnight Pacific time.',
        'project-day':'The project’s daily limit has been reached. Try after midnight Pacific time.',
        'project-month':'The project’s monthly limit has been reached.',
        google:'Google Places is limiting requests right now. Try again later.',
        'usage-unavailable':'Usage verification is temporarily unavailable. Please try again later.'
      };
      throw Error(messages[limit.error] || (response.status===429 ? 'Requests are limited right now. Try again later.' : 'Google request unavailable.'));
    }
    const rows=await response.json(); if (!Array.isArray(rows)) throw Error('Invalid response.'); return rows;
  });
}
window.addEventListener('storage',showQuota); showQuota();
window.addEventListener('focus',showQuota);
const unlockDialog=el('unlock-dialog'), unlockForm=el('unlock-form'), passwordInput=el('unlock-password');
el('unlock-open').onclick=()=>{
  el('unlock-status').textContent='';
  unlockDialog.showModal();
  passwordInput.focus();
};
el('unlock-close').onclick=()=>unlockDialog.close();
unlockDialog.addEventListener('close',()=>{passwordInput.value='';});
unlockForm.onsubmit=async event=>{
  event.preventDefault();
  const submit=el('unlock-submit'), message=el('unlock-status');
  if (submit.disabled) return;
  submit.disabled=true;
  message.textContent='Checking your pass…';
  try {
    const payload=JSON.stringify({password:passwordInput.value});
    passwordInput.value='';

    const response=await fetch(API+'/unlock',{
      method:'POST', headers:{'Content-Type':'application/json'},
      signal:AbortSignal.timeout(20000), body:payload
    });
    if (response.status===401) throw Error('That password didn’t match.');
    if (response.status===429) {
      const {error}=await response.json().catch(()=>({}));
      const messages={
        'client-day':'Five incorrect attempts today. Try after midnight Pacific time.',
        'project-day':'Daily unlock attempts exhausted. Try after midnight Pacific time.',
        'project-month':'Monthly unlock attempts exhausted. Try next month.',
        rate:'Unlock attempts are limited this minute. Try again in a minute.'
      };
      throw Error(messages[error] || 'Unlock temporarily unavailable. Please try again later.');
    }
    if (!response.ok) throw Error('Couldn’t unlock extra picks. Please try again.');
    const access=await response.json();
    if (access.day!==day() || !/^[\w-]{43}$/.test(access.grant)) throw Error('Couldn’t unlock extra picks. Please try again.');
    localStorage.setItem(GRANT_KEY,JSON.stringify(access));
    showQuota();
    unlockDialog.close();
    status.textContent='Extra picks unlocked. Enjoy up to 75 Google requests today!';
  } catch (error) {
    message.textContent=error.message;
    if (unlockDialog.open) passwordInput.focus();
  } finally {
    submit.disabled=false;
  }
};
const tabs=[...el('cities').children];
function update() { tabs.forEach(tab=>tab.setAttribute('aria-pressed',tab.textContent===city.value)); const count=new Set(places.filter(p=>p.searchCity===city.value).map(p=>p.id)).size; pick.disabled=count<3; status.textContent=count<3?'Not enough places available in this city yet.':`${count} restaurants in ${city.value}`; }
tabs.forEach(tab=>tab.onclick=()=>{if (!city.disabled) {city.value=tab.textContent; update();}});
el('more').onclick=()=>el('drawer').showModal(); el('again').onclick=()=>{if(!pick.disabled){dialog.close();pick.click();}}; el('bowl').onclick=()=>pick.click(); el('close').onclick=()=>dialog.close();
pick.onclick=async()=>{
  const current=++generation, cuisines=[...document.querySelectorAll('#cuisines input:checked')].map(x=>x.value), rating=Number(el('rating').value), price=Number(el('price').value);
  if (!cuisines.length) {status.textContent='Select at least one cuisine.'; return;}
  city.disabled=pick.disabled=el('more').disabled=true;
  try {
    let source=places;
    if (rating>3.5 || price || cuisines.length!==options.length) { if(readQuota().used+6>dailyLimit()) throw Error('Filtered picks need 6 requests. Reset filters for a regular draw.'); status.textContent='Checking Google Places…'; source=await call('/filter',{city:city.value,cuisines,rating,price}); }
    const rows=[...new Map(source.filter(p=>p.searchCity===city.value).map(p=>[p.id,p])).values()];
    for(let i=rows.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[rows[i],rows[j]]=[rows[j],rows[i]];}
    if(rows.length<3) {status.textContent='Fewer than three matches. Try wider filters.';return;}
    const fresh=rows.filter(row=>!last.has(row.id)), chosen=fresh.length>=3?fresh.slice(0, 3):rows.slice(0, 3); last=new Set(chosen.map(row=>row.id));
    const render=details=>{results.replaceChildren(); chosen.forEach((row,i)=>{const detail=details.find(d=>d?.id===row.id), a=document.createElement('a');a.href='https://www.google.com/maps/search/?'+new URLSearchParams({api:'1',query:'restaurant',query_place_id:row.id});a.target='_blank';a.rel='noopener noreferrer';const number=document.createElement('span');number.className='card-number';number.textContent=`0${i+1}`;const name=document.createElement('strong');name.textContent=detail.displayName;const info=document.createElement('span');info.className='card-info';info.textContent=[detail.primaryTypeDisplayName,detail.formattedAddress].filter(Boolean).join(' · ');const link=document.createElement('span');link.className='card-link';link.textContent='Explore on Google Maps ↗';a.append(number,name,info,link);results.append(a);});};
    el('title').textContent=`Three in ${city.value}!`; const note=dialog.querySelector('.dialog-head p:last-child'); note.textContent='Looking up your picks…';results.innerHTML='<div class="draw-loading" role="status"><span class="loading-bowl" aria-hidden="true">🍜</span><strong>Cooking up your picks</strong><span>Good things take a moment…</span></div>';el('again').disabled=true;dialog.showModal();
    try { const details=await call('/details',{ids:chosen.map(row=>row.id)}); if (!chosen.every(row=>{const d=details.find(item=>item?.id===row.id); return typeof d?.displayName==='string' && d.displayName.trim() && typeof d.formattedAddress==='string' && d.formattedAddress.trim();})) throw Error('Restaurant details are incomplete.'); if(current===generation&&dialog.open){render(details);note.textContent='Open Google Maps to explore each place.';} } catch(e) {if(current===generation&&dialog.open) { results.replaceChildren(); note.textContent=(e.message || 'Restaurant details are unavailable.')+' Please try another draw.'; }}
  } catch(e) {status.textContent=e.message;} finally {el('again').disabled=false;city.disabled=el('more').disabled=false;pick.disabled=false;}
};
fetch(window.WTE_CONFIG.dataUrl).then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{places=Array.isArray(data)?data:data.places;update();}).catch(()=>{status.textContent='Places are unavailable right now. Please try again later.';});
// Monthly usage has its own password and does not store credentials.
{
  const panel=el('usage-dialog'), form=el('usage-form'), password=el('usage-password'), message=el('usage-status'), output=el('usage-results'), submit=el('usage-submit'), open=el('usage-open');
  document.querySelector('footer').append(' ',open);
  open.hidden=LOCAL;
  let grant='', expires=0, refreshAfter=0, snapshot=null, pending=false, expiryTimer, refreshTimer;
  function expire() {
    clearTimeout(expiryTimer); clearTimeout(refreshTimer);
    grant=''; expires=0; snapshot=null; output.replaceChildren(); form.hidden=false;
    if (panel.open) message.textContent='Session expired. Enter your password again.';
  }
  function refreshUsage() {
    clearTimeout(refreshTimer);
    if (!panel.open || !grant || Date.now()>=expires) return;
    if (Date.now()<refreshAfter) {
      if (refreshAfter<expires) refreshTimer=setTimeout(refreshUsage,refreshAfter-Date.now());
      return;
    }
    loadUsage({}, {'X-Usage-Grant':grant});
  }
  function show(data) {
    output.replaceChildren();
    const timestamp=document.createElement('p');
    timestamp.textContent='Last updated: '+new Date(data.updatedAt).toLocaleString();
    output.append(timestamp);
    const heading=document.createElement('h3'); heading.textContent=data.month; output.append(heading);
    const list=document.createElement('ul');
    const format=value=>new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(value);
    const usageText=row=>`${row.label}: ${format(row.used)}/${format(row.limit)}${row.unit?' '+row.unit:''} (${row.limit>0?Math.round(row.used/row.limit*100):0}%)`;
    for (const row of data.rows) { const item=document.createElement('li'); item.textContent=usageText(row); list.append(item); }
    output.append(list);
    if (data.cloudRun) {
      const title=document.createElement('h3'); title.textContent='Cloud Run'; output.append(title);
      const rows=data.cloudRun.rows;
      if (data.cloudRun.available && Array.isArray(rows) && rows.every(row=>typeof row.label==='string' && typeof row.unit==='string' && ['used','limit','remaining'].every(key=>Number.isFinite(row[key]) && row[key]>=0))) {
        const cloudList=document.createElement('ul');
        for (const row of rows) { const item=document.createElement('li'); item.textContent=usageText(row); cloudList.append(item); }
        output.append(cloudList);
        const note=document.createElement('p'); note.textContent='Usage covers this service. Free allowances are shared across projects on the billing account, so remaining amounts are estimates. Cloud Monitoring may lag.'; output.append(note);
      } else { const unavailable=document.createElement('p'); unavailable.textContent='Cloud Run usage is unavailable. Please try again later.'; output.append(unavailable); }
    }
  }
  async function loadUsage(payload, headers, authenticating=false) {
    if (pending) return;
    pending=true; submit.disabled=true; message.textContent='Loading usage…';
    try {
      const response=await fetch(API+'/usage',{method:'POST',headers:{'Content-Type':'application/json',...headers},signal:AbortSignal.timeout(20000),body:JSON.stringify(payload)});
      if (response.status===401) { if (!authenticating) expire(); throw Error(authenticating?'That password didn’t match.':'Session expired. Enter your password again.'); }
      if (response.status===403) throw Error('Security verification failed. Please try again.');
      if (response.status===429) {
        const {error}=await response.json().catch(()=>({}));
        if (error==='usage-password-day') throw Error('Five incorrect attempts today. Try again after midnight Pacific time.');
        if (error==='rate') throw Error('Too many login attempts this minute. Try again in about a minute.');
        throw Error('Too many requests. Try again later.');
      }
      if (!response.ok) throw Error('Usage is unavailable. Please try again later.');
      const data=await response.json();
      if (!/^\d{4}-\d{2}$/.test(data.month) || !Array.isArray(data.rows) || !data.rows.every(row=>typeof row.label==='string' && ['used','limit','remaining'].every(key=>Number.isFinite(row[key]))) || !Number.isFinite(Date.parse(data.updatedAt)) || !Number.isFinite(Date.parse(data.refreshAfter))) throw Error('Usage is unavailable. Please try again later.');
      if (authenticating) {
        if (typeof data.grant!=='string' || !Number.isFinite(Date.parse(data.expiresAt)) || Date.parse(data.expiresAt)<=Date.now()) throw Error('Usage is unavailable. Please try again later.');
        grant=data.grant; expires=Date.parse(data.expiresAt); clearTimeout(expiryTimer);
        expiryTimer=setTimeout(expire,Math.max(0,expires-Date.now()));
      }
      if (!grant || Date.now()>=expires) {expire();return;}
      refreshAfter=Date.parse(data.refreshAfter); snapshot=data; form.hidden=true;
      if (panel.open) {show(data);message.textContent='';}
    } catch(error) {
      if (!authenticating && grant) refreshAfter=Date.now()+5*60_000;
      if (panel.open) message.textContent=error.message || 'Usage is unavailable. Please try again later.';
    } finally {
      pending=false; submit.disabled=false;
      if (grant && panel.open && Date.now()<refreshAfter) refreshUsage();
    }
  }
  open.onclick=()=>{
    message.textContent=''; panel.showModal();
    if (grant && Date.now()<expires && snapshot) {
      form.hidden=true; show(snapshot);
      refreshUsage();
    } else {expire(); message.textContent='';password.focus();}
  };
  el('usage-close').onclick=()=>panel.close();
  panel.addEventListener('close',()=>{ clearTimeout(refreshTimer); password.value=''; output.replaceChildren(); message.textContent=''; });
  form.onsubmit=async event=>{
    event.preventDefault(); if (submit.disabled) return;
    submit.disabled=true; message.textContent='Checking password…'; output.replaceChildren();
    try {
      const value=password.value; password.value='';
      await loadUsage({password:value},{},true);
    } catch (error) { if (panel.open) message.textContent=error.message || 'Usage is unavailable. Please try again later.'; }
    finally { submit.disabled=false; }
  };
}
