// QA-native fixture only. This branch replaces the transport, not screens/maps.
// No account, backend, secrets, sockets, or push destinations.
import AsyncStorage from '@react-native-async-storage/async-storage';
const riderId='10000000-0000-4000-8000-000000000001';
const driverId='10000000-0000-4000-8000-000000000002';
const providerId='20000000-0000-4000-8000-000000000001';
const rideId='30000000-0000-4000-8000-000000000001';
const now=()=>new Date().toISOString();
const profile=(id,full_name,phone)=>({id,full_name,phone,role:'customer',is_bot:false});
const rider=profile(riderId,'راكب تجريبي','01000000671');
const driver=profile(driverId,'سواق تجريبي','01000000672');
const provider={id:providerId,owner_id:driverId,type:'driver',status:'approved',name:'سواق تجريبي',full_name:'سواق تجريبي',phone:driver.phone,plate:'QA 672',vehicle_type:'tuktuk',rating:4.8,rating_count:24,submitted_at:now()};
const ride={id:rideId,customer_id:riderId,driver_id:providerId,status:'accepted',vehicle:'tuktuk',pickup_lat:31.2049412,pickup_lng:30.5487811,drop_lat:31.1847,drop_lng:30.5686,pickup_text:'فوه · نقطة تجريبية',drop_text:'أبو دراز · نقطة تجريبية',final_price:35,offered_price:35,created_at:now(),providers:provider};
// Ratings the driver page reads, so the average and the quotes are real rows.
const ratingRows=[
  {id:'50000000-0000-4000-8000-000000000001',ride_id:'30000000-0000-4000-8000-000000000001',customer_id:riderId,driver_id:providerId,stars:5,comment:'سواق محترم ووصل بسرعة',created_at:now()},
  {id:'50000000-0000-4000-8000-000000000002',ride_id:'30000000-0000-4000-8000-000000000001',customer_id:riderId,driver_id:providerId,stars:5,comment:'العربية نضيفة والسواق مؤدب',created_at:now()},
  {id:'50000000-0000-4000-8000-000000000003',ride_id:'30000000-0000-4000-8000-000000000001',customer_id:riderId,driver_id:providerId,stars:4,comment:'كويس بس اتأخر شوية',created_at:now()},
];
const reports=[];
// The driver's two pictures have to survive whatever the walk does between his
// screen and the rider's, including a fresh app start. A fixture that keeps them
// in memory only proved nothing: the row looked written and the next screen read
// an empty one.
const PHOTOS_KEY='qa:driver-photos';
function rememberPhotos(){ const next={photo_path:provider.photo_path||null,vehicle_photo_path:provider.vehicle_photo_path||null}; AsyncStorage.setItem(PHOTOS_KEY,JSON.stringify(next)).catch(()=>{}); return next; }
AsyncStorage.getItem(PHOTOS_KEY).then((value)=>{ if(!value) return; try { const saved=JSON.parse(value); if(saved.photo_path) provider.photo_path=saved.photo_path; if(saved.vehicle_photo_path) provider.vehicle_photo_path=saved.vehicle_photo_path; } catch {} }).catch(()=>{});
// A second synthetic ride, already finished, so the rating screen has a trip to
// rate and the driver page has a completed one behind it.
const doneRide={id:'30000000-0000-4000-8000-000000000002',customer_id:riderId,driver_id:providerId,status:'completed',vehicle:'tuktuk',pickup_lat:31.2049412,pickup_lng:30.5487811,drop_lat:31.1847,drop_lng:30.5686,pickup_text:'فوه · نقطة تجريبية',drop_text:'أبو دراز · نقطة تجريبية',final_price:40,offered_price:40,created_at:now(),providers:provider};
const areas=[
  {id:'40000000-0000-4000-8000-000000000001',name:'فوه · نقطة تجريبية',zone:1,lat:31.2049,lng:30.5488,active:true},
  {id:'40000000-0000-4000-8000-000000000002',name:'أبو دراز · نقطة تجريبية',zone:1,lat:31.1847,lng:30.5686,active:true},
  {id:'40000000-0000-4000-8000-000000000003',name:'منية الأشراف · نقطة تجريبية',zone:1,lat:31.2110,lng:30.5390,active:true},
  {id:'40000000-0000-4000-8000-000000000004',name:'الرباط · نقطة تجريبية',zone:2,lat:31.1960,lng:30.5600,active:true},
];
let point={driver_id:providerId,lat:31.20546,lng:30.54831,heading:0,is_online:true,providers:provider};
let updates=0, trackingReads=0, session=null;
// The rider's tracking sample runs on a clock, not on reads. It used to advance
// on every read, so the map marker and the ETA text each advanced it and showed
// different samples at the same moment; no device capture could be pinned to a
// heading. The hold is longer than the ride screen's 20 s reload, so every
// sample reaches the screen.
const TRACK_SAMPLES=[{lat:31.20546,lng:30.54831,heading:0},{lat:31.20375,lng:30.55230,heading:90},{lat:31.20188,lng:30.55407,heading:180},{lat:31.20018,lng:30.55585,heading:270},{lat:31.19849,lng:30.55811,heading:null}];
let sampleIndex=0;
setInterval(()=>{sampleIndex=(sampleIndex+1)%TRACK_SAMPLES.length;point={...point,...TRACK_SAMPLES[sampleIndex]};emit('driver_locations',point);console.log('[fixture] tracking sample:',sampleIndex+1,'heading:',TRACK_SAMPLES[sampleIndex].heading);},40000);
const subscribers=new Set(), channels=new Set();
const reply=data=>({data,error:null,count:Array.isArray(data)?data.length:null});
const delay=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
function emit(table,row){for(const ch of channels){for(const item of ch.handlers){if(item.filter.table===table)item.cb({new:row});}}}
function query(table){
  let filters=[], single=false, write=null;
  const q={select(){return q;},eq(k,v){filters.push(r=>r[k]===v);return q;},in(k,v){filters.push(r=>v.includes(r[k]));return q;},gte(){return q;},order(){return q;},limit(){return q;},maybeSingle(){single=true;return q;},single(){single=true;return q;},upsert(x){write=x;return q;},update(x){write=x;return q;},insert(x){write=x;return q;},
    then(resolve,reject){return (async()=>{
      if (write && table==='driver_locations' && session?.user?.id===driverId && write.driver_id===providerId){point={...point,...write};updates++;console.log('[fixture] driver location writes:',updates,'online:',point.is_online);emit(table,point);}
      if (write && table==='providers'){ Object.assign(provider, write); rememberPhotos(); emit(table, provider); }
      if (write && table==='support_reports'){ reports.push({id:`report-${reports.length+1}`,...write,created_at:now()}); console.log('[fixture] support report:',write.category); }
      if (write && table==='ride_ratings'){ ratingRows.push({id:`rating-${ratingRows.length+1}`,...write,created_at:now()}); }
      if (table==='rides' && single) await delay(1750);
      if (table==='driver_locations' && single && session?.user?.id===riderId){ trackingReads++; }
      let rows=({profiles:[rider,driver],providers:[provider],rides:[ride,doneRide],driver_locations:[point],areas,ride_ratings:ratingRows,support_reports:reports})[table]||[];
      rows=rows.filter(r=>filters.every(fn=>fn(r)));
      return reply(single?rows[0]||null:rows);
    })().then(resolve,reject);}};
  return q;
}
export const isConfigured=true;
export const supabase={from:query,rpc:async(name)=>reply(name==='ride_counterpart_name'?'راكب تجريبي':null),
  auth:{getSession:async()=>reply({session}),getUser:async()=>reply({user:session?.user||null}),onAuthStateChange(fn){subscribers.add(fn);return{data:{subscription:{unsubscribe:()=>subscribers.delete(fn)}}};},async signInWithPassword({email}){const p=[rider,driver].find(x=>email===x.phone+'@minbaity.app');if(!p)return{error:new Error('Invalid login credentials')};session={user:{id:p.id,user_metadata:{full_name:p.full_name,phone:p.phone}}};for(const fn of subscribers)fn('SIGNED_IN',session);return reply({session});},async signOut(){session=null;for(const fn of subscribers)fn('SIGNED_OUT',session);return reply({});}},
  removeChannel(ch){channels.delete(ch);}};
export function realtimeChannel(){const ch={handlers:[],on(_,filter,cb){ch.handlers.push({filter,cb});return ch;},subscribe(){channels.add(ch);return ch;},unsubscribe(){channels.delete(ch);}};return ch;}
