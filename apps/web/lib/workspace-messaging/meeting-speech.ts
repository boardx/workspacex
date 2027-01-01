// Applied only to outgoing WebRTC voice, after browser echo cancellation and
// noise suppression. The raw microphone still belongs to the call and ASR.
const processorName = "wsx-meeting-speech";

// Receiving RTP doesn't imply playback. A blocked player or a moderator
// mute must not turn down a quiet local speaker.
const playing = new WeakSet<MediaStreamTrack>();
export function setMeetingPlaybackActive(track: MediaStreamTrack, active: boolean) {
  if (active) playing.add(track);
  else playing.delete(track);
}

export function meetingPlaybackLevel(receiver: RTCRtpReceiver, now: number) {
  const { track } = receiver;
  if (!playing.has(track) || track.muted || !track.enabled || track.readyState === "ended") return 0;
  let level = 0;
  try {
    for (const source of receiver.getSynchronizationSources?.() ?? []) {
      if (hasRecentSpeech(source, now)) level = Math.max(level, source.audioLevel ?? 0);
    }
  } catch {
    // Optional level reports may be unavailable in embedded browsers.
  }
  return level;
}

// Some WebRTC implementations report epoch-based RTP timestamps, others
// use the page's monotonic clock. Ignore stale levels in both formats.
export function hasRecentSpeech(source: Pick<RTCRtpSynchronizationSource, "audioLevel" | "timestamp">, now: number) {
  if (!Number.isFinite(source.audioLevel) || (source.audioLevel ?? 0) <= 0.02) return false;
  const age = now - source.timestamp;
  return Math.abs(age) < 250 || Math.abs(age + performance.timeOrigin) < 250;
}

export const MEETING_SPEECH_WORKLET = `
class MeetingSpeech extends AudioWorkletProcessor {
  constructor() {
    super();
    this.gain = 0.12;
    this.attack = 1 - Math.exp(-1 / (sampleRate * 0.001));
    this.release = 1 - Math.exp(-1 / (sampleRate * 0.065));
    this.echoRelease = 1 - Math.exp(-1 / (sampleRate * 0.018));
    this.hold = 0;
    this.speechHold = 0;
    this.echoTail = 0;
    this.echoFloor = 0;
    // Expire this hint on the audio thread, even if a background tab's
    // timers stall. No remote audio samples enter the microphone graph.
    this.port.onmessage = ({ data }) => {
      // The level is a hint, not a calibrated measure of the speaker volume.
      // Bound its influence so a loud remote voice cannot close a normal mic.
      this.echoFloor = Math.min(0.009, Math.max(0.006, data * 0.10));
      this.echoTail = sampleRate * 0.35;
    };
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const output = outputs[0][0];
    if (!output) return true;
    const far = this.echoTail > 0;
    this.echoTail = Math.max(0, this.echoTail - output.length);
    this.hold = Math.max(0, this.hold - output.length);
    this.speechHold = Math.max(0, this.speechHold - output.length);
    if (!input?.length) return true;
    let energy = 0;
    for (let i = 0; i < input.length; i++) energy += input[i] * input[i];
    const rms = Math.sqrt(energy / input.length);
    // Soft downward expansion, never an on/off cut. Attenuate low-level
    // room reflections more while a remote speaker is active. Normal speech
    // passes at unity even during double-talk.
    const floor = far ? 0.05 : 0.12;
    const low = far ? this.echoFloor : 0.0025;
    const high = far ? 0.013 : 0.0063;
    // A soft reflection can arrive before its first RTP hint. Only carry
    // genuine speech-level peaks across that transition, preserving syllables.
    if (rms >= 0.0063) this.hold = sampleRate * 0.12;
    if (rms >= (far ? high : 0.014)) this.speechHold = sampleRate * 0.12;
    const held = far ? this.speechHold : this.hold;
    const open = held > 0 ? 1 : Math.max(0, (rms - low) / (high - low));
    const target = floor + open * (1 - floor);
    const rate = target > this.gain ? this.attack : far ? this.echoRelease : this.release;
    for (let i = 0; i < input.length; i++) {
      this.gain += rate * (target - this.gain);
      const sample = input[i] * this.gain;
      const a = Math.abs(sample);
      // Continuous soft knee with headroom for downstream mixing.
      output[i] = a <= 0.65 ? sample : Math.sign(sample) * (0.65 + 0.2 * Math.tanh((a - 0.65) / 0.2));
    }
    return true;
  }
}
registerProcessor("${processorName}", MeetingSpeech);
`;

/**
 * One send graph per microphone, shared by all peers. Start with the native
 * track and keep that path available if Web Audio is restricted or suspends.
 */
export function processMeetingSpeech(
  microphone: MediaStreamTrack,
  remoteSpeechLevel: () => number,
  publish: (track: MediaStreamTrack) => void,
) {
  let stopped = false;
  let context: AudioContext | undefined;
  let node: AudioWorkletNode | undefined;
  let output: MediaStreamTrack | undefined;
  let timer: number | undefined;
  const close = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    node?.port.close();
    output?.stop();
    if (context && context.state !== "closed") void context.close().catch(() => {});
  };
  const fallback = () => {
    if (stopped) return;
    close();
    if (output && microphone.readyState === "live") publish(microphone);
  };
  async function start() {
    if (typeof AudioContext === "undefined" || typeof AudioWorkletNode === "undefined") return;
    const audio = new AudioContext({ latencyHint: "interactive" });
    context = audio;
    if (audio.state !== "running") await audio.resume();
    if (stopped) return;
    const url = URL.createObjectURL(new Blob([MEETING_SPEECH_WORKLET], { type: "text/javascript" }));
    try {
      await audio.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    if (stopped) return;
    if (audio.state !== "running" || microphone.readyState !== "live") return close();
    const source = audio.createMediaStreamSource(new MediaStream([microphone]));
    const highPass = audio.createBiquadFilter();
    highPass.type = "highpass";
    highPass.frequency.value = 75;
    highPass.Q.value = -3;
    const processor = new AudioWorkletNode(audio, processorName, {
      channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1],
    });
    node = processor;
    const sink = audio.createMediaStreamDestination();
    sink.channelCount = 1;
    source.connect(highPass).connect(processor).connect(sink);
    output = sink.stream.getAudioTracks()[0];
    if (!output) return close();
    output.contentHint = "speech";
    output.addEventListener("ended", fallback);
    processor.addEventListener("processorerror", fallback);
    audio.onstatechange = () => { if (audio.state !== "running") fallback(); };
    const update = () => {
      const level = remoteSpeechLevel();
      if (level > 0) processor.port.postMessage(level);
    };
    update();
    timer = window.setInterval(update, 40);
    publish(output);
  }
  void start().catch(fallback);
  return close;
}
