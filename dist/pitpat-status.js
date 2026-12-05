'use strict';
// Protocol facts cross-checked with azmke/pitpat-treadmill-control
// src/treadmill_data.py and src/bluetooth_manager.py (MIT).
const PitPatStatus = (() => {
  function decode(view) {
    if (!view || (view.byteLength !== 56 && view.byteLength !== 51)) return {error:'unexpected length'};
    const b=new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
    // Inbound firmware variants use 00 or 04; transmit framing is unchanged.
    // Four transport bytes, then a full (52) or periodic (47) status frame.
    const n=b.length, bodyLength=n-4;
    if(b[0]!==0x4d || (b[1]!==0 && b[1]!==4) || b[3]!==bodyLength || b[4]!==0x68 || b[5]!==bodyLength || b[n-1]!==0x43)
      return {error:'unrecognized envelope'};
    let xor=0;
    for(let i=5;i<n-2;i++) xor^=b[i];
    if(xor!==b[n-2]) return {error:'checksum mismatch'};
    const unit=b[30]&0x80?'mph':'km/h';
    const speed=view.getUint16(7,false)/1000;
    const max=view.getUint16(31,false)/1000;
    const toKph=unit==='mph'?1.609344:1;
    if (max===0 || max*toKph>6.2 || speed>max)
      return {error:'speed or limit outside this pad’s range'};
    return {unit,speed,max,seq:b[2],stateBits:(b[30]>>3)&3,firmware:b[29]};
  }
  // This is the only outbound treadmill payload. No motion/activation opcodes.
  function heartbeat(seq) {
    return Uint8Array.of(0x4d,0x00,seq&0xff,0x05,0x6a,0x05,0xfd,0xf8,0x43);
  }
  return {decode,heartbeat};
})();
if(typeof module==='object')module.exports=PitPatStatus;
