import {clampBoardZoom, type BoardViewport} from './fabric/board-fabric-object';
export type BoardFitInsets={left:number;right:number;top:number;bottom:number};
export function fitBoardContent(width:number,height:number,bounds:{left:number;right:number;top:number;bottom:number},insets:BoardFitInsets){
 const availableWidth=Math.max(1,width-insets.left-insets.right),availableHeight=Math.max(1,height-insets.top-insets.bottom);
 const zoom=clampBoardZoom(Math.min(availableWidth/Math.max(1,bounds.right-bounds.left),availableHeight/Math.max(1,bounds.bottom-bounds.top)));
 return {zoom,panX:insets.left+availableWidth/2-(bounds.left+bounds.right)/2*zoom,panY:insets.top+availableHeight/2-(bounds.top+bounds.bottom)/2*zoom};
}

/** Pan just enough to reveal the new note. Fit oversized paper inside the usable canvas. */
export function revealBoardContent(
  viewport: BoardViewport,
  frame: { width: number; height: number },
  bounds: { left: number; right: number; top: number; bottom: number },
  insets: BoardFitInsets,
): BoardViewport {
  const right = frame.width - insets.right, bottom = frame.height - insets.bottom;
  if (right <= insets.left || bottom <= insets.top) return viewport;
  const { zoom, panX, panY } = viewport;
  if ((bounds.right - bounds.left) * zoom > right - insets.left ||
      (bounds.bottom - bounds.top) * zoom > bottom - insets.top) {
    return { ...viewport, ...fitBoardContent(frame.width, frame.height, bounds, insets) };
  }
  const x = Math.max(insets.left - bounds.left * zoom, Math.min(panX, right - bounds.right * zoom));
  const y = Math.max(insets.top - bounds.top * zoom, Math.min(panY, bottom - bounds.bottom * zoom));
  return x === panX && y === panY ? viewport : { ...viewport, panX: x, panY: y };
}
