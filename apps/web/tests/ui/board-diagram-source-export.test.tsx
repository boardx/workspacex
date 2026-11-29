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
