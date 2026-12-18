"use client";
import * as React from "react";
import { extractMermaidBlocks } from "@repo/fabric-markdown/markdown";
import { ChatDiagramFabric } from "./chat-diagram-fabric";
import { ChatCanvasFabric } from "./chat-canvas-fabric";
import { MarkdownProse } from "./markdown-prose";
import { checkCanvasFence, isCanvasFenceLang, type CanvasFenceLang } from "@/lib/canvas/canvas-fence";

/**
 * AI 消息正文渲染（VZ-01）：把 `msg.text`（纯 markdown 源）渲成 HTML，
 * 并把 ```mermaid 围栏抽出、内联渲成图。
 *
 * 安全：markdown 来自 AI/人类输入，走 `rehype-sanitize` 清洗，杜绝注入型 XSS
 *   （raw HTML、script、on* 属性、javascript: 链接一律剥除）。mermaid 另走
 *   `MermaidDiagram` 的 securityLevel:'strict'。
 *
 * 切段：用 `@repo/fabric-markdown` 的 DOM-free 抽取器 `extractMermaidBlocks`
 *   （唯一围栏抽取实现，不另写一份）拿到每个 mermaid 围栏的 [start,end)，
 *   据此把整段 text 切成「markdown 文本段 / mermaid 图」交替序列。
 */

type Segment =
  | { kind: "md"; text: string; key: string }
  | { kind: "mermaid"; code: string; key: string; closed: boolean }
  | {
      kind: "canvas"; code: string; lang: CanvasFenceLang; key: string; closed: boolean;
      /** 见 `ChatCanvasFabric` 同名 prop（issue #3252）。 */
      templateKeyAmbiguous: boolean;
    };

/**
 * 放行哪些围栏进 fabric 渲染分支。
 *
 * `extractMermaidBlocks` 认四种 lang：mermaid / persona / canvas / usecase。
 * 此前这里写死 `b.lang === "mermaid"`，于是 canvas / persona 两种**工作坊画布围栏被主动
 * 丢掉**、落回 ReactMarkdown 渲成灰底代码块——后台建的便签协作模板在 chat 里一次都用不上。
 *
 * 现在这里是一个**按围栏语言分派的路由**，不是一条把两套系统混在一起的判断链：
 *   · `mermaid` → `ChatDiagramFabric`（**标准图表**：flowchart/类图/mindmap/gantt…
 *      闸门 = `MermaidDiagramType` 白名单 + `mermaid.parse`）
 *   · `canvas` / `persona` → `ChatCanvasFabric`（**工作坊画布模板**：分区框 + 可贴便签 +
 *      多人协作，闸门 = `checkCanvasFence` + 组织模板解析，**绝不走 `mermaid.parse`**）
 * 两个分支各自持有自己的校验器与错误态，互不引用。
 *
 * ⚠ `usecase` **仍然**留在 markdown 分支：它是另一套语法（`parseUsecase`），
 *   有没有人在 chat 里产出它、错误态该长什么样都还没验过。放行它属于另一件事，
 *   不搭在本次改动里蒙混过关。
 */
function isRenderableFence(lang: string): boolean {
  return lang === "mermaid" || isCanvasFenceLang(lang);
}

/**
 * 本条消息里每个模板 key 各出现了几次（issue #3252）。
 *
 * 围栏组件只看得见自己那一段，判断不了「本消息里还有没有另一个同模板围栏」，而这
 * 恰恰是**旧存量产物**（标题里没有围栏身份后缀的那些）能不能被归属的前提——两个同
 * 模板围栏面前，一份没有身份的保存版归谁无从判断，只能诚实判否。完整判据在
 * `canvas-fence-identity.ts` 的 `acceptsSavedCanvasSource`。
 *
 * ⚠ 这是**计数**，不是序号：围栏重排、增删都不改变「某个 key 出现过几次」这件事，
 *   与 issue 里点名禁止的「按出现顺序编号当身份」不是一回事。
 * ⚠ 流式未闭合期间 `code` 是半截内容、解析出的 key 可能是截断值，这一格因此可能
 *   短暂不准；它只影响旧存量那一条兜底分支，围栏闭合后自行收敛。
 */
function countTemplateKeys(
  blocks: readonly { code: string; lang: string }[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const b of blocks) {
    if (!isCanvasFenceLang(b.lang)) continue;
    const checked = checkCanvasFence(b.code, b.lang);
    if (!checked.ok) continue;
    counts.set(checked.key, (counts.get(checked.key) ?? 0) + 1);
  }
  return counts;
}

function segment(text: string): Segment[] {
  const blocks = extractMermaidBlocks(text).filter((b) => isRenderableFence(b.lang));
  if (blocks.length === 0) return [{ kind: "md", text, key: "md-0" }];
  // Deduplicate back-to-back identical closed canvas/mermaid fences emitted twice consecutively
  // in the same message with no prose in between (UB-38), while preserving intentional separate sections.
  const dedupedBlocks = blocks.filter((b, idx) => {
    if (!b.closed || idx === 0) return true;
    const prev = blocks[idx - 1]!;
    if (!prev.closed) return true;
    const gapText = text.slice(prev.end, b.start).trim();
    if (gapText.length > 0) return true;
    const prevSig = `${prev.lang}:${prev.code.replace(/\s+/g, " ").trim()}`;
    const currSig = `${b.lang}:${b.code.replace(/\s+/g, " ").trim()}`;
    return prevSig !== currSig;
  });
  const templateKeyCounts = countTemplateKeys(dedupedBlocks);
  const out: Segment[] = [];
  let cursor = 0;
  blocks.forEach((b, i) => {
    if (b.start > cursor) {
      const chunk = text.slice(cursor, b.start);
      if (chunk.trim().length > 0) out.push({ kind: "md", text: chunk, key: `md-${i}` });
    }
    const kept = dedupedBlocks.includes(b);
    if (kept) {
      if (isCanvasFenceLang(b.lang)) {
        const checked = checkCanvasFence(b.code, b.lang);
        out.push({
          kind: "canvas", code: b.code, lang: b.lang, key: `cvs-${i}`, closed: b.closed,
          templateKeyAmbiguous: checked.ok && (templateKeyCounts.get(checked.key) ?? 0) > 1,
        });
      } else {
        out.push({ kind: "mermaid", code: b.code, key: `mmd-${i}`, closed: b.closed });
      }
    }
    cursor = b.end;
  });
  if (cursor < text.length) {
    const tail = text.slice(cursor);
    if (tail.trim().length > 0) out.push({ kind: "md", text: tail, key: "md-tail" });
  }
  return out;
}

export function MarkdownMessage({
  text, threadId, messageId, bearer, projectId, testId = "chat-ai-markdown",
}: {
  text: string;
  /**
   * issue #3387 ② —— 容器的 `data-testid`。默认仍是 `chat-ai-markdown`（assistant 正文，
   * 一字未动）；**执行过程里的进展摘要**换一个自己的 id，因为已有的流式几何门控
   * （`copilotkit-v2-stream-frame-timing.spec.ts`）拿 `chat-ai-markdown` 的**全部**节点
   * 比长短，把一段与正文流式无关的文本混进那个集合会制造假红/假绿。
   *
   * 只加这一个可选参数，不复制第二份 markdown 渲染实现：本仓头号病是同一件事声明
   * 在两处，「怎么把 markdown 渲成 HTML」尤其不该有第二份。
   */
  testId?: string;
  /**
   * VZ-fabric 真实保存接线：图「最大化→编辑→保存」时要挂一个真实 canvas artifact 需要
   * `threadId`/`messageId`/`bearer` 三者俱全。**调用方按消息来源自行决定传不传**——
   * 已落库的最终消息（有稳定 `message.id`）该传；流式草稿（还没有稳定 id）不该传，
   * 传了也没有真实消息可挂，`ChatDiagramCanvasModal` 会在缺失时退回本地演示，不会崩，
   * 但不传更诚实（不会先短暂出现「可保存」态又在草稿定型后行为跳变）。
   */
  threadId?: string;
  messageId?: string;
  bearer?: string;
  /** G1 读回（design-delta chat-persona-roundtrip）判权用；个人线程缺省即不读回。 */
  projectId?: string;
}) {
  const segments = React.useMemo(() => segment(text), [text]);
  return (
    <div
      data-testid={testId}
      className="chat-markdown text-13 text-card-foreground"
    >
      {segments.map((s) =>
        s.kind === "canvas" ? (
          // 工作坊画布模板围栏：透传与 mermaid 分支同一组判权参数——「最大化编辑」
          // 落地后（人类 2026-08-19 要求），这条路径与 mermaid 分支一样需要它们
          // 接 landAsArtifact / G1 读回。个人线程（无 projectId）不受影响：
          // `ChatCanvasFabric` 内部对缺失任一项的处理与 `ChatDiagramFabric` 同款，
          // 退回本地演示，不强依赖项目上下文。
          <ChatCanvasFabric
            key={s.key}
            code={s.code}
            lang={s.lang}
            // 围栏是否已经闭合（issue #2298）：流式增量文本里，模型还没写到闭合
            // ``` 之前，`extractMermaidBlocks` 会吐出「到文档结尾为止」的半截
            // `code`（哪怕才收到半个模板 key，一个「## 分区」标题都还没有）。
            // 这不是格式错误，是内容还没写完——`closed=false` 时组件必须保持
            // 加载态，不能把半截内容当终态去跑 `checkCanvasFence`。
            closed={s.closed}
            // 同一消息里还有没有另一个同模板围栏（issue #3252）——决定没有围栏身份的
            // 旧存量保存版能不能归属给它。
            templateKeyAmbiguous={s.templateKeyAmbiguous}
            threadId={threadId}
            messageId={messageId}
            bearer={bearer}
            projectId={projectId}
          />
        ) : s.kind === "mermaid" ? (
          <ChatDiagramFabric
            key={s.key}
            code={s.code}
            // 围栏是否已闭合（#3866 R5）。canvas 那条一直透传，mermaid 这条一直漏着，
            // 于是模型画图的整段时间里用户看到的是一个「语法错误」红框。
            closed={s.closed}
            threadId={threadId}
            messageId={messageId}
            bearer={bearer}
            projectId={projectId}
          />
        ) : (
          <MarkdownProse key={s.key} text={s.text} />
        ),
      )}
    </div>
  );
}
