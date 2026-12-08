import type { CSSProperties, ReactNode, Ref } from "react";
import { MarkdownProse } from "@/components/chat/markdown-prose";
import { AidtSheetBrand } from "./aidt-sheet-brand";
import { TONE_COLORS } from "@/lib/canvas/explicit-template-layout";
import type { AidtSheetTemplate } from "@repo/contracts/aidt-sheet-templates";
import type { TemplateSection } from "@/lib/live-canvas";
import type { AidtOutputDocument } from "../lib/aidt-output-documents";
import styles from "./aidt-output-canvas.module.css";

type SheetProps = {
  document: AidtOutputDocument;
  template?: AidtSheetTemplate;
  subtitle?: string;
  values: Record<string, string>;
  draft?: boolean;
  version: number;
  editRevision: number;
  onEdit?: (key: string, text: string) => void;
  paperRef?: Ref<HTMLElement>;
};

const sentence: Record<string, [string, string]> = { user: ["我们如何能够帮助", ""], scene: ["在", "时，"], pain: ["克服", "，"], outcome: ["从而", "？"] };
const groupCaptionKey = "aidt:sheet:caption";

function fieldStyle(section: TemplateSection): CSSProperties {
  const box = section.layout;
  return {
    gridColumn: box ? `${box.col} / span ${box.w}` : "1 / -1",
    gridRow: box ? `${box.row} / span ${box.h}` : undefined,
    textAlign: section.align,
    ...(section.valign && { display: "flex", flexDirection: "column", justifyContent: ({ top: "start", middle: "center", bottom: "end" } as const)[section.valign] }),
  };
}

export function AidtOutputSheet({ document: doc, template, subtitle, values, version, editRevision, draft, onEdit, paperRef }: SheetProps) {
  const extraKeys = template ? (doc.additionalKeys ?? []).filter(key => !template.sections.some(section => section.key === key)) : Object.keys(doc.values);
  const sections: readonly TemplateSection[] = [...(template?.sections ?? []), ...extraKeys.map((key, order) => ({
    key, name: doc.labels?.[key] ?? key, order, sectionId: key, required: false, capacity: null,
  }))];
  const observation = (doc.code === "2-1" || doc.code === "2-2") && doc.title.includes("观察");
  const title = observation ? doc.title : template?.title ? template.title + (doc.id === "6-2:blank" ? " · 现场填写稿" : "") : doc.title;
  return <article ref={paperRef} aria-label={doc.code === "7-1" ? "报告正文" : doc.title} data-aidt-sheet={doc.code} data-template-version={template?.version} className={styles.paper}>
    <header className={styles.heading}><AidtSheetBrand />
      <div><h3>{title}</h3>{subtitle && !observation && <p>{subtitle}</p>}</div>
    </header>
    <hr className={styles.rule} />
    <dl className={styles.grid} data-aidt-grid-columns={template?.gridCols ?? 1} style={{ gridTemplateColumns: `repeat(${template?.gridCols ?? 1}, minmax(0,1fr))` }}>
      {sections.map(section => {
        const key = section.key ?? section.sectionId;
        const label = observation || !template ? doc.labels?.[key] ?? section.name : section.name;
        const value = values[key] ?? "";
        const media = doc.media?.[key];
        const phrase = doc.code === "3-2" && sentence[key];
        const fieldText: CSSProperties = { color: section.color ?? undefined, fontSize: section.fontSize, fontWeight: section.fontWeight };
        const canEdit = onEdit && section.type !== "文本对象" && !doc.readOnlyKeys?.includes(key);
        let body: ReactNode;
        if (section.type === "文本对象") body = section.content;
        else if (canEdit) body = <textarea aria-label={label} value={value} rows={key === "markdown" ? 18 : 3}
          onChange={e => onEdit(key, e.currentTarget.value)} />;
        else if (key === "markdown") body = <div className={styles.report}><MarkdownProse text={value} /></div>;
        else if (section.type === "便利贴列表") {
          const notes = value.split(/\r?\n/).filter(line => line.trim());
          const count = Math.max(notes.length, section.capacity ?? 0);
          body = count ? <ul className={styles.notes} style={{ gridTemplateColumns: `repeat(${section.layout?.cols ?? 3}, minmax(0,1fr))` }}>
            {Array.from({ length: count }, (_, index) => <li key={index} aria-hidden={!notes[index] || undefined} style={{backgroundColor: TONE_COLORS[section.layout?.tone ?? 0]}}>{notes[index]}</li>)}
          </ul> : null;
        } else body = value || (!media && "待补充");
        return <div key={section.sectionId} className={styles.field} data-field={key} style={fieldStyle(section)}>
          {section.type !== "文本对象" && <dt className={section.hideFieldTitle ? "sr-only" : undefined}>{label}</dt>}
          <dd style={fieldText}>{media && <div className={styles.illustration}>{media}</div>}
            {phrase ? <div className={styles.statement}><strong>{phrase[0]}</strong><div>{body}</div><strong>{phrase[1]}</strong></div> : body}
            {doc.evidenceKeys?.includes(key) && value !== (doc.values[key] ?? "") && <div className="mt-2 text-12">
              <strong>编辑稿</strong>
              <details data-report-ui><summary>核对已确认原文</summary>{doc.values[key] || "未填写"}</details>
            </div>}
          </dd>
        </div>;
      })}
    </dl>
    {doc.footnote && <p className="mt-2 whitespace-pre-wrap text-12">{doc.footnote}</p>}
    <footer className={styles.footer}><span>{template?.footer ?? `WorkspaceX · AIDT · ${doc.code}`}</span>
      {onEdit ? <label>小组和轮次 <input value={values[groupCaptionKey] ?? ""} onChange={e => onEdit(groupCaptionKey, e.currentTarget.value)} /></label>
        : values[groupCaptionKey] && <span>{values[groupCaptionKey]}</span>}
      <span data-testid={doc.code === "7-1" ? "aidt-report-save-state" : undefined}>{draft ? "待核对" : doc.code === "1-1" ? "方向已确认" : "已确认"} · V{version}{editRevision > 0 && ` · 编辑版 ${editRevision}`}</span></footer>
  </article>;
}
