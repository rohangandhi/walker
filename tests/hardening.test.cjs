'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const flush=()=>new Promise(setImmediate);
function rig(){
 let time=50000,counter=249,timer,holdNext=false,held=null,concurrent=0,peak=0;
 class E extends EventTarget {textContent='';value='';disabled=false;setAttribute(){}}
 const doc=new EventTarget(),win=new EventTarget(),els=new Map();doc.hidden=false;
 doc.getElementById=k=>els.get(k)??(els.set(k,new E()),els.get(k));
 const notify=new EventTarget();notify.properties={notify:true};notify.startNotifications=async()=>{};
 const writes=[],writer={properties:{write:true},writeValueWithResponse(bytes){
   const x=[...bytes],kind=x.length!==27?'status':x[12]===5?'speed':x[16]===4?'start':'stop';
   writes.push(kind);concurrent++;peak=Math.max(peak,concurrent);
   const p=holdNext?(holdNext=false,new Promise((resolve,reject)=>{held={resolve,reject};})):Promise.resolve();
   return p.finally(()=>{concurrent--;});
 }};
 const dev=new EventTarget();dev.gatt={connected:false,connect:async()=>{dev.gatt.connected=true;return {getPrimaryService:async()=>({getCharacteristic:async n=>n===0xff01?writer:notify})};},disconnect(){this.connected=false;dev.dispatchEvent(new Event('gattserverdisconnected'));}};
 const cx=vm.createContext({document:doc,window:win,navigator:{bluetooth:{requestDevice:async()=>dev}},performance:{now:()=>time},setInterval:f=>(timer=f,1),clearInterval:()=>{timer=null;}});
 for(const name of ['pitpat-status','belt-probe','pad-control','walk-stats','remote'])vm.runInContext(fs.readFileSync('dist/'+name+'.js','utf8'),cx);
 const click=async id=>{els.get(id).dispatchEvent(new Event('click'));await flush();};
 async function frame(speed=0,state=0,ms=950,seq=null,malformed=false){
   time+=ms;if(seq===null)counter=(counter+1)&255;else counter=seq;
   const b=new Uint8Array(51),d=new DataView(b.buffer);b.set([77,4,counter,47,104,47]);
   d.setUint16(7,Math.round(speed*1000));d.setUint16(31,6000);b[29]=27;b[30]=state<<3;b[50]=67;
   for(let i=5;i<49;i++)b[49]^=b[i];if(malformed)b[49]^=1;
   notify.value=d;notify.dispatchEvent(new Event('characteristicvaluechanged'));await flush();
 }
 const pair=async()=>{await click('connect');};
 const ready=async()=>{await pair();for(let i=0;i<5;i++)await frame();assert(!els.get('start').disabled);};
 const state=()=>vm.runInContext('session.snapshot()',cx);
 const walking=async()=>{await ready();await click('start');await frame(0,3);await frame(1,1);assert.equal(state().phase,'walking');};
 return {click,frame,pair,ready,state,walking,els,writes,doc,dev,seq:()=>counter,peak:()=>peak,hold:()=>{holdNext=true;},
    settle:async(ok=true)=>{assert(held);const h=held;held=null;ok?h.resolve():h.reject(Error('simulated GATT rejection'));await flush();},
    wait:async ms=>{time+=ms;timer?.();await flush();}};
}
test('Stop behind a stalled heartbeat warns immediately; no speculative second GATT write; ordered Stop on release',async()=>{
 const r=rig();await r.walking();r.hold();await r.frame(1,1);await r.click('stop');
 assert.match(r.state().note,/physical power switch/i);assert.equal(r.writes.filter(x=>x==='stop').length,0);
 for(let i=0;i<4;i++)await r.frame(1,1);
 assert.equal(r.writes.filter(x=>x==='stop').length,0);assert.equal(r.peak(),1);
 await r.settle();assert.equal(r.writes.at(-1),'stop');assert.equal(r.peak(),1);
 await r.frame();assert.notEqual(r.state().phase,'idle');await r.frame();assert.equal(r.state().phase,'idle');
});
test('timer-first and notification-first wake after gap both warn and actually dispatch Stop',async()=>{
 for(const first of ['timer','frame']){
  const r=rig();await r.walking();
  if(first==='timer')await r.wait(2600);else await r.frame(1,1,8100);
  assert.equal(r.state().phase,'fault');assert.match(r.state().note,/physical power switch/i);
  assert.equal(r.writes.filter(x=>x==='stop').length,1);
 }
});
test('duplicate or burst callbacks cannot arm Start or confirm Stop; real fresh readings recover including 255→0',async()=>{
 const r=rig();await r.pair();await r.frame();const seq=r.seq();
 for(let i=0;i<5;i++)await r.frame(0,0,2,seq);
 await r.click('start');assert(r.els.get('start').disabled);assert(!r.writes.includes('start'));
 for(let i=0;i<5;i++)await r.frame(0,0,3);
 assert(r.els.get('start').disabled);
 for(let i=0;i<5;i++)await r.frame();assert(!r.els.get('start').disabled);
 await r.click('start');await r.frame(1,1);await r.click('stop');await r.frame();
 const z=r.seq();await r.frame(0,0,2,z);assert.notEqual(r.state().phase,'idle');
 await r.frame(0,0,2);assert.notEqual(r.state().phase,'idle');
 await r.frame();assert.notEqual(r.state().phase,'idle');await r.frame();assert.equal(r.state().phase,'idle');
});
test('backwards, skipped and malformed status cannot qualify; sequence gap while walking demands Stop',async()=>{
 const r=rig();await r.pair();for(let i=0;i<4;i++)await r.frame();
 const q=r.seq();await r.frame(0,0,950,q-1);await r.click('start');assert(r.els.get('start').disabled);assert(!r.writes.includes('start'));
 await r.frame(0,0,950,q+4);await r.frame(0,0,950,null,true);assert(r.els.get('start').disabled);
 const k=rig();await k.walking();await k.frame(1,1,950,(k.seq()+2)&255);assert.equal(k.writes.at(-1),'stop');assert.equal(k.state().phase,'fault');
});
test('pre-dispatch nonidle or external motion cancels queued Start; changed actual speed cancels queued speed',async()=>{
 for(const [v,state] of [[0,2],[1,1]]){
  const r=rig();await r.ready();r.hold();await r.frame();await r.click('start');
  assert(!r.writes.includes('start'));await r.frame(v,state);await r.settle();
  assert(!r.writes.includes('start'));assert.equal(r.writes.at(-1),'stop');
 }
 const r=rig();await r.walking();r.hold();await r.frame(1,1);await r.click('up');
 await r.frame(1.4,1);await r.settle();assert(!r.writes.includes('speed'));assert.equal(r.writes.at(-1),'stop');
});
test('GATT accept is not motor confirmation, pre-ack notification is not confirmation, rejected write escalates',async()=>{
 const r=rig();await r.ready();r.hold();await r.click('start');await r.frame(1,1);
 assert.equal(r.state().phase,'starting');await r.settle();assert.equal(r.state().phase,'starting');
 await r.frame(1,1);assert.equal(r.state().phase,'walking');
 r.hold();await r.click('stop');await r.frame();await r.frame();assert.notEqual(r.state().phase,'idle');
 await r.settle(false);assert.match(r.state().note,/physical power switch/i);assert.equal(r.writes.at(-1),'stop');
});
test('severe or sustained measured-vs-setting mismatch stops; rounding on brief transition is tolerated',async()=>{
 for(const v of [2.9,1.2]){
   const r=rig();await r.walking();await r.frame(v,1);
   if(v===1.2){assert(!r.writes.includes('stop'));await r.frame(v,1);}
   assert(r.writes.includes('stop'));assert.notEqual(r.state().note,'Speed confirmed.');
 }
 const r=rig();await r.walking();await r.click('up');await r.frame(1.3,1);
 assert.equal(r.state().phase,'walking');assert(!r.writes.includes('stop'));
});
test('disconnected pending start cannot mutate/restart session after late promise resolution',async()=>{
 const r=rig();await r.ready();r.hold();await r.click('start');r.dev.gatt.disconnect();await flush();
 assert.equal(r.state().phase,'disconnected');assert(r.els.get('connect').disabled);
 await r.settle();assert.equal(r.state().phase,'disconnected');assert.equal(r.writes.filter(x=>x==='start').length,1);
});
test('a short pending heartbeat queues Stop with immediate advice, then preserves normal deceleration',async()=>{
 const r=rig();await r.walking();r.hold();await r.frame(1,1);await r.click('stop');
 assert.equal(r.state().phase,'stopping');assert.match(r.state().note,/physical power switch/i);
 await r.wait(50);await r.settle();assert.equal(r.writes.at(-1),'stop');assert.equal(r.state().phase,'stopping');
 await r.frame(0.8,0);await r.frame(0.4,0);await r.frame();await r.frame();
 assert.equal(r.state().phase,'idle');assert.equal(r.writes.filter(x=>x==='stop').length,1);
});
test('stalled queued Stop latches fault on foreground tick but never races; failed controls cannot silently resume',async()=>{
 const r=rig();await r.walking();r.hold();await r.frame(1,1);await r.click('stop');
 await r.wait(301);assert.equal(r.state().phase,'fault');assert.match(r.state().note,/physical power switch/i);
 assert.equal(r.writes.filter(x=>x==='stop').length,0);await r.settle();assert.equal(r.writes.at(-1),'stop');assert.equal(r.peak(),1);
});
test('idle disconnect and reconnect isolates an old write promise from a new connection',async()=>{
 const r=rig();await r.ready();r.hold();await r.frame();r.dev.gatt.disconnect();await flush();
 assert(!r.els.get('connect').disabled);await r.pair();for(let i=0;i<5;i++)await r.frame();
 await r.click('start');await r.frame(1,1);assert.equal(r.state().phase,'walking');
 await r.settle(false);assert.equal(r.state().phase,'walking');assert(!r.writes.includes('stop'));
});
