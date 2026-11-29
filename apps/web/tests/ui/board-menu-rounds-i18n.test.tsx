import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider, useI18n } from '@/lib/i18n/provider';
import { BoardConnectorToolbar } from '@/components/whiteboard/board-connector-toolbar';
import { BoardImportPanel } from '@/components/whiteboard/board-import-panel';
import { BoardShareDialog } from '@/components/whiteboard/board-share-dialog';
import type { ConnectorRelationship } from '@repo/whiteboard-core';

const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/api-client', async original => ({ ...await original<typeof import('@/lib/api-client')>(), apiRequest: api.request }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); api.request.mockReset(); });

function SwitchLocale() {
  const { locale, setLocale } = useI18n();
  return <button onClick={() => setLocale(locale === 'en' ? 'zh-CN' : 'en')}>Switch locale</button>;
}

it('shows English connector actions and shortcut hints', () => {
  const relationship: ConnectorRelationship = {from:'a',to:'b',fromAnchor:'right',toAnchor:'left',type:'straight',startStyle:'none',endStyle:'arrow',lineStyle:'solid',label:'',semanticRelation:''};
  render(<I18nProvider initialLocale="en"><BoardConnectorToolbar relationship={relationship} color="#18181B" disabled={false} onRelationshipChange={vi.fn()} onColorChange={vi.fn()}/></I18nProvider>);
  fireEvent.click(screen.getByTestId('board-connector-endpoints-open'));
  expect(screen.getByRole('button', {name:'Swap endpoint styles'})).toBeEnabled();
  fireEvent.click(screen.getByTestId('board-connector-label-open'));
  expect(screen.getByRole('button', {name:'Save connector label'})).toHaveAttribute('title', 'Save connector label (Ctrl / ⌘ + Enter)');
});

it('retranslates a cleared import file while retaining its original name', () => {
  render(<I18nProvider initialLocale="en"><SwitchLocale/><BoardImportPanel boardId="board" expectedEpoch={1} onClose={vi.fn()}/></I18nProvider>);
  expect(screen.getByRole('status')).toHaveTextContent('Choose an export file');
  fireEvent.change(screen.getByTestId('board-import-file'), {target:{files:[new File(['one'], '我的笔记.csv')]}});
  fireEvent.change(screen.getByTestId('board-import-source'), {target:{value:'workspacex'}});
  expect(screen.getByRole('status')).toHaveTextContent('Cleared 我的笔记.csv.');
  expect(screen.getByRole('status')).toHaveTextContent('extensions for this source: .json');
  fireEvent.click(screen.getByText('Switch locale'));
  expect(screen.getByRole('status')).toHaveTextContent('已清除 我的笔记.csv。当前来源支持 .json');
  expect(screen.getByTestId('board-import-submit')).toBeDisabled();
});

it('labels generating a new link separately from copying the current link in English', async () => {
  api.request.mockResolvedValue({token:'sample',expiresAt:new Date(Date.now()+86_400_000).toISOString()});
  render(<I18nProvider initialLocale="en"><BoardShareDialog boardId="board" canManage/></I18nProvider>);
  fireEvent.click(screen.getByTestId('board-share-open'));
  fireEvent.click(screen.getByRole('button', {name:'Generate and copy link'}));
  expect(await screen.findByRole('button', {name:'Copy current link'})).toBeEnabled();
  expect(screen.getByRole('button', {name:'Generate and copy a new link'})).toBeEnabled();
  expect(api.request).toHaveBeenCalledTimes(1);
});
