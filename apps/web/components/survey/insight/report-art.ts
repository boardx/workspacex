// Panorama drawn on a common print grid. Everything stays inside each SVG for offline export.
const ink = "#123f39",
  teal = "#17604f",
  jade = "#2a8068",
  mist = "#99bba2",
  lime = "#8ca95e";
const cream = "#fff4d5",
  gold = "#f9bf56",
  red = "#c84b27",
  coral = "#ed7230",
  sand = "#f6db9b";
const repeat = (n: number, draw: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => draw(i)).join("");
const path = (d: string, c: string) => '<path d="' + d + '" fill="' + c + '"/>';
const line = (d: string, c: string, w = 1) =>
  '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="' + w + '"/>';
const dot = (x: number, y: number, r: number, c: string) =>
  '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c + '"/>';
const rect = (x: number, y: number, w: number, h: number, c: string) =>
  '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + c + '"/>';
function use(id: string, x: number, y: number, s = 1, r = 0, h = s, c = "") {
  return (
    '<use xlink:href="#@' +
    id +
    '" transform="translate(' +
    x +
    " " +
    y +
    ") rotate(" +
    r +
    ") scale(" +
    s +
    " " +
    h +
    ')"' +
    (c ? ' fill="' + c + '"' : "") +
    "/>"
  );
}
const leaf = (x: number, y: number, r: number, s: number, c: string, h = s) =>
  use("leaf", x, y, s, r, h, c);
function symbols() {
  return `<defs>
 <pattern id="@grain" width="83" height="73" patternUnits="userSpaceOnUse">
 <path fill="#fffdee" opacity=".44" d="M1 7l2-.5v1h-2ZM21 62h1v1h-1ZM35 9l1 1h-2ZM76 21l1 .8h-2ZM49 46l2 .5-1 1ZM5 55h1v1h-1ZM38 30h1.5v.9H38ZM18 28l3 .6h-3ZM64 6h1v1h-1ZM13 37l1 .6-1 1Z"/>
 <path fill="#502519" opacity=".19" d="M5 11h1v1H5ZM45 20l1 .9h-2ZM75 56h2v1h-2ZM63 15l1 1h-1ZM38 54h2v1h-2ZM59 62l2 1h-2ZM14 52l1 .8h-1ZM20 16l1.5-.4v1H20ZM10 65h2v.7h-2ZM58 39h1v1h-1ZM69 34l3-.8-2.5 1.6ZM22 45h1v1h-1Z"/>
 </pattern>
 <pattern id="@fleck" width="18" height="20" patternUnits="userSpaceOnUse">
 ${dot(2, 4, 1, "#ffe7a8") + dot(9, 9, 0.78, "#cb421a") + dot(11, 13, 0.8, "#ffd579") + dot(16, 16, 0.7, "#cb421a") + dot(2, 18, 0.9, "#e45517") + dot(12, 2, 0.6, "#fff3aa")}
 </pattern>
 <g id="@leaf">
 <path d="M0 0C19-32 55-29 100-6Q88-4 73 4C40 24 16 23 0 0"/>
 <path d="M0 0Q42-7 97-6Q69-5 35 13Q14 14 0 0Z" fill="#071d14" opacity=".13"/>
 <path d="M1 0Q45-11 95-6Q44-8 1 2M28-4Q42-14 52-16Q40-12 31-4M56-6Q67-12 74-11Q64-10 59-6M29-4Q40 4 49 6Q40 5 25-3" fill="#fff3af" opacity=".68"/>
 </g>
 <g id="@orange" fill="#f57b19">
 <path id="@skin" d="M-4-59C24-68 51-50 59-19C68 14 52 52 16 60C-25 67-58 40-61 6C-66-37-41-65-4-59Z"/>
 <path d="M-3-59C-41-66-65-35-61 7Q-60 19-52 32Q-57-7-28-25Q-5-44 28-43Q12-59-3-59Z" fill="#ffa326"/>
 <path d="M-47 39Q-16 59 25 33Q54 9 54-32Q75 10 43 45Q22 65-7 61Q-30 58-47 39Z" fill="#dd511c"/>
 <use xlink:href="#@skin" style="fill:url(#@fleck)" opacity=".66"/>
 <path d="M-47-29Q-41-44-25-47M-51-16L-50-19" stroke="#ffd566" stroke-width="4" fill="none"/>
 <path d="M-1-56L-15-59L-8-54L-21-50L-6-51L-2-44L2-52L13-52L3-56L9-59Z" fill="#244b33"/>
 <path d="M-2-55L-5-72" stroke="#544730" stroke-width="4"/>
 </g>
 <g id="@bush">
 <path d="M-20 0Q-23-12-13-13C-13-24 5-29 10-17Q20-16 20 0Q-1 4-20 0Z" fill="#215e4b"/>
 <path d="M-20-3Q-22-11-13-13C-12-25 4-29 10-16L4-17L5-13Q-3-17-8-10Q-16-11-20-3Z" fill="#94ae5b"/>
 <path d="M-12-1L-2-10L-8-1M-1-3L4-10L3-4" fill="#478864"/>
 ${dot(-11, -8, 2.5, coral) + dot(1, -16, 2.8, gold) + dot(8, -8, 2.3, coral)}
 </g>
 <g id="@spire">
 <path d="M0 0L-4-2Q-9-25 0-53Q8-38 6-5L3 0Z" fill="#155749"/>
 <path d="M0-53L-1-20L-4-24L-5-13Q-9-26 0-53" fill="#558a59"/>
 </g>
 <g id="@cottage">
 <path d="M-17 0V-19L-4-28H21L24-17V0Z" fill="#ebbd7b"/>
 <path d="M-17 0V-19L-4-28L7-18V0Z" fill="#fff2ce"/>
 <path d="M-22-18L-5-30H17L28-17H6L-5-27L-19-18Z" fill="#20524a"/>
 <path d="M-13-9H-8V0H-13ZM-1-12H3V-7H-1ZM12-13H15V-7H12ZM19-13H22V-7H19Z" fill="#365448"/>
 </g>
 <g id="@bird"><path d="M-13 0Q-5-2 0 3Q6-3 13-2Q6 0 0 7Q-6 1-13 0" fill="#174f42"/></g>
 </defs>`;
}

function sky(survey: boolean) {
  const x = survey ? 634 : 289;
  return (
    rect(0, 0, 900, 235, "#fae7c2") +
    dot(x, 60, 39, "#f79547") +
    path(
      "M-2 48H121Q161 29 196 44L297 48H397L408 50H-2Z M470 32Q522 30 554 24Q567 17 586 22L641 30Z M710 49Q733 44 756 44C780 19 809 21 836 37Q854 35 868 42L900 46V49Z M250 78Q273 69 299 71L362 78Z M556 73Q608 67 652 73Z",
      cream,
    ) +
    line("M327 28H392M407 28H424M501 40H547M680 59H734M257 54H301", cream, 2) +
    use("bird", x - 121, 44, 0.8, -11) +
    use("bird", x - 92, 36, 0.5, 11) +
    use("bird", x - 99, 51, 0.48, 2) +
    path(
      "M0 119V66L48 53L84 64L114 61L198 87L263 63L312 82L409 46L434 48L471 62L505 63L555 79L595 73L628 93L726 56L739 61L781 49L813 60L853 38L885 42L900 33V144Z",
      "#c8c9a2",
    ) +
    path(
      "M0 70L84 81L135 71L207 96L230 94L275 76L310 101L395 76L445 95L472 88L541 109L620 79L661 85L738 64L782 83L824 63L853 66L900 52V167H0Z",
      mist,
    ) +
    path(
      "M0 98L99 79L134 99L226 72L274 92L314 90L349 100L413 107L461 98L483 103L539 90L607 113L685 92L721 96L749 88L815 96L900 69V169H0Z",
      "#659c87",
    ) +
    path(
      "M164 104H305L369 109H174Z M408 112H516L563 108H648L701 112L479 115Z M667 86H775L821 89L766 90Z",
      "#e8d9a7",
    )
  );
}

function grove(x: number, y: number, n: number, size: number, tilt: number) {
  return repeat(n, (i) =>
    use("bush", x + i * size * 33, y + Math.round(tilt * i), +(size * (1 + (i % 3) * 0.04)).toFixed(2)),
  );
}
function orchard() {
  return (
    path("M0 125 Q141 74 286 111T523 124 Q695 82 900 99V235H0Z", "#47805d") +
    path("M0 119Q238 91 333 134L612 123Q775 94 900 105V235H0Z", "#c5bb66") +
    path("M318 123Q410 134 521 125Q693 105 780 119Q615 118 550 137T296 145Z", "#e5ce86") +
    repeat(14, (i) => use("spire", 370 + i * 21, 137 - (i % 4), 0.35 + (i % 4) * 0.07)) +
    use("cottage", 436, 140, 0.73) +
    use("cottage", 484, 135, 0.94) +
    use("cottage", 527, 136, 0.6) +
    use("cottage", 454, 146, 1.03) +
    use("cottage", 505, 142, 0.75) +
    use("spire", 538, 138, 0.75) +
    use("spire", 546, 138, 0.5) +
    path(
      "M488 141C537 147 574 156 485 164S428 191 471 204L385 235H493L534 215C438 192 427 178 514 168S542 147 488 141Z",
      cream,
    ) +
    grove(287, 141, 12, 0.42, -0.1) +
    path("M-10 121Q296 91 478 164Q355 194 326 235H0Z", jade) +
    path("M170 125Q375 132 476 164Q307 141 182 155Z", "#d6c570") +
    grove(270, 141, 12, 0.52, 1.8) +
    path("M-10 165Q237 127 420 157Q337 190 306 235H0Z", teal) +
    path("M112 173Q285 147 414 157Q324 160 236 181Z", "#bbba64") +
    grove(181, 165, 11, 0.59, -0.86) +
    path("M0 180Q223 138 390 169Q338 192 422 220L406 235H0Z", ink) +
    path("M198 185Q265 152 403 166Q327 176 379 210L417 222L373 235H246Z", lime) +
    path("M485 237C732 201 643 173 590 154Q538 137 695 111L900 92V237Z", "#e1c26b") +
    grove(581, 131, 20, 0.48, -1.6) +
    path("M549 136Q664 119 900 97V235H704Q805 141 549 136Z", jade) +
    path("M549 139Q702 114 900 110V119Q715 122 549 139Z", "#ead77d") +
    grove(609, 137, 14, 0.7, -1.1) +
    path("M565 151Q702 119 900 127V235H652Q744 175 565 151Z", teal) +
    path("M577 151Q740 129 900 139V235H727Q742 159 577 151Z", lime) +
    grove(688, 149, 9, 0.88, -0.6) +
    path("M474 235Q662 123 900 144V235Z", teal) +
    path("M479 235Q623 142 900 155V166Q633 151 499 235Z", "#c3bb59") +
    grove(625, 174, 6, 0.88, -2) +
    path("M545 235Q739 137 900 168V235Z", "#235c48") +
    path("M571 235Q736 149 900 178V211Z", "#c9b756") +
    grove(662, 192, 8, 1.12, -1.5) +
    path("M551 235Q782 156 900 193V235Z", ink) +
    grove(741, 217, 6, 1.45, -2.3) +
    path("M649 235Q842 180 900 205V235Z", "#103e36") +
    leaf(811, 241, -59, 0.46, jade) +
    leaf(802, 238, -10, 0.65, teal) +
    leaf(766, 236, -136, 0.52, lime) +
    leaf(768, 240, -164, 0.69, jade) +
    leaf(849, 235, -47, 0.83, lime) +
    leaf(864, 239, -20, 0.64, teal) +
    path("M0 88L119 102L220 144Q251 186 387 235H0Z", ink) +
    leaf(270, 242, -36, 1.16, teal) +
    leaf(294, 235, -13, 1.25, ink) +
    leaf(229, 232, -56, 0.91, lime) +
    leaf(228, 243, -9, 1.06, jade) +
    leaf(132, 212, -12, 1.1, teal) +
    leaf(204, 247, -121, 1.06, teal) +
    leaf(132, 225, -68, 1.08, ink) +
    leaf(143, 241, -32, 1.2, ink) +
    path("M0 0H202Q72 46 0 201Z", teal) +
    leaf(102, 35, 99, 1.8, jade) +
    leaf(89, 40, 138, 1.58, ink) +
    leaf(224, 38, 110, 1.38, teal) +
    leaf(226, 35, 61, 1.62, lime) +
    leaf(224, 46, 39, 1.53, ink) +
    line("M-20 10Q133 76 346-10M110 35Q132 46 127 92M250 19L241 43", "#53422a", 9) +
    line("M-20 7Q133 73 346-13M110 31Q132 46 127 92", "#8a6132", 3) +
    use("orange", 233, 103, 0.99, 10) +
    leaf(226, 42, -12, 1.36, teal) +
    leaf(224, 43, 16, 1.49, jade) +
    leaf(164, 34, 137, 0.96, ink) +
    use("orange", 116, 151, 1.22, 11) +
    leaf(126, 74, 151, 1.54, teal) +
    leaf(122, 69, 191, 1.44, jade) +
    leaf(140, 48, 30, 0.93, lime) +
    leaf(143, 49, -19, 1.06, ink) +
    leaf(27, 32, 12, 1.1, ink) +
    leaf(25, 31, -14, 1.19, lime) +
    leaf(60, 239, -139, 1.19, teal) +
    leaf(79, 239, -163, 1.39, jade) +
    leaf(172, 244, -134, 0.8, ink) +
    leaf(161, 241, -170, 0.96, teal)
  );
}

function streetscape() {
  return (
    path("M0 96Q162 71 383 131T900 115V235H0Z", lime) +
    grove(176, 101, 15, 0.43, 1.9) +
    path("M0 121Q186 79 381 146L0 202Z", teal) +
    path("M51 110Q196 81 400 148L356 154Q175 104 51 110Z", "#c9c35b") +
    grove(164, 111, 11, 0.52, 1.9) +
    grove(41, 114, 16, 0.67, 0.85) +
    path("M0 106Q155 100 455 181H0Z", ink) +
    path("M0 138Q155 101 436 182L0 181Z", "#adc166") +
    grove(181, 138, 8, 0.81, 2.85) +
    rect(370, 130, 530, 50, "#609174") +
    line("M554 81V49M584 86V57", "#7da48d", 1.6) +
    [48, 65, 44, 73, 102, 83, 59, 95, 118]
      .map((h, i) => {
        const x = 413 + i * 31;
        return (
          rect(x, 155 - h, 35, h, i % 2 ? "#a2b99a" : "#acc7ac") +
          rect(x + 23, 155 - h, 12, h, "#84aa92") +
          rect(x + 6, 150 - h, 15, 5, "#a1b7a0") +
          repeat(
            Math.floor(h / 11),
            (j) =>
              rect(x + 5, 162 - h + 10 * j, 4, 4, "#77a18a") +
              rect(x + 14, 162 - h + 10 * j, 4, 4, "#78a18b"),
          )
        );
      })
      .join("") +
    repeat(24, (i) => use("spire", 235 + i * 20, 164, 0.45 + (i % 3) * 0.16)) +
    grove(255, 167, 21, 0.89, -0.4) +
    rect(0, 161, 900, 74, "#f3d491") +
    rect(0, 181, 900, 54, "#de9d5b") +
    rect(0, 185, 900, 50, "#e8b678") +
    repeat(7, (i) => rect(i * 140 + 8, 220, 89, 4, "#f8dea3")) +
    path("M265 175H590L572 178H290ZM578 185H907V200H641Z", "#c68551")
  );
}
function produce() {
  return (
    path("M-29 165L72 123L289 127L204 163Z", "#804423") +
    repeat(6, (i) => use("orange", 35 + i * 40, 125 - (i % 2) * 4, 0.42, i % 2 ? -19 : 8)) +
    leaf(134, 117, -113, 0.77, teal) +
    leaf(211, 141, -47, 0.8, teal) +
    use("orange", 92, 113, 0.61, 5) +
    use("orange", 151, 97, 0.54, -11) +
    use("orange", 199, 130, 0.62, 20) +
    leaf(145, 63, -12, 0.88, jade) +
    leaf(143, 63, 31, 0.66, ink) +
    leaf(93, 73, -26, 0.58, ink) +
    leaf(90, 72, 156, 0.79, teal) +
    use("orange", 1, 111, 0.86, -18) +
    leaf(20, 62, -19, 0.95, teal) +
    leaf(16, 61, 43, 0.63, lime) +
    use("orange", 59, 141, 0.62, 12) +
    use("orange", 120, 151, 0.61, -12) +
    use("orange", 186, 155, 0.45, 5) +
    leaf(117, 111, -172, 0.72, jade) +
    leaf(44, 105, -49, 0.95, ink) +
    leaf(223, 165, -18, 0.84, jade) +
    leaf(111, 110, 16, 0.89, teal) +
    path("M-13 153L211 164L286 127V238H-13Z", "#813323") +
    repeat(
      3,
      (i) =>
        '<g transform="translate(0 ' +
        i * 34 +
        ')">' +
        path("M-9 154L212 165V194L-9 183Z", "#e68c47") +
        path("M212 165L286 127V156L212 194Z", "#b45227") +
        line("M-12 155L212 166L286 128", "#ffd683", 2.3) +
        line("M21 164L70 167M60 177L122 180M150 181L177 183M219 183L250 166", "#c46532", 1.6) +
        line("M20 171L75 174M118 170L169 173", "#eca558", 1.8) +
        dot(185, 179, 1.7, "#9b502d") +
        "</g>",
    ) +
    path("M202 164L213 165V236H202ZM272 135L286 128V235H272Z", "#713721") +
    path("M189 163L209 164V236H189ZM260 138L278 129V235H260Z", "#f4ae56") +
    repeat(3, (i) => dot(198, 177 + i * 33, 1.95, "#77321a") + dot(269, 147 + i * 32, 1.9, "#73331e")) +
    leaf(36, 239, -109, 0.68, jade) +
    leaf(35, 234, -46, 0.92, ink) +
    leaf(50, 240, -25, 1.1, teal) +
    leaf(49, 239, -147, 1.03, ink)
  );
}
function truck() {
  return (
    '<ellipse cx="441" cy="207" rx="140" ry="6" fill="#a86d45"/>' +
    rect(330, 179, 232, 17, ink) +
    path("M473 193V121H518Q531 121 537 132L552 159L566 166Q576 168 576 178V193Z", red) +
    path("M493 127H519Q527 127 531 135L544 160H493Z", cream) +
    path("M497 131H517Q524 131 528 137L538 156H497Z", ink) +
    path("M502 131H517L501 156H497V143ZM527 136L514 156H507L523 132Z", "#4e8b7a") +
    path("M554 159L564 165H548L534 126Q542 130 554 159Z", ink) +
    line("M531 161L541 154V148", ink, 2) +
    rect(538, 143, 9, 11, teal) +
    rect(491, 165, 10, 3, ink) +
    path("M473 120Q536 113 539 122H473ZM553 174H577V181H552Z", sand) +
    rect(485, 127, 2, 57, "#9f3923") +
    rect(507, 187, 68, 8, ink) +
    rect(551, 185, 30, 9, "#ffe5a1") +
    rect(327, 92, 153, 88, ink) +
    rect(324, 91, 148, 88, "#fcf0cd") +
    rect(324, 166, 148, 13, teal) +
    rect(324, 162, 148, 4, "#97b35e") +
    rect(324, 173, 6, 6, red) +
    rect(324, 91, 5, 71, "#caa572") +
    rect(467, 91, 5, 71, "#caa572") +
    repeat(
      2,
      (i) =>
        '<g transform="translate(' +
        (i ? 528 : 361) +
        ' 194)">' +
        dot(0, 0, 18, ink) +
        dot(0, 0, 10, "#dba56b") +
        dot(0, 0, 8, cream) +
        dot(0, 0, 4, teal) +
        line("M-23 0A23 23 0 0 1 23 0", i ? red : teal, 6) +
        "</g>",
    ) +
    use("orange", 398, 135, 0.32, 5) +
    leaf(398, 115, -21, 0.25, teal) +
    leaf(398, 115, 195, 0.2, lime) +
    line("M347 134H370M425 134H449M354 139H371M425 139H441", lime, 1.4)
  );
}
function boutique() {
  return (
    path("M687 163V21L900-21V185H687Z", "#dd8647") +
    path("M706 187V25L900-13V187Z", "#ffda89") +
    path("M695 37L900-3V15L695 47Z", "#eaa857") +
    path("M671 20L900-27V-8L675 35Z", ink) +
    path("M675 35L900-8V-2L675 41Z", jade) +
    rect(718, 77, 182, 108, ink) +
    rect(726, 90, 94, 89, "#286657") +
    rect(833, 89, 67, 94, "#458172") +
    path("M767 92H786L733 176H726V157ZM797 92H805L749 176H741ZM870 92H890L834 176V150Z", "#68a085") +
    rect(759, 85, 5, 68, ink) +
    rect(722, 122, 105, 4, ink) +
    rect(859, 87, 5, 100, ink) +
    rect(822, 140, 4, 20, gold) +
    rect(691, 178, 209, 7, "#ab5035") +
    path("M678 83L900 61V98L696 107Z", "#113d34") +
    repeat(11, (i) => {
      const x = 673 + i * 22,
        y = 89 - i * 1.65;
      return (
        path("M" + x + " " + y + "l25 -32l22.4 -1.65l-25 32Z", i % 2 ? cream : coral) +
        path("M" + x + " " + y + "l22 -1.65v8q-11 13-22 1Z", i % 2 ? "#f0c888" : red)
      );
    }) +
    path("M717 154H804L797 193H724Z", "#92512f") +
    rect(722, 168, 82, 10, "#cf7345") +
    rect(722, 180, 82, 10, "#d67c43") +
    repeat(8, (i) => use("orange", 722 + 11 * i, 149 - (i % 2) * 5, 0.13, i % 2 ? -10 : 10)) +
    repeat(7, (i) => use("orange", 729 + 11 * i, 154, 0.125, -20)) +
    rect(711, 154, 99, 12, "#e99d51") +
    rect(709, 154, 101, 3, "#fabe6a") +
    rect(722, 158, 3, 29, "#f2bc82") +
    rect(795, 158, 3, 29, "#f2bc82") +
    path("M608 155H668L658 189H617Z", "#bb5429") +
    rect(602, 151, 69, 8, "#e48a48") +
    line("M635 154L640 110M637 144L616 114M637 132L658 116", "#66452b", 5) +
    dot(620, 100, 26, teal) +
    dot(653, 101, 23, ink) +
    dot(641, 75, 26, jade) +
    dot(641, 102, 25, ink) +
    dot(618, 111, 16, teal) +
    dot(658, 107, 19, ink) +
    use("bush", 640, 119, 1.63) +
    leaf(623, 98, -154, 0.48, jade) +
    leaf(637, 91, -45, 0.42, lime) +
    use("orange", 618, 87, 0.13) +
    use("orange", 654, 80, 0.13) +
    use("orange", 663, 110, 0.1) +
    leaf(895, 236, -136, 1.17, ink) +
    leaf(887, 227, -99, 0.94, teal) +
    leaf(915, 236, -159, 1.76, jade) +
    leaf(852, 235, -132, 0.95, teal) +
    leaf(882, 246, -175, 1.83, ink)
  );
}
function market() {
  return streetscape() + boutique() + truck() + produce();
}
export function coverArt(survey: boolean, citrus: boolean): string {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="900" height="235" viewBox="0 0 900 235" stroke-linejoin="round" stroke-linecap="round">' +
    symbols() +
    sky(survey) +
    (citrus ? (survey ? orchard() : market()) : streetscape()) +
    rect(0, 0, 900, 235, "url(#@grain)") +
    "</svg>"
  ).replaceAll("@", survey ? "gartSC-" : "gartCC-");
}
