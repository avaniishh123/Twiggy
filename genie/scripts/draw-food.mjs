/**
 * Draws one picture for every base dish into public/food/. Our own artwork, so there is no licence to
 * track, and each file is a few kilobytes. Run again after a change: node scripts/draw-food.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const out = path.resolve(import.meta.dirname, "../public/food");
mkdirSync(out, { recursive: true });

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const between = (a, b) => a + rnd() * (b - a);
const pick = (list) => list[Math.floor(rnd() * list.length)];
const n = (x) => Math.round(x * 10) / 10;
const C = 200;

/** Points spread evenly over a disc, so nothing clumps. */
function spread(count, radius, jitter = 0.5, cx = C, cy = C) {
  return Array.from({ length: count }, (_, i) => {
    const r = radius * Math.sqrt((i + 0.5) / count);
    const a = i * 2.39996 + between(-jitter, jitter);
    return [n(cx + r * Math.cos(a)), n(cy + r * Math.sin(a))];
  });
}
const turn = (x, y, deg, body) => `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(deg)})">${body}</g>`;
const circle = (x, y, r, fill, extra = "") => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}" ${extra}/>`;
const oval = (rx, ry, fill, extra = "") => `<ellipse rx="${n(rx)}" ry="${n(ry)}" fill="${fill}" ${extra}/>`;

// ---------- crockery ----------
let defs = "";
const radial = (id, stops, extra = "") => {
  defs += `<radialGradient id="${id}" ${extra}>${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</radialGradient>`;
  return `url(#${id})`;
};
const linear = (id, stops) => {
  defs += `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</linearGradient>`;
  return `url(#${id})`;
};
const S = 'filter="url(#s)"';
const plate = (rim = "#fbf7ee", well = "#efe7d6", line = "#d9b36a") =>
  circle(C, C, 186, radial("rim", [[0.7, well], [0.86, rim], [1, "#d8cdb8"]]), S) +
  circle(C, C, 172, "none", `stroke="${line}" stroke-width="2.5" opacity=".75"`) +
  circle(C, C, 136, radial("well", [[0, rim], [0.85, well], [1, "#d5c9b2"]]));
const steel = () => plate("#eef1f2", "#cfd6d8", "#aab4b7");
const leaf = () => {
  defs += `<clipPath id="lc"><path d="M24 214C40 96 128 28 214 26c92 0 162 74 164 164 2 104-78 184-176 184C98 374 14 310 24 214Z"/></clipPath>`;
  let s = `<path d="M24 214C40 96 128 28 214 26c92 0 162 74 164 164 2 104-78 184-176 184C98 374 14 310 24 214Z" fill="${linear("leaf", [[0, "#4f9d4a"], [0.55, "#2f7d3b"], [1, "#1f5f2f"]])}" ${S}/><g clip-path="url(#lc)">`;
  s += `<path d="M34 236C130 204 262 172 374 168" stroke="#a9d18a" stroke-width="5" fill="none" opacity=".8"/>`;
  for (let i = 0; i < 13; i++) {
    const x = 62 + i * 24, y = 228 - i * 4.6;
    s += `<path d="M${x} ${n(y)}q14-70 44-${n(110 - Math.abs(6 - i) * 6)}M${x} ${n(y)}q22 58 52 ${n(100 - Math.abs(6 - i) * 6)}" stroke="#8cc070" stroke-width="1.4" fill="none" opacity=".45"/>`;
  }
  return `${s}</g>`;
};
const bowl = (outer, inner, food) =>
  circle(C, C, 176, radial("bo", [[0.74, inner], [0.86, outer], [1, "#00000055"]]), S) +
  circle(C, C, 176, "none", `stroke="${outer}" stroke-width="9"`) +
  circle(C, C, 168, "none", 'stroke="#fff" stroke-width="2" opacity=".35"') +
  circle(C, C, 146, "#00000040") + circle(C, C, 143, radial("bf", food));
const katori = (x, y, r, food, dots = "") =>
  circle(x, y, r, "#cdd4d6", S) + circle(x, y, r * 0.97, "none", 'stroke="#f7fafa" stroke-width="3"') +
  circle(x, y, r * 0.82, food) + circle(x - r * 0.25, y - r * 0.3, r * 0.22, "#fff", 'opacity=".28"') + dots;

// ---------- toppings ----------
const coriander = (count, radius, cx = C, cy = C) => spread(count, radius, 1.4, cx, cy).map(([x, y]) =>
  turn(x, y, between(0, 360), `<g ${S}><path d="M0 9C-1 4-9 5-8-1c-4-4 2-9 5-6 0-6 7-6 7 0 4-3 9 2 5 6 1 6-7 6-9 1Z" fill="${pick(["#3f8f3a", "#57a845", "#2f7a34"])}"/><path d="M0 14V0M0 3l-4-4M0 3l4-4" stroke="#a5d37f" stroke-width="1" fill="none"/></g>`)).join("");
const rice = (count, radius, colours) => spread(count, radius, 1.2).map(([x, y]) =>
  turn(x, y, between(0, 180), oval(between(8, 11), between(2.3, 3.1), pick(colours), 'stroke="#7a4a10" stroke-opacity=".22" stroke-width=".8"'))).join("");
const onion = (count, radius) => spread(count, radius, 1.5).map(([x, y]) =>
  `<path d="M${x} ${y}q${n(between(-14, 14))} ${n(between(-18, -8))} ${n(between(12, 24))} ${n(between(-6, 10))}" stroke="${pick(["#7a3411", "#9a4a17", "#5f260b"])}" stroke-width="3.4" stroke-linecap="round" fill="none"/>`).join("");
const cubes = (count, radius, size, face, side) => spread(count, radius, 0.8).map(([x, y]) =>
  turn(x, y, between(0, 90), `<g ${S}><rect x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" rx="5" fill="${side}"/><rect x="${-size / 2}" y="${-size / 2}" width="${size - 4}" height="${size - 5}" rx="5" fill="${face}"/><path d="M${-size / 3} ${-size / 5}h${n(size / 2.4)}M${-size / 4} ${size / 7}h${n(size / 3)}" stroke="#b5651d" stroke-width="3" opacity=".55" stroke-linecap="round"/></g>`)).join("");
const chunks = (count, radius, size, colours) => spread(count, radius, 0.8).map(([x, y]) => {
  const c = pick(colours);
  const s = size * between(0.85, 1.15);
  return turn(x, y, between(0, 360), `<g ${S}><path d="M${n(-s)} ${n(-s * 0.1)}Q${n(-s * 0.9)} ${n(-s * 0.8)} ${n(-s * 0.1)} ${n(-s * 0.7)}T${n(s)} ${n(-s * 0.1)}Q${n(s * 0.8)} ${n(s * 0.8)} 0 ${n(s * 0.7)}T${n(-s)} ${n(-s * 0.1)}Z" fill="${c}"/><path d="M${n(-s * 0.5)} ${n(-s * 0.35)}Q0 ${n(-s * 0.65)} ${n(s * 0.45)} ${n(-s * 0.3)}" stroke="#ffd9a0" stroke-width="3.5" fill="none" opacity=".55" stroke-linecap="round"/></g>`);
}).join("");
const swirl = (colour = "#fff6e2") => `<path d="M118 206c22-62 116-80 152-26 22 38-22 84-66 76-34-8-40-50-8-60" stroke="${colour}" stroke-width="8" fill="none" stroke-linecap="round" opacity=".82"/>`;
const lemon = (x, y, r = 24) => turn(x, y, between(0, 360), `<g ${S}>${circle(0, 0, r, "#e9b817")}${circle(0, 0, r * 0.86, "#fff3b8")}${Array.from({ length: 8 }, (_, i) => `<path d="M0 0L${n(r * 0.72 * Math.cos(i * 0.785 - 0.3))} ${n(r * 0.72 * Math.sin(i * 0.785 - 0.3))}A${n(r * 0.72)} ${n(r * 0.72)} 0 0 1 ${n(r * 0.72 * Math.cos(i * 0.785 + 0.3))} ${n(r * 0.72 * Math.sin(i * 0.785 + 0.3))}Z" fill="#f7d33f"/>`).join("")}</g>`);
const chilli = (x, y, deg, colour = "#3f9a3b") => turn(x, y, deg, `<g ${S}><path d="M-26 0C-10-12 16-9 30 3 14 10-8 13-26 0Z" fill="${colour}"/><path d="M-26 0q-8-2-10-8" stroke="#2d6a2b" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M-14-3Q4-7 18 0" stroke="#fff" stroke-width="2" opacity=".4" fill="none"/></g>`);
const egg = (x, y, r = 34) => turn(x, y, between(-40, 40), `<g ${S}>${oval(r, r * 0.78, "#fffdf6")}${circle(3, 0, r * 0.42, radial(`y${n(x)}`, [[0, "#ffc83d"], [1, "#f09a12"]]))}</g>`);
const ring = (x, y, r, colour = "#c56a9a") => `<g ${S}>${circle(x, y, r, "none", `stroke="#f6e3ee" stroke-width="7"`)}${circle(x, y, r, "none", `stroke="${colour}" stroke-width="2.5"`)}${circle(x, y, r * 0.6, "none", `stroke="#eac6da" stroke-width="4"`)}</g>`;
const nuts = (count, radius) => spread(count, radius, 1.4).map(([x, y]) => turn(x, y, between(0, 360), `<path d="M-10 4Q-10-9 2-9T11 1Q6-3 1 1T-10 4Z" fill="${pick(["#f1d7a2", "#e6c07d"])}" ${S}/>`)).join("");
const prawn = (x, y, deg, s = 1) => turn(x, y, deg, `<g transform="scale(${s})" ${S}><path d="M-30 14C-36-18 0-38 26-20 44-6 38 22 16 26 26 12 20-2 6-4-10-6-18 4-16 18Z" fill="${linear("prawn", [[0, "#ffb27d"], [1, "#e8622c"]])}"/><path d="M-22-6l10 10M-8-20l6 14M10-24l-1 15M28-14l-9 10M35 4l-13 2" stroke="#fff0e0" stroke-width="3.4" opacity=".75"/><path d="M-30 14l-15 2 9 7-5 11 21-14Z" fill="#d44c1c"/></g>`);
const sesame = (count, radius, colour = "#fff2cf") => spread(count, radius, 2).map(([x, y]) => turn(x, y, between(0, 180), oval(4, 2.2, colour))).join("");
const gravy = (dark, mid, light) => [[0, light], [0.55, mid], [1, dark]];
const gloss = `<path d="M92 146C112 98 158 76 200 78" stroke="#fff" stroke-width="9" stroke-linecap="round" fill="none" opacity=".22"/>`;
const peppers = (count, radius, colours = ["#d8342a", "#3f9a3b", "#efb01f"]) => spread(count, radius, 1.2).map(([x, y]) => turn(x, y, between(0, 360), `<path d="M-17-5Q0-15 17-5 14 5 0 6T-17-5Z" fill="${pick(colours)}" ${S}/><path d="M-10-6Q0-11 10-6" stroke="#fff" stroke-width="2" opacity=".45" fill="none"/>`)).join("");

// ---------- the dishes ----------
const SAFFRON = ["#fff3d6", "#ffe3a1", "#f9b93a", "#f08c1c", "#fff9ea", "#fbd06a"];
const biryani = (top) => bowl("#b4622d", "#7d3c17", [[0, "#e7a33d"], [1, "#a85a14"]]) + rice(330, 138, SAFFRON) + onion(16, 112) + top + coriander(9, 116);
const friedRice = (colours, top) => bowl("#2f5d73", "#1d4152", [[0, "#e4b45a"], [1, "#a8702a"]]) + rice(320, 138, colours) + top;
const curry = (g, top) => bowl("#a8672f", "#6f3b14", g) + gloss + top;
const dosa = (fill) => leaf() +
  `<g ${S}><path d="M56 246C92 150 236 78 338 96c16 4 18 20 8 34C300 206 176 292 84 292c-22 0-38-20-28-46Z" fill="${linear("dosa", [[0, "#f7c66b"], [0.45, "#e0912f"], [1, "#a9560f"]])}"/><path d="M74 262C118 184 236 116 334 112" stroke="#fbe0a2" stroke-width="7" fill="none" opacity=".65" stroke-linecap="round"/>${Array.from({ length: 30 }, () => { const t = rnd(); return oval0(90 + t * 220, 246 - t * 120 + between(-26, 26)); }).join("")}</g>` + fill +
  katori(272, 270, 46, "#f3f6ea", circle(262, 262, 3, "#3b2412") + circle(282, 276, 3, "#3b2412") + circle(274, 256, 2.6, "#b5371c")) +
  katori(182, 330, 38, "#c8431d", circle(174, 324, 3, "#5d1707") + circle(190, 336, 3, "#f3a257"));
const oval0 = (x, y) => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(between(3, 9))}" ry="${n(between(2, 5))}" fill="#9a4c0c" opacity=".35" transform="rotate(-28 ${n(x)} ${n(y)})"/>`;
const bun = (x, y, r) => `<g ${S}>${circle(x, y, r, radial(`bun${n(x)}`, [[0, "#f7c777"], [0.6, "#dd8f35"], [1, "#a85a17"]], 'cx=".4" cy=".35"'))}<path d="M${n(x - r * 0.55)} ${n(y - r * 0.35)}Q${x} ${n(y - r * 0.85)} ${n(x + r * 0.4)} ${n(y - r * 0.55)}" stroke="#fff2d0" stroke-width="6" stroke-linecap="round" fill="none" opacity=".55"/></g>`;
const puri = (x, y, r) => `<g ${S}>${circle(x, y, r, radial(`p${n(x)}${n(y)}`, [[0, "#ffdc8e"], [0.65, "#e6a23c"], [1, "#b56a18"]], 'cx=".38" cy=".34"'))}${oval1(x, y, r)}</g>`;
const oval1 = (x, y, r) => `<ellipse cx="${n(x)}" cy="${n(y + r * 0.1)}" rx="${n(r * 0.5)}" ry="${n(r * 0.42)}" fill="#6d3a10"/><ellipse cx="${n(x)}" cy="${n(y + r * 0.14)}" rx="${n(r * 0.42)}" ry="${n(r * 0.33)}" fill="#7f9b3a"/><circle cx="${n(x - 4)}" cy="${n(y + 2)}" r="4" fill="#f0d58a"/><circle cx="${n(x + 6)}" cy="${n(y + 6)}" r="3.4" fill="#f0d58a"/>`;
const flat = (colours) => `<g ${S}>${circle(188, 212, 122, radial("flat", colours, 'cx=".42" cy=".38"'))}</g>` + spread(34, 108, 1.4, 188, 212).map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="${n(between(5, 15))}" ry="${n(between(4, 9))}" fill="#8d4a12" opacity="${n(between(2, 5)) / 10}" transform="rotate(${n(between(0, 180))} ${x} ${y})"/>`).join("");
const noodles = () => Array.from({ length: 74 }, () => {
  const a = between(0, 6.28), r = between(20, 104), x = C + r * Math.cos(a), y = C + r * Math.sin(a);
  return `<path d="M${n(x - 38)} ${n(y)}c${n(between(8, 26))}-${n(between(24, 52))} ${n(between(40, 60))} ${n(between(24, 46))} ${n(between(66, 84))} ${n(between(-18, 18))}" stroke="${pick(["#f1c765", "#e3a93f", "#f8dc8f", "#cf8e2b"])}" stroke-width="6.5" fill="none" stroke-linecap="round"/>`;
}).join("");
const greens = (count, radius) => spread(count, radius, 1.4).map(([x, y]) => turn(x, y, between(0, 360), `<path d="M-30 6C-26-20-4-28 12-20 32-14 34 8 20 16 4 28-24 24-30 6Z" fill="${pick(["#5fa843", "#7fc25a", "#3f8a38", "#93cf6b"])}" ${S}/><path d="M-22 6Q2-2 24-4" stroke="#d6f0b8" stroke-width="2" fill="none" opacity=".7"/>`)).join("");
const tomato = (count, radius) => spread(count, radius, 1.2).map(([x, y]) => `<g ${S}>${circle(x, y, 15, "#d8342a")}${circle(x, y, 11, "#f0705c")}${circle(x - 4, y - 3, 2.4, "#ffe0a0")}${circle(x + 4, y + 2, 2.4, "#ffe0a0")}</g>`).join("");
const cucumber = (count, radius) => spread(count, radius, 1.2).map(([x, y]) => `<g ${S}>${circle(x, y, 18, "#3f8f3a")}${circle(x, y, 15, "#dff2c0")}${circle(x, y, 7, "#c5e39a")}</g>`).join("");
const syrupBall = (x, y, r, a, b, c) => `<g ${S}>${circle(x, y, r, radial(`b${n(x)}${n(y)}`, [[0, a], [0.6, b], [1, c]], 'cx=".36" cy=".32"'))}${`<ellipse cx="${n(x - r * 0.32)}" cy="${n(y - r * 0.4)}" rx="${n(r * 0.24)}" ry="${n(r * 0.13)}" fill="#fff" opacity=".6" transform="rotate(-30 ${n(x - r * 0.32)} ${n(y - r * 0.4)})"/>`}</g>`;
const pistachio = (count, radius) => spread(count, radius, 1.8).map(([x, y]) => turn(x, y, between(0, 180), oval(6, 3, pick(["#7fae3c", "#a5c95a", "#5d8a2c"])))).join("");
const pieces = (x, y, s, top, side, extra = "") => `<g ${S} transform="translate(${x} ${y}) rotate(-8)"><path d="M${-s} ${-s * 0.55}h${2 * s}l${s * 0.18} ${s * 0.4}v${s * 0.9}h${-2 * s}l${-s * 0.18} ${-s * 0.4}Z" fill="${side}"/><rect x="${-s}" y="${-s * 0.75}" width="${2 * s}" height="${s * 1.15}" rx="8" fill="${top}"/>${extra}</g>`;

const DISHES = {
  "Hyderabadi Chicken Biryani": () => biryani(chunks(6, 78, 34, ["#a8481a", "#c4601f", "#8d3a14"]) + egg(150, 250, 30)),
  "Mutton Biryani": () => biryani(chunks(7, 84, 31, ["#6d2c13", "#80381a", "#57200c"]) + lemon(278, 250)),
  "Egg Biryani": () => biryani(egg(152, 160, 40) + egg(250, 176, 40) + egg(200, 256, 40)),
  "Paneer Biryani": () => biryani(cubes(8, 90, 36, "#fff4d8", "#e2b56a")),
  "Veg Dum Biryani": () => biryani(peppers(9, 92) + spread(12, 100).map(([x, y]) => circle(x, y, 8, "#6fae3d", S)).join("") + lemon(268, 262)),
  "Schezwan Fried Rice": () => friedRice(["#f08a4b", "#e2632b", "#f7b27c", "#cf4a1c"], peppers(13, 108) + spread(14, 110).map(([x, y]) => circle(x, y, 7, "#6fae3d")).join("") + chilli(262, 128, 24, "#d8342a")),
  "Egg Fried Rice": () => friedRice(["#fff6da", "#fde7a9", "#f7d37a"], spread(12, 108).map(([x, y]) => turn(x, y, between(0, 360), `<path d="M-20 0Q-14-16 4-13T21 2Q10 15-4 11T-20 0Z" fill="#ffcf45" ${S}/>`)).join("") + spread(16, 112, 2).map(([x, y]) => circle(x, y, 6, "#5fa843")).join("")),
  "Jeera Rice": () => friedRice(["#ffffff", "#fff8e6", "#f6ecd2"], spread(46, 128, 2).map(([x, y]) => turn(x, y, between(0, 180), oval(5.500, 1.700, "#6d3a10"))).join("") + coriander(8, 100)),
  "Lemon Rice": () => friedRice(["#ffe45c", "#f9d02f", "#fff1a0", "#f2bd1d"], nuts(9, 100) + coriander(8, 116) + lemon(262, 144, 30)),
  "Millet Khichdi": () => curry([[0, "#f0c766"], [1, "#c48b2a"]], spread(150, 132, 2).map(([x, y]) => circle(x, y, between(3, 5), pick(["#f7dd96", "#d9a441", "#b9812b"]))).join("") + spread(14, 104).map(([x, y]) => circle(x, y, 7, "#6fae3d")).join("") + coriander(7, 90)),
  "Veg Manchurian": () => curry(gravy("#3d1608", "#6d2a10", "#8f3c17"), spread(10, 96).map(([x, y]) => syrupBall(x, y, 30, "#c4702f", "#8a3d14", "#551f08")).join("") + sesame(26, 112) + coriander(6, 100)),
  "Kung Pao Chicken": () => curry(gravy("#5a1d0a", "#97380f", "#bd5518"), chunks(10, 96, 27, ["#c4601f", "#dc8433", "#a8481a"]) + peppers(8, 104) + nuts(9, 100) + chilli(272, 146, 40, "#c2241c")),
  "Chilli Paneer": () => curry(gravy("#6b1b0a", "#a8330f", "#c9511c"), cubes(9, 96, 36, "#ffeccb", "#e0a35c") + peppers(10, 106) + chilli(140, 270, -20)),
  "Veg Hakka Noodles": () => bowl("#c23a26", "#7f1f12", [[0, "#d99a3a"], [1, "#8d5718"]]) + noodles() + peppers(11, 104) + spread(12, 110).map(([x, y]) => turn(x, y, between(0, 180), oval(12, 2.600, "#8cc757"))).join(""),
  "Chole Bhature": () => steel() + `<g ${S}>${circle(150, 160, 84, radial("bh", [[0, "#ffe2a0"], [0.6, "#eab04f"], [1, "#b87420"]], 'cx=".38" cy=".34"'))}</g>` + katori(256, 246, 74, "#7a3410", spread(17, 48, 0.5, 256, 246).map(([x, y]) => syrupBall(x, y, 11, "#e6b264", "#c07f33", "#7f4712")).join("")) + ring(118, 272, 24) + lemon(270, 122, 22),
  "Dal Makhani": () => curry(gravy("#2f120a", "#5a2412", "#7c361b"), spread(40, 122, 1.4).map(([x, y]) => turn(x, y, between(0, 180), oval(9, 5.500, "#2a0f08", 'opacity=".75"'))).join("") + swirl() + coriander(4, 60)),
  "Aloo Paratha": () => plate() + flat([[0, "#fbdc9b"], [0.7, "#e5ad57"], [1, "#b3701f"]]) + `<g ${S}><path d="M178 188h40l6 24h-40Z" fill="#fff3a8"/></g>` + katori(304, 122, 44, "#fbfaf4") + ring(318, 262, 20) + chilli(300, 310, -30),
  "Rogan Josh": () => curry(gravy("#4c0f08", "#8f1f10", "#b8361b"), chunks(7, 86, 38, ["#5f230f", "#74301a", "#4a190a"]) + spread(20, 126, 2).map(([x, y]) => circle(x, y, between(3, 8), "#e8622c", 'opacity=".55"')).join("") + coriander(7, 100)),
  "Butter Chicken": () => curry(gravy("#b5430f", "#e06d1f", "#f39a3f"), chunks(7, 86, 36, ["#c9551c", "#dc7430", "#b8451a"]) + swirl() + coriander(4, 70)),
  "Paneer Butter Masala": () => curry(gravy("#b83c10", "#e2641f", "#f5924a"), cubes(8, 90, 42, "#fff6df", "#ebc283") + swirl() + coriander(4, 80)),
  "Kadai Paneer": () => curry(gravy("#5d1f0a", "#a1420f", "#c5641f"), cubes(8, 92, 38, "#fff1d2", "#e0ab63") + peppers(12, 108) + coriander(5, 96)),
  "Veg Thali (Coastal)": () => leaf() + `<g ${S}>${circle(196, 214, 62, "#fdfaf0")}</g>` + spread(100, 56, 1.4, 196, 214).map(([x, y]) => turn(x, y, between(0, 180), oval(8, 2.200, pick(["#ffffff", "#f1ead6"])))).join("") + katori(112, 148, 38, "#e0912f") + katori(196, 104, 38, "#c8431d", coriander(3, 20, 196, 104)) + katori(284, 142, 38, "#6f9a3a") + katori(306, 226, 36, "#fbfaf4") + katori(116, 268, 34, "#7a3410") + syrupBall(270, 296, 22, "#c4702f", "#8a3d14", "#551f08") + lemon(196, 318, 20),
  "Fish Fry": () => leaf() + [[-24, 172], [22, 254]].map(([, y], i) => turn(196, y, i ? 8 : -14, `<g ${S}><path d="M-124 0C-86-50 30-54 92-10l44-34q-10 40 2 78L92 12C32 50-84 48-124 0Z" fill="${linear(`fish${i}`, [[0, "#e6a23c"], [0.5, "#c4601f"], [1, "#8d3a14"]])}"/><path d="M-70-24l14 46M-38-32l16 60M-4-34l16 62M30-28l12 50" stroke="#5f230f" stroke-width="5" opacity=".6"/>${circle(-96, -7, 5, "#2b1207")}</g>`)).join("") + lemon(300, 206, 24) + ring(96, 246, 22) + coriander(6, 130),
  "Crab Masala": () => curry(gravy("#6b1808", "#a8300f", "#cf5a22"), turn(200, 196, 0, `<g ${S}>${[-1, 1].map((k) => `<g transform="scale(${k} 1)"><path d="M58-20C96-60 118-52 116-22M62 0c36-14 56 0 60 28M58 20c30 0 44 18 44 44" stroke="#d1441a" stroke-width="13" fill="none" stroke-linecap="round"/><path d="M104-34c-10-34 22-52 38-30-14 0-16 8-12 18 12-8 18 0 12 14-10 14-32 14-38-2Z" fill="#e65a24"/></g>`).join("")}${oval(74, 54, linear("crab", [[0, "#ff8a4a"], [1, "#c4350f"]]))}<path d="M-46-18Q0-46 46-18" stroke="#ffd0a0" stroke-width="6" fill="none" opacity=".6" stroke-linecap="round"/>${circle(-20, -50, 7, "#2b1207")}${circle(20, -50, 7, "#2b1207")}</g>`) + coriander(7, 118)),
  "Prawn Curry": () => curry(gravy("#a04a08", "#d9801c", "#f3ab45"), [[136, 150, -20], [252, 142, 60], [270, 236, 140], [178, 262, 210], [196, 190, 20]].map(([x, y, d]) => prawn(x, y, d)).join("") + coriander(7, 116)),
  "Chettinad Chicken": () => curry(gravy("#30130a", "#5f2a10", "#84421a"), chunks(8, 90, 34, ["#8d3a14", "#74301a", "#a8481a"]) + spread(26, 126, 2).map(([x, y]) => circle(x, y, 3.400, "#1f0c06")).join("") + spread(8, 108).map(([x, y]) => turn(x, y, between(0, 360), `<path d="M-15 0Q0-10 15 0 0 10-15 0Z" fill="#2f7a34" ${S}/>`)).join("") + chilli(254, 128, 30, "#a81d15")),
  "Mysore Masala Dosa": () => dosa(`<path d="M106 244C146 190 232 142 306 126" stroke="#c2321a" stroke-width="15" stroke-linecap="round" fill="none" opacity=".8"/>`),
  "Masala Dosa": () => dosa(spread(9, 24, 1, 92, 262).map(([x, y]) => circle(x, y, 10, pick(["#f3c84b", "#e9b12c"]), S)).join("")),
  "Rava Upma": () => plate() + `<g ${S}>${circle(200, 200, 106, "#f6e6b8")}</g>` + spread(230, 104, 2).map(([x, y]) => circle(x, y, between(3, 6), pick(["#fff4d0", "#f2dc9d", "#e6c777"]))).join("") + nuts(7, 82) + spread(12, 88).map(([x, y]) => circle(x, y, 6, pick(["#e0702c", "#6fae3d"]))).join("") + coriander(6, 84),
  "Idli Sambar": () => leaf() + [[136, 150], [230, 136], [176, 224]].map(([x, y]) => `<g ${S}>${circle(x, y, 47, radial(`id${x}`, [[0, "#ffffff"], [0.75, "#f6f3ea"], [1, "#d5cfbf"]], 'cx=".4" cy=".35"'))}</g>`).join("") + katori(284, 234, 54, "#cf6a1c", spread(6, 26, 1, 284, 234).map(([x, y]) => circle(x, y, 6, pick(["#e9a13c", "#7a9a3a"]))).join("") + coriander(3, 22, 284, 234)) + katori(196, 318, 36, "#f3f6ea", circle(190, 312, 3, "#3b2412") + circle(204, 322, 3, "#3b2412")),
  "Medu Vada": () => leaf() + [[140, 156], [242, 146], [186, 238]].map(([x, y]) => `<g ${S}>${circle(x, y, 38, "none", `stroke="${linear(`v${x}`, [[0, "#eab45c"], [1, "#9a5212"]])}" stroke-width="31"`)}${spread(15, 48, 1, x, y).filter(([a, b]) => Math.hypot(a - x, b - y) > 26).map(([a, b]) => circle(a, b, 3, "#6d3408", 'opacity=".6"')).join("")}</g>`).join("") + katori(294, 252, 44, "#cf6a1c", coriander(2, 18, 294, 252)) + katori(208, 326, 34, "#f3f6ea"),
  "Sprouts Chaat": () => bowl("#3f7f5a", "#235039", [[0, "#cfe09a"], [1, "#7f9b3a"]]) + spread(90, 130, 1.6).map(([x, y]) => turn(x, y, between(0, 360), `${oval(8, 6, pick(["#a9c95a", "#7fae3c", "#c8dc86"]))}<path d="M7 0q10-2 14 6" stroke="#fbfbe8" stroke-width="3.4" fill="none" stroke-linecap="round"/>`)).join("") + tomato(6, 96) + spread(10, 110).map(([x, y]) => circle(x, y, 6, "#c23a55", S)).join("") + coriander(6, 100) + lemon(270, 140, 24),
  "Paneer Tikka Salad": () => bowl("#e9dfc8", "#bfae8a", [[0, "#7fc25a"], [1, "#3f8a38"]]) + greens(20, 116) + cubes(7, 82, 38, "#f2a24a", "#b8561c") + tomato(6, 108) + cucumber(4, 104),
  "Grilled Chicken Bowl": () => bowl("#39434a", "#20282d", [[0, "#7fc25a"], [1, "#3f8a38"]]) + greens(16, 116) + [[164, 168], [196, 196], [228, 224]].map(([x, y]) => turn(x, y, -40, `<g ${S}>${oval(62, 21, "#d98a3c")}<path d="M-38-14l8 27M-14-19l8 37M12-20l8 38M36-15l7 25" stroke="#6d2c0c" stroke-width="6" opacity=".7"/></g>`)).join("") + tomato(5, 116) + cucumber(3, 112),
  "Quinoa Salad": () => bowl("#f3efe4", "#cfc7b2", [[0, "#f0ddb0"], [1, "#c9a868"]]) + spread(260, 132, 2).map(([x, y]) => circle(x, y, between(2.600, 4.400), pick(["#fff3d0", "#e6c98c", "#b5482f", "#d8b26a"]))).join("") + greens(6, 104) + tomato(6, 100) + cucumber(5, 92) + coriander(5, 110),
  "Pav Bhaji": () => steel() + bun(124, 138, 56) + bun(222, 104, 56) + katori(238, 244, 86, "#c8431d", spread(40, 58, 2, 238, 244).map(([x, y]) => circle(x, y, between(4, 9), pick(["#e0702c", "#a8330f", "#dd8a35"]), 'opacity=".8"')).join("") + `<rect x="222" y="224" width="32" height="28" rx="5" fill="#fff0a0" ${S}/>` + coriander(5, 52, 238, 244)) + ring(112, 264, 26) + lemon(134, 312, 20),
  "Vada Pav": () => plate() + `<g ${S}><path d="M84 232c0 52 46 74 116 74s116-22 116-74Z" fill="${linear("pavb", [[0, "#e9a850"], [1, "#a85a17"]])}"/></g><path d="M82 226q118-40 236 0v14q-118 24-236 0Z" fill="#4f9a3b"/><g ${S}><ellipse cx="200" cy="206" rx="96" ry="42" fill="${linear("vada", [[0, "#f0b13c"], [1, "#b8640f"]])}"/></g><path d="M112 226q90 26 176 0" stroke="#c2321a" stroke-width="10" fill="none" stroke-linecap="round"/><g ${S}><path d="M82 190C82 118 132 86 200 86s118 32 118 104c-60-24-176-24-236 0Z" fill="${linear("pavt", [[0, "#fbd08a"], [0.6, "#dd8f35"], [1, "#a85a17"]])}"/><path d="M118 142q34-34 86-34" stroke="#fff2d0" stroke-width="9" fill="none" opacity=".55" stroke-linecap="round"/></g>` + chilli(312, 292, -24),
  "Pani Puri": () => steel() + [[132, 138], [208, 112], [282, 146], [116, 216], [192, 192]].map(([x, y]) => puri(x, y, 37)).join("") + katori(268, 254, 66, "#4f7f2a", coriander(5, 38, 268, 254)) + puri(168, 278, 37),
  "Dabeli": () => plate() + bun(136, 148, 60) + bun(258, 168, 60) + bun(186, 266, 60) + [[136, 148], [258, 168], [186, 266]].map(([x, y]) => spread(22, 34, 2, x, y).map(([a, b]) => circle(a, b, 4, pick(["#c2241c", "#f7d889", "#a01828", "#f0b13c"]))).join("") + coriander(2, 18, x, y)).join(""),
  "Bhel Puri": () => bowl("#d9902f", "#8f5312", [[0, "#f0cf8a"], [1, "#b8802f"]]) + spread(150, 132, 2).map(([x, y]) => turn(x, y, between(0, 180), oval(9, 5.500, pick(["#fff6df", "#fbe6b5", "#f3d288"]), 'stroke="#b8802f" stroke-opacity=".3"'))).join("") + spread(60, 120, 2).map(([x, y]) => `<path d="M${x} ${y}q8-10 ${n(between(10, 20))} ${n(between(-6, 8))}" stroke="#f0b13c" stroke-width="2.600" fill="none"/>`).join("") + tomato(5, 92) + spread(14, 110).map(([x, y]) => circle(x, y, 6, "#c23a55")).join("") + coriander(9, 110),
  "Chicken Kathi Roll": () => plate() + [[-26, 158], [-26, 246]].map(([d, y], i) => turn(200, y, d, `<g ${S}><rect x="-122" y="-36" width="232" height="72" rx="34" fill="${linear(`roll${i}`, [[0, "#fbdc9b"], [0.5, "#e0a04a"], [1, "#a8641c"]])}"/><rect x="-126" y="-38" width="112" height="76" rx="20" fill="#fffaf0"/><path d="M-100-38l12 76M-70-38l12 76M-40-38l12 76" stroke="#d8342a" stroke-width="5" opacity=".7"/><ellipse cx="104" cy="0" rx="19" ry="34" fill="#7a3410"/>${circle(100, -14, 9, "#c4601f")}${circle(110, 2, 9, "#dc8433")}${circle(101, 17, 8, "#3f9a3b")}${circle(112, -16, 5, "#c23a55")}</g>`)).join("") + lemon(318, 304, 20) + coriander(3, 140),
  "Rasmalai": () => bowl("#e8d9b8", "#c2ab78", [[0, "#fff1b8"], [1, "#f3d06a"]]) + [[148, 154], [246, 160], [158, 244], [248, 250]].map(([x, y]) => syrupBall(x, y, 43, "#fffef4", "#ffe9a0", "#eec558")).join("") + pistachio(32, 122) + spread(16, 124, 2).map(([x, y]) => `<path d="M${x} ${y}l12 5" stroke="#d84a10" stroke-width="2.200"/>`).join(""),
  "Fruit Custard": () => bowl("#f0a8b4", "#c2707f", [[0, "#fff3b8"], [1, "#f5d264"]]) + gloss + spread(7, 96).map(([x, y]) => `<g ${S}>${circle(x, y, 21, "#fff6d8")}${circle(x, y, 18, "#fbe9a8")}${circle(x, y - 3, 2, "#a8812f")}${circle(x + 4, y + 3, 2, "#a8812f")}${circle(x - 4, y + 3, 2, "#a8812f")}</g>`).join("") + spread(9, 112, 1).map(([x, y]) => syrupBall(x, y, 13, "#a86ad0", "#6d2f94", "#451a63")).join("") + spread(16, 110, 2).map(([x, y]) => circle(x, y, 8, "#d3203a", S)).join("") + cubes(5, 70, 24, "#ffa63d", "#e07a12"),
  "Peanut Chikki": () => plate() + [[136, 142, -14], [252, 164, 10], [168, 252, 6], [276, 268, -12]].map(([x, y, d]) => turn(x, y, d, `<g ${S}><rect x="-54" y="-42" width="108" height="84" rx="8" fill="${linear(`ch${x}`, [[0, "#d98a2f"], [1, "#8d4a10"]])}"/>${spread(18, 48, 0.6, 0, 0).map(([a, b]) => turn(a * 0.95, b * 0.72, between(0, 180), oval(10, 6.500, pick(["#f7dca4", "#eec17a"]), 'stroke="#a8641c" stroke-width="1"'))).join("")}<path d="M-46-34h60" stroke="#fff" stroke-width="4" opacity=".35" stroke-linecap="round"/></g>`)).join(""),
  "Gulab Jamun": () => bowl("#e9e3d2", "#b8ac8c", [[0, "#e9a13c"], [1, "#a85a10"]]) + gloss + [[146, 150], [242, 146], [128, 238], [214, 226], [284, 236]].map(([x, y]) => syrupBall(x, y, 42, "#c46a2c", "#8a3a10", "#4a1a05")).join("") + pistachio(26, 104),
  "Chocolate Brownie": () => plate("#f6f1ea", "#e3dccf", "#b08a5a") + pieces(190, 226, 78, "#4a2412", "#2b1207", spread(16, 58, 1, 0, 0).map(([x, y]) => `<path d="M${x} ${n(y * 0.5 - 14)}l12-4" stroke="#7a4526" stroke-width="4" stroke-linecap="round"/>`).join("")) + `<g ${S}>${circle(200, 150, 48, radial("ice", [[0, "#fffdf4"], [0.7, "#fbeecb"], [1, "#e0c894"]], 'cx=".38" cy=".32"'))}</g><path d="M158 140q20 26 42 8t42 6q2 26-8 40t-14-8-20 18-18-14-18-14-6-36Z" fill="#3b1a0b" ${S}/>` + syrupBall(204, 104, 14, "#ff6a5c", "#d3203a", "#8a0f22"),
};

const slug = (name) => name.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
let bytes = 0;
for (const [i, [name, draw]] of Object.entries(DISHES).entries()) {
  seed = 1000 + i * 7919;
  defs = '<filter id="s" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#2a1204" flood-opacity=".38"/></filter>';
  const body = draw();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><defs>${defs}</defs>${body}</svg>\n`;
  bytes += svg.length;
  writeFileSync(path.join(out, `${slug(name)}.svg`), svg);
}
console.log(`${Object.keys(DISHES).length} pictures, ${Math.round(bytes / 1024)} KB`);
