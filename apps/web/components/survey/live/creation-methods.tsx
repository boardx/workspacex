"use client";

import { useI18n } from "@/lib/i18n/provider";

const methods = [
  [
    "blank",
    "survey.create.blank",
    "从空白问卷开始，逐题设置内容与逻辑。",
    "Start from scratch and set up questions and logic.",
    "#536683",
    "#edf1f6",
  ],
  [
    "template",
    "survey.create.template",
    "预览题目和跳转逻辑，复制后自由修改。",
    "Preview questions and logic, then edit a copy.",
    "#316c61",
    "#e9f4ef",
  ],
  [
    "ai",
    "survey.create.ai",
    "描述目标，与 AI 多轮修改后采用草稿。",
    "Describe your goals and refine drafts with AI.",
    "#843d53",
    "#f8eef1",
  ],
] as const;
type Way = (typeof methods)[number][0];

export function CreationMethods({
  mode,
  onSelect,
  busy,
}: {
  mode: Way;
  onSelect: (way: Way) => void;
  busy: boolean;
}) {
  const { t, locale } = useI18n();
  return (
    <fieldset disabled={busy} className="min-w-0">
      <legend className="sr-only">{t("survey.create.chooseMode")}</legend>
      <div className="grid min-w-0 gap-2 sm:grid-cols-3 sm:gap-4">
        {methods.map(([value, label, zh, en, color, backgroundColor]) => (
          <label
            key={value}
            className={`relative flex min-w-0 cursor-pointer items-center overflow-hidden rounded-container border bg-card transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 sm:flex-col sm:items-stretch ${mode === value ? "border-accent-foreground bg-accent/50" : "border-border hover:border-accent-foreground"}`}
          >
            <span
              className="w-20 shrink-0 self-stretch sm:h-20 lg:h-24 sm:w-full"
              style={{ color, backgroundColor }}
            >
              <Art way={value} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1 px-3 py-2 pr-8 sm:gap-1.5 sm:p-4">
              <span className="text-14 font-semibold sm:text-16">
                {value === "ai" ? (
                  <>
                    {locale === "en" ? "Iterate with AI" : "AI 迭代创建"}
                    <span className="sr-only">{t(label)}</span>
                  </>
                ) : (
                  t(label)
                )}
              </span>
              <span className="text-12 leading-relaxed text-muted-foreground sm:text-13">
                {locale === "en" ? en : zh}
              </span>
            </span>
            <input
              type="radio"
              name="survey-create-mode"
              value={value}
              className="absolute right-3 top-1/2 size-4 -translate-y-1/2 cursor-pointer accent-accent-foreground sm:top-3 sm:translate-y-0"
              checked={mode === value}
              onChange={() => onSelect(value)}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Art({ way }: { way: Way }) {
  const sheet = (x: number, y: number, r: number, w: number, v: string) => (
    <g
      transform={
        "translate(" + x + " " + y + ") rotate(" + r + " " + w / 2 + " 55)"
      }
    >
      <rect
        width={w}
        height="104"
        x="2"
        y="4"
        rx="7"
        fill="#412215"
        opacity=".06"
      />
      <rect
        width={w}
        height="104"
        rx="7"
        fill="#fff"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      {way === "template" && (
        <rect x="8" y="8" width={w - 16} height="28" rx="4" fill={v} />
      )}
      <rect
        x="12"
        y={way === "template" ? 46 : 16}
        width={w - 34}
        height="5"
        rx="2.5"
        fill="currentColor"
      />
      {[0, 1, 2].map((i) => (
        <g
          key={i}
          transform={
            "translate(12 " + ((way === "template" ? 62 : 34) + i * 13) + ")"
          }
          fill="currentColor"
        >
          <circle cx="3" cy="1" r="2.6" fill="none" stroke="currentColor" />
          <rect
            x="12"
            y="-1"
            rx="2"
            width={w - 40 - (i % 2) * 9}
            height="4"
            opacity=".35"
          />
        </g>
      ))}
    </g>
  );
  return (
    <svg
      className="h-full w-full"
      viewBox="0 0 306 160"
      fill="none"
      aria-hidden="true"
    >
      <ellipse
        cx="153"
        cy="136"
        rx="92"
        ry="8"
        fill="currentColor"
        opacity=".06"
      />
      <path
        d="M53 102C8 82 136 4 226 29S236 158 76 122"
        stroke="currentColor"
        opacity=".32"
        strokeDasharray="3 5"
      />
      {way === "blank" ? (
        <>
          {sheet(105, 23, -7, 88, "")}
          <g transform="translate(196 35) rotate(34)">
            <rect
              x="0"
              y="0"
              width="16"
              height="83"
              rx="4"
              fill="currentColor"
            />
            <path d="M1 81H15L8 99Z" fill="#d1b590" />
            <path d="M5 91H11L8 99Z" fill="currentColor" />
            <path d="M0 11H16M0 15H16" stroke="white" strokeWidth="1.5" />
          </g>
          <path
            d="M116 109q24-14 24-3t22-3"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </>
      ) : way === "template" ? (
        <>
          {sheet(68, 34, -15, 77, "#f0c493")}
          {sheet(160, 34, 15, 77, "#e4b1c0")}
          {sheet(113, 23, 0, 79, "#a3d1c5")}
          <path d="M133 45l7-5 6 7 10-10 15 14h-38Z" fill="#508877" />
        </>
      ) : (
        <>
          {sheet(149, 25, 8, 83, "")}
          <path
            d="M70 34h82q10 0 10 11v33q0 11-10 11h-56l-19 13V89h-7q-11 0-11-11V45q0-11 11-11Z"
            fill="currentColor"
          />
          <path
            d="M78 55h59M78 68h41"
            stroke="#fff"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d="M150 80c2 19 9 24 24 27-16 3-22 10-24 27-3-17-9-24-25-27 16-3 23-8 25-27Z"
            fill="#b67288"
            stroke="white"
            strokeWidth="2"
          />
          <path
            d="M230 17l3 10 10 3-10 3-3 10-3-10-10-3 10-3Z"
            fill="currentColor"
          />
        </>
      )}
    </svg>
  );
}
