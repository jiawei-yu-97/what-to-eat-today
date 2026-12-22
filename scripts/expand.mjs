import {reserve} from './quota.mjs';
import {writeFile,rename} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const cities={Aurora:'ChIJx5A4lJLTKogRMBojxyh7AwU',Newmarket:'ChIJTwGu8AvSKogRj9xyAHO_Ocs','Richmond Hill':'ChIJMxcpNkkqK4gR7UKx1gp2AVI'};
export async function collect(city, query) {
  const ids=new Set();
  async function part(lo,hi){
    const {count,placeInsights=[]}=await query({
      insights:['INSIGHT_COUNT','INSIGHT_PLACES'],
      filter:{locationFilter:{region:{place:'places/'+cities[city]}},
        typeFilter:{includedTypes:['restaurant'],excludedTypes:['cafe','coffee_shop','fast_food_restaurant']},
        operatingStatus:['OPERATING_STATUS_OPERATIONAL'],ratingFilter:{minRating:lo/10,maxRating:hi/10}}
    });
    const n=Number(count);
    if(!Number.isSafeInteger(n)||n<0) throw Error('Invalid count');
    const before=ids.size;
    if(n>100){
      if(lo===hi)throw Error('Too many at one rating');
      const mid=Math.floor((lo+hi)/2);
      await part(lo,mid);await part(mid+1,hi);
    }else for(const row of placeInsights){
      if(!/^places\/[\w-]+$/.test(row.place))throw Error('Invalid ID');
      ids.add(row.place.slice(7));
    }
    if(ids.size-before!==n)throw Error(city+' count mismatch '+lo+'-'+hi+': '+(ids.size-before)+' vs '+n);
  }
  await part(35,50);
  return [...ids].sort().map(id=>({id,searchCity:city}));
}
async function main(){
  if(process.env.WTE_ENABLE_GOOGLE!=='true'||!process.env.GOOGLE_PLACES_SERVER_KEY)throw Error('Disabled');
  let calls=0;
  const rows=[];
  for(const city of Object.keys(cities)){
    const matches=await collect(city,async body=>{
      if(++calls>54)throw Error('Batch limit');
      await reserve('aggregate');
      const r=await fetch('https://areainsights.googleapis.com/v1:computeInsights',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'X-Goog-Api-Key':process.env.GOOGLE_PLACES_SERVER_KEY,'Content-Type':'application/json'},body:JSON.stringify(body)});
      const result=await r.json();
      // Aggregate reports oversized ID results as 429, also used for genuine quota errors.
      const excess=r.status===429 && result.error?.message?.match(/The request produced (\d+) places and therefore no places were returned/);
      if(excess && Number(excess[1])>100){
        console.log(city,calls,'subdivide',excess[1]);
        return {count:excess[1]};
      }
      if(!r.ok)throw Error('Aggregate '+r.status+' '+(result.error?.details?.[0]?.reason??result.error?.status));
      console.log(city,calls,body.filter.ratingFilter,result.count);
      return result;
    });
    if(matches.length<3)throw Error('Incomplete city');
    rows.push(...matches);
  }
  if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Overlapping regions');
  await writeFile('shortlist.json.tmp',JSON.stringify(rows,null,2)+'\n');
  await rename('shortlist.json.tmp','shortlist.json');
  console.log('Verified unique IDs',rows.length);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
