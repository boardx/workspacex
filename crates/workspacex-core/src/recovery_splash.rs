/// 本地网关在 Next.js standalone 边车冷启动 / 自愈恢复窗口（约 1s）返回的过渡启动页。
/// 采用与前端 `WorkspaceXButterflyLoader` 完全同源的官方 X Logo「化蝶振翅」纯 CSS 矢量动效，
/// 自适应亮/暗系统配色与 `prefers-reduced-motion: reduce` 无障碍降级。
pub const RECOVERY_SPLASH_HTML: &str = r##"<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="refresh" content="1" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>WorkspaceX 正在恢复界面服务…</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #faf9f6;
      --card: rgba(255, 255, 255, 0.88);
      --border: rgba(32, 31, 29, 0.09);
      --fg: #201f1d;
      --muted: #6e6b65;
      --track: rgba(32, 31, 29, 0.08);
      --brand-warm: #f5a04a;
      --brand: #ff0a78;
      --shadow: 0 12px 32px rgba(32, 31, 29, 0.07);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #181715;
        --card: rgba(29, 28, 26, 0.88);
        --border: rgba(255, 255, 255, 0.1);
        --fg: #f3f1ed;
        --muted: #9e9a93;
        --track: rgba(255, 255, 255, 0.1);
        --shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif;
      background: var(--bg);
      color: var(--fg);
    }
    .card {
      width: 100%;
      max-width: 384px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 16px;
      padding: 32px;
      border-radius: 16px;
      background: var(--card);
      border: 1px solid var(--border);
      box-shadow: var(--shadow);
      backdrop-filter: blur(12px);
      text-align: center;
    }
    .loader-svg { width: 96px; height: 96px; overflow: visible; }
    .spine-origin { transform-box: view-box; transform-origin: 96px 96px; }
    @keyframes wsx-aura {
      0%, 100% { transform: scale(0.9); opacity: 0.45; }
      25% { transform: scale(1.06); opacity: 0.82; }
      50% { transform: scale(0.95); opacity: 0.55; }
      75% { transform: scale(1.08); opacity: 0.86; }
    }
    @keyframes wsx-orbit {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes wsx-glide {
      0%, 100% { transform: translateY(1px) rotate(0deg); }
      22% { transform: translateY(-4.5px) rotate(-2deg); }
      48% { transform: translateY(-1.5px) rotate(0.6deg); }
      72% { transform: translateY(-5.5px) rotate(1.8deg); }
      88% { transform: translateY(-1px) rotate(-0.4deg); }
    }
    @keyframes wsx-wing-l {
      0%, 100% { transform: scaleX(1); opacity: 1; }
      20% { transform: scaleX(0.3); opacity: 0.84; }
      46% { transform: scaleX(0.98); opacity: 1; }
      70% { transform: scaleX(0.36); opacity: 0.86; }
      90% { transform: scaleX(1.02); opacity: 1; }
    }
    @keyframes wsx-wing-r {
      0%, 100% { transform: scaleX(1); opacity: 1; }
      23% { transform: scaleX(0.34); opacity: 0.86; }
      49% { transform: scaleX(1); opacity: 1; }
      73% { transform: scaleX(0.4); opacity: 0.88; }
      92% { transform: scaleX(1.02); opacity: 1; }
    }
    @keyframes wsx-shimmer {
      0% { transform: translateX(-110%); }
      100% { transform: translateX(240%); }
    }
    .aura { animation: wsx-aura 2.4s ease-in-out infinite; }
    .orbit { animation: wsx-orbit 9s linear infinite; }
    .glide { animation: wsx-glide 2.4s cubic-bezier(0.42, 0, 0.25, 1) infinite; }
    .wing-l { animation: wsx-wing-l 2.4s cubic-bezier(0.42, 0, 0.25, 1) infinite; }
    .wing-r { animation: wsx-wing-r 2.4s cubic-bezier(0.42, 0, 0.25, 1) infinite; }
    .track {
      width: 96px;
      height: 4px;
      border-radius: 99px;
      background: var(--track);
      overflow: hidden;
    }
    .bar {
      display: block;
      width: 48px;
      height: 100%;
      border-radius: 99px;
      background: linear-gradient(90deg, transparent, var(--brand-warm), var(--brand), transparent);
      animation: wsx-shimmer 1.8s cubic-bezier(0.4, 0, 0.2, 1) infinite;
    }
    p { margin: 0; font-size: 14px; line-height: 1.55; font-weight: 500; color: var(--fg); }
    .sub { font-size: 12px; font-weight: 400; color: var(--muted); margin-top: -8px; }
    @media (prefers-reduced-motion: reduce) {
      .aura, .orbit, .glide, .wing-l, .wing-r, .bar { animation: none !important; }
    }
  </style>
</head>
<body>
  <div class="card" data-testid="workspacex-recovery-splash">
    <svg viewBox="0 0 192 192" class="loader-svg" aria-hidden="true">
      <defs>
        <linearGradient id="wsx-w" gradientUnits="userSpaceOnUse" x1="48" y1="54" x2="148" y2="154">
          <stop offset="0%" stop-color="#f5a04a" />
          <stop offset="100%" stop-color="#ff0a78" />
        </linearGradient>
        <radialGradient id="wsx-sh" gradientUnits="userSpaceOnUse" cx="76" cy="64" r="92">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.24" />
          <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06" />
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="wsx-a" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#f5a04a" stop-opacity="0.3" />
          <stop offset="52%" stop-color="#ff0a78" stop-opacity="0.16" />
          <stop offset="100%" stop-color="#ff0a78" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="wsx-o" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#f5a04a" stop-opacity="0.9" />
          <stop offset="65%" stop-color="#ff0a78" stop-opacity="0.75" />
          <stop offset="100%" stop-color="#ff0a78" stop-opacity="0" />
        </linearGradient>
      </defs>
      <circle cx="96" cy="96" r="86" fill="url(#wsx-a)" class="spine-origin aura" />
      <circle cx="96" cy="96" r="80" fill="none" stroke="var(--border)" stroke-width="1" stroke-dasharray="2 7" stroke-linecap="round" />
      <circle cx="96" cy="96" r="80" fill="none" stroke="url(#wsx-o)" stroke-width="1.75" stroke-dasharray="92 410" stroke-linecap="round" class="spine-origin orbit" />
      <g class="spine-origin glide">
        <g transform="translate(-6 -2) rotate(-9.85 96 96)">
          <g class="spine-origin wing-l">
            <path d="M96 113.6C92.1 113.6 88 117.7 84.4 120.5C80.9 123.3 78.5 127.9 74.8 130.6C71.1 133.2 66.5 136 62.2 136.2C58 136.4 51.6 134.7 49.5 131.8C47.4 128.8 47.7 122.2 49.4 118.5C51.2 114.8 55.9 111.7 59.9 109.8C64 107.9 69.2 108.4 73.6 107C77.9 105.6 84.1 104.3 85.9 101.3C87.7 98.4 86.8 92.1 84.3 89.3C81.9 86.5 75.7 86 71.4 84.5C67 82.9 61.9 82.5 58.3 80C54.7 77.5 50.7 73.5 49.7 69.5C48.7 65.5 50 58.9 52.6 56C55.1 53.1 61.1 51.9 65.2 52.3C69.3 52.7 73.9 55.6 77.2 58.5C80.6 61.4 82.3 66.4 85.4 69.7C88.5 73 92.5 78.4 96 78.4C100.5 78.4 100.5 113.6 96 113.6Z" fill="url(#wsx-w)" />
            <path d="M96 113.6C92.1 113.6 88 117.7 84.4 120.5C80.9 123.3 78.5 127.9 74.8 130.6C71.1 133.2 66.5 136 62.2 136.2C58 136.4 51.6 134.7 49.5 131.8C47.4 128.8 47.7 122.2 49.4 118.5C51.2 114.8 55.9 111.7 59.9 109.8C64 107.9 69.2 108.4 73.6 107C77.9 105.6 84.1 104.3 85.9 101.3C87.7 98.4 86.8 92.1 84.3 89.3C81.9 86.5 75.7 86 71.4 84.5C67 82.9 61.9 82.5 58.3 80C54.7 77.5 50.7 73.5 49.7 69.5C48.7 65.5 50 58.9 52.6 56C55.1 53.1 61.1 51.9 65.2 52.3C69.3 52.7 73.9 55.6 77.2 58.5C80.6 61.4 82.3 66.4 85.4 69.7C88.5 73 92.5 78.4 96 78.4C100.5 78.4 100.5 113.6 96 113.6Z" fill="url(#wsx-sh)" />
          </g>
          <g class="spine-origin wing-r">
            <path d="M96 78.4C100.8 78.4 106.7 75.2 110.4 71.6C114.1 68 115.5 61.7 118.1 56.8C120.7 51.9 122.3 45.9 126 42.2C129.7 38.4 135.3 35 140.3 34.2C145.4 33.4 152.4 34.4 156.4 37.2C160.4 40.1 163.9 46.3 164.2 51.2C164.5 56 161.5 62.3 158.2 66.4C154.9 70.4 149.4 73.4 144.4 75.5C139.3 77.5 133.3 77.1 128 78.7C122.7 80.2 115.8 81.3 112.6 84.7C109.3 88.1 106.8 95.4 108.3 99.3C109.9 103.3 117 106.1 121.9 108.4C126.8 110.7 133.4 110.2 137.8 113.1C142.1 116.1 146 121.2 147.8 126.1C149.6 131.1 149.4 137.4 148.6 142.7C147.7 148 146 154.3 142.6 158C139.2 161.7 132.7 165 128 164.7C123.3 164.3 117.3 160.3 114.5 156.1C111.7 152 112.1 145.3 111 139.9C109.9 134.4 110.6 127.8 108.1 123.4C105.6 119.1 100 113.6 96 113.6C91.5 113.6 91.5 78.4 96 78.4Z" fill="url(#wsx-w)" />
            <path d="M96 78.4C100.8 78.4 106.7 75.2 110.4 71.6C114.1 68 115.5 61.7 118.1 56.8C120.7 51.9 122.3 45.9 126 42.2C129.7 38.4 135.3 35 140.3 34.2C145.4 33.4 152.4 34.4 156.4 37.2C160.4 40.1 163.9 46.3 164.2 51.2C164.5 56 161.5 62.3 158.2 66.4C154.9 70.4 149.4 73.4 144.4 75.5C139.3 77.5 133.3 77.1 128 78.7C122.7 80.2 115.8 81.3 112.6 84.7C109.3 88.1 106.8 95.4 108.3 99.3C109.9 103.3 117 106.1 121.9 108.4C126.8 110.7 133.4 110.2 137.8 113.1C142.1 116.1 146 121.2 147.8 126.1C149.6 131.1 149.4 137.4 148.6 142.7C147.7 148 146 154.3 142.6 158C139.2 161.7 132.7 165 128 164.7C123.3 164.3 117.3 160.3 114.5 156.1C111.7 152 112.1 145.3 111 139.9C109.9 134.4 110.6 127.8 108.1 123.4C105.6 119.1 100 113.6 96 113.6C91.5 113.6 91.5 78.4 96 78.4Z" fill="url(#wsx-sh)" />
          </g>
          <path d="M96 78.4C99.4 78.4 100.2 87 100.2 96C100.2 105 99.4 113.6 96 113.6C92.6 113.6 91.8 105 91.8 96C91.8 87 92.6 78.4 96 78.4Z" fill="url(#wsx-w)" />
          <path d="M96 78.4C99.4 78.4 100.2 87 100.2 96C100.2 105 99.4 113.6 96 113.6C92.6 113.6 91.8 105 91.8 96C91.8 87 92.6 78.4 96 78.4Z" fill="url(#wsx-sh)" />
        </g>
      </g>
    </svg>
    <div class="track" aria-hidden="true"><span class="bar"></span></div>
    <p>WorkspaceX 本地界面服务正在自愈启动，1 秒后自动进入…</p>
    <span class="sub">正在为你唤醒本地工作空间</span>
  </div>
</body>
</html>"##;

#[cfg(test)]
mod tests {
    use super::RECOVERY_SPLASH_HTML;

    #[test]
    fn recovery_splash_contains_butterfly_x_svg_and_auto_refresh() {
        assert!(RECOVERY_SPLASH_HTML.contains("data-testid=\"workspacex-recovery-splash\""));
        assert!(RECOVERY_SPLASH_HTML.contains("http-equiv=\"refresh\" content=\"1\""));
        assert!(RECOVERY_SPLASH_HTML.contains("WorkspaceX 本地界面服务正在自愈启动"));
        assert!(RECOVERY_SPLASH_HTML.contains("prefers-reduced-motion: reduce"));
        assert!(RECOVERY_SPLASH_HTML.contains("wing-l"));
        assert!(RECOVERY_SPLASH_HTML.contains("wing-r"));
    }
}
