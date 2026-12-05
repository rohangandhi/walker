'use strict';
// Passive, best-effort estimates from validated belt-speed samples only.
const WalkStats=(()=>{
 const KEY='walking-pad.activity.v1', MAX_GAP_MS=1600;
 const zero=()=>({ms:0,meters:0});
 const good=n=>Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER;
 const plus=(a,b)=>({ms:a.ms+b.ms,meters:a.meters+b.meters});
 function create(storage=()=>window.localStorage){
   function load(store){
     const raw=JSON.parse(store?.getItem(KEY)??'null');
     return good(raw?.ms)&&good(raw?.meters)?{ms:raw.ms,meters:raw.meters}:zero();
   }
   let saved=zero(),pending=zero(),current=zero(),previous=null;
   try{saved=load(storage());}catch{}
   function sample(t,speed){
     if(!good(t)||!good(speed)||speed>6){previous=null;return;}
     const before=previous;previous={t,speed};
     if(!before)return;
     const dt=t-before.t;
     if(dt<=0||dt>MAX_GAP_MS||!(speed>0||before.speed>0))return;
     const span={
       ms:dt*(speed>0&&before.speed>0?1:0.5),
       meters:(speed+before.speed)/2*dt/3600
     };
     current=plus(current,span);pending=plus(pending,span);
   }
   function flush(){
     if(!pending.ms)return;
     try{
       const store=storage();if(!store)return;
       const merged=plus(load(store),pending);
       store.setItem(KEY,JSON.stringify(merged));
       saved=merged;pending=zero();
     }catch{} // Storage can be unavailable; keep this tab's counters.
   }
   return {sample,flush,gap:()=>{previous=null;},snapshot:()=>({current:{...current},total:plus(saved,pending)})};
 }
 function time(ms){
   const n=Math.floor(ms/1000), h=Math.floor(n/3600), m=Math.floor(n/60)%60, s=n%60;
   const pad=v=>String(v).padStart(2,'0');
   return h?h+':'+pad(m)+':'+pad(s):m+':'+pad(s);
 }
 const distance=m=>m<1000?Math.round(m)+' m':(m/1000).toFixed(2)+' km';
 return {create,time,distance};
})();
if(typeof module==='object')module.exports=WalkStats;
