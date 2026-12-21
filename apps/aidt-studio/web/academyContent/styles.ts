// Scoped styles for the Learning Center (prefix: acx-). Injected once by academy.ts so the
// embeddable API (chips + concept modal) works on any page without touching style.css.

export const ACADEMY_CSS = `
.acx-page{--acx-ink:var(--ink,#18181b);--acx-muted:var(--muted,#64615b);--acx-border:var(--border,#e5e2dc);--acx-surface:var(--surface,#f7f6f3);}
.acx-page{max-width:1180px;margin:0 auto;padding:22px 28px 64px;color:var(--acx-ink)}

/* ---------- hero ---------- */
.acx-hero{display:flex;gap:24px;align-items:flex-end;justify-content:space-between;flex-wrap:wrap;padding:6px 2px 18px}
.acx-hero-main{flex:1;min-width:300px}
.acx-kicker{display:inline-block;font-size:12px;font-weight:700;letter-spacing:.06em;color:var(--acx-muted);text-transform:uppercase}
.acx-hero h1{margin:6px 0 6px;font-size:30px;line-height:1.2;letter-spacing:-.01em;font-weight:800}
.acx-hero p{margin:0;max-width:640px;color:var(--acx-muted);font-size:14.5px;line-height:1.6}
.acx-progress{display:flex;align-items:center;gap:10px;margin-top:14px;font-size:12.5px;color:var(--acx-muted);font-weight:600}
.acx-mini-bar{display:inline-block;width:64px;height:5px;border-radius:999px;background:rgba(15,23,42,.08);overflow:hidden;vertical-align:middle}
.acx-mini-bar.is-lg{width:220px;height:6px}
.acx-mini-bar i{display:block;height:100%;background:var(--acx-acc,#16a34a);border-radius:inherit;transition:width .4s}
.acx-hero-side{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.acx-search{display:flex;align-items:center;gap:6px;background:#fff;border:1px solid var(--acx-border);border-radius:999px;padding:0 14px;height:38px;min-width:260px;box-shadow:0 1px 2px rgba(15,23,42,.04)}
.acx-search input{border:0;outline:0;background:transparent;font:inherit;font-size:13.5px;flex:1;min-width:0;padding:0;height:36px;box-shadow:none}
.acx-search:focus-within{border-color:#94a3b8;box-shadow:0 0 0 3px rgba(148,163,184,.25)}

/* ---------- buttons ---------- */
.acx-btn-primary,.acx-btn-ghost,.acx-btn-white{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 16px;border-radius:999px;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer;white-space:nowrap;transition:transform .15s,background .15s,box-shadow .15s,border-color .15s}
.acx-btn-primary{background:#18181b;color:#fff;border:1px solid #18181b}
.acx-btn-primary:hover{background:#000;transform:translateY(-1px)}
.acx-btn-ghost{background:#fff;color:var(--acx-ink,#18181b);border:1px solid var(--acx-border,#e5e2dc)}
.acx-btn-ghost:hover:not(:disabled){border-color:#a8a29e}
.acx-btn-ghost:disabled{opacity:.4;cursor:default}
.acx-btn-ghost.is-done{color:#15803d;border-color:#bbf7d0;background:#f0fdf4}
.acx-btn-white{background:#fff;color:var(--acx-acc,#18181b);border:0;box-shadow:0 6px 18px rgba(0,0,0,.18)}
.acx-btn-white:hover{transform:translateY(-1px)}

/* ---------- tabs (segmented step navigator) ---------- */
.acx-tabs{position:sticky;top:0;z-index:5;display:flex;gap:6px;padding:6px;margin:0 0 20px;background:rgba(247,246,243,.92);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid var(--acx-border);border-radius:16px;overflow-x:auto;scrollbar-width:none}
.acx-tabs::-webkit-scrollbar{display:none}
.acx-tab{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 14px;border:0;border-radius:11px;background:transparent;color:var(--acx-muted);font:inherit;font-size:13.5px;font-weight:700;cursor:pointer;transition:background .15s,color .15s,box-shadow .15s}
.acx-tab:hover{color:var(--acx-ink);background:rgba(255,255,255,.7)}
.acx-tab.is-on{background:#fff;color:var(--acx-ink);box-shadow:0 1px 3px rgba(15,23,42,.1),0 1px 2px rgba(15,23,42,.06)}
.acx-tab.is-step{flex:1 0 auto;justify-content:center}
.acx-tab-num{font-size:11px;font-weight:800;color:var(--acx-acc);font-variant-numeric:tabular-nums}
.acx-tab-c{font-size:11px;font-weight:600;color:#a8a29e;font-variant-numeric:tabular-nums}
.acx-tab.is-step.is-on{box-shadow:inset 0 -2px 0 var(--acx-acc),0 1px 3px rgba(15,23,42,.1)}

/* ---------- sections ---------- */
.acx-sec{margin:0 0 30px}
.acx-sec-head{margin:0 0 14px}
.acx-sec-head h2{margin:0 0 4px;font-size:19px;font-weight:800;letter-spacing:-.005em}
.acx-sec-head p{margin:0;color:var(--acx-muted);font-size:13.5px;line-height:1.55}
.acx-group-h{display:flex;align-items:center;gap:8px;margin:22px 0 10px;font-size:15px;font-weight:800}
.acx-dotc{width:10px;height:10px;border-radius:50%;background:var(--acx-acc)}
.acx-empty{color:var(--acx-muted)}
.acx-ok{color:#16a34a;font-style:normal;font-weight:800}

/* ---------- overview map ---------- */
.acx-map{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.acx-map-card{display:flex;flex-direction:column;background:#fff;border:1px solid var(--acx-border);border-radius:18px;padding:6px;box-shadow:0 1px 2px rgba(15,23,42,.04);transition:box-shadow .2s,transform .2s}
.acx-map-card:hover{box-shadow:0 10px 26px rgba(15,23,42,.08);transform:translateY(-2px)}
.acx-map-head{display:flex;align-items:center;gap:12px;width:100%;padding:12px 12px 10px;border:0;background:transparent;text-align:left;cursor:pointer;font:inherit;color:inherit;border-radius:12px}
.acx-map-head:hover{background:var(--acx-surface)}
.acx-map-num{flex:0 0 auto;display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:var(--acx-acc);color:#fff;font-weight:800;font-size:14px;font-variant-numeric:tabular-nums}
.acx-map-name{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.acx-map-name strong{font-size:16px}
.acx-map-name small{font-size:12.5px;color:var(--acx-muted);line-height:1.4}
.acx-map-go{color:#a8a29e;font-weight:700}
.acx-map-tools{display:flex;flex-wrap:wrap;gap:6px;padding:4px 12px 12px}
.acx-map-tool{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 10px;border-radius:999px;border:1px solid var(--acx-border);background:var(--acx-surface);font:inherit;font-size:12.5px;font-weight:600;color:var(--acx-ink);cursor:pointer;transition:background .15s,border-color .15s}
.acx-map-tool:hover{background:#fff;border-color:var(--acx-acc)}
.acx-map-tool.is-done{background:#f0fdf4;border-color:#bbf7d0}
.acx-map-note{margin:12px 2px 0;font-size:12.5px;color:var(--acx-muted)}
.acx-map-foot{display:flex;align-items:center;gap:8px;margin-top:auto;padding:8px 12px 10px;border-top:1px solid #f1efe9;font-size:11.5px;color:#a8a29e;font-weight:600}

/* ---------- step header ---------- */
.acx-step-head{display:flex;gap:20px;align-items:flex-end;justify-content:space-between;flex-wrap:wrap;color:#fff;border-radius:22px;padding:24px 26px;margin:0 0 14px;box-shadow:0 12px 30px rgba(15,23,42,.12)}
.acx-step-head-main{flex:1;min-width:280px}
.acx-step-kicker{font-size:12px;font-weight:700;opacity:.8;letter-spacing:.04em}
.acx-step-head h2{margin:4px 0 2px;font-size:30px;font-weight:800;letter-spacing:-.01em}
.acx-step-head h2 span{font-size:16px;font-weight:600;opacity:.65;margin-left:8px}
.acx-step-q{margin:0 0 6px;font-size:16px;font-weight:700}
.acx-step-goal{margin:0;font-size:13.5px;line-height:1.6;opacity:.88;max-width:720px}
.acx-step-out{display:inline-block;margin-top:12px;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.16);font-size:12.5px}
.acx-flow{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:0 0 16px;font-size:12.5px;color:var(--acx-muted)}
.acx-flow>span{font-weight:700;margin-right:4px}
.acx-flow i{font-style:normal;color:#c8c3ba}
.acx-flow button{border:0;background:transparent;font:inherit;font-size:12.5px;font-weight:700;color:var(--acx-ink);cursor:pointer;padding:4px 6px;border-radius:8px}
.acx-flow button:hover{background:#fff}

/* ---------- concept cards ---------- */
.acx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}
.acx-card{display:flex;flex-direction:column;text-align:left;padding:0;border:1px solid var(--acx-border);background:#fff;border-radius:18px;overflow:hidden;cursor:pointer;font:inherit;color:inherit;transition:box-shadow .2s,transform .2s,border-color .2s}
.acx-card:hover{box-shadow:0 12px 28px rgba(15,23,42,.09);transform:translateY(-2px)}
.acx-card:focus-visible,.acx-vcard:focus-visible,.acx-chip:focus-visible{outline:3px solid rgba(37,99,235,.35);outline-offset:2px}
.acx-card-thumb{position:relative;display:block;aspect-ratio:2/1;overflow:hidden}
.acx-card-thumb svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.acx-card-play{position:absolute;left:12px;bottom:10px;display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:rgba(255,255,255,.95);color:#18181b;font-size:12px;box-shadow:0 4px 12px rgba(0,0,0,.25);transition:transform .2s}
.acx-card:hover .acx-card-play,.acx-vcard:hover .acx-card-play{transform:scale(1.1)}
.acx-card-dur{position:absolute;right:10px;bottom:10px;padding:2px 8px;border-radius:999px;background:rgba(0,0,0,.55);color:#fff;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums}
.acx-card-body{display:flex;flex-direction:column;gap:6px;padding:12px 14px 14px}
.acx-card-top{display:flex;align-items:center;gap:6px}
.acx-card-top strong{font-size:15px;flex:1}
.acx-card-icon{font-size:16px}
.acx-card-sum{font-size:12.5px;line-height:1.55;color:var(--acx-muted);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.acx-card-meta{font-size:11.5px;color:#a8a29e;font-weight:600}
.acx-card.is-done{border-color:#bbf7d0}
.acx-badge-ok{display:inline-flex;align-items:center;padding:1px 8px;border-radius:999px;background:#dcfce7;color:#15803d;font-size:11px;font-weight:800}

/* ---------- video cards ---------- */
.acx-vgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
.acx-vcard{display:flex;flex-direction:column;gap:4px;text-align:left;padding:0 0 12px;border:1px solid var(--acx-border);border-radius:16px;background:#fff;overflow:hidden;cursor:pointer;font:inherit;color:inherit;transition:box-shadow .2s,transform .2s}
.acx-vcard:hover{box-shadow:0 10px 24px rgba(15,23,42,.08);transform:translateY(-2px)}
.acx-vcard-t{padding:8px 12px 0;font-size:13.5px;font-weight:700;line-height:1.4}
.acx-vcard-c{padding:0 12px;font-size:11.5px;color:var(--acx-muted)}

/* ---------- double diamond explorer ---------- */
.acx-dd-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:14px 0 10px}
.acx-dd-tab{height:32px;padding:0 12px;border-radius:999px;border:1px solid var(--acx-border,#e5e2dc);background:#fff;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;color:var(--acx-muted,#64615b)}
.acx-dd-tab.is-on{background:var(--acx-acc);border-color:var(--acx-acc);color:#fff}
.acx-dd{border:1px solid var(--acx-border,#e5e2dc);border-radius:14px;padding:14px;background:#fff}
.acx-dd-row{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}
.acx-dd-mode{font-size:12px;font-weight:800;color:var(--acx-acc)}
.acx-dd-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.acx-dd-grid span{font-size:12px;font-weight:800;color:var(--acx-muted,#64615b)}
.acx-dd-grid p{margin:4px 0 0;font-size:13px;line-height:1.55}

/* ---------- embeddable chips ---------- */
.acx-chips{display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center;vertical-align:middle}
.acx-chip{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 10px;border-radius:999px;border:1px solid var(--acx-acc-bd,#c7d2fe);background:var(--acx-acc-bg,#eef2ff);color:var(--acx-acc,#3730a3);font-family:inherit;font-size:12px;line-height:1;font-weight:650;white-space:nowrap;cursor:pointer;transition:background .15s,transform .15s,box-shadow .15s}
.acx-chip:hover{background:#fff;box-shadow:0 2px 8px rgba(15,23,42,.08);transform:translateY(-1px)}
.acx-chip-arrow{font-size:10px;opacity:.7}
.acx-chip.is-more{padding:0 9px;font-weight:800}

/* ---------- overlays ---------- */
.acx-backdrop{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(15,23,42,.46);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);animation:acxFade .18s ease}
.acx-backdrop.is-dark{background:rgba(2,6,23,.78)}
.acx-x{display:grid;place-items:center;width:32px;height:32px;flex:0 0 auto;border-radius:50%;border:0;background:rgba(15,23,42,.06);color:#18181b;font-size:15px;cursor:pointer;transition:background .15s}
.acx-x:hover{background:rgba(15,23,42,.12)}
.acx-x.is-light{background:rgba(255,255,255,.14);color:#fff}
.acx-x.is-light:hover{background:rgba(255,255,255,.26)}
@keyframes acxFade{from{opacity:0}to{opacity:1}}
@keyframes acxPop{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}

/* fullscreen video dialog */
.acx-vdialog{width:min(900px,100%);background:#0b0f19;color:#fff;border-radius:20px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.5);animation:acxPop .25s ease}
.acx-vhead{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 18px}
.acx-vhead h3{margin:2px 0 0;font-size:16px;font-weight:800}
.acx-vcat{font-size:11.5px;color:#94a3b8;font-weight:700}
.acx-vfoot{padding:8px 18px 12px;font-size:11px;color:#64748b}

/* concept modal */
.acx-cm{display:flex;flex-direction:column;width:min(880px,100%);max-height:min(92vh,980px);background:#fff;color:#18181b;border-radius:22px;overflow:hidden;box-shadow:0 30px 80px rgba(15,23,42,.35);animation:acxPop .25s ease}
.acx-cm-head{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid #efece6}
.acx-step-pill{flex:0 0 auto;padding:4px 10px;border-radius:999px;color:#fff;font-size:12px;font-weight:800}
.acx-cm-tabs{flex:1;min-width:0;display:flex;gap:4px;overflow-x:auto;scrollbar-width:none}
.acx-cm-tabs::-webkit-scrollbar{display:none}
.acx-cm-tab{flex:0 0 auto;height:30px;padding:0 11px;border-radius:999px;border:0;background:transparent;font:inherit;font-size:12.5px;font-weight:700;color:#78716c;cursor:pointer;white-space:nowrap}
.acx-cm-tab:hover{background:#f5f5f4;color:#18181b}
.acx-cm-tab.is-on{background:#18181b;color:#fff}
.acx-cm-tab i{font-style:normal;color:#22c55e}
.acx-cm-body{flex:1;min-height:0;overflow-y:auto;padding:16px 22px 22px}
.acx-cm-player{margin-bottom:18px}
.acx-cm-title{display:flex;align-items:center;gap:12px}
.acx-cm-title>div{flex:1;min-width:0}
.acx-cm-icon{display:grid;place-items:center;width:46px;height:46px;border-radius:14px;font-size:24px;flex:0 0 auto}
.acx-cm-title h2{margin:0;font-size:22px;font-weight:800;letter-spacing:-.005em}
.acx-cm-origin{margin:2px 0 0;font-size:12px;color:#78716c}
.acx-cm-def{margin:12px 0 14px;font-size:16px;line-height:1.65;font-weight:600;color:#1c1917}
.acx-cm-meta{display:grid;grid-template-columns:1fr 160px;gap:10px}
.acx-cm-meta>div{background:#f7f6f3;border-radius:14px;padding:10px 14px}
.acx-cm-meta span{font-size:11.5px;font-weight:800;color:#78716c}
.acx-cm-meta p{margin:4px 0 0;font-size:13.5px;line-height:1.55}
.acx-cm-h{margin:20px 0 10px;font-size:14px;font-weight:800;color:#18181b}
.acx-cm-steps{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.acx-cm-steps li{display:flex;gap:12px;align-items:flex-start}
.acx-cm-steps b{flex:0 0 auto;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;color:#fff;font-size:12px;margin-top:1px}
.acx-cm-steps strong{display:block;font-size:14px}
.acx-cm-steps span{display:block;font-size:13px;color:#57534e;line-height:1.55}
.acx-cm-example{background:#fef9c3;border:1px solid #fde68a;border-radius:14px;padding:12px 16px;font-size:14px;line-height:1.7;color:#422006}
.acx-cm-mistakes{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.acx-cm-mistakes li{display:flex;gap:10px;font-size:13.5px;line-height:1.55}
.acx-cm-mistakes i{flex:0 0 auto;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:#fee2e2;color:#dc2626;font-style:normal;font-size:11px;font-weight:800;margin-top:1px}
.acx-cm-tip{margin-top:16px;padding:10px 14px;border-radius:12px;background:#eff6ff;color:#1e3a8a;font-size:13px;line-height:1.6}
.acx-cm-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;border-top:1px solid #efece6;background:#fcfbf9}
.acx-cm-foot-mid{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.acx-cm-foot .acx-btn-ghost,.acx-cm-foot .acx-btn-primary{height:34px;font-size:12.5px;padding:0 13px}

/* step guide modal */
.acx-sm{display:flex;flex-direction:column;width:min(640px,100%);max-height:90vh;background:#fff;border-radius:22px;overflow:hidden;box-shadow:0 30px 80px rgba(15,23,42,.35);animation:acxPop .25s ease}
.acx-sm-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:20px 22px;color:#fff}
.acx-sm-kicker{font-size:12px;font-weight:700;opacity:.8}
.acx-sm-head h2{margin:4px 0 6px;font-size:19px;font-weight:800;line-height:1.35}
.acx-sm-head p{margin:0;font-size:13px;line-height:1.55;opacity:.9}
.acx-sm-body{flex:1;min-height:0;overflow-y:auto;padding:14px 16px}
.acx-sm-out{font-size:12.5px;color:#57534e;margin:0 4px 10px}
.acx-sm-list{display:grid;gap:8px}
.acx-sm-item{display:flex;align-items:center;gap:12px;width:100%;padding:10px 12px;border:1px solid #efece6;border-radius:14px;background:#fff;text-align:left;font:inherit;color:inherit;cursor:pointer;transition:border-color .15s,box-shadow .15s}
.acx-sm-item:hover{border-color:var(--acx-acc);box-shadow:0 6px 16px rgba(15,23,42,.06)}
.acx-sm-icon{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;font-size:20px;flex:0 0 auto}
.acx-sm-txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.acx-sm-txt strong{font-size:14px}
.acx-sm-txt small{font-size:12px;color:#78716c;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.acx-sm-play{flex:0 0 auto;font-size:11.5px;font-weight:800;color:var(--acx-acc);font-variant-numeric:tabular-nums}
.acx-sm-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 16px;border-top:1px solid #efece6;font-size:12px;color:#78716c}

/* ---------- player ---------- */
.acx-player{background:#0b0f19;color:#fff;border-radius:16px;overflow:hidden;user-select:none}
.acx-stage{position:relative;aspect-ratio:2/1;max-height:min(52vh,440px);width:100%;display:flex;align-items:center;justify-content:center;padding:14px 22px;overflow:hidden;transition:background .45s ease;cursor:pointer}
.acx-player.is-compact .acx-stage{max-height:min(40vh,320px)}
.acx-stage-inner{width:100%;height:100%;display:flex;align-items:center;justify-content:center;animation:acxScene .55s ease both}
.acx-stage-inner>svg{width:100%;height:100%}
@keyframes acxScene{from{opacity:0;transform:scale(.985)}to{opacity:1;transform:none}}
.acx-lang-zh [data-l="en"],.acx-lang-en [data-l="zh"]{display:none !important}
.acx-cap{padding:10px 16px 6px;min-height:58px}
.acx-cap-head{display:flex;align-items:baseline;gap:8px}
.acx-cap-idx{font-size:11px;font-weight:800;color:#64748b;font-variant-numeric:tabular-nums}
.acx-cap-head strong{font-size:14.5px;font-weight:800}
.acx-sub p{margin:3px 0 0;font-size:13px;line-height:1.5;color:#cbd5e1}
.acx-sub p.is-second{color:#94a3b8;font-size:12px}
.acx-track{height:3px;background:rgba(255,255,255,.1)}
.acx-fill{height:100%;width:0;background:linear-gradient(90deg,#f43f5e,#f59e0b);transition:width .15s linear}
.acx-ctrl{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px 10px;flex-wrap:wrap}
.acx-ctrl-l,.acx-ctrl-r{display:flex;align-items:center;gap:4px}
.acx-pbtn{display:grid;place-items:center;width:32px;height:32px;border-radius:50%;border:0;background:transparent;color:#e2e8f0;font-size:13px;cursor:pointer}
.acx-pbtn:hover{background:rgba(255,255,255,.1)}
.acx-pbtn-main{background:#fff;color:#0b0f19;font-size:12px;font-weight:800}
.acx-pbtn-main:hover{background:#e2e8f0}
.acx-dots{display:flex;gap:5px;margin-left:8px}
.acx-dot{width:22px;height:5px;border-radius:999px;border:0;padding:0;background:rgba(255,255,255,.2);cursor:pointer;transition:background .2s,width .2s}
.acx-dot.is-done{background:rgba(255,255,255,.55)}
.acx-dot.is-on{background:#fff;width:32px}
.acx-pill{height:28px;padding:0 10px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:transparent;color:#e2e8f0;font:inherit;font-size:11.5px;font-weight:700;cursor:pointer}
.acx-pill:hover{background:rgba(255,255,255,.08)}
.acx-pill.is-on{background:#fff;color:#0b0f19}
.acx-pill.is-off{opacity:.55}
.acx-poster{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;border:0;background:rgba(2,6,23,.38);color:#fff;font:inherit;cursor:pointer;transition:background .2s}
.acx-poster:hover{background:rgba(2,6,23,.25)}
.acx-poster-play{display:grid;place-items:center;width:64px;height:64px;border-radius:50%;background:#fff;color:#0b0f19;font-size:22px;box-shadow:0 10px 30px rgba(0,0,0,.35);transition:transform .2s}
.acx-poster:hover .acx-poster-play{transform:scale(1.07)}
.acx-poster-t{font-size:13px;font-weight:800;text-shadow:0 1px 6px rgba(0,0,0,.4)}
.acx-done{position:absolute;inset:0;display:grid;place-items:center;background:rgba(2,6,23,.72);backdrop-filter:blur(3px);animation:acxFade .25s ease;cursor:default}
.acx-done-card{display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;padding:16px;max-width:90%}
.acx-done-emoji{font-size:34px}
.acx-done-card strong{font-size:18px}
.acx-done-card>span{font-size:12.5px;color:#cbd5e1}
.acx-done-btns{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:8px}
.acx-done-btns button{height:34px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.25);background:transparent;color:#fff;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.acx-done-btns button.is-primary{background:#fff;color:#0b0f19;border-color:#fff}

/* ---------- HTML scenes inside the stage ---------- */
.acx-sc{width:100%;height:100%;display:flex;flex-direction:column;justify-content:center;gap:12px;color:#fff;text-align:left;padding:4px 8px;box-sizing:border-box}
.acx-sc-kicker{font-size:13px;font-weight:800;letter-spacing:.04em;color:rgba(255,255,255,.72);animation:acxRise .45s ease both}
.acx-sc-big{font-size:clamp(16px,2.5vw,24px);font-weight:800;line-height:1.5;animation:acxRise .5s .15s ease both}
.acx-sc-pillrow{display:flex;gap:8px;flex-wrap:wrap;animation:acxRise .5s .35s ease both}
.acx-sc-pill{padding:5px 12px;border-radius:999px;background:rgba(255,255,255,.16);font-size:12.5px;font-weight:700}
.acx-sc-steps{list-style:none;margin:0;padding:0;display:grid;gap:9px}
.acx-sc-how.is-grid .acx-sc-steps{grid-template-columns:1fr 1fr;gap:9px 18px}
.acx-sc-steps li{display:flex;gap:10px;align-items:flex-start;animation:acxRise .45s ease both}
.acx-sc-steps b{flex:0 0 auto;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#fff;color:#0f172a;font-size:12px;font-weight:800}
.acx-sc-steps strong{display:block;font-size:clamp(13px,1.8vw,16px);line-height:1.3}
.acx-sc-steps small{display:block;font-size:clamp(11px,1.4vw,12.5px);line-height:1.4;opacity:.78;margin-top:2px}
.acx-sc-note{align-self:center;max-width:94%;background:#fef9c3;color:#422006;border-radius:6px;padding:16px 20px;font-size:clamp(13px,1.9vw,17px);line-height:1.65;font-weight:600;transform:rotate(-1deg);box-shadow:0 12px 30px rgba(0,0,0,.3);animation:acxNote .6s .15s ease both}
.acx-sc-example{align-items:stretch}
.acx-sc-example .acx-sc-kicker{text-align:center}
.acx-sc-mis{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.acx-sc-mis li{display:flex;gap:10px;align-items:flex-start;font-size:clamp(13px,1.9vw,16.5px);line-height:1.5;font-weight:700;animation:acxRise .45s ease both}
.acx-sc-mis i{flex:0 0 auto;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#fecaca;color:#b91c1c;font-style:normal;font-size:12px;font-weight:800}
.acx-sc-timebox{align-self:flex-start;padding:6px 14px;border-radius:999px;background:#fff;color:#0f172a;font-size:13px;font-weight:800;animation:acxRise .45s 1.6s ease both}
@keyframes acxRise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes acxNote{from{opacity:0;transform:rotate(-4deg) scale(.94)}to{opacity:1;transform:rotate(-1deg)}}

/* ---------- responsive ---------- */
@media (max-width:980px){.acx-map{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:640px){
  .acx-page{padding:16px 14px 48px}
  .acx-map{grid-template-columns:1fr}
  .acx-hero h1{font-size:24px}
  .acx-search{min-width:0;flex:1}
  .acx-cm-meta{grid-template-columns:1fr}
  .acx-dd-grid{grid-template-columns:1fr}
  .acx-sc-how.is-grid .acx-sc-steps{grid-template-columns:1fr}
  .acx-sc-steps small{display:none}
  .acx-cm-foot{flex-wrap:wrap}
}
@media (prefers-reduced-motion:reduce){
  .acx-page *,.acx-backdrop *{animation:none !important;transition:none !important}
}
/* Fullscreen cinema mode for Learning Center short videos (true 100% viewport + native Fullscreen API) */
.acx-player.is-fullscreen,
.acx-player:fullscreen,
.acx-player:-webkit-full-screen {
  position: fixed !important;
  inset: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  height: 100dvh !important;
  max-width: none !important;
  max-height: none !important;
  margin: 0 !important;
  border-radius: 0 !important;
  z-index: 6000 !important;
  display: flex !important;
  flex-direction: column !important;
  background: #0b1020 !important;
}
.acx-player.is-fullscreen .acx-stage,
.acx-player.is-compact.is-fullscreen .acx-stage,
.acx-player:fullscreen .acx-stage,
.acx-player:-webkit-full-screen .acx-stage {
  flex: 1 1 auto !important;
  aspect-ratio: auto !important;
  min-height: 0 !important;
  max-height: none !important;
  height: 100% !important;
  width: 100% !important;
  padding: 24px 40px !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
}
.acx-player.is-fullscreen .acx-stage-inner,
.acx-player:fullscreen .acx-stage-inner,
.acx-player:-webkit-full-screen .acx-stage-inner {
  width: 100% !important;
  height: 100% !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
}
.acx-player.is-fullscreen .acx-stage svg,
.acx-player:fullscreen .acx-stage svg,
.acx-player:-webkit-full-screen .acx-stage svg {
  width: 100% !important;
  height: 100% !important;
  max-height: 100% !important;
  max-width: 100% !important;
}
.acx-player.is-fullscreen .acx-cap,
.acx-player:fullscreen .acx-cap {
  flex: 0 0 auto !important;
  padding: 14px 32px 10px !important;
}
.acx-player.is-fullscreen .acx-sub p,
.acx-player:fullscreen .acx-sub p {
  font-size: 16px !important;
  line-height: 1.6 !important;
}
.acx-player.is-fullscreen .acx-ctrl,
.acx-player:fullscreen .acx-ctrl {
  flex: 0 0 auto !important;
  padding: 12px 32px 18px !important;
}

/* +N concept chips dropdown menu */
.acx-more-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}
.acx-more-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  min-width: 260px;
  max-width: 320px;
  background: #ffffff;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  box-shadow: 0 14px 36px rgba(15, 23, 42, 0.16);
  padding: 6px;
  z-index: 1200;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.acx-more-menu[hidden] {
  display: none !important;
}
.acx-more-menu-head {
  font-size: 11px;
  font-weight: 700;
  color: #64748b;
  padding: 5px 8px 4px;
  border-bottom: 1px solid #f1f5f9;
  margin-bottom: 2px;
}
.acx-more-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  text-align: left;
  padding: 8px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #0f172a;
  cursor: pointer;
  transition: background 0.12s ease;
}
.acx-more-item:hover {
  background: #f1f5f9;
  color: #0f172a;
}
.acx-more-item-icon {
  font-size: 16px;
  flex: 0 0 auto;
}
.acx-more-item-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.acx-more-item-body strong {
  font-size: 12.5px;
  font-weight: 700;
  color: #0f172a;
  line-height: 1.25;
}
.acx-more-item-body small {
  font-size: 11px;
  color: #64748b;
  line-height: 1.3;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.acx-more-item-play {
  font-size: 11px;
  color: #64748b;
  flex: 0 0 auto;
}
`;
