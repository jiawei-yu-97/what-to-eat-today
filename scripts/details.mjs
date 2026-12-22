import {reserve} from './quota.mjs';

export async function details(ids, allowed, env=process.env, request=fetch, claim=reserve) {
  if (env.WTE_ENABLE_GOOGLE !== 'true' || !env.GOOGLE_PLACES_SERVER_KEY ||
      !Array.isArray(ids) || ids.length !== 3 || new Set(ids).size !== 3 ||
      ids.some(id=>typeof id !== 'string'||!allowed.has(id))) throw Error('Invalid selection');
  for (const id of ids) await claim('details');
  return Promise.all(ids.map(async id=>{
    const response = await request('https://places.googleapis.com/v1/places/'+encodeURIComponent(id)+'?languageCode=en',{
      headers:{'X-Goog-Api-Key':env.GOOGLE_PLACES_SERVER_KEY,
        'X-Goog-FieldMask':'displayName,primaryTypeDisplayName,formattedAddress,types'},
      redirect:'error',signal:AbortSignal.timeout(8000)
    });
    if (!response.ok) throw Error('Details HTTP '+response.status);
    const p=await response.json();
    const tags=(p.types??[]).filter(t=>t.endsWith('_restaurant'));
    const cuisine=tags.slice(0,2).map(t=>t.replace(/_restaurant$/,'').replaceAll('_',' ').replace(/\b[a-z]/g,c=>c.toUpperCase())).join(' / ');
    const category=p.primaryTypeDisplayName?.text;
    return {id, displayName:p.displayName?.text, primaryTypeDisplayName:cuisine || (category && category!=='Restaurant' ? category : 'Cuisine not listed'), formattedAddress:p.formattedAddress};
  }));
}
