import * as React from "react";
import { Expand, Shrink, Minus, Plus, PanelRightClose, PanelRightOpen, Scan, Type, Video } from "lucide-react";
import type { HuddleParticipant } from "@/lib/workspace-messaging/meeting-api";
import "./stage-controls.css";

type Layout = { view: "grid" | "speaker"; pin?: string; pinnedScreen?: boolean };
const initialShare: Layout = { view: "speaker" };

// Keep the camera layout separate so an incoming share can take focus temporarily.
// A second presenter (including an earlier seat) must not take over the first.
export function useStageView(people: HuddleParticipant[], speaker?: string, hiddenScreen?: string) {
  const [normal, changeNormal] = React.useState<Layout>({ view: "grid" });
  const [share, changeShare] = React.useState(initialShare);
  const [source, setSource] = React.useState<string>();
  const [zoom, setZoom] = React.useState(100);
  const [solo, setSolo] = React.useState(false);
  const screens = people.filter((p) => p.screenSharing && p.userId !== hiddenScreen);
  const presenter = screens.find((p) => p.userId === source) ?? screens[0];
  const sharing = !!presenter;
  const { view, pin, pinnedScreen } = sharing ? share : normal;
  const apply = sharing ? changeShare : changeNormal;
  const pinned = (pinnedScreen ? screens : people).find((p) => p.userId === pin);
  const primary =
    pinned ??
    (view === "speaker" ? (presenter ?? people.find((p) => p.userId === speaker) ?? people[0]) : undefined);
  // A presenter can pin their own camera separately from the presentation.
  const tileCount = people.length + screens.length;
  const focused = !!primary && tileCount > 1;
  const viewing = (pinned ? pinnedScreen : sharing) ? primary?.userId : undefined;
  const activeSource = presenter?.userId;
  React.useEffect(() => {
    setSource(activeSource);
    if (!activeSource) changeShare(initialShare);
  }, [activeSource]);
  React.useEffect(() => {
    if (pin && !pinned) apply(pinnedScreen ? initialShare : { view });
  }, [pin, pinned, pinnedScreen, apply, view]);
  React.useEffect(() => {
    setZoom(100);
    setSolo(false);
  }, [viewing]);
  const togglePin = (id: string, screen = false) => {
    // Remember the chosen presenter when switching from their screen to their camera.
    if (screen) setSource(id);
    apply(pin === id && !!pinnedScreen === screen ? { view } : { view, pin: id, pinnedScreen: screen });
  };
  const choose = (id: string) => {
    setSource(id);
    changeShare(initialShare);
  };
  const showCamera = (id: string) => {
    setSource(id);
    changeShare({ view: "speaker", pin: id });
  };
  const toggleLayout = () => {
    if (tileCount > 1) apply({ view: focused ? "grid" : "speaker" });
  };
  return {
    primary,
    tileCount,
    focused,
    presenter,
    screens,
    viewing,
    pin: pinnedScreen ? undefined : pin,
    screenPin: pinnedScreen ? pin : undefined,
    togglePin,
    toggleLayout,
    choose,
    showCamera,
    zoom,
    setZoom,
    solo,
    setSolo,
  };
}

export function PresentationTools({ layout, hasCamera, preview, avatarV2 }: {
  layout: ReturnType<typeof useStageView>;
  hasCamera: boolean;
  avatarV2?: boolean;
  preview?: { visible: boolean; toggle: () => void };
}) {
  const { screens, presenter, choose, viewing, focused, zoom, setZoom, solo, setSolo } = layout;
  if (!presenter && !preview) return null;
  return (
    <div className="mt-zoom" role="group" aria-label="共享视图设置">
      {preview && (
        <button
          data-testid="meeting-screen-preview"
          aria-pressed={preview.visible}
          title="共享整个屏幕时，隐藏本机预览可避免画面重复。其他人仍能看到共享内容。"
          onClick={preview.toggle}
        >
          {preview.visible ? "隐藏本机预览" : "显示本机预览"}
        </button>
      )}
      {screens.length > 1 && (
        <select aria-label="选择共享画面" value={viewing ?? ""} onChange={(e) => choose(e.target.value)}>
          <option disabled value="">
            选择共享画面
          </option>
          {screens.map((s) => (
            <option key={s.userId} value={s.userId}>
              {s.displayName}
            </option>
          ))}
        </select>
      )}
      {!viewing ? (
        presenter && <button onClick={() => choose(presenter.userId)}>查看共享</button>
      ) : (
        <>
          {(hasCamera || avatarV2) && (
            <button title={avatarV2 ? "放大共享者的数字人，保留共享画面" : "放大共享者的视频，保留共享画面"} onClick={() => layout.showCamera(viewing)}>
              <Video size={15} />{avatarV2 ? "查看形象" : "查看视频"}
            </button>
          )}
          <button aria-label="缩小共享画面" disabled={zoom <= 100} onClick={() => setZoom(zoom - 25)}>
            <Minus size={15} />
          </button>
          <output>{zoom}%</output>
          <button aria-label="放大共享画面" disabled={zoom >= 300} onClick={() => setZoom(zoom + 25)}>
            <Plus size={15} />
          </button>
          <button aria-label="适应窗口" title="适应窗口" disabled={zoom === 100} onClick={() => setZoom(100)}>
            <Scan size={16} />
          </button>
          {focused && (
            <button
              aria-pressed={solo}
              aria-label={solo ? "显示参会人画面" : "隐藏参会人画面"}
              title={solo ? "显示参会人画面" : "隐藏参会人画面"}
              onClick={() => setSolo(!solo)}
            >
              {solo ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />}
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function FullScreenButton() {
  const ref = React.useRef<HTMLButtonElement>(null);
  const [full, setFull] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    const room = ref.current?.closest(".mt-room");
    const sync = () => setFull(document.fullscreenElement === room);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  if (!document.fullscreenEnabled) return null;
  const label = full ? "退出全屏" : "全屏会议";
  const toggle = async () => {
    try {
      setFailed(false);
      if (full) await document.exitFullscreen();
      else await ref.current?.closest(".mt-room")?.requestFullscreen();
    } catch {
      setFailed(true);
    }
  };
  return (
    <>
      {failed && <span role="alert">浏览器限制了全屏</span>}
      <button ref={ref} aria-label={label} title={label} onClick={() => void toggle()}>
        {full ? <Shrink size={17} /> : <Expand size={17} />}
      </button>
    </>
  );
}

export function CaptionBar({ children }: { children: React.ReactNode }) {
  const [size, setSize] = React.useState(0);
  return (
    <div className="mt-captions" data-size={size}>
      <div aria-live="polite">{children}</div>
      <button
        title="切换字幕字号"
        aria-label={"切换字幕字号，当前" + ["标准", "大", "特大"][size]}
        onClick={() => setSize((size + 1) % 3)}
      >
        <Type size={16} />
      </button>
    </div>
  );
}
