import { RADIUS_BY_SCALE } from "@repo/contracts/design-workbench";
import type { Config } from "tailwindcss";
import { FONT_SCALE } from "./lib/font-scale";

/**
 * ⚠ fontSize 必须来自 `lib/font-scale.ts`（唯一事实源，见 ADR-013 / uiux-standards §1.2）。
 * 在这里手写第二份档位清单会重现 2026-07-09/07-10 的「黑底黑字」事故。
 * `lint-design.sh` 会正则断言本文件不含字面量档位表。
 */
const config: Config = {
  darkMode: ["class"],
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}", "./features/**/*.{ts,tsx}"],
  safelist: [...new Set(Object.values(RADIUS_BY_SCALE).flatMap(row => Object.values(row)))],
  theme: {
    extend: {
      fontSize: FONT_SCALE as unknown as Record<string, [string, { lineHeight: string }]>,
      fontFamily: {
        sans: ["var(--font-sans)", "Noto Sans SC", "-apple-system", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "JetBrains Mono", "ui-monospace", "monospace"],
        // F19 品牌锚点：只用于左侧导航栏 wordmark（见 components/shell/icon-rail.tsx），
        // 不进正文字体候选链。
        display: ["var(--font-display)", "Bitter", "Georgia", "serif"],
      },
      colors: {
        border: "hsl(var(--border))",
        "border-subtle": "hsl(var(--border-subtle))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: { DEFAULT: "hsl(var(--background))", foreground: "hsl(var(--background-foreground))" },
        card: { DEFAULT: "hsl(var(--card))", foreground: "hsl(var(--card-foreground))" },
        popover: { DEFAULT: "hsl(var(--popover))", foreground: "hsl(var(--popover-foreground))" },
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
        secondary: { DEFAULT: "hsl(var(--secondary))", foreground: "hsl(var(--secondary-foreground))" },
        accent: { DEFAULT: "hsl(var(--accent))", foreground: "hsl(var(--accent-foreground))" },
        primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))", hover: "hsl(var(--primary-hover))" },
        disabled: { DEFAULT: "hsl(var(--disabled))", foreground: "hsl(var(--disabled-foreground))" },
        "destructive-hover": "hsl(var(--destructive-hover))",
        "ai-tint-hover": "hsl(var(--ai-tint-hover))",
        "brand-ink": { DEFAULT: "hsl(var(--brand-ink))", foreground: "hsl(var(--brand-ink-foreground))" },
        action: { DEFAULT: "hsl(var(--action))", foreground: "hsl(var(--action-foreground))", hover: "hsl(var(--action-hover))", active: "hsl(var(--action-active))" },
        "brand-surface": { DEFAULT: "hsl(var(--brand-surface))", foreground: "hsl(var(--brand-surface-foreground))" },
        "control-outline": "hsl(var(--control-outline))",
        destructive: { DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))" },
        success: { DEFAULT: "hsl(var(--success))", foreground: "hsl(var(--success-foreground))" },
        warning: { DEFAULT: "hsl(var(--warning))", foreground: "hsl(var(--warning-foreground))" },
        "warning-tint": { DEFAULT: "hsl(var(--warning-tint))", foreground: "hsl(var(--warning-tint-foreground))" },
        ai: { DEFAULT: "hsl(var(--ai))", foreground: "hsl(var(--ai-foreground))" },
        "ai-tint": { DEFAULT: "hsl(var(--ai-tint))", foreground: "hsl(var(--ai-tint-foreground))" },
        rail: { DEFAULT: "hsl(var(--rail))", foreground: "hsl(var(--rail-foreground))" },
        panel: { DEFAULT: "hsl(var(--panel))", foreground: "hsl(var(--panel-foreground))" },
        "panel-alt": { DEFAULT: "hsl(var(--panel-alt))", foreground: "hsl(var(--panel-alt-foreground))" },
        inverse: { DEFAULT: "hsl(var(--inverse))", foreground: "hsl(var(--inverse-foreground))" },
        // 品牌色（取自官方 logo；取值与依据见 app/globals.css）
        brand: { DEFAULT: "hsl(var(--brand))", foreground: "hsl(var(--brand-foreground))", warm: "hsl(var(--brand-warm))", "warm-foreground": "hsl(var(--brand-warm-foreground))" },
      },
      borderRadius: {
        // 历史单值档位（F19 之前的唯一 --radius，7px）——仍有大量存量消费点未迁移，
        // 保留不删，避免级联破坏；新写代码请改用下面的三档语义 radius（F19，
        // 契约束 visual-identity-refresh，唯一事实源，取值依据见 app/globals.css）。
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        // 三档语义圆角（F19）：control（控件/按钮/输入框）/ card（消息气泡/列表项/面板）/
        // container（弹层/Dialog/大卡片）。数值只在这里定义一次，globals.css 顶部注释
        // 只记选值依据，不重复写字面量（同一事实不得声明在两处，见 AGENTS.md）。
        control: "8px",
        card: "12px",
        container: "16px",
        // issue #2130 —— 人类导入新 UX 设计裁决：命名的胶囊圆角 token。composer
        // 里那类「小圆胶囊按钮/chip」（Agent 选择器、麦克风设备菜单、附件按钮…）
        // 之前各自写字面量 `rounded-full`（99999px，视觉上与 99px 等效但不是
        // 同一个可复用事实）。这里给它一个名字，本轮碰到的 composer 胶囊组件
        // 迁移过来；其余散落的 `rounded-full` 不强制全仓替换（`lint-design.sh`
        // 的 U11 只拦 `rounded-[Npx]` 任意值，不拦内建 `rounded-full`，两者不冲突）。
        pill: "99px",
      },
      boxShadow: {
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
      },
      // 实测骨架尺寸（原型 computed style）：图标栏 76 / 左栏 272 / 右栏 316
      // （issue #2130 —— 右栏 300 → 316，人类导入新 UX 设计裁决的取值）
      width: { rail: "76px", panel: "272px", "panel-alt": "316px" },
      maxWidth: { auth: "21rem" },
      minWidth: { rail: "76px" },
      keyframes: {
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        /**
         * issue #2785 —— /chat run 进度卡的蝴蝶图形动效（`components/chat/
         * run-progress-butterfly.tsx` 头注有形态来源与约束；顶替 issue #2769 的
         * X 图形标 `x-breathe`/`x-turn`，同一个接线点）。方案 A `butterfly-flap`：
         * 整枚图形沿水平 `scaleX` 收放（翅膀开合），配一点透明度起伏（过渡动画不
         * 表达状态，不触 U1.2）；方案 B `butterfly-drift`：整枚图形上下浮动 + 轻微
         * 旋转（模拟飞行时忽高忽低）。二选一挂在同一个 `<svg>` 上，各自只有这一段
         * keyframes；`prefers-reduced-motion` 由调用处的 `motion-reduce:animate-none`
         * 降级为静态。
         */
        "butterfly-flap": {
          "0%, 100%": { transform: "scaleX(1)", opacity: "1" },
          "50%": { transform: "scaleX(0.5)", opacity: "0.85" },
        },
        "butterfly-drift": {
          "0%, 100%": { transform: "translateY(0) rotate(0deg)" },
          "50%": { transform: "translateY(-0.125rem) rotate(-6deg)" },
        },
        /**
         * issue #2837（2026-09-06 devapp 人类实测）—— 进度卡图形从 12px 放大到 28px 之后，
         * 单独的 `flap`（只有 scaleX 开合）在长任务里盯久了显得机械：翅膀原地开合、
         * 身体一动不动。`butterfly-fly` 把 flap 与 drift **合成为同一段 keyframes**
         * （仍然一个元素一段动画，不叠两个 animation）：一个周期里上浮一次、扑翼两次
         * （25% / 75% 各收拢一次，扑翼频率 = 上浮频率 × 2），并在收翅时轻微左右倾斜，
         * 像是拍翅把自己托起来再落下。`flap` / `drift` 保留供比对，默认改用这一段。
         */
        "butterfly-fly": {
          "0%, 100%": { transform: "translateY(0) rotate(0deg) scaleX(1)", opacity: "1" },
          "25%": { transform: "translateY(-0.1875rem) rotate(-4deg) scaleX(0.45)", opacity: "0.85" },
          "50%": { transform: "translateY(-0.3rem) rotate(0deg) scaleX(1)", opacity: "1" },
          "75%": { transform: "translateY(-0.1875rem) rotate(4deg) scaleX(0.45)", opacity: "0.85" },
        },
        /**
         * 登录页品牌栏「蜕变」动画（`components/entry/metamorphosis.tsx`，2026-09-30 重做）——
         * 同一个 9s 周期：粒子浮现（0–30%）→ 汇聚到轮廓节点并描线（30–55%）→ 填充成蝴蝶、
         * 柔光亮起、慢速扇翅（55–92%）→ 淡出循环。各层一段 keyframes、共用同一时长，
         * 靠百分比而不是 JS 计时对齐；粒子起点来自元素上的 CSS 变量 `--dx/--dy`（局部坐标单位）。
         * 三段文案用 `meta-step` 配 0s / 3s / 6s 的 animation-delay 轮流点亮。
         */
        "meta-particle": {
          "0%": { transform: "translate(var(--dx), var(--dy)) scale(0.3)", opacity: "0" },
          "10%": { transform: "translate(var(--dx), var(--dy)) scale(1)", opacity: "0.85" },
          "30%": { transform: "translate(calc(var(--dx) * 0.9), calc(var(--dy) * 0.9)) scale(1.1)", opacity: "0.9" },
          "54%": { transform: "translate(0, 0) scale(1.3)", opacity: "1" },
          "64%, 100%": { transform: "translate(0, 0) scale(0.4)", opacity: "0" },
        },
        "meta-draw": {
          "0%, 28%": { strokeDashoffset: "1", opacity: "0" },
          "32%": { strokeDashoffset: "1", opacity: "1" },
          "56%": { strokeDashoffset: "0", opacity: "1" },
          "72%": { strokeDashoffset: "0", opacity: "0.45" },
          "90%, 100%": { strokeDashoffset: "0", opacity: "0" },
        },
        "meta-fill": {
          "0%, 52%": { transform: "scale(0.9)", opacity: "0" },
          "64%": { transform: "scale(1)", opacity: "1" },
          "90%": { transform: "scale(1.03) translateY(-0.25px)", opacity: "1" },
          "98%, 100%": { transform: "scale(1.05) translateY(-0.5px)", opacity: "0" },
        },
        "meta-wing": {
          "0%, 62%": { transform: "scaleX(1)" },
          "68%": { transform: "scaleX(0.72)" },
          "74%": { transform: "scaleX(1)" },
          "80%": { transform: "scaleX(0.72)" },
          "86%, 100%": { transform: "scaleX(1)" },
        },
        "meta-glow": {
          "0%, 46%": { transform: "scale(0.6)", opacity: "0" },
          "64%": { transform: "scale(1)", opacity: "0.9" },
          "90%": { transform: "scale(1.08)", opacity: "0.55" },
          "100%": { transform: "scale(1.1)", opacity: "0" },
        },
        "meta-orbit": {
          from: { transform: "rotate(0deg)" },
          to: { transform: "rotate(360deg)" },
        },
        "meta-step": {
          "0%": { opacity: "0.45" },
          "3%, 31%": { opacity: "1" },
          "36%, 100%": { opacity: "0.45" },
        },
        "meta-step-bar": {
          "0%": { transform: "scaleX(0)" },
          "33%": { transform: "scaleX(1)", opacity: "1" },
          "36%, 100%": { transform: "scaleX(1)", opacity: "0" },
        },
        /**
         * issue #8895（Apple 级十轮视觉与动力学重构，升级自 #8465）—— WorkspaceX 抽象 X 化蝶液态丝绸三维动效
         * （`components/shell/workspacex-butterfly-loader.tsx`）。
         * 剥离仪表盘式虚线圆环、追逐圆弧与噪点星尘，回归纯雕塑空间：
         *   · 四片共线对角（`\` 与 `/`）宽幅流光蝶帆在滑翔舒展时构成精确抽象 `X`，扑翼时呈现 1.28:1 前后翅生物比例；
         *   · `wsx-butterfly-glide`：3/4 微侧倾空间机位（pitch + yaw + roll）与双拍升力悬停滑翔曲线，彻底消除正视剪刀重叠与边缘锯齿；
         *   · `wsx-wing-fore-*` / `wsx-wing-hind-*`：前翅领拍、后翅内置 10% 空气动力学相位延迟，形成真实丝绸波浪；
         *   · `wsx-butterfly-caustic*`：底部柔和椭球焦散光影随升力呼吸缩放，将三维悬浮体锚定在空间台面上；
         *   · `wsx-butterfly-rig-rest` / `wsx-wing-rest-*`：`resting` 态静栖微呼吸。
         */
        "wsx-butterfly-glide": {
          "0%, 100%": { transform: "translateY(0px) rotateX(17deg) rotateY(-11deg) rotateZ(-6deg)" },
          "14%": { transform: "translateY(1.8px) rotateX(13deg) rotateY(-13deg) rotateZ(-7.2deg)" },
          "33%": { transform: "translateY(-6.2px) rotateX(24deg) rotateY(-14deg) rotateZ(-3.8deg)" },
          "54%": { transform: "translateY(-3.2px) rotateX(16deg) rotateY(-11deg) rotateZ(-6.2deg)" },
          "69%": { transform: "translateY(-4.8px) rotateX(21deg) rotateY(-13deg) rotateZ(-4.8deg)" },
          "85%": { transform: "translateY(-1.3px) rotateX(17deg) rotateY(-11deg) rotateZ(-6deg)" },
        },
        "wsx-butterfly-rig-rest": {
          "0%, 100%": { transform: "translateY(0px) rotateX(18deg) rotateY(-12deg) rotateZ(-6deg)" },
          "50%": { transform: "translateY(-1.5px) rotateX(19.5deg) rotateY(-13deg) rotateZ(-5.5deg)" },
        },
        "wsx-wing-fore-left": {
          "0%, 100%": { transform: "rotateY(11deg) rotateZ(0deg)" },
          "14%": { transform: "rotateY(-18deg) rotateZ(-2.2deg)" },
          "33%": { transform: "rotateY(49deg) rotateZ(4.4deg)" },
          "54%": { transform: "rotateY(9deg) rotateZ(-0.9deg)" },
          "69%": { transform: "rotateY(32deg) rotateZ(2.3deg)" },
          "85%": { transform: "rotateY(10deg) rotateZ(-0.3deg)" },
        },
        "wsx-wing-fore-right": {
          "0%, 100%": { transform: "rotateY(-8deg) rotateZ(0deg)" },
          "14%": { transform: "rotateY(18deg) rotateZ(2.2deg)" },
          "33%": { transform: "rotateY(-37deg) rotateZ(-4.4deg)" },
          "54%": { transform: "rotateY(-6deg) rotateZ(0.9deg)" },
          "69%": { transform: "rotateY(-24deg) rotateZ(-2.3deg)" },
          "85%": { transform: "rotateY(-7deg) rotateZ(0.3deg)" },
        },
        "wsx-wing-hind-left": {
          "0%, 100%": { transform: "rotateY(9deg) rotateZ(0.1deg)" },
          "10%": { transform: "rotateY(9.5deg) rotateZ(0deg)" },
          "24%": { transform: "rotateY(-15.5deg) rotateZ(0.9deg)" },
          "43%": { transform: "rotateY(42deg) rotateZ(-1.8deg)" },
          "64%": { transform: "rotateY(7.8deg) rotateZ(0.4deg)" },
          "79%": { transform: "rotateY(27.5deg) rotateZ(-1deg)" },
          "95%": { transform: "rotateY(8.6deg) rotateZ(0.1deg)" },
        },
        "wsx-wing-hind-right": {
          "0%, 100%": { transform: "rotateY(-6.5deg) rotateZ(-0.1deg)" },
          "10%": { transform: "rotateY(-7deg) rotateZ(0deg)" },
          "24%": { transform: "rotateY(15.5deg) rotateZ(-0.9deg)" },
          "43%": { transform: "rotateY(-31.8deg) rotateZ(1.8deg)" },
          "64%": { transform: "rotateY(-5.2deg) rotateZ(-0.4deg)" },
          "79%": { transform: "rotateY(-20.6deg) rotateZ(1deg)" },
          "95%": { transform: "rotateY(-6deg) rotateZ(-0.1deg)" },
        },
        "wsx-wing-rest-left": {
          "0%, 100%": { transform: "rotateY(20deg) rotateZ(0.5deg)" },
          "50%": { transform: "rotateY(28deg) rotateZ(1.4deg)" },
        },
        "wsx-wing-rest-right": {
          "0%, 100%": { transform: "rotateY(-15deg) rotateZ(-0.5deg)" },
          "50%": { transform: "rotateY(-22deg) rotateZ(-1.4deg)" },
        },
        "wsx-butterfly-caustic": {
          "0%, 100%": { transform: "scale(0.92)", opacity: "0.86" },
          "14%": { transform: "scale(1.04)", opacity: "1" },
          "33%": { transform: "scale(0.68)", opacity: "0.52" },
          "54%": { transform: "scale(0.84)", opacity: "0.76" },
          "69%": { transform: "scale(0.74)", opacity: "0.62" },
          "85%": { transform: "scale(0.89)", opacity: "0.82" },
        },
        "wsx-butterfly-caustic-rest": {
          "0%, 100%": { transform: "scale(0.88)", opacity: "0.62" },
          "50%": { transform: "scale(0.82)", opacity: "0.48" },
        },
        "wsx-shimmer-bar": {
          "0%": { transform: "translateX(-120%)", opacity: "0.35" },
          "50%": { opacity: "0.95" },
          "100%": { transform: "translateX(220%)", opacity: "0.35" },
        },
        /**
         * issue #8471（R13）—— 多人协作、知识图谱与全局交互微动效家族：
         * 全部纯 CSS、零 JS 计时，调用处均配 `motion-reduce:animate-none` / `motion-reduce:hidden`。
         */
        "wsx-presence-pulse": {
          "0%": { transform: "scale(1)", opacity: "0.7" },
          "70%, 100%": { transform: "scale(2.15)", opacity: "0" },
        },
        "wsx-typing-dot": {
          "0%, 60%, 100%": { transform: "translateY(0)", opacity: "0.45" },
          "30%": { transform: "translateY(-3px)", opacity: "1" },
        },
        "wsx-msg-enter": {
          "0%": { opacity: "0", transform: "translateY(6px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "wsx-panel-in": {
          "0%": { opacity: "0", transform: "translateX(12px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
        "wsx-card-enter": {
          "0%": { opacity: "0", transform: "translateY(7px) scale(0.985)" },
          "100%": { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "wsx-success-pop": {
          "0%": { transform: "scale(0.92)", opacity: "0.7" },
          "55%": { transform: "scale(1.04)", opacity: "1" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
        "wsx-stream-caret": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.22" },
        },
      },
      animation: {
        "fade-in": "fade-in 160ms ease-out",
        "butterfly-flap": "butterfly-flap 1.1s ease-in-out infinite",
        "butterfly-drift": "butterfly-drift 1.8s ease-in-out infinite",
        "butterfly-fly": "butterfly-fly 1.6s ease-in-out infinite",
        "meta-particle": "meta-particle 9s ease-in-out infinite",
        "meta-draw": "meta-draw 9s ease-in-out infinite",
        "meta-fill": "meta-fill 9s ease-in-out infinite",
        "meta-wing": "meta-wing 9s ease-in-out infinite",
        "meta-glow": "meta-glow 9s ease-in-out infinite",
        "meta-orbit": "meta-orbit 40s linear infinite",
        "meta-step": "meta-step 9s ease-in-out infinite",
        "meta-step-bar": "meta-step-bar 9s linear infinite",
        "wsx-butterfly-glide": "wsx-butterfly-glide 2.6s cubic-bezier(0.42, 0, 0.24, 1) infinite",
        "wsx-butterfly-rig-rest": "wsx-butterfly-rig-rest 4s ease-in-out infinite",
        "wsx-wing-fore-left": "wsx-wing-fore-left 2.6s cubic-bezier(0.42, 0, 0.24, 1) infinite",
        "wsx-wing-fore-right": "wsx-wing-fore-right 2.6s cubic-bezier(0.42, 0, 0.24, 1) infinite",
        "wsx-wing-hind-left": "wsx-wing-hind-left 2.6s cubic-bezier(0.42, 0, 0.24, 1) infinite",
        "wsx-wing-hind-right": "wsx-wing-hind-right 2.6s cubic-bezier(0.42, 0, 0.24, 1) infinite",
        "wsx-wing-rest-left": "wsx-wing-rest-left 4s ease-in-out infinite",
        "wsx-wing-rest-right": "wsx-wing-rest-right 4s ease-in-out infinite",
        "wsx-butterfly-caustic": "wsx-butterfly-caustic 2.6s cubic-bezier(0.42, 0, 0.24, 1) infinite",
        "wsx-butterfly-caustic-rest": "wsx-butterfly-caustic-rest 4s ease-in-out infinite",
        "wsx-shimmer-bar": "wsx-shimmer-bar 2.2s cubic-bezier(0.4, 0, 0.2, 1) infinite",
        "wsx-presence-pulse": "wsx-presence-pulse 2.2s cubic-bezier(0, 0, 0.2, 1) infinite",
        "wsx-typing-dot": "wsx-typing-dot 1.1s ease-in-out infinite",
        "wsx-msg-enter": "wsx-msg-enter 180ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "wsx-panel-in": "wsx-panel-in 200ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "wsx-card-enter": "wsx-card-enter 220ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "wsx-success-pop": "wsx-success-pop 280ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "wsx-stream-caret": "wsx-stream-caret 1s ease-in-out infinite",
      },
      /**
       * ⚠ 语义化动效 token（F03；契约束 motion-microinteraction I-1，ADR 见
       * contracts/motion-microinteraction/domain.md）。三档 fast/base/slow 是
       * 唯一事实源，取值依据与选值过程写在 app/globals.css 顶部注释——不要在这里
       * 重写第二份依据说明（同一事实不得声明在两处，见 AGENTS.md）。
       * `lint-design.sh` U10 规则拦截裸 `duration-<数字>` / 内建 `ease-linear|in|out|in-out`，
       * 只放行这里定义的语义类名（`duration-fast/base/slow`、`ease-fast/base/slow`）。
       */
      transitionDuration: {
        fast: "150ms",
        base: "200ms",
        slow: "300ms",
      },
      transitionTimingFunction: {
        fast: "cubic-bezier(0.4, 0, 0.2, 1)",
        base: "cubic-bezier(0.4, 0, 0.2, 1)",
        slow: "cubic-bezier(0.4, 0, 0.2, 1)",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
