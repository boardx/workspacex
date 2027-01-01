class GroupMixer extends AudioWorkletProcessor {
  constructor({processorOptions: {module, locals, groups}}) {
    super();
    this.port.onmessage = ({ data }) => { if (data === "stop") this.stopped = true; };
    this.locals = locals;
    this.groups = groups;
    const wasm = new WebAssembly.Instance(module).exports;
    this.mix = wasm.mix;
    const block = this.block = wasm.frames();
    // Keep fixed views and a fixed Wasm heap for the entire graph lifetime.
    const channels = (base, count) => Array.from({length: count}, (_, i) =>
      new Float32Array(wasm.memory.buffer, base + i * block * Float32Array.BYTES_PER_ELEMENT, block));
    this.input = channels(wasm.inputs(), locals + groups);
    this.output = channels(wasm.outputs(), locals + 1);
  }
  process(inputs, outputs) {
    if (this.stopped) return false;
    const count = outputs[0][0].length;
    // No allocations for render quanta up to the kernel block size.
    for (let offset = 0; offset < count; offset += this.block) {
      const length = Math.min(count - offset, this.block);
      for (let i = 0; i < this.input.length; i++) {
        const source = inputs[i][0];
        const dest = this.input[i];
        if (!source) dest.fill(0);
        else if (count === this.block) dest.set(source);
        else for (let k = 0; k < length; k++) dest[k] = source[offset + k];
      }
      if (!this.mix(this.locals, this.groups)) return false;
      for (let i = 0; i < outputs.length; i++) {
        if (count === this.block) outputs[i][0].set(this.output[i]);
        else for (let k = 0; k < length; k++) outputs[i][0][offset + k] = this.output[i][k];
      }
    }
    return true;
  }
}
registerProcessor("wsx-group-mixer", GroupMixer);
