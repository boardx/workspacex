// One graph per visible stage. Only analyse the mic tracks, never connect to
// the destination: MeetingPlayback owns playback and its echo reference.
export class StageVoiceMeter {
  private context?: AudioContext;
  private timer?: ReturnType<typeof setInterval>;
  private readonly samples = new Uint8Array(512);
  private readonly readers = new Set<() => void>();

  private resume = () => {
    const context = this.context;
    if (!context || context.state === "running" || document.hidden) return;
    // A mobile browser may require a fresh gesture after an interruption.
    try { void context.resume().catch(() => {}); } catch { /* Metering is optional. */ }
  };

  private start() {
    this.context = new AudioContext();
    document.addEventListener("pointerup", this.resume, true);
    document.addEventListener("keydown", this.resume, true);
    document.addEventListener("visibilitychange", this.resume);
    this.resume();
    this.timer = setInterval(() => {
      for (const read of this.readers) read();
    }, 240);
    return this.context;
  }

  private closeIfIdle() {
    if (this.readers.size || !this.context) return;
    clearInterval(this.timer);
    document.removeEventListener("pointerup", this.resume, true);
    document.removeEventListener("keydown", this.resume, true);
    document.removeEventListener("visibilitychange", this.resume);
    const context = this.context;
    this.context = undefined;
    try { void context.close().catch(() => {}); } catch { /* Already closed. */ }
  }

  watch(track: MediaStreamTrack, report: (loud: boolean) => void) {
    if (!window.AudioContext || track.readyState === "ended") return;
    let source: MediaStreamAudioSourceNode | undefined;
    let analyser: AnalyserNode | undefined;
    const detach = () => {
      try { source?.disconnect(); } catch { /* Already disconnected. */ }
      try { analyser?.disconnect(); } catch { /* Already disconnected. */ }
      this.closeIfIdle();
    };
    try {
      const context = this.context ?? this.start();
      source = context.createMediaStreamSource(new MediaStream([track]));
      analyser = context.createAnalyser();
      analyser.fftSize = this.samples.length;
      source.connect(analyser);
      const meter = analyser;
      const read = () => {
        // stop() doesn't dispatch ended. Also handle a muted RTP receiver
        // whose analyser still holds the last frame before an interruption.
        if (track.readyState === "ended") return ended();
        if (context.state !== "running" || track.muted || !track.enabled) return report(false);
        try {
          meter.getByteTimeDomainData(this.samples);
        } catch {
          return ended();
        }
        report(this.samples.some((v) => Math.abs(128 - v) > 11));
      };
      const remove = () => {
        if (!this.readers.delete(read)) return;
        track.removeEventListener("ended", ended);
        detach();
      };
      const ended = () => {
        remove();
        report(false);
      };
      track.addEventListener("ended", ended);
      this.readers.add(read);
      return remove;
    } catch {
      // A rejected input must not interfere with the other microphones.
      detach();
    }
  }
}
