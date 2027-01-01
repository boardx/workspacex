import {readFile} from "node:fs/promises";
import {performance} from "node:perf_hooks";
import assert from "node:assert/strict";

const bytes = await readFile(new URL("./target/wasm32-unknown-unknown/release/meeting_voice.wasm",import.meta.url));
const w = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
const frames = w.frames();
const block = (count, offset) => Array.from({length:count}, (_,i) =>
  offset === undefined ? new Float32Array(frames) : new Float32Array(w.memory.buffer, offset + i*frames*4,frames));
const clip = x => Math.max(-1,Math.min(1,x));
const samples = 300;
const batch = 100;
function measure(fn) {
  const times = [];
  for (let i=0; i<3000; i++) fn();
  for (let run=0; run<samples; run++) {
    const t = performance.now();
    for (let i=0; i<batch; i++) fn();
    times.push(1000*(performance.now()-t)/batch);
  }
  times.sort((a,b) => a-b);
  return [0.5,0.95].map(q => +times[Math.floor(samples*q)].toFixed(3));
}

console.log("Node",process.version,process.arch,bytes.length,"bytes. Median / p95 of batch means, us per block");
for (const [local, buses] of [[2,1],[10,0],[10,9]]) {
  const inputs = block(local+buses);
  for (const [i,ch] of inputs.entries()) for (let f=0; f<frames; f++) ch[f] = Math.sin(f+i*5)*0.15;
  const jsOut = block(local+1), wasmOut = block(local+1);
  const ins = block(inputs.length,w.inputs()), outs = block(local+1,w.outputs());
  const sum = new Float64Array(frames);
  function js() {
    sum.fill(0);
    for (let i=0; i<inputs.length; i++) {
      const ch = inputs[i];
      for (let f=0; f<frames; f++) sum[f] += Number.isFinite(ch[f]) ? ch[f] : 0;
      if (i === local-1) for (let f=0; f<frames; f++) jsOut[local][f] = clip(sum[f]);
    }
    for (let i=0; i<local; i++) {
      const ch = inputs[i], output = jsOut[i];
      for (let f=0; f<frames; f++) output[f] = clip(sum[f] - (Number.isFinite(ch[f]) ? ch[f] : 0));
    }
  }
  function wasm() {
    for (let i=0; i<inputs.length; i++) ins[i].set(inputs[i]);
    w.mix(local,buses);
    for (let i=0; i<outs.length; i++) wasmOut[i].set(outs[i]);
  }
  js();
  wasm();
  assert.deepEqual(jsOut, wasmOut);
  console.log({local,buses,js:measure(js),wasmWithCopies:measure(wasm),wasmKernel:measure(()=>w.mix(local,buses))});
}
