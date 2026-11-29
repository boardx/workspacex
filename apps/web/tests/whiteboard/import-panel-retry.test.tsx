import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { afterEach,expect,it,vi } from 'vitest';
import { BoardImportPanel } from '../../components/whiteboard/board-import-panel';
const mocks=vi.hoisted(()=>({upload:vi.fn(),preflight:vi.fn(),execute:vi.fn(),portable:vi.fn(),exportPortable:vi.fn()}));
vi.mock('../../lib/live-whiteboard-import',()=>({uploadWhiteboardImport:mocks.upload,preflightWhiteboardImport:mocks.preflight,executeWhiteboardImport:mocks.execute,importPortableBoard:mocks.portable,exportPortableBoard:mocks.exportPortable}));
afterEach(()=>{cleanup();vi.resetAllMocks();vi.unstubAllGlobals();});
it('reuses the same write identity and epoch after an ambiguous network failure',async()=>{
 let n=0;vi.stubGlobal('crypto',{randomUUID:()=>`id-${++n}`,subtle:{digest:async()=>new ArrayBuffer(32)}});
 const report={importId:'import',counts:{accepted:1},items:[],issues:[],executable:true};
 mocks.upload.mockResolvedValue({importId:'import'});mocks.preflight.mockResolvedValue(report);mocks.execute.mockRejectedValueOnce(new Error('network lost')).mockResolvedValueOnce({report});
 const {rerender}=render(<BoardImportPanel boardId="board" expectedEpoch={2} onClose={()=>{}}/>);
 const file=new File(['{}'],'board.json');Object.defineProperty(file,'arrayBuffer',{value:async()=>new ArrayBuffer(2)});
 fireEvent.change(screen.getByTestId('board-import-file'),{target:{files:[file]}});
 fireEvent.click(screen.getByTestId('board-import-submit'));
 await waitFor(()=>expect(screen.getByRole('alert').textContent).toBe('network lost'));
 rerender(<BoardImportPanel boardId="board" expectedEpoch={3} onClose={()=>{}}/>);
 fireEvent.click(screen.getByTestId('board-import-submit'));
 await waitFor(()=>expect(mocks.execute).toHaveBeenCalledTimes(2));
 expect(mocks.execute.mock.calls[1]).toEqual(mocks.execute.mock.calls[0]);
 expect(mocks.execute.mock.calls[1]?.[3]).toBe(2);
 expect(mocks.upload.mock.calls[1]?.[1].requestId).toBe(mocks.upload.mock.calls[0]?.[1].requestId);
 expect(mocks.preflight.mock.calls[1]).toEqual(mocks.preflight.mock.calls[0]);
});
it('shows the all-or-nothing limit report without executing and labels RTB unsupported',async()=>{
 vi.stubGlobal('crypto',{randomUUID:()=> 'id',subtle:{digest:async()=>new ArrayBuffer(32)}});
 mocks.upload.mockResolvedValue({importId:'import'});mocks.preflight.mockResolvedValue({importId:'import',counts:{accepted:0},items:[],issues:[{code:'OBJECT_LIMIT',detail:'201 objects rejected; nothing imported'}],executable:false});
 render(<BoardImportPanel boardId="board" expectedEpoch={1} onClose={()=>{}}/>);
 expect(screen.getByText(/不支持 RTB/)).toBeTruthy();
 const file=new File(['{}'],'board.json');Object.defineProperty(file,'arrayBuffer',{value:async()=>new ArrayBuffer(2)});
 fireEvent.change(screen.getByTestId('board-import-file'),{target:{files:[file]}});fireEvent.click(screen.getByTestId('board-import-submit'));
 await screen.findByText('201 objects rejected; nothing imported');expect(mocks.execute).not.toHaveBeenCalled();
});

it('retries a portable package with the same identity without entering vendor conversion',async()=>{
 let n=0;vi.stubGlobal('crypto',{randomUUID:()=>`id-${++n}`,subtle:{digest:async()=>new ArrayBuffer(32)}});
 mocks.portable.mockRejectedValueOnce(new Error('ack lost')).mockResolvedValueOnce({objectCount:401,assetCount:1});
 const {rerender}=render(<BoardImportPanel boardId="target" expectedEpoch={2} onClose={()=>{}}/>);
 fireEvent.change(screen.getByTestId('board-import-source'),{target:{value:'workspacex'}});
 const file=new File(['{}'],'board.board.json');Object.defineProperty(file,'arrayBuffer',{value:async()=>new ArrayBuffer(2)});
 fireEvent.change(screen.getByTestId('board-import-file'),{target:{files:[file]}});fireEvent.click(screen.getByTestId('board-import-submit'));
 await screen.findByText('ack lost');rerender(<BoardImportPanel boardId="target" expectedEpoch={3} onClose={()=>{}}/>);fireEvent.click(screen.getByTestId('board-import-submit'));
 await screen.findByText('导入完成 · 401 个对象 · 1 张图片');expect(mocks.portable.mock.calls[1]).toEqual(mocks.portable.mock.calls[0]);expect(mocks.upload).not.toHaveBeenCalled();expect(mocks.execute).not.toHaveBeenCalled();
});

it('rejects RTB immediately and clears stale feedback when a supported file is chosen', () => {
 render(<BoardImportPanel boardId="board" expectedEpoch={1} onClose={() => {}}/>);
 const picker = screen.getByTestId('board-import-file');
 fireEvent.change(picker, {target:{files:[new File(['rtb'], 'backup.RTB')]}});
 expect(screen.getByRole('alert')).toHaveTextContent('不支持 Miro RTB');
 expect(screen.getByTestId('board-import-submit')).toBeDisabled();
 fireEvent.change(picker, {target:{files:[new File(['{}'], 'export.json')]}});
 expect(screen.queryByRole('alert')).toBeNull();
 expect(screen.getByTestId('board-import-submit')).toBeEnabled();
 expect(screen.getByRole('status')).toHaveTextContent('export.json');
});

it('keeps file and provider fixed during the pending import and releases them on failure', async () => {
 let reject!: (error: Error) => void;
 mocks.portable.mockImplementation(() => new Promise((_, fail) => { reject = fail; }));
 vi.stubGlobal('crypto',{randomUUID:()=> 'id',subtle:{digest:async()=>new ArrayBuffer(32)}});
 render(<BoardImportPanel boardId="board" expectedEpoch={1} onClose={() => {}}/>);
 const source = screen.getByTestId('board-import-source'), picker = screen.getByTestId('board-import-file');
 fireEvent.change(source, {target:{value:'workspacex'}});
 const file=new File(['{}'],'board.json');Object.defineProperty(file,'arrayBuffer',{value:async()=>new ArrayBuffer(2)});
 fireEvent.change(picker, {target:{files:[file]}});
 const submit = screen.getByTestId('board-import-submit');
 submit.focus();
 fireEvent.click(submit);
 await waitFor(() => expect(mocks.portable).toHaveBeenCalledOnce());
 expect(source).toBeDisabled();
 expect(picker).toBeDisabled();
 submit.blur();
 reject(new Error('connection lost'));
 await screen.findByText('connection lost');
 expect(source).toBeEnabled();
 expect(picker).toBeEnabled();
 expect(submit).toHaveFocus();
});

it('clears incompatible files on source changes and keeps compatible JSON in both directions', () => {
 render(<BoardImportPanel boardId="b" expectedEpoch={1} onClose={()=>{}}/>);
 const picker = screen.getByTestId('board-import-file'), source = screen.getByTestId('board-import-source');
 const submit = screen.getByTestId('board-import-submit');
 fireEvent.change(picker, {target:{files:[new File(['a'], 'notes.csv')]}});
 fireEvent.change(source, {target:{value:'workspacex'}});
 expect(submit).toBeDisabled();
 expect(screen.getByRole('status')).toHaveTextContent('已清除 notes.csv。当前来源支持 .json');
 fireEvent.change(picker, {target:{files:[new File(['{}'], 'board.JSON')]}});
 for (const value of ['mural', 'workspacex']) {
   fireEvent.change(source, {target:{value}});
   expect(screen.getByRole('status')).toHaveTextContent('board.JSON');
   expect(submit).toBeEnabled();
 }
 fireEvent.change(picker, {target:{files:[new File(['a'], 'notes.csv')]}});
 expect(submit).toBeDisabled();
 fireEvent.change(source, {target:{value:'miro'}});
 expect(screen.getByRole('status')).toHaveTextContent('notes.csv');
 expect(submit).toBeEnabled();
});

it('connects the file picker to guidance for only the current source', () => {
  render(<BoardImportPanel boardId="board" expectedEpoch={1} onClose={() => {}} />);
  const picker = screen.getByTestId('board-import-file');
  const source = screen.getByTestId('board-import-source');
  expect(picker).toHaveAccessibleDescription(/Miro REST/);
  expect(picker).not.toHaveAccessibleDescription(/Mural REST/);
  fireEvent.change(source, { target: { value: 'mural' } });
  expect(picker).toHaveAccessibleDescription(/Mural REST/);
  expect(picker).not.toHaveAccessibleDescription(/Miro REST/);
  fireEvent.change(source, { target: { value: 'workspacex' } });
  expect(picker).toHaveAccessibleDescription(/WorkspaceX 可移植包/);
  expect(picker).toHaveAttribute('accept', '.json');
});
