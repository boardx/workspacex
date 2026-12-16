'use client';

import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, ChevronRight, Focus, GitBranch, ListTree, Network, Pencil, Plus, Trash2 } from 'lucide-react';
import { readMindmapMetadata, readMindmapTree, type WhiteboardObject } from '@repo/whiteboard-core';
import { useI18n } from '@/lib/i18n/provider';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { boardMindmapControlsLayout, BOARD_CHROME_SPACING } from './board-chrome-spacing';
import { BoardToolPopover } from './board-tool-popover';
import { boardMindmapSource } from './board-mindmap-source';
import { mindmapReparentCandidates, type MindmapAction } from './board-mindmap-planner';

interface MindmapControlsProps {
  objects: readonly WhiteboardObject[];
  selectedId: string | null;
  position: { x: number; y: number };
  disabled: boolean;
  addTopicDisabled?: boolean;
  editing?: boolean;
  busy: boolean;
  onAction: (action: MindmapAction) => Promise<boolean>;
  onRename?: (id: string) => void;
  onFit?: (treeId: string) => void;
  onViewText?: () => void;
  topicToolbar?: { ref: RefObject<HTMLElement>; style?: CSSProperties };
}

const menuRow = 'h-auto min-h-10 w-full justify-start gap-2 whitespace-normal px-2.5 py-2 text-left';
const quickButton = 'h-11 shrink-0 px-2.5';
const shortcutClass = 'ml-auto rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-11 text-muted-foreground';

export function BoardMindmapControls({ objects, selectedId, position, disabled, busy, addTopicDisabled = disabled || busy, editing, onAction, onRename, onFit, onViewText, topicToolbar }: MindmapControlsProps) {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [sourceText, setSourceText] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [source, setSource] = useState(() => t("wb.mindmap.defaultSource"));
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const [parsing, setParsing] = useState(false);
  const [reparentId, setReparentId] = useState<string | null>(null);

  const selected = objects.find(object => object.id === selectedId);
  const meta = selected && readMindmapMetadata(selected);
  const node = meta?.role === 'node' ? selected : undefined;
  const tree = node && meta ? readMindmapTree(objects, meta.treeId) : null;
  const isRoot = node?.id === tree?.root.id;
  const reparentOpen = Boolean(node && reparentId === node.id);
  const reparentTargets = reparentOpen && tree && node ? mindmapReparentCandidates(tree, node.id) : [];
  const childIds = node && tree ? tree.children.get(node.id) ?? [] : [];
  const collapsed = meta?.role === 'node' && meta.collapsed;
  const countDescendants = (id: string): number =>
    (tree?.children.get(id) ?? []).reduce((count, child) => count + 1 + countDescendants(child), 0);
  const hiddenCount = collapsed && node ? countDescendants(node.id) : 0;
  const foldLabel = collapsed ? t("wb.mindmap.expandBranch", { count: hiddenCount }) : t("wb.mindmap.collapseBranch");
  const FoldIcon = collapsed ? ChevronRight : ChevronDown;
  const blocked = disabled || busy || parsing;
  const treeLocked = Boolean(tree && [...tree.nodes.values(), ...tree.edges.values()].some(object => object.locked));
  const treeBlocked = blocked || treeLocked;
  const addBlocked = addTopicDisabled || parsing || treeLocked;

  const [layout, setLayout] = useState({ left: BOARD_CHROME_SPACING.edge, top: 80, maxWidth: 288 });
  useLayoutEffect(() => {
    const header = document.querySelector<HTMLElement>('[data-testid="board-editor-header"]');
    const navigation = document.querySelector<HTMLElement>('[data-testid="board-navigation-controls"]');
    const update = () => {
      const next = boardMindmapControlsLayout(window.innerWidth, header?.getBoundingClientRect().bottom ?? 64, navigation?.getBoundingClientRect().bottom ?? 0);
      setLayout(previous => previous.left === next.left && previous.top === next.top && previous.maxWidth === next.maxWidth ? previous : next);
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    if (header) observer?.observe(header);
    if (navigation) observer?.observe(navigation);
    window.addEventListener('resize', update);
    return () => { observer?.disconnect(); window.removeEventListener('resize', update); };
  }, []);

  const add = (action: 'add-child' | 'add-sibling') => {
    if (!node) return;
    setMenuOpen(false);
    void onAction({ action, nodeId: node.id, id: crypto.randomUUID(), edgeId: crypto.randomUUID(), text: t("wb.mindmap.newTopic") });
  };
  const toggleFold = () => {
    if (node) void onAction({ action: 'set-collapsed', nodeId: node.id, collapsed: !collapsed });
  };
  const importMap = async () => {
    setParsing(true);
    setError('');
    try {
      const { mermaidToModel } = await import('@repo/fabric-markdown/mermaid-parser');
      const model = await mermaidToModel(source.trim());
      if (model.kind !== 'mindmap' || model.nodes.length === 0) { setError(t("wb.mindmap.errHeader")); return; }
      if (model.nodes.length > 60) { setError(t("wb.mindmap.errMaxTopics")); return; }
      const ids = Object.fromEntries(model.nodes.map(node => [node.id, crypto.randomUUID()]));
      const edgeIds = Object.fromEntries(model.edges.map(edge => [edge.id, crypto.randomUUID()]));
      if (await onAction({ action: 'import-mermaid', model, ids, edgeIds, position })) setImportOpen(false);
      else setError(t("wb.mindmap.errRejected"));
    } catch {
      setError(t("wb.mindmap.errSyntax"));
    } finally {
      setParsing(false);
    }
  };

  return <>
    <div data-testid="board-mindmap-controls" data-board-chrome="mindmap" style={{ ...layout, padding: BOARD_CHROME_SPACING.padding, gap: BOARD_CHROME_SPACING.gap, '--board-mindmap-control-padding': `${BOARD_CHROME_SPACING.controlPadding}px` } as CSSProperties}
      className="absolute z-30 flex flex-wrap items-center overflow-x-auto rounded-lg border border-border bg-card shadow-sm [&>button]:h-auto [&>button]:min-h-[44px] [&>button]:min-w-0 [&>button]:max-w-full [&>button]:whitespace-normal [&>button]:break-words [&>button]:px-[var(--board-mindmap-control-padding)] [&>button]:py-[var(--board-mindmap-control-padding)]">
      <BoardToolPopover label={t("wb.mindmap.title")} placement="right" expandOnNarrowViewport open={menuOpen} onOpenChange={value => { setMenuOpen(value); if (!value) setReparentId(null); }}
        trigger={<Button variant="ghost" data-testid="board-mindmap-menu"><Network aria-hidden style={{ width: 16, height: 16 }} className="shrink-0" />{t("wb.mindmap.title")}</Button>}>
        <div className="grid gap-1" data-board-mindmap-menu-content>
          <Button variant="ghost" className={menuRow} data-testid="board-mindmap-create-root" disabled={blocked} onClick={() => { setMenuOpen(false); void onAction({ action: 'create-root', id: crypto.randomUUID(), text: t("wb.mindmap.centralTopic"), position }); }}><Plus aria-hidden className="size-4 shrink-0" />{t("wb.mindmap.createRoot")}</Button>
          <Button variant="ghost" className={menuRow} data-testid="board-mindmap-import" disabled={blocked} onClick={() => { setError(''); setImportOpen(true); }}><ArrowUpFromLine aria-hidden className="size-4 shrink-0" />{t("wb.mindmap.importMermaid")}</Button>
          {node && tree && <div className="mt-1 grid gap-1 border-t border-border pt-2">
            <p className="break-words px-2.5 pb-1 text-12 font-medium text-muted-foreground">{node.text || t("wb.mindmap.unnamedTopic")}</p>
            {onViewText && <Button variant="ghost" className={menuRow} onClick={() => { setMenuOpen(false); onViewText(); }}>{t("wb.mindmap.viewFullText")}</Button>}
            <Button variant="ghost" className={menuRow} data-testid="board-mindmap-child" disabled={addBlocked} onClick={() => add('add-child')}><Plus aria-hidden className="size-4 shrink-0" />{t("wb.mindmap.addChild")}<kbd className={shortcutClass}>Tab</kbd></Button>
            {!isRoot && <Button variant="ghost" className={menuRow} data-testid="board-mindmap-sibling" disabled={addBlocked} onClick={() => add('add-sibling')}><Plus aria-hidden className="size-4 shrink-0" />{t("wb.mindmap.addSibling")}<kbd className={shortcutClass}>Enter</kbd></Button>}
            {onRename && <Button variant="ghost" className={menuRow} data-testid="board-mindmap-menu-rename" disabled={blocked || editing || node.locked} onClick={() => { setMenuOpen(false); onRename(node.id); }}><Pencil aria-hidden className="size-4 shrink-0" />{t("wb.mindmap.editTopic")}<kbd className={shortcutClass}>F2</kbd></Button>}
            <p className="flex items-center gap-2 px-2.5 pb-1 text-12 text-muted-foreground"><kbd className="rounded border border-border bg-muted px-1.5 font-mono">← ↑ ↓ →</kbd>{t("wb.mindmap.moveBetweenTopics")}</p>
            <Button variant="ghost" className={menuRow} data-testid="board-mindmap-collapse" disabled={treeBlocked || !childIds.length} onClick={toggleFold}><FoldIcon aria-hidden className="size-4 shrink-0" />{foldLabel}</Button>
            {onFit && <Button variant="ghost" className={menuRow} data-testid="board-mindmap-fit" onClick={() => { setMenuOpen(false); onFit(tree.root.id); }}><Focus aria-hidden className="size-4 shrink-0" />{t("wb.mindmap.fitTree")}</Button>}
            <Button variant="ghost" className={menuRow} data-testid="board-mindmap-layout" disabled={treeBlocked} onClick={() => void onAction({ action: 'layout', treeId: tree.root.id, selectedId: node.id })}><ListTree aria-hidden className="size-4 shrink-0" />{t("wb.mindmap.autoLayout")}</Button>
            {!isRoot && <>
              <Button variant="ghost" className={menuRow} data-testid="board-mindmap-reparent-toggle" aria-expanded={reparentOpen} aria-controls={reparentOpen ? 'board-mindmap-reparent-targets' : undefined} disabled={treeBlocked} onClick={() => setReparentId(reparentOpen ? null : node.id)}><GitBranch aria-hidden className="size-4 shrink-0" />{t("wb.mindmap.reparentTo")}<ChevronDown aria-hidden className={`ml-auto size-4 shrink-0 ${reparentOpen ? 'rotate-180' : ''}`} /></Button>
              {reparentOpen && <div id="board-mindmap-reparent-targets" data-testid="board-mindmap-reparent-targets" role="group" aria-label={t("wb.mindmap.reparentTargetsAria")} className="ml-4 grid max-h-60 gap-1 overflow-auto border-l border-border pl-2">
                {!reparentTargets.length && <p className="px-2 py-1 text-12 text-muted-foreground">{t("wb.mindmap.noReparentTargets")}</p>}
                {reparentTargets.map(candidate => <Button key={candidate.id} variant="ghost" className={menuRow} data-testid={`board-mindmap-reparent-${candidate.id}`} disabled={treeBlocked} onClick={() => { void onAction({ action: 'reparent', nodeId: node.id, newParentId: candidate.id }).then(accepted => { if (accepted) setReparentId(null); }); }}>{candidate.text || t("wb.mindmap.unnamedTopic")}</Button>)}
              </div>}
            </>}
            <div className="mt-1 grid gap-1 border-t border-border pt-1">
              <Button variant="ghost" className={menuRow} data-testid="board-mindmap-export" onClick={() => { setCopyStatus(''); setSourceText(boardMindmapSource(objects, tree.root.id)); setSourceOpen(true); }}><ArrowDownToLine aria-hidden className="size-4 shrink-0" />{t("wb.mindmap.exportMermaid")}</Button>
              <Button variant="ghost" className={`${menuRow} text-destructive`} data-testid="board-mindmap-delete" disabled={treeBlocked} onClick={() => void onAction({ action: 'delete-subtree', nodeId: node.id })}><Trash2 aria-hidden className="size-4 shrink-0" />{isRoot ? t("wb.mindmap.deleteTree") : t("wb.mindmap.deleteBranch")}</Button>
            </div>
          </div>}
        </div>
      </BoardToolPopover>
      {busy && <span className="px-2 text-12 text-muted-foreground" role="status">{t("wb.mindmap.saving")}</span>}
    </div>
    {node && tree && topicToolbar && <div data-testid="board-mindmap-topic-toolbar" data-board-selection-toolbar role="group" aria-label={t("wb.mindmap.topicActionsAria")}
      ref={topicToolbar.ref as RefObject<HTMLDivElement>} style={topicToolbar.style}
      className="absolute z-30 flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1 shadow-md">
      <Button variant="ghost" className={quickButton} data-testid="board-mindmap-quick-child" disabled={addBlocked} aria-keyshortcuts="Tab" title={t("wb.mindmap.quickChildTitle")} onClick={() => add('add-child')}><Plus aria-hidden className="size-4" />{t("wb.mindmap.quickChild")}</Button>
      {!isRoot && <Button variant="ghost" className={quickButton} data-testid="board-mindmap-quick-sibling" disabled={addBlocked} aria-keyshortcuts="Enter" title={t("wb.mindmap.quickSiblingTitle")} onClick={() => add('add-sibling')}>{t("wb.mindmap.quickSibling")}</Button>}
      {onRename && <Button variant="ghost" className="size-11" data-testid="board-mindmap-rename" disabled={blocked || editing || node.locked} aria-label={t("wb.mindmap.editTopic")} aria-keyshortcuts="F2" title={t("wb.mindmap.editTopicTitle")} onClick={() => onRename(node.id)}><Pencil aria-hidden className="size-4" /></Button>}
      {!!childIds.length && <Button variant="ghost" className={quickButton} data-testid="board-mindmap-quick-collapse" disabled={treeBlocked} aria-label={foldLabel} aria-expanded={!collapsed} title={foldLabel} onClick={toggleFold}><FoldIcon aria-hidden className="size-4" />{collapsed && hiddenCount}</Button>}
    </div>}
    <Dialog open={sourceOpen} onOpenChange={setSourceOpen}>
      <DialogContent>
        <DialogTitle>{t("wb.mindmap.exportMermaid")}</DialogTitle>
        <DialogDescription>{t("wb.mindmap.exportDesc")}</DialogDescription>
        <Textarea data-testid="board-mindmap-source" aria-label={t("wb.mindmap.mermaidSourceAria")} className="max-h-[50dvh] font-mono" readOnly value={sourceText} rows={12} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span role="status" className="text-12 text-muted-foreground">{copyStatus}</span>
          <Button variant="primary" disabled={!sourceText} onClick={async () => {
            try { await navigator.clipboard.writeText(sourceText); setCopyStatus(t("wb.mindmap.copied")); }
            catch { setCopyStatus(t("wb.mindmap.copyFailed")); }
          }}>{t("wb.mindmap.copySource")}</Button>
        </div>
      </DialogContent>
    </Dialog>
    <Dialog open={importOpen} onOpenChange={value => { if (!parsing) setImportOpen(value); }}>
      <DialogContent>
        <DialogTitle>{t("wb.mindmap.importTitle")}</DialogTitle>
        <DialogDescription>{t("wb.mindmap.importDesc")}</DialogDescription>
        <Textarea data-testid="board-mindmap-import-source" aria-label={t("wb.mindmap.importSourceAria")} className="max-h-[50dvh] font-mono" value={source} onChange={event => { setSource(event.target.value); setError(''); }} rows={10} />
        {error && <p role="alert" className="text-13 text-destructive">{error}</p>}
        <Button data-testid="board-mindmap-import-apply" disabled={blocked || !source.trim()} onClick={() => void importMap()}>{parsing ? t("wb.mindmap.importing") : t("wb.mindmap.importBtn")}</Button>
      </DialogContent>
    </Dialog>
  </>;
}
