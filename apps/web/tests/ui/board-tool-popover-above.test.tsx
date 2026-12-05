import {renderToString} from 'react-dom/server';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {BoardToolPopover} from '@/components/whiteboard/board-tool-popover';
import {boardAnchoredMenuPosition,scheduleBoardMenuPosition} from '@/components/whiteboard/board-menu-position';

afterEach(()=>{cleanup();vi.restoreAllMocks();});

it("shows all sticky style options when the adjacent slot is too short", () => {
  const toolbar = { left: 16, right: 428, top: 238, bottom: 284 };
  const trigger = { left: 23, right: 67, top: 239, bottom: 283 };
  const selection = { left: 50, right: 230, top: 296, bottom: 476 };
  const chrome = [
    { left: 0, right: 1280, top: 0, bottom: 64 },
    { left: 16, right: 116, top: 80, bottom: 134 },
  ];
  const menu = boardAnchoredMenuPosition(trigger, toolbar, { left: 0, top: 0, right: 1280, bottom: 800 },
    { width: 320, height: 242 }, "right", chrome, selection, { preferFullHeight: true });
  expect(menu?.height).toBe(242);
  expect(menu?.side).not.toBe("above");
});

it('flips below a header-adjacent trigger when above has no space',()=>{
 render(<BoardToolPopover label="连接标签" placement="above" trigger={<button data-testid="trigger">Open</button>}>Content</BoardToolPopover>);
 vi.spyOn(screen.getByTestId('trigger'),'getBoundingClientRect').mockReturnValue({left:100,top:80,bottom:124,right:144,x:100,y:80,width:44,height:44,toJSON:()=>({})});
 fireEvent.click(screen.getByTestId('trigger'));
 const dialog=screen.getByRole('dialog',{hidden:true});
 expect(dialog).toHaveAttribute('data-board-popover-placement','below');
 expect(screen.getByTestId('trigger').querySelector('svg.submenu')).toHaveAttribute('data-direction','below');
 expect(dialog).toHaveStyle({top:'132px'});
 expect(dialog).not.toHaveStyle({visibility:'hidden'});
});

it('keeps decorative padding inside the height-constrained scrolling frame',()=>{
 render(<BoardToolPopover label="连接标签" placement="above" trigger={<button data-testid="trigger">Open</button>}>Content</BoardToolPopover>);
 vi.spyOn(screen.getByTestId('trigger'),'getBoundingClientRect').mockReturnValue({left:100,top:90,bottom:134,right:144,x:100,y:90,width:44,height:44,toJSON:()=>({})});
 fireEvent.click(screen.getByTestId('trigger'));
 const dialog=screen.getByRole('dialog');
 expect(dialog.classList.contains('p-4')).toBe(false);
 expect(dialog.firstElementChild).toHaveClass('p-4');
 expect(dialog).toHaveStyle({top:'142px'});
});

it.each(['便利贴样式','文字样式','外观','布局','标签与链接','更多操作','连接线路径','连接线粗细','连接线型','连接端点','连接标签'])('keeps shared %s above a restricted desktop trigger',label=>{
 render(<BoardToolPopover label={label} placement="above" trigger={<button data-testid="trigger">Open</button>}><button>Action</button></BoardToolPopover>);
 vi.spyOn(screen.getByTestId('trigger'),'getBoundingClientRect').mockReturnValue({left:396,top:220.5,bottom:264.5,right:440,x:396,y:220.5,width:44,height:44,toJSON:()=>({})});
 fireEvent.click(screen.getByTestId('trigger'));
 const dialog=screen.getByRole('dialog');
 expect(dialog).toHaveAttribute('data-board-popover-placement','above');
 expect(dialog).toHaveStyle({left:'396px',top:'212.5px',maxHeight:'140.5px',transform:'translateY(-100%)'});
 expect(dialog.className).toContain('overflow-y-auto');
 fireEvent.click(screen.getByRole('button',{name:`关闭${label}`}));
 expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps an above submenu within a 390px viewport as its trigger moves',async()=>{
 vi.stubGlobal('innerWidth',390);
 render(<BoardToolPopover label="连接标签" placement="above" trigger={<button data-testid="trigger">Open</button>}>Content</BoardToolPopover>);
 let top=220.5;
 vi.spyOn(screen.getByTestId('trigger'),'getBoundingClientRect').mockImplementation(()=>({left:340,top,bottom:top+44,right:384,x:340,y:top,width:44,height:44,toJSON:()=>({})}));
 fireEvent.click(screen.getByTestId('trigger'));
 expect(screen.getByRole('dialog')).toHaveStyle({left:'54px',top:'212.5px',maxHeight:'140.5px'});
 top=500;fireEvent(window,new Event('resize'));
 await waitFor(()=>expect(screen.getByRole('dialog')).toHaveStyle({left:'54px',top:'492px',maxHeight:'420px'}));
 vi.unstubAllGlobals();
});

 it.each([{left:100,right:144,side:'right',expectedLeft:152},{left:900,right:944,side:'left',expectedLeft:572}])('places default inspectors beside the parent and flips at the edge ($side)',({left,right,side,expectedLeft})=>{
 vi.stubGlobal('innerWidth',1024);
 render(<BoardToolPopover label="便利贴样式" trigger={<button data-testid="trigger">Open</button>}>Content</BoardToolPopover>);
 vi.spyOn(screen.getByTestId('trigger'),'getBoundingClientRect').mockReturnValue({left,top:200,bottom:244,right,x:left,y:200,width:44,height:44,toJSON:()=>({})});
 fireEvent.click(screen.getByTestId('trigger'));
 expect(screen.getByRole('dialog')).toHaveAttribute('data-board-popover-placement',side);
 expect(screen.getByTestId('trigger').querySelector('svg.submenu')).toHaveAttribute('data-direction',side);
 expect(screen.getByRole('dialog')).toHaveStyle({left:`${expectedLeft}px`,top:'200px'});
 vi.unstubAllGlobals();
 });

it('renders compact connector menus without browser globals during SSR',()=>{
 vi.stubGlobal('window',undefined);
 try{expect(()=>renderToString(<BoardToolPopover label="连接线路径" compact trigger={<button>连接线路径</button>}>路径</BoardToolPopover>)).not.toThrow();}finally{vi.unstubAllGlobals();}
});

it('includes border thickness when clamping a low side submenu inside the viewport',()=>{
 vi.stubGlobal('innerWidth',1440);vi.stubGlobal('innerHeight',1000);
 const offset=vi.spyOn(HTMLElement.prototype,'offsetHeight','get').mockReturnValue(122);
 const client=vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(120);
 const scroll=vi.spyOn(HTMLElement.prototype,'scrollHeight','get').mockReturnValue(120);
 render(<BoardToolPopover label="外观" trigger={<button data-testid="trigger">Open</button>}>Content</BoardToolPopover>);
 vi.spyOn(screen.getByTestId('trigger'),'getBoundingClientRect').mockReturnValue({left:400,right:444,top:960,bottom:1004,width:44,height:44,x:400,y:960,toJSON:()=>({})});
 fireEvent.click(screen.getByTestId('trigger'));fireEvent(window,new Event('resize'));
 expect(screen.getByRole('dialog')).toHaveStyle({top:'862px'});
 expect(862+122).toBe(1000-16);
 offset.mockRestore();client.mockRestore();scroll.mockRestore();vi.unstubAllGlobals();
});

it('keeps a custom icon and its cue as separate trigger children, with a cue on fallback triggers too',()=>{
 const view=render(<BoardToolPopover label="图标菜单" trigger={<button data-testid="trigger"><svg data-testid="main-icon" width="24" height="24"/></button>}>Action</BoardToolPopover>);
 const trigger=screen.getByTestId('trigger'),icon=screen.getByTestId('main-icon'),cue=trigger.querySelector('svg.submenu');
 expect(trigger).toHaveClass('relative');expect(icon).toHaveAttribute('width','24');expect(icon).toHaveAttribute('height','24');
 expect(cue).toHaveClass('absolute','pointer-events-none');expect(cue).toHaveStyle({width:'8px',height:'8px'});expect(cue).toHaveAttribute('data-direction','right');
 expect(icon.parentElement).toBe(trigger);view.unmount();
 render(<BoardToolPopover label="默认菜单">Action</BoardToolPopover>);
 expect(screen.getByRole('button',{name:'默认菜单'}).querySelector('svg.submenu')).toHaveAttribute('data-direction','right');
});

it('opens a named dialog at the first action and returns focus to its trigger on Escape',async()=>{
 render(<BoardToolPopover label="连接线型"><button disabled>暂不可用</button><button>实线</button></BoardToolPopover>);
 const trigger=screen.getByRole('button',{name:'连接线型'});
 expect(trigger).toHaveAttribute('aria-haspopup','dialog');
 trigger.focus();fireEvent.click(trigger);
 const dialog=screen.getByRole('dialog',{name:'连接线型'});
 expect(trigger).toHaveAttribute('aria-controls',dialog.id);
 expect(trigger).toHaveAttribute('aria-expanded','true');
 expect(screen.getByRole('button',{name:'实线'})).toHaveFocus();
 fireEvent.keyDown(document.activeElement!,{key:'Escape',isComposing:true});
 expect(dialog).toBeInTheDocument();
 fireEvent.keyDown(document.activeElement!,{key:'Escape'});
 await vi.waitFor(()=>expect(trigger).toHaveFocus());
 expect(trigger).toHaveAttribute('aria-expanded','false');
});

it('moves focus within enabled presets without applying changes or consuming native editing keys',()=>{
 const apply=vi.fn();
 render(<BoardToolPopover label="端点样式">
  <div role="group" aria-label="连接起点">
   <button aria-pressed={true}>无</button><button aria-pressed={false} disabled>占位</button><button aria-pressed={false} onClick={apply}>箭头</button>
  </div><input aria-label="标签"/>
 </BoardToolPopover>);
 fireEvent.click(screen.getByRole('button',{name:'端点样式'}));
 const first=screen.getByRole('button',{name:'无'}),last=screen.getByRole('button',{name:'箭头'});
 fireEvent.keyDown(first,{key:'ArrowRight'});expect(last).toHaveFocus();expect(apply).not.toHaveBeenCalled();
 fireEvent.keyDown(last,{key:'ArrowRight'});expect(first).toHaveFocus();
 fireEvent.keyDown(first,{key:'End'});expect(last).toHaveFocus();
 fireEvent.keyDown(last,{key:'Home'});expect(first).toHaveFocus();
 const input=screen.getByRole('textbox');input.focus();
 expect(fireEvent.keyDown(input,{key:'ArrowLeft'})).toBe(true);expect(input).toHaveFocus();
});


it('coalesces positioning work until the next frame and cancels queued work on dismissal', () => {
 const layout = vi.fn();
 const frame = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(41);
 const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
 const scheduler = scheduleBoardMenuPosition(layout);
 for (let update = 0; update < 12; update++) scheduler.request();
 expect(frame).toHaveBeenCalledOnce();
 expect(layout).not.toHaveBeenCalled();
 frame.mock.calls[0]![0](1);
 expect(layout).toHaveBeenCalledOnce();
 scheduler.request();
 scheduler.cancel();
 expect(cancelFrame).toHaveBeenCalledWith(41);
 expect(layout).toHaveBeenCalledOnce();
});
