import { fireEvent, render, screen, within } from '@testing-library/react';
import type { WhiteboardObject } from '@repo/contracts/whiteboard-document';
import { afterEach, expect, it, vi } from 'vitest';
import { BoardDiagramSourceExport } from '../../components/whiteboard/board-diagram-source-export';

function diagram(id: string, text: string): WhiteboardObject {
  return {
    id, schemaVersion: 1, kind: 'sticky', text, geometry: { x: 0, y: 0, width: 100, height: 100, rotation: 0 },
    style: {}, parentId: null, orderKey: id,
    extensionData: { content: { type: 'artifact', artifactId: id, diagramKind: 'flowchart',
      originalKind: 'node', originalStyle: { shape: 'rect' }, sourceId: 'A' } },
  };
}

afterEach(() => vi.restoreAllMocks());

it('exports the chosen diagram and clears its feedback when another source is selected', () => {
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementationOnce(() => { throw new Error('download disabled'); })
    .mockImplementation(() => {});
  render(<BoardDiagramSourceExport objects={[diagram('one', 'First'), diagram('two', 'Second')]}/>);
  fireEvent.click(screen.getByRole('button', { name: '导出图形源码…' }));
  const dialog = within(screen.getByRole('dialog', { name: '导出图形源码' }));
  expect((dialog.getByRole('textbox', { name: '源码预览' }) as HTMLTextAreaElement).value).toContain('First');
  const button = dialog.getByRole('button', { name: '下载 Markdown 源码' });
  fireEvent.click(button);
  expect(dialog.getByRole('alert')).toHaveTextContent('从预览中复制源码');
  fireEvent.click(button);
  expect(download).toHaveBeenCalledTimes(2);
  expect(dialog.queryByRole('alert')).toBeNull();
  expect(dialog.getByRole('status')).toHaveTextContent('diagram-one.md');
  fireEvent.change(dialog.getByRole('combobox', { name: '源图形' }), { target: { value: 'two' } });
  expect(dialog.getByRole('status')).toBeEmptyDOMElement();
  expect((dialog.getByRole('textbox', { name: '源码预览' }) as HTMLTextAreaElement).value).toContain('Second');
});

it('copies the current diagram and selects its preview if clipboard access is denied', async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  try {
    render(<BoardDiagramSourceExport objects={[diagram('one', 'First'), diagram('two', 'Second')]}/>);
    fireEvent.click(screen.getByRole('button', { name: '导出图形源码…' }));
    const dialog = within(screen.getByRole('dialog', { name: '导出图形源码' }));
    fireEvent.change(dialog.getByRole('combobox', { name: '源图形' }), { target: { value: 'two' } });
    const textarea = dialog.getByRole('textbox', { name: '源码预览' }) as HTMLTextAreaElement;
    const button = dialog.getByRole('button', { name: '复制 Markdown 源码' });
    fireEvent.click(button);
    expect(await dialog.findByText('Markdown 源码已复制。')).toBeVisible();
    expect(writeText).toHaveBeenCalledWith(textarea.value);
    expect(textarea.value).toContain('Second');
    fireEvent.click(button);
    expect(await dialog.findByRole('alert')).toHaveTextContent('已选中源码');
    expect(textarea).toHaveFocus();
    expect(textarea.selectionStart).toBe(0);
    expect(textarea.selectionEnd).toBe(textarea.value.length);
  } finally {
    vi.unstubAllGlobals();
  }
});
