import assert from 'node:assert/strict';
import {collect} from './expand.mjs';
const simulate=async ({filter})=>{
  assert.deepEqual(filter.typeFilter.excludedTypes,['cafe','coffee_shop','fast_food_restaurant']);
  assert.deepEqual(filter.operatingStatus,['OPERATING_STATUS_OPERATIONAL']);
  const {minRating,maxRating}=filter.ratingFilter;
  if(minRating===3.5&&maxRating===5)return {count:'101'};
  const count=minRating===3.5?40:61;
  return {count,placeInsights:Array.from({length:count},(_,i)=>({place:'places/id'+Math.round(minRating*10)+'_'+i}))};
};
assert.equal((await collect('Aurora',simulate)).length,101);
await assert.rejects(collect('Aurora',async()=>({count:3,placeInsights:[]})),/mismatch/);
await assert.rejects(collect('Aurora',async()=>({count:2,placeInsights:[{place:'places/a'},{place:'places/a'}]})),/mismatch/);
console.log('Aggregate subdivision, exclusions and incomplete results passed');
