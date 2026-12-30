import Image from "next/image";
import { Lightbulb, MousePointer2 } from "lucide-react";
import "./artifacts.css";

function Workshop() {
  return (
    <>
      <span className="wxa-link wxa-link-in" />
      <span className="wxa-link wxa-link-out" />
      <span className="wxa-note wxa-lemon">
        <span>用户需求</span>
        <span className="wxa-writing" />
      </span>
      <span className="wxa-note wxa-peach">
        <Lightbulb size="17em" strokeWidth={1.8} />
        <span>灵感</span>
      </span>
      <span className="wxa-note wxa-green">
        <span>快速验证</span>
        <span className="wxa-writing" />
        <span className="wxa-votes" />
      </span>
      <span className="wxa-note wxa-lilac">
        <span className="wxa-writing" />
      </span>
      <span className="wxa-note wxa-butter">
        <span className="wxa-writing" />
      </span>
      <span className="wxa-pointer">
        <MousePointer2 size="17em" fill="currentColor" stroke="white" strokeWidth={1.7} />
        <span>苏晴</span>
      </span>
    </>
  );
}

function Roadmap() {
  return (
    <>
      <span className="wxa-sheet wxa-sheet-back" />
      <span className="wxa-sheet wxa-sheet-front">
        <span className="wxa-kicker">STRATEGY / 01</span>
        <span className="wxa-headline">企业 AI 转型路线图</span>
        <span className="wxa-milestones">
          <span>场景探索</span>
          <span>试点验证</span>
          <span>规模推广</span>
        </span>
        <span className="wxa-chart">
          {[22, 40, 35, 60, 72, 96].map((height) => (
            <span key={height} style={{ height: height + "%" }} />
          ))}
        </span>
      </span>
    </>
  );
}

const waveform = [
  5, 12, 8, 19, 32, 24, 40, 30, 16, 23, 12, 8, 6, 14, 28, 23, 40, 52, 34, 42, 28, 32, 22, 12, 8, 18, 10, 17, 27, 38, 24,
  20, 30, 46, 39, 58, 45, 31, 37, 22, 15, 25, 10, 7, 13, 21, 33, 26, 40, 35, 18, 25, 13, 8, 14, 9, 5,
];

function Interview() {
  return (
    <>
      <Image
        width={52}
        height={52}
        alt=""
        className="wxa-speaker"
        src="/avatars/digital-humans/dh-05-sales-representative.webp"
      />
      <span className="wxa-wave">
        {waveform.map((height, index) => (
          <span key={index} style={{ height: height + "em" }} />
        ))}
        <span className="wxa-playhead">
          <span>08:42</span>
        </span>
      </span>
    </>
  );
}

function Report() {
  return (
    <span className="wxa-cover">
      <span className="wxa-kicker">FIELD STUDIES　　　VOL. 03</span>
      <span className="wxa-headline">未来办公空间</span>
      <span className="wxa-city">
        <span className="wxa-sun" />
        <span className="wxa-tower" />
        <span className="wxa-arcade" />
        <span className="wxa-roof" />
      </span>
    </span>
  );
}

const previews = [Workshop, Roadmap, Interview, Report];

export function Artifact({ kind }: { kind: number }) {
  const Preview = previews[kind] ?? Workshop;
  return (
    <span className={`wxa-artifact wxa-preview-${kind}`} aria-hidden="true">
      <span className="wxa-canvas">
        <Preview />
      </span>
    </span>
  );
}
