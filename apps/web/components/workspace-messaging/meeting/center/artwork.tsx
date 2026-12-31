// Inline artwork for the calendar and meeting actions.
export function Landscape() {
  return (
    <svg className="mc-lake" viewBox="0 0 440 164" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="mc-sky" x1="0" y1="0" x2=".23" y2="1">
          <stop stopColor="#b7d7fc" />
          <stop offset=".6" stopColor="#eaf6ff" />
          <stop offset="1" stopColor="#ffe5c5" />
        </linearGradient>
        <linearGradient id="mc-water" x2="0" y2="1">
          <stop stopColor="#c9e8ff" />
          <stop offset="1" stopColor="#74b3ec" />
        </linearGradient>
        <linearGradient id="mc-far" x2="0.3" y2="1">
          <stop stopColor="#82ade3" />
          <stop offset="1" stopColor="#dcecff" />
        </linearGradient>
        <linearGradient id="mc-pine" x2="0.8" y2=".3">
          <stop stopColor="#336ab0" />
          <stop offset="1" stopColor="#649ce5" />
        </linearGradient>
        <radialGradient id="mc-sun">
          <stop stopColor="#fffce9" />
          <stop offset="1" stopColor="#fff0e0" stopOpacity="0" />
        </radialGradient>
        <filter id="mc-grain">
          <feTurbulence type="fractalNoise" baseFrequency=".83" numOctaves="3" stitchTiles="stitch" />
        </filter>
      </defs>
      <path fill="url(#mc-sky)" d="M0 0H440V164H0z" />
      <circle fill="url(#mc-sun)" cx="318" cy="80" r="92" />
      <circle fill="#fffef2" cx="318" cy="76" r="23" />
      <path
        fill="#fff"
        opacity=".49"
        d="M195 60q35 -6 42 -4q22 -18 48 -5q17 -3 35 5l-41 -1zm195 -37q-18 -5 -26 -3q-9 -5 -21 -3l-35 6z"
      />
      <path
        fill="url(#mc-far)"
        d="M70 133L186 98l23 -2 18 -11 6 1 30 -17 15 11 16 5 16 10 21 -9 27 -21 15 3 50 -39 27 2v100z"
      />
      <path
        fill="#fbfdff"
        opacity=".88"
        d="M207 98l20 -13 6 1 30 -17 13 9 17 7 -22 -4 -8 -5 -14 12 3 -6 -20 11 -5 -2zm127 -12 24 -21 15 3 50 -39 -17 25 -10 -1 -15 16 -10 6 -15 -4z"
      />
      <path
        fill="#8cbae9"
        d="M0 119l32 -7 15 1 38 -5 34 -12 29 -4 41 11 34 -5 53 12 32 -5 59 -16 20 -11 28 -11 25 -21v88H0z"
      />
      <path fill="#5d94d7" d="M225 124l37 -9 29 -3 32 -10 19 -3 28 -12 24 -4 46 -25v69z" />
      <path fill="#3878c0" d="M440 83l-12 1 -38 8 -12 6 -28 4 -21 9 -31 7 -32 4h174z" />
      <path fill="url(#mc-water)" d="M0 121H440V164H0z" />
      <path fill="#6aa3e2" d="M0 86l11 3 17 8 19 3 26 6 13 7 14 -2 82 9 27 4H0z" />
      <path fill="url(#mc-pine)" d="M0 100q19 3 38 13l39 6 18 5 49 6L0 134z" />
      <path fill="#3677be" opacity=".36" d="M440 121H290l50 5 19 -2 81 8zM0 132h155l-73 6 26 4H0z" />
      <path
        fill="#effaff"
        opacity=".74"
        d="M198 125h107l-55 2zm-59 14 120 -4 -35 3zm147 -9h83l-51 2zm-158 21h161l-121 2zm183 -9h65l-31 2zm-244 0h56l-28 1z"
      />
      <path d="M270 141h21l-6 3h-12z" fill="#295493" />
      <path d="M280 119v20h-9zm2 6 8 14h-8z" fill="white" />
      <path fill="#19549a" d="M440 118l-16 4 -7 8 -27 9 -38 7 -15 9 -60 10h163z" />
      {Array.from({ length: 54 }, (_, i) => {
        const x = 350 + i * 1.78,
          y = 155 - (x - 350) * 0.335,
          h = 4 + (Math.sin(i * 192) * 0.5 + 0.5) * Math.pow((x - 340) / 93, 2) * 54;
        return (
          <path
            key={i}
            transform={"translate(" + x + " " + y + ") scale(" + h + ")"}
            d="M0 -1L.08 -.5 .04 -.54 .15 -.22 .09 -.25 .21 .08H-.21L-.09 -.25 -.15 -.22 -.04 -.54 -.08 -.5z"
            fill={i % 3 ? "#1a539a" : "#20589e"}
          />
        );
      })}
      <path fill="#163f81" d="M440 135l-7 2 -12 -4 -20 7 -22 9 -15 2 -19 10 -21 4H440z" />
      <g fill="none" stroke="#3b6898" strokeLinecap="round" strokeWidth="1.4">
        <path d="M226 43q5 -2 9 3q2 -6 9 -7M255 32q4 0 6 3q1 -3 6 -4M203 54q4 -1 6 2q1 -3 5 -4" />
      </g>
      <rect width="100%" height="100%" filter="url(#mc-grain)" opacity=".07" />
    </svg>
  );
}
export function ActionIcon({ kind }: { kind: 0 | 1 | 2 | 3 }) {
  const [a, b] = (
    [
      ["#5ea6ff", "#2256f1"],
      ["#48d9c1", "#08a6a2"],
      ["#ffb353", "#ff7635"],
      ["#a68aff", "#683ce8"],
    ] as const
  )[kind];
  return (
    <svg viewBox="0 0 60 60" aria-hidden="true" className="mc-action-art">
      <defs>
        <linearGradient id={"mc-base" + kind} x1=".15" y1="0" x2=".72" y2="1">
          <stop stopColor={a} />
          <stop offset="1" stopColor={b} />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="52" height="52" rx="15" fill={"url(#mc-base" + kind + ")"} />
      <path d="M5 27V19Q5 5 19 5H41Q55 5 55 19V26Q33 38 5 27" fill="white" opacity=".08" />
      {kind === 3 ? (
        <g stroke="white" fill="none" strokeWidth="3.2" strokeLinecap="round">
          <rect x="15" y="18" width="30" height="26" rx="11" />
          <path d="M24 27v2m12-2v2m-10 6q4 4 8 0M30 17v-4" />
        </g>
      ) : kind === 0 ? (
        <g fill="white">
          <rect x="14" y="19" width="22" height="22" rx="5.5" />
          <path d="M39 25l5.5 -4q3 -2 3 1.4V38q0 3 -3 1.3L39 35z" />
        </g>
      ) : kind === 1 ? (
        <path
          d="M30 17V43M17 30H43"
          fill="none"
          stroke="white"
          style={{ strokeWidth: 5 }}
          strokeLinecap="round"
        />
      ) : (
        <g fill="white">
          <rect x="15" y="18.6" width="30" height="26" rx="5" />
          <path d="M23 16v6m14 -6v6" stroke="#fff" strokeLinecap="round" style={{ strokeWidth: 4 }} />
          <path d="M15 26H45" stroke={b} />
          <path
            d="M25 35l3 3 7 -7"
            fill="none"
            stroke={b}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ strokeWidth: 2.6 }}
          />
        </g>
      )}
    </svg>
  );
}
