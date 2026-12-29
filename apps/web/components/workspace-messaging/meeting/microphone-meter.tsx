"use client";

import * as React from "react";

export function MicrophoneMeter({ track }: { track: MediaStreamTrack }) {
  const [level, setLevel] = React.useState(0);
  const [advice, setAdvice] = React.useState("");
  const [suspended, setSuspended] = React.useState(false);
  const context = React.useRef<AudioContext>();
  React.useEffect(() => {
    let source: MediaStreamAudioSourceNode | undefined;
    let analyser: AnalyserNode | undefined;
    let timer: number | undefined;
    let silent = 0;
    let loud = 0;
    setLevel(0);
    setAdvice("");
    setSuspended(false);
    try {
      const audio = new AudioContext();
      context.current = audio;
      source = audio.createMediaStreamSource(new MediaStream([track]));
      const input = audio.createAnalyser();
      analyser = input;
      // Cover the full 125 ms between samples, including short syllables.
      // AnalyserNode requires a power of two, no more than 32768 frames.
      const sampleMs = 125;
      const frames = (audio.sampleRate * sampleMs) / 1000;
      input.fftSize = Math.min(32768, 2 ** Math.ceil(Math.log2(frames)));
      // Measure locally only. Connecting to the destination here would cause echo.
      source.connect(input);
      const samples = new Float32Array(input.fftSize);
      timer = window.setInterval(() => {
        setSuspended(audio.state === "suspended");
        if (audio.state !== "running" || track.muted) {
          setLevel(0);
          setAdvice(track.muted ? "输入已暂停，请检查设备静音键" : "");
          silent = loud = 0;
          return;
        }
        input.getFloatTimeDomainData(samples);
        let sum = 0;
        let peak = 0;
        for (const value of samples) {
          sum += value * value;
          peak = Math.max(peak, Math.abs(value));
        }
        const db = 10 * Math.log10(sum / samples.length);
        setLevel(Math.round(Math.max(0, Math.min(100, (db + 60) * 100 / 60))));
        silent = db < -55 ? silent + 1 : 0;
        loud = peak > 0.98 ? loud + 1 : 0;
        setAdvice(loud >= 4 ? "音量过大，请调低输入或稍微远离麦克风"
          : silent >= 40 ? "未检测到声音，请说话或检查输入设备" : "");
      }, sampleMs);
    } catch {
      setAdvice("暂时无法检测音量，可继续入会");
    }
    return () => {
      window.clearInterval(timer);
      source?.disconnect();
      analyser?.disconnect();
      void context.current?.close().catch(() => {});
      context.current = undefined;
    };
  }, [track]);

  return (
    <div className="mp-input-level" data-testid="lobby-input-level">
      <span>麦克风音量</span>
      <meter aria-label="麦克风输入电平" min={0} max={100} value={level} />
      {suspended
        ? <button onClick={() => void context.current?.resume().catch(() => setAdvice("请允许浏览器播放声音"))}>启用检测</button>
        : null}
      <span role="status">{advice}</span>
    </div>
  );
}
