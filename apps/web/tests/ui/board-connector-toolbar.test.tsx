import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {ConnectorRelationship} from '@repo/whiteboard-core';
import {WHITEBOARD_CONNECTOR_LIMITS} from '@repo/contracts/whiteboard-document';
import {BoardConnectorToolbar} from '@/components/whiteboard/board-connector-toolbar';
beforeEach(()=>{vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({left:100,top:400,bottom:444,right:144,x:100,y:400,width:44,height:44,toJSON:()=>({})});});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it('anchors connector inspectors above their own trigger instead of the fixed side panel',()=>{
 mount();vi.spyOn(screen.getByTestId('board-connector-width-open'),'getBoundingClientRect').mockReturnValue({left:100,top:400,bottom:444,right:144,x:100,y:400,width:44,height:44,toJSON:()=>({})});fireEvent.click(screen.getByTestId('board-connector-width-open'));
 expect(screen.getByRole('dialog')).toHaveAttribute('data-board-popover-placement','above');
 expect(screen.getByRole('dialog')).toHaveStyle({transform:'translateY(-100%)'});
});
it.each([{top:90,side:'below'},{top:220.5,side:'above'}] as const)('keeps a trigger at $top adjacent and visible on $side',({top,side})=>{
 mount();const trigger=screen.getByTestId('board-connector-width-open');vi.spyOn(trigger,'getBoundingClientRect').mockReturnValue({left:100,top,bottom:top+44,right:144,x:100,y:top,width:44,height:44,toJSON:()=>({})});fireEvent.click(trigger);
 const dialog=screen.getByRole('dialog');expect(dialog).toHaveAttribute('data-board-popover-preferred-placement','above');expect(dialog).toHaveAttribute('data-board-popover-placement',side);
 const expectedTop=side==='above'?top-8:top+44+8;
 const availableHeight=side==='above'?top-80:window.innerHeight-expectedTop-16;
 expect(dialog).toHaveStyle({left:'100px',top:`${expectedTop}px`,maxHeight:`${availableHeight}px`});
 if(side==='above')expect(dialog).toHaveStyle({transform:'translateY(-100%)'});else expect(dialog.style.transform).toBe('');
 expect(availableHeight).toBeGreaterThan(80);expect(dialog).toBeVisible();expect(dialog.className).toContain('overflow-y-auto');
});
it('clamps the inspector within the viewport and follows trigger movement without changing content',async()=>{
 const{change}=mount();const trigger=screen.getByTestId('board-connector-width-open');
 let left=1400,top=500;const measure=vi.spyOn(trigger,'getBoundingClientRect').mockImplementation(()=>({left,top,right:left+44,bottom:top+44,width:44,height:44,x:left,y:top,toJSON:()=>({})}));
 fireEvent.click(trigger);const panel=screen.getByRole('dialog');
 expect(panel).toHaveStyle({left:`${Math.max(16,window.innerWidth-336)}px`,top:'492px',maxHeight:'420px'});
 left=100;top=400;fireEvent(window,new Event('resize'));
 await waitFor(()=>expect(panel).toHaveStyle({left:'100px',top:'392px',maxHeight:'320px'}));expect(change).not.toHaveBeenCalled();measure.mockRestore();
});
const relationship:ConnectorRelationship={from:'a',to:'b',fromAnchor:'right',toAnchor:'left',type:'straight',startStyle:'none',endStyle:'arrow',lineStyle:'solid',label:'before',semanticRelation:''};
const mount=(disabled=false)=>{const change=vi.fn(),color=vi.fn();render(<BoardConnectorToolbar relationship={relationship} color="#123456" disabled={disabled} onRelationshipChange={change} onColorChange={color}/>);return{change,color};};
it('shows canonical weight visually and dispatches a single preset command',()=>{
 const change=vi.fn(),props={relationship,color:'#123456',disabled:false,onRelationshipChange:change,onColorChange:vi.fn()};const view=render(<BoardConnectorToolbar {...props}/>);
 const trigger=screen.getByTestId('board-connector-width-open');expect(trigger.textContent).toBe('');expect(trigger.querySelector('.lucide-minus')).toHaveAttribute('stroke-width','2');
 fireEvent.click(trigger);expect(screen.queryByRole('spinbutton')).toBeNull();expect(screen.getByTestId('board-connector-width-2')).toHaveAttribute('aria-pressed','true');
 fireEvent.click(screen.getByTestId('board-connector-width-4'));expect(change).toHaveBeenCalledOnce();expect(change).toHaveBeenCalledWith({strokeWidth:4});
 view.rerender(<BoardConnectorToolbar {...props} relationship={{...relationship,strokeWidth:4}}/>);expect(screen.getByTestId('board-connector-width-4')).toHaveAttribute('aria-pressed','true');
 fireEvent.click(screen.getByTestId('board-connector-width-4'));expect(change).toHaveBeenCalledOnce();
});
it('keeps all primary icon controls in one row and width editing out of the primary row',()=>{
 mount();expect(screen.getByRole('toolbar')).toHaveClass('flex-nowrap');expect(screen.queryByTestId('board-connector-width')).toBeNull();expect(screen.getByTestId('board-connector-width-open')).toHaveAttribute('title','连接线粗细');
});
it('preserves a dirty multiline label after a remote label change and refuses silent overwrite',()=>{
 const change=vi.fn(),props={relationship,color:'#123456',disabled:false,onRelationshipChange:change,onColorChange:vi.fn()};
 const view=render(<BoardConnectorToolbar {...props}/>);fireEvent.click(screen.getByTestId('board-connector-label-open'));
 fireEvent.change(screen.getByTestId('board-connector-label'),{target:{value:'local\ndraft'}});
 view.rerender(<BoardConnectorToolbar {...props} relationship={{...relationship,label:'remote'}}/>);
 expect(screen.getByTestId('board-connector-label')).toHaveValue('local\ndraft');fireEvent.click(screen.getByTestId('board-connector-label-save'));expect(change).not.toHaveBeenCalled();expect(screen.getByRole('alert')).toBeVisible();
});
it('does not reset an IME draft on composing Escape and rejects over-limit labels without truncation',()=>{
 const{change}=mount();fireEvent.click(screen.getByTestId('board-connector-label-open'));const input=screen.getByTestId('board-connector-label');
 fireEvent.change(input,{target:{value:'输入草稿'}});fireEvent.keyDown(input,{key:'Escape',isComposing:true});expect(input).toHaveValue('输入草稿');
 const tooLong='x'.repeat(1001);fireEvent.change(input,{target:{value:tooLong}});fireEvent.click(screen.getByTestId('board-connector-label-save'));expect(change).not.toHaveBeenCalled();expect(input).toHaveValue(tooLong);expect(screen.getByRole('alert')).toBeVisible();
});
it('edits independent tips and line pattern through actual previews',()=>{
 const{change}=mount();fireEvent.click(screen.getByTestId('board-connector-endpoints-open'));
 fireEvent.click(screen.getByTestId('board-connector-start-diamond'));expect(change).toHaveBeenLastCalledWith({startStyle:'diamond'});
 fireEvent.click(screen.getByTestId('board-connector-end-circle'));expect(change).toHaveBeenLastCalledWith({endStyle:'circle'});
 fireEvent.click(screen.getByTestId('board-connector-pattern-open'));fireEvent.click(screen.getByTestId('board-connector-pattern-dotted'));expect(change).toHaveBeenLastCalledWith({lineStyle:'dotted'});
 expect(screen.getByTestId('board-connector-pattern-dotted').querySelector('[data-connector-line-preview]')).toHaveStyle({borderTopStyle:'dotted'});
});
it('uses distinct horizontal line and combined endpoint icons without duplicate primary entrances',()=>{
 mount();expect(screen.queryByTestId('board-connector-start-open')).toBeNull();expect(screen.queryByTestId('board-connector-end-open')).toBeNull();
 expect(screen.getByTestId('board-connector-endpoints-open').querySelector('.lucide-arrow-left-right')).not.toBeNull();
 expect(screen.getByTestId('board-connector-pattern-open').querySelector('[data-connector-line-preview]')).toHaveStyle({borderTopStyle:'solid'});
 fireEvent.click(screen.getByTestId('board-connector-pattern-open'));
 for(const style of ['solid','dashed','dotted'])expect(screen.getByTestId(`board-connector-pattern-${style}`).querySelector('[data-connector-line-preview]')).toHaveStyle({borderTopStyle:style});
});
it('disables both endpoint groups after permission is revoked while their shared menu is open',()=>{
 const change=vi.fn(),props={relationship,color:'#123456',disabled:false,onRelationshipChange:change,onColorChange:vi.fn()};const view=render(<BoardConnectorToolbar {...props}/>);
 fireEvent.click(screen.getByTestId('board-connector-endpoints-open'));
 expect(screen.getByRole('group',{name:'连接起点'})).toBeVisible();expect(screen.getByRole('group',{name:'连接终点'})).toBeVisible();
 view.rerender(<BoardConnectorToolbar {...props} disabled/>);
 for(const end of ['start','end'])for(const tip of ['none','arrow','circle','diamond']){const button=screen.getByTestId(`board-connector-${end}-${tip}`);expect(button).toBeDisabled();fireEvent.click(button);}
 expect(change).not.toHaveBeenCalled();
});
it('commits multiline label once explicitly rather than creating history per keystroke',()=>{
 const{change,color}=mount();fireEvent.click(screen.getByTestId('board-connector-color-open'));fireEvent.change(screen.getByLabelText('连接线颜色自定义'),{target:{value:'#abcdef'}});expect(color).toHaveBeenCalledWith('#ABCDEF');
 fireEvent.click(screen.getByTestId('board-connector-label-open'));fireEvent.change(screen.getByTestId('board-connector-label'),{target:{value:'one\ntwo'}});expect(change).not.toHaveBeenCalled();
 fireEvent.click(screen.getByTestId('board-connector-label-save'));expect(change).toHaveBeenCalledOnce();expect(change).toHaveBeenCalledWith({label:'one\ntwo'});
});
it('disables every mutating toolbar entrance',()=>{const{change,color}=mount(true);for(const button of screen.getByRole('toolbar').querySelectorAll('button'))expect(button).toBeDisabled();expect(screen.getByTestId('board-connector-color-open')).toBeDisabled();expect(change).not.toHaveBeenCalled();expect(color).not.toHaveBeenCalled();});
it('clears old controls when path kind changes and explicitly centers a label on arc length',()=>{
 const{change}=mount();fireEvent.click(screen.getByTestId('board-connector-path-open'));fireEvent.click(screen.getByTestId('board-connector-curve'));expect(change).toHaveBeenCalledWith({type:'curve',route:undefined});
 fireEvent.click(screen.getByTestId('board-connector-label-open'));fireEvent.click(screen.getByTestId('board-connector-label-center'));expect(change).toHaveBeenLastCalledWith({labelPosition:{t:.5,normalOffset:0}});
});
it('drops uncommitted drafts after permission becomes readonly without emitting mutations',()=>{
 const change=vi.fn(),props={relationship,color:'#123456',disabled:false,onRelationshipChange:change,onColorChange:vi.fn()};
 const view=render(<BoardConnectorToolbar {...props}/>);

 fireEvent.click(screen.getByTestId('board-connector-label-open'));fireEvent.change(screen.getByTestId('board-connector-label'),{target:{value:'draft'}});
 view.rerender(<BoardConnectorToolbar {...props} disabled/>);
 fireEvent.click(screen.getByTestId('board-connector-label-save'));
 expect(screen.getByTestId('board-connector-label')).toBeDisabled();expect(screen.getByTestId('board-connector-width-open')).toBeDisabled();expect(change).not.toHaveBeenCalled();
});
it.each([WHITEBOARD_CONNECTOR_LIMITS.strokeWidthMin,WHITEBOARD_CONNECTOR_LIMITS.strokeWidthMax])('accepts canonical width boundary %s exactly once',value=>{
 const{change}=mount();fireEvent.click(screen.getByTestId('board-connector-width-open'));fireEvent.click(screen.getByTestId(`board-connector-width-${value}`));expect(change).toHaveBeenCalledOnce();expect(change).toHaveBeenCalledWith({strokeWidth:value});
});
it('emits a single type-and-route patch without rewriting endpoints, width or label position',()=>{
 const change=vi.fn(),custom:ConnectorRelationship={...relationship,type:'curve',strokeWidth:8,route:{kind:'curve',startOffset:{x:30,y:40},endOffset:{x:-30,y:-40}},labelPosition:{t:.3,normalOffset:12}};
 render(<BoardConnectorToolbar relationship={custom} color="#123456" disabled={false} onRelationshipChange={change} onColorChange={vi.fn()}/>);
 fireEvent.click(screen.getByTestId('board-connector-path-open'));fireEvent.click(screen.getByTestId('board-connector-elbow'));
 expect(change).toHaveBeenCalledOnce();expect(change).toHaveBeenCalledWith({type:'elbow',route:undefined});
 expect(custom.route).toEqual({kind:'curve',startOffset:{x:30,y:40},endOffset:{x:-30,y:-40}});
});

it('switches regular straight and elbow paths directly without offering to reset a custom route', () => {
  const change = vi.fn();
  const props = { relationship, color: '#123456', disabled: false, onRelationshipChange: change, onColorChange: vi.fn() };
  const view = render(<BoardConnectorToolbar {...props} />);
  fireEvent.click(screen.getByRole('button', { name: '改为折线' }));
  expect(change).toHaveBeenCalledOnce();
  expect(change).toHaveBeenCalledWith({ type: 'elbow', route: undefined });
  view.rerender(<BoardConnectorToolbar {...props} relationship={{ ...relationship, type: 'elbow' }} disabled />);
  expect(screen.getByRole('button', { name: '改为直线' })).toBeDisabled();
  view.rerender(<BoardConnectorToolbar {...props} relationship={{
    ...relationship, type: 'curve',
    route: { kind: 'curve', startOffset: { x: 30, y: 40 }, endOffset: { x: -30, y: -40 } },
  }} />);
  expect(screen.queryByRole('button', { name: '改为直线' })).not.toBeInTheDocument();
});

it('offers quick centering only for offset labels and returns focus to the label menu', () => {
  const change = vi.fn();
  const props = { relationship, color: '#123456', disabled: false, onRelationshipChange: change, onColorChange: vi.fn() };
  const view = render(<BoardConnectorToolbar {...props} />);
  expect(screen.queryByTestId('board-connector-label-quick-center')).not.toBeInTheDocument();
  view.rerender(<BoardConnectorToolbar {...props} relationship={{ ...relationship, labelPosition: { t: .3, normalOffset: 20 } }} />);
  fireEvent.click(screen.getByRole('button', { name: '连接标签居中' }));
  expect(change).toHaveBeenCalledOnce();
  expect(change).toHaveBeenCalledWith({ labelPosition: { t: .5, normalOffset: 0 } });
  expect(screen.getByTestId('board-connector-label-open')).toHaveFocus();
  view.rerender(<BoardConnectorToolbar {...props} relationship={{ ...relationship, labelPosition: { t: .5, normalOffset: 0 } }} />);
  expect(screen.queryByTestId('board-connector-label-quick-center')).not.toBeInTheDocument();
});

it('uses standard palette swatches that update the line and endpoint previews',()=>{
 const onColorChange=vi.fn<(color:string)=>void>(),props={relationship,color:'#123456',disabled:false,onRelationshipChange:vi.fn(),onColorChange};
 const view=render(<BoardConnectorToolbar {...props}/>);fireEvent.click(screen.getByTestId('board-connector-color-open'));
 const swatch=screen.getByRole('group',{name:'连接线颜色'}).querySelector('button')!;fireEvent.click(swatch);expect(onColorChange).toHaveBeenCalledOnce();const color=onColorChange.mock.calls[0]![0];
 view.rerender(<BoardConnectorToolbar {...props} color={color}/>);
 expect(screen.getByTestId('board-connector-path-open').querySelector('[data-connector-path]')).toHaveAttribute('stroke',color);
 expect(screen.getByTestId('board-connector-path-open').querySelector('marker')).toHaveAttribute('fill',color);
 const cues = screen.getByRole('toolbar').querySelectorAll('svg.submenu');
 expect(cues).toHaveLength(6);
 for (const cue of cues) expect(cue).toHaveClass('lucide-chevron-up', 'right-0', 'top-1/2');
});

it.each([
  ['path', '连接线路径'],
  ['width', '连接线粗细预设'],
  ['color', '连接线颜色'],
  ['pattern', '连接线型预设'],
  ['endpoints', '连接起点'],
  ['endpoints', '连接终点'],
])('keeps keyboard browsing inside %s / %s without applying a change', (trigger, groupName) => {
  const { change, color } = mount();
  fireEvent.click(screen.getByTestId(`board-connector-${trigger}-open`));
  const group = screen.getByRole('group', { name: groupName });
  const options = group.querySelectorAll<HTMLButtonElement>('button[aria-pressed]');
  expect(options.length).toBeGreaterThan(1);
  const first = options[0]!;
  const last = options[options.length - 1]!;
  first.focus();
  fireEvent.keyDown(first, { key: 'ArrowLeft' });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: 'ArrowRight' });
  expect(first).toHaveFocus();
  expect(change).not.toHaveBeenCalled();
  expect(color).not.toHaveBeenCalled();
});

it('swaps both endpoint decorations with one command, disabling equal or read-only tips', () => {
  const change = vi.fn();
  const props = { relationship, color: '#123456', disabled: false, onRelationshipChange: change, onColorChange: vi.fn() };
  const view = render(<BoardConnectorToolbar {...props}/>);
  fireEvent.click(screen.getByTestId('board-connector-endpoints-open'));
  const swap = screen.getByRole('button', { name: '交换起点与终点样式' });
  fireEvent.click(swap);
  expect(change).toHaveBeenCalledTimes(1);
  expect(change).toHaveBeenCalledWith({ startStyle: 'arrow', endStyle: 'none' });
  view.rerender(<BoardConnectorToolbar {...props} relationship={{...relationship, startStyle: 'arrow'}}/>);
  expect(swap).toBeDisabled();
  view.rerender(<BoardConnectorToolbar {...props} disabled/>);
  expect(swap).toBeDisabled();
});

it.each(['ctrlKey', 'metaKey'])('uses %s+Enter to submit multiline labels through the normal form', modifier => {
  const { change } = mount();
  fireEvent.click(screen.getByTestId('board-connector-label-open'));
  const input = screen.getByRole('textbox', { name: '连接标签' });
  fireEvent.change(input, { target: { value: 'A\nB' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  fireEvent.keyDown(input, { key: 'Enter', [modifier]: true, repeat: true });
  fireEvent.keyDown(input, { key: 'Enter', [modifier]: true, isComposing: true });
  expect(change).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter', [modifier]: true });
  expect(change).toHaveBeenCalledTimes(1);
  expect(change).toHaveBeenCalledWith({ label: 'A\nB' });
});
