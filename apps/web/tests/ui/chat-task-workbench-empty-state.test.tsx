import * as React from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {ConversationContext,TaskWorkbenchEmptyState} from '@/components/chat/chat-task-workbench-empty-state';
import {ChatEntryContext} from '@/components/chat/chat-entry-layout';
afterEach(cleanup);
it('offers four real templates and fills the selected goal once without sending',()=>{
 const choose=vi.fn();render(<TaskWorkbenchEmptyState onUseTemplate={choose} materialsCount={0} skillsCount={0}/>);
 expect(screen.getAllByRole('button')).toHaveLength(4);expect(choose).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'调研市场并产出带来源的报告'}));
 expect(choose).toHaveBeenCalledTimes(1);expect(choose).toHaveBeenCalledWith('帮我调研一下当前市场情况，产出一份带引用来源的调研报告。');
});
it('shows actual context values, project scope and the supplied briefing',()=>{
 const {rerender}=render(<TaskWorkbenchEmptyState onUseTemplate={()=>{}} materialsCount={3} skillsCount={2} briefing={<aside>接着上次的研究</aside>} inProject/>);
 expect(screen.getByTestId('chat-task-workbench-context-chip-materials').textContent).toBe('材料 3');
 expect(screen.getByTestId('chat-task-workbench-context-chip-materials').getAttribute('data-source')).toBe('live');
 expect(screen.getByTestId('chat-task-workbench-context-chip-skills').textContent).toBe('技能 2');
 expect(screen.getByTestId('chat-task-workbench-context-chip-project').textContent).toBe('范围 · 项目');
 expect(screen.getByText('接着上次的研究')).toBeTruthy();
 rerender(<TaskWorkbenchEmptyState onUseTemplate={()=>{}} materialsCount={0} skillsCount={0}/>);
 expect(screen.getByTestId('chat-task-workbench-context-chip-project').textContent).toBe('范围 · 个人');
 expect(screen.getByTestId('chat-task-workbench-context-chip-materials').textContent).toBe('材料 0');
 expect(screen.queryByText('接着上次的研究')).toBeNull();
});

it('never substitutes a previous answer’s memory details when the latest turn has no citations', () => {
  const earlier = vi.fn();
  const latest = vi.fn();
  function Conversation({ loaded }: { loaded: boolean }) {
    const [title, setTitle] = React.useState<HTMLDivElement | null>(null);
    return (
      <ChatEntryContext.Provider value={{ title, sidebar: null, showConversation: vi.fn() }}>
        <div data-testid="copilotkit-v2-thread-topbar"><div ref={setTitle} /></div>
        <div data-testid="copilotkit-v2-messages">
          <div data-testid="kg-answer-footer">
            <button data-testid="kg-why-recall-toggle" aria-expanded="false" onClick={earlier} />
          </div>
          <div data-chat-latest="true">
            最新回答
            {loaded && <div data-testid="kg-answer-footer">
              <button data-testid="kg-why-recall-toggle" aria-expanded="false" onClick={latest}>本轮详情</button>
            </div>}
          </div>
        </div>
        <ConversationContext inHeader inProject={false} materialsCount={0} skillsCount={0} />
      </ChatEntryContext.Provider>
    );
  }
  const {rerender} = render(<Conversation loaded={false} />);
  const jump = screen.getByRole('button', { name: '查看最近一轮记忆引用' });
  screen.getByTestId('kg-answer-footer').scrollIntoView = vi.fn();
  fireEvent.click(jump);
  expect(earlier).not.toHaveBeenCalled();
  expect(screen.getByRole('status').textContent).toBe('此轮没有可展示的记忆引用');

  // The current answer’s footer can arrive asynchronously after its text.
  rerender(<Conversation loaded />);
  const toggle = screen.getByRole('button', { name: '本轮详情' });
  const footer = toggle.closest<HTMLElement>('[data-testid="kg-answer-footer"]')!;
  footer.scrollIntoView = vi.fn();
  fireEvent.click(jump);
  expect(earlier).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(toggle);
  expect(footer.scrollIntoView).toHaveBeenCalledOnce();
  expect(screen.queryByRole('status')).toBeNull();
});
