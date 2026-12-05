'use strict';
const el = id => document.getElementById(id);
const [connect, disconnect, status, report, copy, copyStatus] = ['connect','disconnect','status','report','copy','copy-status'].map(el);
const specs = Object.freeze([
  {service:0xfba0, notifications:[0xfba1,0xfba2]},
  {service:0xfff0, notifications:[0xfff1,0xfff2]},
  {service:0xffff, notifications:[0xff01,0xff02]},
  {service:0x1826, notifications:[0x2acd]}
]);
let device, token=0, listeners=[], dropListener, pending=false, lines=[], epoch=0, timer;
const hex = n => n.toString(16).padStart(4,'0');
const errorName = e => typeof e?.name==='string' && /^[A-Za-z]{1,40}$/.test(e.name) ? e.name : 'BluetoothError';
function log(s) {
  lines.push('+'+((Date.now()-epoch)/1000).toFixed(1)+'s '+s);
  if(lines.length>60) lines.splice(1,1);
  report.value=lines.join('\n');
  copy.disabled=false;
}
function controls() {
  const connected = !!device?.gatt?.connected;
  connect.disabled = pending || connected || !navigator.bluetooth;
  disconnect.disabled = !connected && !pending;
}
function detach() {
  clearTimeout(timer);
  for(const [characteristic, listener] of listeners)
    characteristic.removeEventListener('characteristicvaluechanged',listener);
  listeners=[];
  if(device && dropListener) device.removeEventListener('gattserverdisconnected',dropListener);
  dropListener=undefined;
}
function disconnectNow() {
  ++token;
  detach();
  const old=device;
  device=undefined;pending=false;
  if(old?.gatt?.connected) old.gatt.disconnect();
  log('Closed by user.');
  status.textContent='Disconnected.';
  controls();
}
async function start() {
  if(pending || device?.gatt?.connected) return;
  const current=++token;
  detach(); device=undefined;
  lines=[];epoch=Date.now();pending=true;controls();
  status.textContent='Choose the pad from Chrome’s Bluetooth list.';
  log('V4 diagnostic: status requests only; no belt commands.');
  try {
    const chosen=await navigator.bluetooth.requestDevice({
      filters:[{namePrefix:'PitPat-T'},{namePrefix:'PITPAT-T'},{namePrefix:'pitpat-t'}],
      optionalServices:specs.map(p=>p.service)
    });
    if(current!==token)return;
    device=chosen;
    const safeName=/^pitpat-t[0-9]{1,3}$/i.test(chosen.name || '') ? chosen.name : 'PitPat-T family';
    log('Selected '+safeName+'.');
    dropListener=()=>{
      if(current!==token)return;
      ++token;detach();device=undefined;pending=false;
      log('Bluetooth dropped without a manual disconnect.');
      status.textContent='Connection dropped. Copy the report; no automatic reconnect.';
      controls();
    };
    chosen.addEventListener('gattserverdisconnected',dropListener);
    const server=await chosen.gatt.connect();
    if(current!==token){if(chosen.gatt.connected)chosen.gatt.disconnect();return;}
    log('Bluetooth connected.');
    status.textContent='Connected. Checking known services…';
    let services=0, frames=0, valid=0, invalid=0, sent=0, seq=0, full=0, periodic=0, inFlight=false, failed=false, first=null, writer=null;
    const checked=new Set();
    for(const spec of specs) {
      if(current!==token)return;
      let svc;
      try { svc=await server.getPrimaryService(spec.service); }
      catch(e){ if(current===token) log('Service '+hex(spec.service)+': '+errorName(e)+'.'); continue; }
      if(current!==token)return;
      services++;log('Found service '+hex(spec.service)+'.');
      for(const id of spec.notifications) {
        let c;
        try { c=await svc.getCharacteristic(id); }
        catch(e){ if(current===token) log('Characteristic '+hex(id)+': '+errorName(e)+'.'); continue; }
        if(current!==token)return;
        const p=c.properties;
        if(spec.service===0xffff && id===0xff01 && p.write && typeof c.writeValueWithResponse==='function')writer=c;
        log('Characteristic '+hex(id)+' flags: '+['read','write','writeWithoutResponse','notify','indicate'].filter(k=>p[k]).join(', ')+'.');
        if(!(p.notify||p.indicate))continue;
        const listener=e=>{
          if(current!==token)return;
          const n=e.target.value?.byteLength;
          if(!Number.isInteger(n))return;
          frames++;
          if(spec.service!==0xffff||id!==0xff02)return;
          const d=PitPatStatus.decode(e.target.value);
          if(d.error){
            if(++invalid<=3){
              const v=e.target.value;
              const prefix=Array.from({length:Math.min(6,n)},(_,i)=>v.getUint8(i).toString(16).padStart(2,'0')).join(' ');
              log('Ignored '+n+'-byte status: '+d.error+' (header '+prefix+').');
            }
            return;
          }
          valid++;
          if(n===56)full++; else periodic++;
          if(!first || first.speed!==d.speed || first.unit!==d.unit || first.stateBits!==d.stateBits){
            log('Validated status: '+d.speed.toFixed(2)+' '+d.unit+'; max '+d.max.toFixed(2)+'; state '+d.stateBits+'; firmware '+d.firmware+'.');
            first=d;
          }
          if(!writer||inFlight||failed||sent>=35||!chosen.gatt.connected)return;
          inFlight=true;
          void writer.writeValueWithResponse(PitPatStatus.heartbeat(seq++)).then(()=>{
            if(current===token){sent++;if(sent===1)log('First status request accepted by Bluetooth.');}
          }).catch(e=>{
            if(current===token){failed=true;log('Status request failed: '+errorName(e)+'. No retry.');}
          }).finally(()=>{inFlight=false;});
        };
        listeners.push([c,listener]);
        c.addEventListener('characteristicvaluechanged',listener);
        try { await c.startNotifications(); if(current===token)checked.add(id); }
        catch(e){if(current===token)log('Subscribe '+hex(id)+': '+errorName(e)+'.');}
      }
    }
    if(current!==token)return;
    log('Scan finished: '+services+' known service(s), '+checked.size+' subscription(s).');
    status.textContent='Connected. Leave this page open for 30 seconds, then copy the report.';
    timer=setTimeout(()=>{
      if(current!==token)return;
      log('30-second check: connection held; '+frames+' notification(s), '+valid+' validated, '+invalid+' rejected, '+full+' full / '+periodic+' periodic, '+sent+' status request(s) accepted.');
      status.textContent='30-second check complete. Copy the report.';
      ++token; detach(); device=undefined; pending=false;
      if(chosen.gatt.connected) chosen.gatt.disconnect();
      controls();
    },30000);
  } catch(e) {
    if(current!==token)return;
    detach();if(device?.gatt?.connected)device.gatt.disconnect();device=undefined;
    log('Could not connect: '+errorName(e)+'.');
    status.textContent='Could not connect. Check that the pad is on and other apps are closed.';
  } finally { if(current===token){pending=false;controls();} }
}
connect.addEventListener('click',start);
disconnect.addEventListener('click',disconnectNow);
copy.addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText(report.value);copyStatus.textContent='Copied. Paste the report into your chat.';}
  catch{report.focus();report.select();copyStatus.textContent='Copy the selected text manually.';}
});
if(!navigator.bluetooth) status.textContent='Bluetooth is unavailable here. Open the HTTPS page directly in Android Chrome, not the ChatGPT in-app browser.';
controls();
