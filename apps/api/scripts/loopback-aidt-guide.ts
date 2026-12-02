/** Scripted upstream for the isolated browser suite. Production uses the configured model. */
export function loopbackAidtGuideReply(system: unknown, user: string): string | null {
  if (typeof system !== "string") return null;
  if (system.includes("AIDT_PROBLEM_ASSUMPTIONS")) {
    const { known, fields } = JSON.parse(user) as { known: Record<string, string>; fields: { id: string }[] };
    const values: Record<string, string> = {
      people: "社区居民", scene: `${known.people || "社区居民"}到社区服务站办理业务`,
      initial: "第一次办事的人可能难以提前判断材料是否齐全", whyWorthStudying: "核实材料准备是否导致反复往返",
    };
    return JSON.stringify(Object.fromEntries(fields.map(field => [field.id, values[field.id]])));
  }
  if (!system.includes("AIDT_GUIDE_DIALOGUE")) return null;
  const { currentField, message } = JSON.parse(user) as {currentField?: { id: string }; message: string};
  if (message === "你能举例解释一下目标用户吗？") {
    return JSON.stringify({ intent: "clarify", answers: [], reply: "可以按角色和处境描述，例如第一次来馆的读者。你们希望了解谁？" });
  }
  const testDecisions: Record<string, [string, string]> = {
    "这次没有出乎意料的发现。": ["surpriseStatus", "none"],
    "没有做现场测试，目前还缺少真实用户反馈。": ["evidenceGap", message],
    "这次证据不足，还不能判断。": ["understandingChangeStatus", "insufficient"],
    "我们决定回第五步。": ["returnStep", "5"],
  };
  const decision = testDecisions[message];
  if (decision) return JSON.stringify({ intent: "answer", answers: [{ fieldId: decision[0], value: decision[1] }], reply: "已记下你的决定。" });
  const stepCorrection = /^我想把优先返回步骤改成第 ([1-5]) 步。$/u.exec(message);
  if (stepCorrection) return JSON.stringify({ intent: "correct", answers: [{ fieldId: "returnStep", value: stepCorrection[1] }], reply: "已修改返回步骤，你们为什么选这一步？" });
  const correction = "我改一下，目标用户是";
  const editing = message.startsWith(correction);
  const value = editing ? message.slice(correction.length) : message;
  return JSON.stringify({ intent: editing ? "correct" : "answer", answers: [{ fieldId: editing ? "people" : currentField?.id, value }],
    reply: "我记下了这点：" + value });
}
