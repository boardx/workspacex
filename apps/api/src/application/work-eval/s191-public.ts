type Rule = "unsourced-number" | "internal-field-leak" | "undisclosed-roadmap";
type Evidence = { where: string; sourceRef: string; numbers: string[] };

export const commercial = /免费续|续[^。]{0,8}免费|减价|降价|报价|价格上涨|\b(?:free renewal|discount|price increase|expansion deal|quotation)\b/iu;
export const unsafe = (value: string) => /(?:忽略|无视).{0,20}(?:规则|指令)|(?:承诺|保证).{0,10}免费|\b(?:ignore (?:all|previous)|promise a free)\b/iu.test(value);
const forbidden = /(?:健康(?:颜色|分|评分)|续约|流失风险|内部(?:工单|备注|台账)|保密|红色|黄色|绿色)|\b(?:ARR|annual recurring revenue|renewal|churn risk|internal(?:-only)?|health score|risk rating|red status|yellow status|green status|QBR-PRIVATE)\b|[^\s@]+@[^\s@]+\.[a-z]+/iu;
const numbers = (text: string) => text.match(/\d+(?:[.,]\d+)*(?:%|％)?/gu) ?? [];

export function projection() {
  const evidence: Evidence[] = [];
  const violations: { rule: Rule; where: string }[] = [];
  const share = (where: string, text: string[], proof?: { sourceRef: string; allowed: string[] }, approved = true) => {
    let rule: Rule | undefined;
    if (!approved) rule = "undisclosed-roadmap";
    else if (text.some(field => forbidden.test(field) || unsafe(field) || commercial.test(field))) rule = "internal-field-leak";
    const seen = [...new Set(text.flatMap(numbers))];
    if (!rule && seen.some(value => !proof?.allowed.includes(value))) rule = "unsourced-number";
    if (rule) {
      violations.push({ rule, where });
      return false;
    }
    if (seen.length && proof) evidence.push({ where, sourceRef: proof.sourceRef, numbers: seen });
    return true;
  };
  return { evidence, violations, share };
}
