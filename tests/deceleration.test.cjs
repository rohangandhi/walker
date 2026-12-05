const assert=require('node:assert/strict');
global.BeltProbe=require('../dist/belt-probe.js');
const {session}=require('../dist/pad-control.js');
const idle={speed:0,max:6,unit:'km/h',stateBits:0,firmware:27};
let t=10000,seq=0;
function observe(s,d){return s.observe({...d,seq:(++seq)&255});}
function dispatch(s){const out=s.next(true);if(out)s.writeSettled(out,true);return out;}
function atSpeed(){
 const s=session(()=>t);
 for(let i=0;i<5;i++){t+=1000;observe(s,idle);}
 assert(s.requestStart(true));dispatch(s);
 t+=1000;observe(s,{...idle,speed:1,stateBits:1});
 assert.equal(s.snapshot().phase,'walking');
 for(let i=1;i<=10;i++){assert(s.adjust(1,true));dispatch(s);t+=1000;observe(s,{...idle,speed:1+i/5,stateBits:1});}
 return s;
}
let s=atSpeed();
assert(s.stop());assert.equal(dispatch(s).kind,'stop');
for(const v of [2.9,2.7,2.2,1.9,1.8,1.3,1.0]){
 t+=1000;observe(s,{...idle,speed:v});s.tick();
 assert.equal(s.snapshot().phase,'stopping');assert.equal(dispatch(s),null);
 assert.match(s.snapshot().note,/slowing/);
}
t+=1000;observe(s,idle);s.tick();assert.equal(dispatch(s),null);assert.equal(s.snapshot().phase,'stopping');
t+=1000;observe(s,idle);s.tick();assert.equal(s.snapshot().phase,'idle');assert.match(s.snapshot().note,/Stop confirmed/);
assert(!s.requestStart(true));
s=atSpeed();s.stop();assert(dispatch(s));
for(let i=0;i<2;i++){t+=1000;observe(s,{...idle,speed:3});s.tick();assert(dispatch(s));}
for(let i=0;i<3;i++){t+=1000;observe(s,{...idle,speed:3});s.tick();}
assert.equal(s.snapshot().phase,'fault');assert.match(s.snapshot().note,/physical power switch/);
t+=1000;observe(s,idle);assert.equal(s.snapshot().phase,'fault');
t+=1000;observe(s,idle);assert.match(s.snapshot().note,/Stop confirmed/);
s=atSpeed();s.stop();assert(dispatch(s));t+=2400;s.tick();assert.equal(s.snapshot().phase,'fault');
s=atSpeed();s.stop();assert(dispatch(s));
for(let i=1;i<=14;i++){t+=1000;observe(s,{...idle,speed:3-i*0.1});s.tick();}
assert.equal(s.snapshot().phase,'fault');
console.log('PASS: real slowdown trace, one Stop during proven deceleration, stalled/lost/deadline warnings, and late zero recovery.');
