// A drawing job bypasses the normal conversation. Require a drawing or visual
// edit command, including when a storyboard or a 3D template is selected.
export function prototypeDrawingRequest(message: string, scenario?: string) {
  const command = message.trim().replace(/^(?:请(?:你)?|麻烦(?:你)?|帮我|给我|please\s+|help me\s+|\s)+/i, '');
  if (/[?？]|怎么|怎样|如何|为什么|什么意思|吗[。！!]*$/.test(command)) return;
  if (/原型用途|展示图说明|(?:用途|说明|上一[句话条]|目标|需求)\s*(?:[:：]|改|换)|prototype purpose|visual explanation|previous (?:message|answer)/i.test(command)) return;

  const draw = /^(?:重画|重绘|再来一版|重新出图|画(?:一|个|出|张|幅)|(?:重新)?生成.*(?:图|界面|原型|分镜|故事板|模型|3d)|(?:draw|redraw|sketch|render)\b|(?:re)?generate\b.*\b(?:image|prototype|mockup|storyboard|model|frame|3d)\b)/i;
  const edit = /^(?:(?:修改|优化|调整|更换)(?:一下)?(?:画面|界面|配色|风格|背景|原型图|模型)|(?:改成|换成|加上)|把.+(?:改成|换成|改为)|(?:change|replace|edit|update)\b.*\b(?:color|style|background|image|mockup|frame|model)\b)/i;
  if (scenario === 'storyboard') {
    const frame = /(?:第\s*(\d+)\s*(?:格|帧|个?分镜)|\bframe\s*(\d+)\b)/i.exec(command);
    if (frame && (draw.test(command) || edit.test(command) || /^(?:第|frame).*?(?:改成|换成|加上|改为|重绘|重画)/i.test(command))) {
      return { kind: 'frame', index: Number(frame[1] || frame[2]) - 1 } as const;
    }
  }
  if (draw.test(command) || edit.test(command)) return { kind: scenario === '3d-forma' ? 'forma' : 'image' } as const;
}
