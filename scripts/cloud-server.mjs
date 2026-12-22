import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { search } from './search.mjs';
import { details } from './details.mjs';
import { reserve, verifyHuman } from './cloud-quota.mjs';
const origin = 'https://jiawei-yu-97.github.io';
const idPattern = /^[A-Za-z0-9_-]{1,200}$/;
const cache = JSON.parse(await readFile(new URL('../shortlist.json', import.meta.url)));
const allowed = new Set(cache.map(p=>p.id).filter(id=>idPattern.test(id)));
const env = {...process.env,WTE_ENABLE_GOOGLE:'true'};
const validKeys = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
let minute=0, attempts=0;
const server = http.createServer(async (req,res)=>{
  const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':origin,'Vary':'Origin'});res.end(JSON.stringify(value));};
  if (req.headers.origin!==origin) return send(403,{error:'Forbidden'});
  if(req.method==='OPTIONS') {res.writeHead(204,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type, X-Recaptcha-Token','Vary':'Origin'});return res.end();}
  if(req.method!=='POST' || !['/filter','/details'].includes(req.url) || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'')) return send(400,{error:'Invalid request'});
  try {
    let raw=''; for await (const chunk of req) {raw+=chunk;if(raw.length>8192) throw Error('Too large');}
    const body=JSON.parse(raw);
    const bucket=Math.floor(Date.now()/60000);
    if (minute!==bucket) {minute=bucket;attempts=0;}
    if (++attempts>5) return send(429,{error:'Slow down'});
    const ip=(req.headers['x-forwarded-for']||'').split(',').map(x=>x.trim()).filter(Boolean).at(-1);
    if (!ip || ip.length>128) throw Error('Missing client address');
    let verified=false;
    const claim=async kind=>{
      if (!verified) {
        verified=await verifyHuman(req.headers['x-recaptcha-token'],req.url.slice(1),ip);
        if(!verified) throw Error('Verification rejected');
      }
      await reserve(kind==='details'?'details':'text',ip);
    };
    if(req.url==='/filter') {
      if(!validKeys(body,['city','cuisines','rating','price'])) throw Error('Invalid filters');
      const rows=await search(body.city,env,fetch,claim,{cuisines:body.cuisines,rating:body.rating,price:body.price});
      if(rows.some(p=>!idPattern.test(p.id))) throw Error('Invalid result');
      return send(200,rows.filter(p=>allowed.has(p.id)).map(({id,searchCity})=>({id,searchCity})));
    }
    if(!validKeys(body,['ids']) || !Array.isArray(body.ids) || body.ids.length!==3 || new Set(body.ids).size!==3 || body.ids.some(id=>typeof id!=='string'||!idPattern.test(id))) throw Error('Invalid IDs');
    if(body.ids.some(id=>!allowed.has(id))) throw Error('Unknown IDs');
    return send(200,await details(body.ids,new Set(body.ids),env,fetch,claim));
  } catch(e) {if(e.message==='Verification rejected') return send(403,{error:'Verification failed'});const limit=e.message==='Quota exhausted'; if(!limit && /^(Assessment HTTP|Database unavailable|Details HTTP|Usage check|Identity unavailable)/.test(e.message)) console.error(e.message);return send(limit?429:503,{error:'Request unavailable'});}
});
server.listen(Number(process.env.PORT)||8080,'0.0.0.0');
