"use client";
import { useState, useRef, useEffect } from "react";
import { Bold, Italic, AlignLeft, AlignCenter, AlignRight, AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, Plus } from "lucide-react";
import type { TextAttributes, TextStylePreset } from "@repo/whiteboard-core";
import { Button } from "@/components/ui/button";

// Verified local fonts remain available across submenu mounts in this browser session.
const sessionLocalFonts = new Set<string>();
const FONTS = ["Noto Sans SC", "Bitter", "JetBrains Mono"];
export const BOARD_TEXT_STYLE_PRESETS: ReadonlyArray<{ value: TextStylePreset; label: string }> = [
  { value: "title", label: "标题" },
  { value: "heading", label: "一级标题" },
  { value: "subheading", label: "二级标题" },
  { value: "body", label: "正文" },
  { value: "caption", label: "说明" },
];

export function BoardTextFormatControls({ text, disabled = false, sticky = false, shared = false, onChange }: { text: Partial<TextAttributes>; disabled?: boolean; sticky?: boolean; shared?: boolean; onChange: (patch: Partial<TextAttributes>, resetPreset?: boolean) => void }) {
  const [partialSize, setPartialSize] = useState<string | null>(null);
  useEffect(() => setPartialSize(null), [text.fontSize, disabled]);
  const [pending, setPending] = useState(false);
  const active = useRef(true);
  const blocked = useRef(disabled); blocked.current = disabled;
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [customFonts, setCustomFonts] = useState<string[]>(() => [...sessionLocalFonts]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const apply = (patch: Partial<TextAttributes>) => onChange(shared ? patch : { preset: text.preset ?? "body", ...patch });
  const action = (label: string, pressed: boolean, icon: React.ReactNode, patch: Partial<TextAttributes>) => <Button key={label} size="icon" variant={pressed ? "secondary" : "ghost"} aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={() => apply(patch)}>{icon}</Button>;
  const addFont = async () => {
    if (pending || disabled) return;
    const name = draft.trim();
    if (!/^[\p{L}\p{N} _-]{1,128}$/u.test(name)) { setError("请输入有效字体名称"); return; }
    setPending(true);
    try {
      // local() resolves an installed font and rejects unavailable names, unlike fonts.check fallback.
      const face = new FontFace(name, `local("${name}")`);
      await face.load();
      if (!active.current || blocked.current) return;
      document.fonts.add(face);
      sessionLocalFonts.add(name);
      setCustomFonts(previous => [...new Set([...previous, name])]); apply({ fontFamily: name });
      setError(""); setAdding(false); setDraft("");
    } catch { if(active.current) setError("未找到该字体，请先在设备上安装后重试"); } finally { if(active.current) setPending(false); }
  };
  const mixed = (value: unknown, fallback: unknown) => shared ? value : value ?? fallback;
  return <div data-testid="board-text-format-controls" className="space-y-2">
    {!sticky && <label className="grid gap-1 text-12 font-medium">
      <span className="sr-only">样式预设</span>
      <select aria-label="样式预设" value={text.preset ?? (shared ? "" : "body")} disabled={disabled} className="h-11 w-full rounded-lg border border-input bg-card px-2 text-13 font-normal" onChange={event => onChange({ preset: event.target.value as TextStylePreset }, true)}>
        {shared && <option value="" disabled aria-label="不同预设">—</option>}
        {BOARD_TEXT_STYLE_PRESETS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>}
    <div role="group" aria-label="文字格式" className="flex flex-nowrap gap-1">
      {action("切换粗体", text.bold === true, <Bold className="h-4 w-4" />, { bold: !text.bold })}
      {action("切换斜体", text.italic === true, <Italic className="h-4 w-4" />, { italic: !text.italic })}
      {([ ["left", "左对齐", AlignLeft], ["center", "水平居中", AlignCenter], ["right", "右对齐", AlignRight] ] as const).map(([alignment, label, Icon]) => action(label, mixed(text.alignment, "left") === alignment, <Icon className="h-4 w-4" />, { alignment }))}
    </div>
    {sticky && <div role="group" aria-label="垂直对齐" className="flex gap-1">{([ ["top", "顶对齐", AlignVerticalJustifyStart], ["middle", "垂直居中", AlignVerticalJustifyCenter], ["bottom", "底对齐", AlignVerticalJustifyEnd] ] as const).map(([verticalAlignment, label, Icon]) => action(label, mixed(text.verticalAlignment, "middle") === verticalAlignment, <Icon className="h-4 w-4" />, { verticalAlignment }))}</div>}
    <input data-testid="board-format-font-size" aria-label="字号" title="字号" type="number" min={8} max={200} value={partialSize ?? text.fontSize ?? (shared ? "" : 18)} placeholder={shared && text.fontSize === undefined ? "—" : undefined} disabled={disabled}
      onFocus={event => event.currentTarget.select()} onBlur={() => setPartialSize(null)} className="h-11 w-20 rounded-lg border border-input bg-card px-2" onChange={event => { const raw = event.currentTarget.value;
      const fontSize = Number(raw);
      if (!raw || !Number.isFinite(fontSize) || fontSize < 8 || fontSize > 200) {
        setPartialSize(raw);
        return;
      }
      setPartialSize(null);
      apply({ fontSize }); }} />
    {!sticky && <div className="flex gap-1"><select data-testid="board-format-font-family" aria-label="字体" disabled={disabled} value={text.fontFamily ?? (shared ? "" : "Noto Sans SC")} className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-card px-2" onChange={event => apply({ fontFamily: event.target.value })}>{shared && <option value="" disabled aria-label="不同字体">—</option>}{[...new Set([...FONTS, ...customFonts, ...(text.fontFamily ? [text.fontFamily] : [])])].map(font => <option key={font}>{font}</option>)}</select><Button size="icon" variant="ghost" aria-label="添加字体" title="添加字体" disabled={disabled} onClick={() => setAdding(value => !value)}><Plus className="h-4 w-4" /></Button></div>}
    {adding && <form onSubmit={event => { event.preventDefault(); void addFont(); }} className="flex flex-wrap gap-1"><input aria-label="本地字体名称" placeholder="本地字体名称" value={draft} disabled={disabled} onChange={event => setDraft(event.target.value)} className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-card px-2" /><Button variant="primary" type="submit" size="icon" aria-label="加载字体" title="加载字体" disabled={disabled || pending}><Plus className="h-4 w-4" /></Button>{error && <p role="alert" className="w-full text-12 text-destructive">{error}</p>}</form>}
  </div>;
}
