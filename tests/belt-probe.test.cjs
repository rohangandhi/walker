const assert=require('node:assert/strict');
const {frame,session}=require('../dist/belt-probe');
for(const [kind,cmd,speed] of [['start',4,1000],['stop',0,0]]) {
 const b=frame(kind,260);
 assert.deepEqual([...b.slice(0,4)],[0x4d,0,4,23]); assert.equal(b[16],cmd);assert.equal(b[10]*256+b[11],speed);
 assert.equal(b[25],b.slice(5,25).reduce((x,y)=>x^y,0));assert.equal(b[26],0x43);
}
assert.throws(()=>frame('unlock',0));
const idle={speed:0,max:6,firmware:27,unit:'km/h',stateBits:0};
let t=10000;
function ready(){
 const s=session(()=>t);
 assert(!s.requestStart(true,true));
 for(let i=0;i<4;i++){t+=1000;s.observe(idle);}
 assert(s.canStart());assert(!s.requestStart(false,true));assert(!s.requestStart(true,false));
 return s;
}
let s=ready();
assert(s.requestStart(true,true));assert(!s.requestStart(true,true));
t+=900;s.observe({...idle,speed:0.6,stateBits:1});
assert.equal(s.snapshot().phase,'moving');
t+=1700;s.tick();assert(s.nextStop());assert(!s.nextStop());
t+=1100;s.observe(idle);assert.equal(s.snapshot().phase,'verified');assert(!s.requestStart(true,true));
s=ready();assert(s.requestStart(true,true));
s.observe({...idle,speed:3,stateBits:1});assert(s.nextStop());assert.equal(s.snapshot().phase,'stopping');
s=ready();assert(s.requestStart(true,true));s.tick(false);assert(s.nextStop());assert(s.lost());
assert.match(s.snapshot().alert,/physical|power switch/);
s=ready();t+=1700;assert(!s.requestStart(true,true));
s=ready();assert(s.requestStart(true,true));t+=2300;s.tick();assert(s.nextStop());
t+=1000;assert(s.nextStop());t+=1000;assert(s.nextStop());t+=1800;s.tick();assert.equal(s.snapshot().phase,'fault');
console.log('PASS: exact frame fields and checksum, no unarmed or stale start, brief motion, early Stop, loss, timeout, and no restart.');
