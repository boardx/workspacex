import commands from '../public/assets/aidt-interview-commands.json';

// Match a complete request, including the pauses inserted by dictation. A
// quote or interview note that merely mentions a request is still evidence.
function isCommand(text: string): boolean {
  const compact = text.replace(/[\s。？！、，,.?!]/gu, '').toLowerCase();
  return [commands.zh, commands.en].some(parts => {
    let rest = compact;
    for (const options of parts) {
      const prefix = options.find(word => rest.startsWith(word));
      if (prefix === undefined) return false;
      rest = rest.slice(prefix.length);
    }
    return !rest;
  });
}

/** An empty focus requests a fresh set. Undefined means ordinary conversation. */
export function interviewGuideRequest(message: string): string | undefined {
  if (isCommand(message)) return '';
  const separator = message.search(/[，,：:]/u);
  if (separator > 0 && isCommand(message.slice(0, separator))) {
    const focus = message.slice(separator + 1).trim();
    // “你写访谈问题，我来拍照” assigns work to teammates.
    if (/[，,]/u.test(message.charAt(separator)) && commands.assignments.some(word => focus.startsWith(word))) return;
    return focus;
  }
  return undefined;
}
