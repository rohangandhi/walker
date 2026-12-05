'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const stats=require('../dist/walk-stats.js');
const makeStore=()=>{const m=new Map();return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),m};};
test('counts only measured belt motion and estimates distance in meters',()=>{
 const a=stats.create(()=>undefined);
 a.sample(0,0);a.sample(1000,0);a.sample(2000,3.6);a.sample(3000,3.6);a.sample(4000,0);a.sample(5000,0);
 assert.deepEqual(a.snapshot().current,{ms:2000,meters:2});
 assert.equal(stats.distance(1230),'1.23 km');assert.equal(stats.time(3662000),'1:01:02');
});
test('never estimates through a hidden, invalid, or stale reading',()=>{
 const a=stats.create(()=>undefined);
 a.sample(0,3.6);a.gap();a.sample(1000,3.6);a.sample(10000,3.6);
 a.sample(11000,NaN);a.sample(12000,3.6);a.sample(13000,3.6);
 assert.deepEqual(a.snapshot().current,{ms:1000,meters:1});
});
test('flush persists one amount, and a reload starts at zero session time',()=>{
 const store=makeStore(),a=stats.create(()=>store);
 a.sample(0,3.6);a.sample(1000,3.6);a.flush();a.flush();
 const b=stats.create(()=>store);
 assert.deepEqual(b.snapshot(),{current:{ms:0,meters:0},total:{ms:1000,meters:1}});
 b.sample(0,3.6);b.sample(1000,3.6);b.flush();
 assert.deepEqual(stats.create(()=>store).snapshot().total,{ms:2000,meters:2});
});
test('disabled, corrupted or quota-limited storage leaves working memory-only counters',()=>{
 for(const get of [()=>{throw Error('blocked');},()=>({getItem:()=>'{',setItem(){}}),()=>({getItem:()=>null,setItem(){throw Error('quota');}})]){
   const a=stats.create(get);a.sample(0,3.6);a.sample(1000,3.6);a.flush();
   assert.deepEqual(a.snapshot(),{current:{ms:1000,meters:1},total:{ms:1000,meters:1}});
 }
});
