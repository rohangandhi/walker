'use strict';
// Command fields corroborated by azmke/pitpat-treadmill-control's TreadmillController.
// Only the metric 1 km/h start and zero-speed stop exist in this probe.
const BeltProbe=(()=>{
 const MIN=1000;
 function frame(kind,seq) {
   if(kind!=='start'&&kind!=='stop')throw Error('Unsupported command');
   const b=new Uint8Array(27), p=b.subarray(4);
   b.set([0x4d,0,seq&255,23]);
   p[0]=0x6a;p[1]=23;p[8]=1;p[10]=80;p[22]=0x43;
   if(kind==='start'){p[6]=MIN>>>8;p[7]=MIN&255;p[12]=4;}
   let protocolField=58965456623n;
   for(let i=20;i>=13;i--){p[i]=Number(protocolField&255n);protocolField>>=8n;}
   for(let i=1;i<=20;i++)p[21]^=p[i];
   return b;
 }
 function session(now=()=>Date.now()) {
   let phase='checking', last=0, good=0, started=0, movingAt=null,
       lastStop=0, stopTries=0, alert='';
   function stop(reason='Stop requested') {
     if(!['starting','moving','stopping'].includes(phase))return false;
     if(phase!=='stopping'){phase='stopping';alert=reason;}
     return true;
   }
   return {
     snapshot:()=>({phase,alert,good,last,movingAt,stopTries}),
     observe(d) {
       const t=now();
       if(!d || d.error || d.unit!=='km/h' || d.firmware!==27 || d.max!==6){
         good=0;stop('Unexpected or invalid status');return;
       }
       if(phase==='starting'||phase==='moving'){
         if(d.speed>1.05){stop('Unexpected speed');return;}
         if(d.speed>0 && movingAt===null){movingAt=t;phase='moving';}
       }
       if(phase==='stopping'&&stopTries>0&&t>lastStop&&d.speed===0&&d.stateBits===0){
         phase='verified';alert=movingAt===null?'Idle confirmed; belt movement was not detected.':'Movement and return to zero confirmed.';
       }
       if (t-last>1800) good=0;
       if(d.speed===0&&d.stateBits===0)good++;else good=0;
       last=t;
     },
     canStart:()=>phase==='checking'&&good>=4&&now()-last<1600,
     requestStart(armed,visible) {
       if(!armed||!visible||!this.canStart())return false;
       phase='starting';started=now();return true;
     },
     stop,
     tick(visible=true){
       const t=now();
       if(phase==='starting'||phase==='moving'){
         if(!visible||t-last>2200)stop('Lost live status or tab is hidden');
         else if(t-started>=5500||(movingAt!==null&&t-movingAt>=1600))stop('Test time limit');
       }
       if(phase==='stopping'&&stopTries>=3&&t-lastStop>1700){phase='fault';alert='Stop not confirmed. Use the red power switch now.';}
     },
     nextStop() {
       if(phase!=='stopping'||stopTries>=3|| (stopTries>0&&now()-lastStop<900))return false;
       stopTries++;lastStop=now();return true;
     },
     lost(){
       const active=['starting','moving','stopping','fault'].includes(phase);
       phase='fault';alert=active?'Bluetooth lost or Stop not confirmed. Use the red power switch now.':'Bluetooth disconnected.';
       return active;
     }
   };
 }
 return {frame,session};
})();
if(typeof module==='object')module.exports=BeltProbe;
