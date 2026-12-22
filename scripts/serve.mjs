import {details} from './details.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {search} from './search.mjs';
import {purge} from './purge-cache.mjs';
const host = '127.0.0.1:8791';
const files = new Map([['/mascot.svg','image/svg+xml'],['/','text/html'],['/app.js','text/javascript'],['/style.css','text/css'],['/config.js','text/javascript'],['/shortlist.json','application/json']]);
const shortlist = new Set(JSON.parse(await readFile('dist/shortlist.json','utf8')).map(p=>p.id));
let recent = [];
let busy = false;
await purge();
createServer(async (req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if (req.headers.host!==host) return res.writeHead(403).end();
  const path = req.url.split('?')[0];
  try {
    if(req.method==='GET' && files.has(path)){
      const data = await readFile('dist/'+(path==='/'?'index.html':path.slice(1)));
      return res.writeHead(200,{'Content-Type':files.get(path)+'; charset=utf-8'}).end(data);
    }
    if(req.method!=='POST'||!['/filter','/details'].includes(path)||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json'||busy) return res.writeHead(403).end();
    busy=true;
    try {
      let body='';
      for await(const chunk of req){body+=chunk;if(body.length>1500) throw Error();}
      const filters=JSON.parse(body);
      if(path==='/details'){
        const rows=await details(filters.ids,new Set([...shortlist,...recent]));
        return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(rows));
      }
      const matches=await search(filters.city,process.env,fetch,undefined,filters);
      recent=matches.map(row=>row.id);
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(matches.map(({id,searchCity})=>({id,searchCity}))));
    } finally {busy=false;}
  } catch {res.writeHead(503).end();}
}).listen(8791,'127.0.0.1',()=>console.log('http://'+host));
