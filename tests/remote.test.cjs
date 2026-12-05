const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
class E extends EventTarget {textContent='';value='';disabled=false;attrs={};setAttribute(k,v){this.attrs[k]=v}}
const doc=new EventTarget(),win=new EventTarget(),els=new Map();
doc.getElementById=k=>els.get(k)??(els.set(k,new E()),els.get(k));doc.hidden=false;
let savedStats=null;win.localStorage={getItem:()=>savedStats,setItem:(_,data)=>{savedStats=data;}};
const notify=new EventTarget();notify.properties={notify:true};notify.startNotifications=async()=>{};
const writes=[],writer={properties:{write:true},writeValueWithResponse:async x=>{writes.push([...x]);}};
const dev=new EventTarget(); dev.gatt={connected:false,connect:async()=>{dev.gatt.connected=true;return{getPrimaryService:async()=>({getCharacteristic:async x=>x===0xff01?writer:notify})}},disconnect(){this.connected=false;dev.dispatchEvent(new Event('gattserverdisconnected'));}};
let clock=10000,timer,frameSeq=0;
const cx=vm.createContext({document:doc,window:win,navigator:{bluetooth:{requestDevice:async()=>dev}},performance:{now:()=>clock},setInterval:f=>(timer=f,1),clearInterval:()=>{}});
for(const f of ['pitpat-status','belt-probe','pad-control','walk-stats','remote']) vm.runInContext(fs.readFileSync('dist/'+f+'.js','utf8'),cx);
const flush=()=>new Promise(setImmediate);
const click=async id=>{els.get(id).dispatchEvent(new Event('click'));await flush();};
function data(v,state){const b=new Uint8Array(51),p=new DataView(b.buffer);b.set([77,4,(++frameSeq)&255,47,104,47]);p.setUint16(7,v);p.setUint16(31,6000);b[29]=27;b[30]=state<<3;b[50]=67;for(let i=5;i<49;i++)b[49]^=b[i];return p;}
async function f(v,state){clock+=900;notify.value=data(v,state);notify.dispatchEvent(new Event('characteristicvaluechanged'));await flush();}
const op=()=>writes.filter(x=>x.length===27).at(-1);
(async()=>{
 assert.throws(()=>vm.runInContext("PadControl.command('speed',0,3600)",cx));
 assert.throws(()=>vm.runInContext("PadControl.command('speed',0,100)",cx));
 await vm.runInContext('pair()',cx);
 for(let i=0;i<4;i++)await f(0,0);
 await click('start');assert.equal(op(),undefined);
 await f(0,0);
 await click('preset-3500');assert.equal(op(),undefined);
 await click('start');assert.equal(op()[16],4);assert.equal(op()[10]*256+op()[11],1000);assert(els.get('start').disabled);assert(els.get('start-hint').hidden);
 await click('start');assert.equal(writes.filter(x=>x.length===27).length,1);
 await f(0,3);await f(1000,1);assert.equal(els.get('speed').textContent,'1.00 km/h');
 await click('up');assert.equal(op()[10]*256+op()[11],1200);assert.equal(op()[12],5);
 await f(1200,1);await click('down');assert.equal(op()[10]*256+op()[11],1000);
 await f(1000,1);
 for(const target of [1500,2000,2500,3000,3500]){
   await click('preset-'+target);assert.equal(op()[10]*256+op()[11],target);
   assert([...els].filter(([id])=>id.startsWith('preset-')).every(([,button])=>button.disabled));
   assert(!els.get('stop').disabled);
   await f(target,1);assert.equal(els.get('preset-'+target).attrs['aria-pressed'],'true');
 }
 assert(els.get('up').disabled);
 await click('stop');assert.equal(op()[16],0);
 await f(0,0);assert(els.get('disconnect').disabled);await f(0,0);
 assert.match(els.get('log').value,/Stop confirmed/);
 assert.match(els.get('walk-session').textContent,/^0:0[1-9] · [1-9]/);
 assert.equal(els.get('walk-total').textContent,els.get('walk-session').textContent);
 assert(JSON.parse(savedStats).meters>0);
 const lastTotal=els.get('walk-total').textContent;
 for(let i=0;i<5;i++)await f(0,0);
 assert.equal(els.get('walk-total').textContent,lastTotal);
 const before=writes.filter(x=>x.length===27).length;
 doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));await flush();
 await click('start');assert.equal(writes.filter(x=>x.length===27).length,before);
 doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));await flush();
 assert.equal(writes.filter(x=>x.length===27).length,before);
 await click('start');await f(1000,1);
 assert.equal(vm.runInContext('session.snapshot().phase',cx),'walking');
 const beforeHide=writes.filter(x=>x.length===27).length;
 doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));await flush();
 assert.equal(writes.filter(x=>x.length===27).length,beforeHide+1);assert.equal(op()[16],0);
 dev.gatt.disconnect();assert.match(els.get('status').textContent,/physical power switch/);assert(els.get('connect').disabled);
 console.log('PASS: on-phone UI flow simulated: one-tap Start, speed up/down, all five presets, Stop, hidden tab, lost link, no automatic restart.');
})().catch(e=>{console.error(e);process.exitCode=1;});
