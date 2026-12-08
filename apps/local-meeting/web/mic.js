class MeetingMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(960);
    this.position = 0;
  }

  process(inputs) {
    const channel = inputs[0][0];
    if (!channel) return true;
    for (const sample of channel) {
      this.buffer[this.position++] = sample;
      if (this.position !== this.buffer.length) continue;
      this.port.postMessage(this.buffer, [this.buffer.buffer]);
      this.buffer = new Float32Array(960);
      this.position = 0;
    }
    return true;
  }
}

registerProcessor("meeting-mic", MeetingMic);
