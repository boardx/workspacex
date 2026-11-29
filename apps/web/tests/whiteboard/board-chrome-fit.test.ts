import {expect,it} from 'vitest';
import {fitBoardContent, revealBoardContent} from '@/components/whiteboard/board-chrome-fit';
it.each([1024,1280,1440])('fits the 30-note content inside visible chrome at %i',width=>{
 const bounds={left:-300,right:950,top:-50,bottom:746},height=900;
 const fitted=fitBoardContent(width,height,bounds,{left:32,right:32,top:96,bottom:224});
 expect(bounds.left*fitted.zoom+fitted.panX).toBeGreaterThanOrEqual(31.999);
 expect(bounds.right*fitted.zoom+fitted.panX).toBeLessThanOrEqual(width-31.999);
 expect(bounds.top*fitted.zoom+fitted.panY).toBeGreaterThanOrEqual(95.999);
 expect(bounds.bottom*fitted.zoom+fitted.panY).toBeLessThanOrEqual(height-223.999);
});

it('keeps a continued sticky visible without moving its world geometry or an already-visible viewport', () => {
 const viewport = {zoom:1,panX:0,panY:0,fitRequest:0};
 const bounds = {left:446,right:626,top:260,bottom:440};
 const insets = {left:32,right:32,top:96,bottom:96};
 const narrow = revealBoardContent(viewport,{width:390,height:900},bounds,insets);
 expect(narrow).toEqual({...viewport,panX:-268});
 expect(bounds.right * narrow.zoom + narrow.panX).toBe(358);
 expect(revealBoardContent(viewport,{width:1440,height:900},bounds,insets)).toBe(viewport);
 expect(revealBoardContent(narrow,{width:390,height:900},bounds,insets)).toBe(narrow);
 expect(revealBoardContent(viewport,{width:0,height:0},bounds,insets)).toBe(viewport);
});

it('fits oversized paper without advancing history or changing a fit request', () => {
 const viewport = {zoom:2,panX:12,panY:40,fitRequest:7};
 const bounds = {left:100,right:500,top:300,bottom:500};
 const visible = revealBoardContent(viewport,{width:390,height:900},bounds,{left:32,right:32,top:96,bottom:96});
 expect(visible.fitRequest).toBe(7);
 expect(visible.zoom).toBeCloseTo(326 / 400);
 expect(bounds.left * visible.zoom + visible.panX).toBeCloseTo(32);
 expect(bounds.right * visible.zoom + visible.panX).toBeCloseTo(358);
});
