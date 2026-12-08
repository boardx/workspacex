const sampleRate = 48000;
const frameDuration = 20000;
const opus = { codec: "opus", sampleRate, numberOfChannels: 1 };

export class Voice {
  #context;
  #mic;
  #encoder;
  #peers = new Map();
  #generation = 0;
  localLevel = 0;

  async listen() {
    if (!this.#context) this.#context = new AudioContext({ sampleRate });
    await this.#context.resume();
  }

  async start(send, failed) {
    if (!globalThis.AudioEncoder || !globalThis.AudioDecoder) throw Error("请使用支持 Opus 的 Chromium 浏览器");
    const generation = this.#generation;
    await this.listen();
    if (generation !== this.#generation) return;
    await this.#context.audioWorklet.addModule("/mic.js");
    const stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: {
      channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
    } });
    if (generation !== this.#generation) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    let encoder;
    try {
      encoder = new AudioEncoder({
        output: (chunk) => {
          const packet = new Uint8Array(chunk.byteLength);
          chunk.copyTo(packet);
          send(packet);
        },
        error: () => failed("语音编码中断，请重新打开麦克风"),
      });
      encoder.configure({ ...opus, bitrate: 24000 });
      const source = this.#context.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(this.#context, "meeting-mic", { numberOfOutputs: 0 });
      let timestamp = 0;
      worklet.port.onmessage = ({ data }) => {
        if (encoder.state !== "configured") return;
        const power = data.reduce((sum, sample) => sum + sample ** 2, 0) / data.length;
        this.localLevel = Math.min(1, Math.sqrt(power) * 5);
        const frame = new AudioData({
          format: "f32", sampleRate, numberOfFrames: data.length, numberOfChannels: 1, timestamp, data,
        });
        timestamp += frameDuration;
        if (encoder.encodeQueueSize < 4) encoder.encode(frame);
        frame.close();
      };
      source.connect(worklet);
      this.#encoder = encoder;
      this.#mic = { source, stream, worklet };
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      if (encoder && encoder.state !== "closed") encoder.close();
      throw error;
    }
  }

  receive(bytes) {
    if (!this.#context || !globalThis.AudioDecoder || bytes.length < 2) return;
    const seat = bytes[0];
    let peer = this.#peers.get(seat);
    if (!peer) {
      const analyser = this.#context.createAnalyser();
      analyser.fftSize = 256;
      analyser.connect(this.#context.destination);
      peer = { analyser, samples: new Float32Array(256), next: 0, timestamp: 0 };
      const state = peer;
      peer.decoder = new AudioDecoder({
        output: (frame) => this.#play(state, frame),
        error: () => this.remove(seat),
      });
      peer.decoder.configure(opus);
      this.#peers.set(seat, peer);
    }
    if (peer.decoder.decodeQueueSize < 5) {
      peer.decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: peer.timestamp, data: bytes.subarray(1) }));
    }
    peer.timestamp += frameDuration;
  }

  #play(peer, frame) {
    try {
      const audio = this.#context.createBuffer(1, frame.numberOfFrames, frame.sampleRate);
      frame.copyTo(audio.getChannelData(0), { planeIndex: 0, format: "f32-planar" });
      const now = this.#context.currentTime;
      if (peer.next < now) peer.next = now + .035;
      if (peer.next > now + .25) return;
      const source = this.#context.createBufferSource();
      source.buffer = audio;
      source.connect(peer.analyser);
      source.start(peer.next);
      peer.next += audio.duration;
    } finally {
      frame.close();
    }
  }

  level(seat) {
    const peer = this.#peers.get(seat);
    if (!peer) return 0;
    peer.analyser.getFloatTimeDomainData(peer.samples);
    const power = peer.samples.reduce((sum, sample) => sum + sample ** 2, 0) / peer.samples.length;
    return Math.min(1, Math.sqrt(power) * 5);
  }

  remove(seat) {
    const peer = this.#peers.get(seat);
    if (!peer) return;
    if (peer.decoder.state !== "closed") peer.decoder.close();
    peer.analyser.disconnect();
    this.#peers.delete(seat);
  }

  mute() {
    this.#generation += 1;
    this.localLevel = 0;
    if (!this.#mic) return;
    const { stream, worklet, source } = this.#mic;
    worklet.port.onmessage = null;
    source.disconnect();
    stream.getTracks().forEach((track) => track.stop());
    if (this.#encoder.state !== "closed") this.#encoder.close();
    this.#mic = null;
  }

  close() {
    this.mute();
    for (const seat of this.#peers.keys()) this.remove(seat);
    if (this.#context) void this.#context.close().catch(() => {});
    this.#context = null;
  }
}
