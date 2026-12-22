"use strict";
const el = id => document.getElementById(id), city = el('city'), pick = el('pick'), status = el('status'), results = el('results'), dialog = el('dialog');
const LOCAL = ['127.0.0.1','localhost'].includes(location.hostname), SITE_KEY = '6Lfs_00uAAAAAFWcgPTp9-xNHayohXICAVD69MDP';
const API = LOCAL ? '' : 'https://wte-api-q4lxklcdsq-uc.a.run.app', KEY = 'wte-google-quota-v1', LIMIT = 15;
let places = [], last = new Set(), generation = 0;
const options = ['Chinese','Japanese','Korean','Thai','Indian','Italian','Mexican','Vietnamese','Greek','French','Middle Eastern','Caribbean'];
for (const cuisine of options) { const label = document.createElement('label'), input = document.createElement('input'); input.type='checkbox'; input.value=cuisine; input.defaultChecked=true; label.append(input,cuisine); el('cuisines').append(label); }
const day = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function readQuota() { const raw=localStorage.getItem(KEY); if (!raw) return {day:day(),used:0,last:0}; const q=JSON.parse(raw); if (q.day!==day()) return {day:day(),used:0,last:0}; if (!Number.isInteger(q.used)||q.used<0||q.used>LIMIT||!Number.isFinite(q.last)) throw Error('Quota storage unavailable'); return q; }
function showQuota() { try { el('quota').textContent=`${LIMIT-readQuota().used} Google requests left today (Pacific time)`; } catch { el('quota').textContent='Google requests unavailable'; } }
async function call(path, body) {
  if (!navigator.locks || !localStorage) throw Error('Your browser cannot safely track the daily limit.');
  return navigator.locks.request(KEY, async () => {
    let q=readQuota(); if (q.used+3>LIMIT) throw Error('Daily Google request limit reached.');
    const delay=3000-(Date.now()-q.last); if (delay>0) await new Promise(resolve=>setTimeout(resolve,delay));
    let token;
    if (!LOCAL) {
      try {
        if (!window.grecaptcha?.enterprise) throw Error();
        token = await Promise.race([new Promise((resolve, reject) => window.grecaptcha.enterprise.ready(() => window.grecaptcha.enterprise.execute(SITE_KEY, {action: path.slice(1)}).then(resolve, reject))), new Promise((_, reject) => setTimeout(() => reject(Error()), 10000))]);
        if (!token) throw Error();
      } catch { throw Error('Security verification unavailable. Please try again later.'); }
    }
    q=readQuota(); q.used+=3; q.last=Date.now(); localStorage.setItem(KEY,JSON.stringify(q)); showQuota();
    const response=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json',...(token ? {'X-Recaptcha-Token':token} : {})},signal:AbortSignal.timeout(45000),body:JSON.stringify(body)});
    if(response.status===429) throw Error('Request limit reached. Try later or clear filters.'); if (!response.ok) throw Error('Google request unavailable.'); const rows=await response.json(); if (!Array.isArray(rows)) throw Error('Invalid response.'); return rows;
  });
}
window.addEventListener('storage',showQuota); showQuota();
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
    if (rating>3.5 || price || cuisines.length!==options.length) { if(readQuota().used+6>LIMIT) throw Error('Filtered picks need 6 requests. Reset filters for a regular draw.'); status.textContent='Checking Google Places…'; source=await call('/filter',{city:city.value,cuisines,rating,price}); }
    const rows=[...new Map(source.filter(p=>p.searchCity===city.value).map(p=>[p.id,p])).values()];
    for(let i=rows.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[rows[i],rows[j]]=[rows[j],rows[i]];}
    if(rows.length<3) {status.textContent='Fewer than three matches. Try wider filters.';return;}
    const fresh=rows.filter(row=>!last.has(row.id)), chosen=fresh.length>=3?fresh.slice(0, 3):rows.slice(0, 3); last=new Set(chosen.map(row=>row.id));
    const render=details=>{results.replaceChildren(); chosen.forEach((row,i)=>{const detail=details.find(d=>d.id===row.id), a=document.createElement('a');a.href='https://www.google.com/maps/search/?'+new URLSearchParams({api:'1',query:'restaurant',query_place_id:row.id});a.target='_blank';a.rel='noopener noreferrer';const number=document.createElement('span');number.className='card-number';number.textContent=`0${i+1}`;const name=document.createElement('strong');name.textContent=detail?.displayName||`Restaurant ${i+1}`;const info=document.createElement('span');info.className='card-info';info.textContent=[detail?.primaryTypeDisplayName,detail?.formattedAddress].filter(Boolean).join(' · ');const link=document.createElement('span');link.className='card-link';link.textContent='Explore on Google Maps ↗';a.append(number,name,info,link);results.append(a);});};
    el('title').textContent=`Three in ${city.value}!`; const note=dialog.querySelector('.dialog-head p:last-child'); note.textContent='Looking up your picks…';render([]);el('again').disabled=true;dialog.showModal();
    try { const details=await call('/details',{ids:chosen.map(row=>row.id)}); if(current===generation&&dialog.open){render(details);note.textContent='Open Google Maps to explore each place.';} } catch(e) {if(current===generation) note.textContent=e.message+' Open the links below.';}
  } catch(e) {status.textContent=e.message;} finally {el('again').disabled=false;city.disabled=el('more').disabled=false;pick.disabled=false;}
};
fetch(window.WTE_CONFIG.dataUrl).then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{places=Array.isArray(data)?data:data.places;update();}).catch(()=>{status.textContent='Places are unavailable right now. Please try again later.';});
