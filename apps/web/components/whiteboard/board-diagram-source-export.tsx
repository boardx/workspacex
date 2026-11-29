'use client';
import '@repo/fabric-markdown/templates';
import { useRef, useState } from 'react';
import type { WhiteboardObject } from '@repo/contracts/whiteboard-document';
import { modelToMermaid } from '@repo/fabric-markdown/mermaid-serializer';
import { diagramModelFromBoardObjects } from '@/lib/board-diagram-source';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/lib/i18n/provider';

export function BoardDiagramSourceExport({ objects }: { objects: WhiteboardObject[] }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const ids = [...new Set(objects.flatMap(object => {
    const content = object.extensionData?.content as Record<string, unknown> | undefined;
    return content?.type === 'artifact' && typeof content.artifactId === 'string' ? [content.artifactId] : [];
  }))];
  if (!ids.length) return null;
  const id = ids.includes(selected) ? selected : ids[0]!;
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button variant="ghost" className="mt-2 w-full justify-start" data-testid="board-diagram-source-export">导出图形源码…</Button></DialogTrigger>
    <DialogContent>
      <DialogTitle>导出图形源码</DialogTitle>
      <DialogDescription>选择一个图形，将其当前内容导出为可编辑的 Markdown 文件。</DialogDescription>
      <label className="grid gap-1 text-13 font-medium">源图形
        <select value={id} onChange={event => setSelected(event.target.value)}>{ids.map(value => <option key={value} value={value}>{value}</option>)}</select>
      </label>
      {open && <DiagramSourceDownload key={id} id={id} objects={objects}/>}
    </DialogContent>
  </Dialog>;
}

function DiagramSourceDownload({ id, objects }: { id: string; objects: WhiteboardObject[] }) {
  const { t } = useI18n();
  const [status, setStatus] = useState('');
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const preview = useRef<HTMLTextAreaElement>(null);
  let source: string;
  try {
    const model = diagramModelFromBoardObjects(objects, id);
    const language = model.kind === 'template' ? (model.meta?.templateKey === 'persona' ? 'persona' : 'canvas') : 'mermaid';
    source = `\`\`\`${language}\n${modelToMermaid(model)}\n\`\`\``;
  } catch {
    return <p role="alert">图形关系已不完整。请恢复缺失节点后重新导出。</p>;
  }
  function download() {
    setStatus('');
    setDownloadFailed(false);
    setCopyFailed(false);
    try {
      const link = document.createElement('a');
      const url = URL.createObjectURL(new Blob([source], { type: 'text/markdown;charset=utf-8' }));
      try {
        link.href = url;
        link.download = `diagram-${id}.md`;
        document.body.appendChild(link);
        link.click();
        setStatus(`已发起下载：${link.download}`);
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      setDownloadFailed(true);
    }
  }
  async function copySource() {
    setStatus('');
    setDownloadFailed(false);
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(source);
      setStatus(t('englishCleanup.boardDiagramSourceCopied'));
    } catch {
      setCopyFailed(true);
      preview.current?.focus();
      preview.current?.select();
    }
  }
  return <>
    <Textarea ref={preview} aria-label="源码预览" data-testid="board-diagram-source" readOnly value={source} rows={14}/>
    <div className="flex flex-wrap gap-2">
      <Button data-testid="board-diagram-copy" onClick={() => void copySource()}>{t('englishCleanup.boardDiagramSourceCopy')}</Button>
      <Button variant="outline" onClick={download}>下载 Markdown 源码</Button>
    </div>
    <p role="status" className="break-words text-12 empty:hidden">{status}</p>
    {downloadFailed && <p role="alert">源码下载失败。可重试，或从预览中复制源码。</p>}
    {copyFailed && <p role="alert">{t('englishCleanup.boardDiagramSourceCopyFailed')}</p>}
  </>;
}
