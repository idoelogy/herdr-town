// Herdr Town's campus, generated deterministically from spaces and tabs.
//
// plan(spaces, opts) → world. Same input, same world: every position comes
// from sizes and hash(ids), never from time or randomness. Units are tiles
// (the view draws one tile T logical px; one sprite px is T/16). (x, y) of a
// person or tile is its top-left tile; things stand on a "base" tile and are
// drawn with their bottom edge on the bottom of it.
//
// The world object:
//   TW, TH           size in tiles.
//   grid             Uint8Array(TW*TH): 1 = blocked (walls, furniture, water, forest).
//   zone             Uint8Array(TW*TH): ZONE.grass | street | wall | room | square | plaza | forest | lot.
//   roomAt           Int16Array(TW*TH): room index on room interiors and doorways, else -1.
//   podAt            Map "x,y" → pod index, for every tile of a pod's private area.
//   actAt            Map "x,y" → [interactable index], tiles from which X uses it.
//   rooms[]          { i, id (space id), name, branch, theme, themeName, x, y, w, h (lot, walls
//                    included), ix, iy, iw, ih (interior), door {x,y} (left tile of the 2-tile
//                    doorway, in the bottom wall row), mat {x,y}, pods [pod index] }
//   pods[]           { i, room, space, tab (tab id | null), name (tab name), free (the "New desk"),
//                    desk {x,y} (left tile of the 2×1 desk), chairs [{x,y}×2] (row above the desk),
//                    stand {x,y} (beside the desk, right), stand2 {x,y} (left),
//                    talk [{x,y}×2] (row below the desk: where you stand to talk),
//                    area {x,y,w,h} (the private area: chair row, desk row, talk row) }
//   spots[]          { i, x, y, dir, kind, sit, from {x,y}, cup, room?, park? } hangout spots. kind: bench |
//                    sofa | armchair | kiosk | fountain | arcade | parasol | pond | board. `sit`:
//                    drawn seated (x,y may be a blocked seat tile); `from`: the walkable tile to
//                    route to before hopping onto it. `room` set: inside a room; `park` set: in a
//                    park lot (an empty grid cell). Neither: the town square.
//   interactables[]  { i, id, kind, box {x,y,w,h} (what glows), use [{x,y}], pod?, room?, label }
//                    kind: desk | free | noticeboard | kiosk | fountain | arcade | firstroom.
//   lamps[]          { x, y, gx, gy } lamp base tile; glow center (tiles) for night.
//   windows[]        { x, y, w, h } wall windows (they glow at night).
//   flowerbeds[]     { x, y, w, h }   (butterflies)
//   pond             { x, y, w, h } | null   (ducks: the water is the middle 70%)
//   fountain         { x, y, w, h }   footprint tiles; spray {x,y} is the sprite top center.
//   streets[]        { x, y, w, h, dir: "h" | "v" }
//   square           { x, y, w, h, cx }  the town square; cx its center column.
//   spawn            { x, y } by the fountain.
//   ground[]         static drawables under everything, in draw order.
//   things[]         static drawables that stand (sorted with people by z).
//   labels[]         static text: { x, y, w, h, text, size (tiles), color, weight, kind, room? }.
//
// A drawable is an image { s, x, y, w, h, z?, op?, fb?, night? } (s: sprite name without
// .svg, fb: fallback sprite if s isn't drawn yet, night: sprite to use at night) or a
// rect { bg, x, y, w, h, z?, op?, bc?, bw? (border, sprite px), rad? (tiles), dash? }.
// z is the sort baseline in tiles (the bottom edge of what stands there).

import { hash } from "./kit.js";
import { buildRoom, roomSize, mix } from "./rooms.js";

export const STREET = 3;
export const FOREST = 2;
export const MARGIN = 2;
export const SQUARE_H = 14;
export const SQUARE_W = 38;
const EMPTY = { w: 16, h: 10 };

export const ZONE = { grass: 0, street: 1, wall: 2, room: 3, square: 4, plaza: 5, forest: 6, lot: 7 };

/** The town's outdoor colors. */
export const GROUND = {
  grass: "#6cb862",
  grass2: "#75c26a",
  grassDark: "#5ea956",
  forest: "#3f8a4a",
  forestDark: "#2f6e3c",
  street: "#a3a8bb",
  street2: "#9aa0b5",
  curb: "#6e7590",
  curbLight: "#c3c8d6",
  plaza: "#e4dccb",
  plazaSeam: "#cfc5ae",
  plazaEdge: "#b8ad94",
  dirt: "#c9a77a",
};

// ---------------------------------------------------------------- the builder

class Builder {
  constructor(TW, TH) {
    this.TW = TW;
    this.TH = TH;
    this.grid = new Uint8Array(TW * TH);
    this.zones = new Uint8Array(TW * TH);
    this.roomAt = new Int16Array(TW * TH).fill(-1);
    this.ground = [];
    this.things = [];
    this.labels = [];
    this.rooms = [];
    this.pods = [];
    this.spots = [];
    this.acts = [];
    this.lamps = [];
    this.windows = [];
    this.flowerbeds = [];
    this.streets = [];
    this.podAt = new Map();
    this.pond = null;
    this.fountain = null;
  }

  in(x, y) {
    return x >= 0 && y >= 0 && x < this.TW && y < this.TH;
  }

  each(x, y, w, h, f) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (this.in(x + i, y + j)) f((y + j) * this.TW + x + i, x + i, y + j);
  }

  block(x, y, w = 1, h = 1) {
    this.each(Math.floor(x), Math.floor(y), w, h, (k) => (this.grid[k] = 1));
  }

  unblock(x, y, w = 1, h = 1) {
    this.each(x, y, w, h, (k) => (this.grid[k] = 0));
  }

  free(x, y) {
    return this.in(x, y) && !this.grid[y * this.TW + x];
  }

  zone(x, y, w, h, name) {
    const z = ZONE[name];
    this.each(x, y, w, h, (k) => (this.zones[k] = z));
  }

  zoneAt(x, y) {
    return this.in(x, y) ? this.zones[y * this.TW + x] : ZONE.forest;
  }

  roomRect(x, y, w, h, i) {
    this.each(x, y, w, h, (k) => (this.roomAt[k] = i));
  }

  /** A flat rect on the ground. */
  rect(x, y, w, h, bg, o = {}) {
    this.ground.push({ bg, x, y, w, h, ...o });
  }

  /** A flat sprite on the ground (or on a wall face), top-left at (x, y). */
  gimg(s, x, y, wpx, hpx, o = {}) {
    const item = { s, x, y, w: wpx / 16, h: hpx / 16 };
    if (o.fb) item.fb = o.fb;
    if (o.night) item.night = o.night;
    if (o.op != null) item.op = o.op;
    if (o.night) this.windows.push({ x, y, w: item.w, h: item.h });
    this.ground.push(item);
    return item;
  }

  /**
   * A thing standing on base row `y`, its left edge at x: drawn with its bottom on
   * the bottom of that row (+ o.dy). o.block: [x, y, w?, h?] tiles to block.
   */
  put(s, x, y, wpx, hpx, o = {}) {
    const w = wpx / 16;
    const h = hpx / 16;
    const bottom = y + 1 + (o.dy ?? 0);
    const item = { s, x, y: bottom - h, w, h, z: o.z ?? bottom };
    if (o.fb) item.fb = o.fb;
    if (o.op != null) item.op = o.op;
    if (o.night) item.night = o.night;
    this.things.push(item);
    if (o.block) this.block(o.block[0], o.block[1], o.block[2] ?? 1, o.block[3] ?? 1);
    return item;
  }

  label(l) {
    this.labels.push(l);
  }

  spot(s) {
    this.spots.push({ i: this.spots.length, cup: false, ...s });
  }

  act(a) {
    const i = this.acts.length;
    this.acts.push({ i, ...a });
    return i;
  }

  /** A desk pod in room r for `tab` (null: the free "New desk"). */
  pod(r, space, tab, area) {
    const desk = { x: area.x + 1, y: area.y + 1 };
    const i = this.pods.length;
    const pod = {
      i,
      room: r.i,
      space: space.id,
      tab: tab?.id ?? null,
      name: tab?.name ?? null,
      free: !tab,
      desk,
      chairs: [
        { x: desk.x, y: desk.y - 1 },
        { x: desk.x + 1, y: desk.y - 1 },
      ],
      stand: { x: desk.x + 2, y: desk.y },
      stand2: { x: desk.x - 1, y: desk.y },
      talk: [
        { x: desk.x, y: desk.y + 1 },
        { x: desk.x + 1, y: desk.y + 1 },
      ],
      area,
    };
    this.pods.push(pod);
    r.pods.push(i);
    this.block(desk.x, desk.y, 2, 1);
    if (tab) this.block(desk.x, desk.y - 1, 2, 1);
    for (let j = 0; j < area.h; j++) for (let k = 0; k < area.w; k++) this.podAt.set(`${area.x + k},${area.y + j}`, i);
    const d = this.put("desk", desk.x, desk.y, 32, 18, { op: tab ? 1 : 0.5 });
    d.pod = i;
    if (tab) {
      // a little clutter on the desk, from the tab's id
      const h = hash(tab.id);
      const top = desk.y + 0.42;
      const z = desk.y + 1.02;
      const pick = h % 6;
      if (pick === 0 || pick === 3) this.things.push({ s: "desk-plant", x: desk.x + 1.58, y: top - 0.5, w: 6 / 16, h: 0.5, z });
      if (pick === 1 || pick === 3) this.things.push({ s: "mug", x: desk.x + 0.05, y: top - 0.3, w: 6 / 16, h: 6 / 16, z });
      if (pick === 2 || pick === 5) this.things.push({ s: "books", x: desk.x + 1.45, y: top - 0.32, w: 0.5, h: 6 / 16, z });
      if (pick === 4) this.things.push({ s: "pizza", x: desk.x + 0.05, y: top - 0.3, w: 10 / 16, h: 6 / 16, z });
    }
    this.act({
      id: tab ? `desk:${tab.id}` : `free:${space.id}`,
      kind: tab ? "desk" : "free",
      pod: i,
      room: r.i,
      box: { x: desk.x - 0.08, y: desk.y - (tab ? 0.72 : 0.2), w: 2.16, h: tab ? 1.82 : 1.3 },
      useRect: area,
      label: tab ? tab.name : "New desk",
    });
    return pod;
  }
}

// ---------------------------------------------------------------- the plan

/** Columns for n rooms: 1→1, 2→2, 3–4→2, 5–9→3, 10+→4. */
export function gridFor(n) {
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  return { cols, rows: Math.max(1, Math.ceil(n / cols)) };
}

/** A key that changes exactly when the world's shape or words change. */
export function planKey(list) {
  return JSON.stringify((list ?? []).map((s) => [s.id, s.name, s.branch ?? "", (s.tabs ?? []).map((t) => [t.id, t.name])]));
}

/**
 * The whole town for `spaceList` (spaces(): each with id, name, branch, tabs[{id, name}]).
 * opts is reserved (nothing yet).
 */
export function plan(spaceList, _opts = {}) {
  const list = spaceList ?? [];
  const n = list.length;
  const { cols, rows } = gridFor(n);
  const sizes = list.map((s) => roomSize(s));
  const cw = new Array(cols).fill(0);
  const rh = new Array(rows).fill(0);
  sizes.forEach((z, k) => {
    const c = k % cols;
    const r = Math.floor(k / cols);
    cw[c] = Math.max(cw[c], z.w);
    rh[r] = Math.max(rh[r], z.h);
  });
  if (!n) {
    cw[0] = EMPTY.w;
    rh[0] = EMPTY.h;
  }
  const gridW = cw.reduce((a, b) => a + b, 0) + STREET * (cols - 1);
  const inner = Math.max(gridW + MARGIN * 2, SQUARE_W);
  const TW = inner + FOREST * 2;
  const left = FOREST + Math.floor((inner - gridW) / 2);
  const top = FOREST + MARGIN;
  const lotX = [];
  const lotY = [];
  let x = left;
  for (let c = 0; c < cols; c++) {
    lotX.push(x);
    x += cw[c] + STREET;
  }
  let y = top;
  for (let r = 0; r < rows; r++) {
    lotY.push(y);
    y += rh[r] + STREET;
  }
  const sqY = y;
  const TH = sqY + SQUARE_H + FOREST;
  const b = new Builder(TW, TH);

  // ground: forest all around, grass inside with a few lighter patches
  b.zone(0, 0, TW, TH, "forest");
  b.zone(FOREST, FOREST, TW - FOREST * 2, TH - FOREST * 2, "grass");
  b.rect(0, 0, TW, TH, GROUND.forest);
  b.rect(FOREST - 0.5, FOREST - 0.5, TW - FOREST * 2 + 1, TH - FOREST * 2 + 1, GROUND.grass, { rad: 0.6 });
  for (let k = 0; k < Math.floor((TW * TH) / 160); k++) {
    const h = hash(`patch${k}`);
    const px = FOREST + (h % (TW - FOREST * 2 - 4));
    const py = FOREST + ((h >>> 9) % (TH - FOREST * 2 - 3));
    b.rect(px, py, 3 + ((h >>> 3) % 4), 1.5 + ((h >>> 6) % 2), k % 3 ? GROUND.grass2 : GROUND.grassDark, { rad: 0.75, op: 0.55 });
  }

  // streets: one below every row of lots (edge to edge), one between columns
  const streetRows = lotY.map((ly, r) => ly + rh[r]);
  for (const sy of streetRows) {
    b.streets.push({ x: FOREST, y: sy, w: TW - FOREST * 2, h: STREET, dir: "h" });
  }
  for (let c = 0; c < cols - 1; c++) {
    const vx = lotX[c] + cw[c];
    b.streets.push({ x: vx, y: FOREST, w: STREET, h: sqY - FOREST, dir: "v" });
  }
  for (const s of b.streets) b.zone(s.x, s.y, s.w, s.h, "street");
  streetBase(b);

  // rooms on their lots, grown to the lot so streets stay straight
  if (n) {
    list.forEach((space, k) => {
      const c = k % cols;
      const row = Math.floor(k / cols);
      const sz = sizes[k];
      const r = { i: k, x: lotX[c], y: lotY[row], w: cw[c], h: rh[row] };
      b.rooms.push(r);
      buildRoom(b, r, space, sz);
    });
    // lots left over in the last row become little parks
    for (let k = n; k < cols * rows; k++) park(b, lotX[k % cols], lotY[Math.floor(k / cols)], cw[k % cols], rh[Math.floor(k / cols)], k);
  } else {
    emptyLot(b, lotX[0], lotY[0], cw[0], rh[0]);
  }

  // the town square, below the last street
  townSquare(b, sqY);
  // street furniture after the rooms (doors known), then streets' pixels
  streetFurniture(b, streetRows, lotX, cw, cols, sqY);
  curbs(b);
  forest(b);
  decals(b);
  finish(b);

  return {
    TW,
    TH,
    grid: b.grid,
    zone: b.zones,
    roomAt: b.roomAt,
    podAt: b.podAt,
    actAt: b.actAt,
    rooms: b.rooms,
    pods: b.pods,
    spots: b.spots,
    interactables: b.acts,
    lamps: b.lamps,
    windows: b.windows,
    flowerbeds: b.flowerbeds,
    pond: b.pond,
    fountain: b.fountain,
    streets: b.streets,
    square: b.square,
    spawn: b.spawn,
    ground: b.ground,
    things: b.things,
    labels: b.labels,
  };
}

// ---------------------------------------------------------------- pieces

function emptyLot(b, x, y, w, h) {
  b.zone(x, y, w, h, "lot");
  b.rect(x + 0.5, y + 0.5, w - 1, h - 1, GROUND.dirt, { rad: 0.4, op: 0.55, bc: "#00000030", bw: 1, dash: true });
  // a fence along the top, the sign in the middle
  for (let i = 1; i < w - 1; i++) b.put("fence", x + i, y, 16, 12, { block: [x + i, y] });
  const sx = x + Math.floor(w / 2) - 1;
  const sy = y + Math.floor(h / 2) - 1;
  b.put("sign", sx - 0.25, sy, 28, 26, { block: [sx, sy, 2, 1] });
  b.label({ x: sx - 0.25, y: sy + 1 - 26 / 16 + 0.08, w: 28 / 16, h: 0.72, text: "Open", size: 0.26, color: "#231d33", weight: 800, kind: "sign" });
  b.label({ x: sx - 2, y: sy + 1.15, w: 6, h: 0.6, text: "Open your first room", size: 0.36, color: "#ffffff", weight: 800, kind: "banner", bg: "#231d33cc" });
  b.put("boxes", x + 2, y + h - 3, 16, 14, { block: [x + 2, y + h - 3] });
  b.put("boxes", x + 3, y + h - 3, 16, 14, { block: [x + 3, y + h - 3] });
  b.put("plant-big", x + w - 3, y + 2, 20, 30, { fb: "plant", block: [x + w - 3, y + 2] });
  b.act({
    id: "firstroom",
    kind: "firstroom",
    box: { x: sx - 0.3, y: sy + 1 - 26 / 16, w: 28 / 16 + 0.1, h: 26 / 16 },
    useRing: { x: sx, y: sy, w: 2, h: 1 },
    label: "Open your first room",
  });
}

/** A small park on an empty lot: paths crossing, trees in the corners, beds, benches, a lamp. */
function park(b, x, y, w, h, k) {
  const cx = x + Math.floor(w / 2);
  const cy = y + Math.floor(h / 2);
  b.zone(x, y, w, h, "lot");
  b.rect(x + 0.5, y + 0.5, w - 1, h - 1, GROUND.grass2, { rad: 1.2, op: 0.7 });
  b.rect(x + 1, cy, w - 2, 1, GROUND.plaza, { rad: 0.5 });
  b.rect(cx, y + 1, 1, h - 1, GROUND.plaza, { rad: 0.5 });
  b.rect(cx - 1.5, cy - 1.5, 4, 4, GROUND.plaza, { rad: 2 });
  b.rect(cx - 0.9, cy - 0.9, 2.8, 2.8, GROUND.plazaSeam, { rad: 1.4, op: 0.6 });
  // a stone path down to the street below
  b.rect(cx, y + h - 1, 1, 1, GROUND.plaza);
  const kinds = ["tree-blossom", "tree-orange", "tree", "tree-blossom"];
  [
    [x + 1, y + 1],
    [x + w - 2, y + 1],
    [x + 1, y + h - 2],
    [x + w - 2, y + h - 2],
  ].forEach(([tx, ty], i) => b.put(kinds[(i + k) % kinds.length], tx + 0.5 - 1, ty, 32, 40, { fb: "tree", block: [tx, ty] }));
  for (const [fx, fy] of [
    [x + 3, y + 2],
    [x + w - 5, y + 2],
    [x + 3, y + h - 3],
    [x + w - 5, y + h - 3],
  ]) {
    if (fy === cy || fy === cy - 1 || fy === cy + 1) continue;
    b.put("flowerbed", fx, fy, 32, 14, { fb: "flowers", block: [fx, fy, 2, 1] });
    b.flowerbeds.push({ x: fx, y: fy, w: 2, h: 1 });
  }
  // benches facing the crossing, a lamp, a picnic table
  b.put("bench", cx - 4, cy - 1, 32, 16, { block: [cx - 4, cy - 1, 2, 1] });
  b.put("bench", cx + 3, cy - 1, 32, 16, { block: [cx + 3, cy - 1, 2, 1] });
  for (const bx of [cx - 4, cx - 3, cx + 3, cx + 4]) b.spot({ x: bx, y: cy - 1, dir: "down", kind: "bench", sit: true, from: { x: bx, y: cy }, park: k });
  lamp(b, cx + 2, cy - 2);
  lamp(b, cx - 2, cy + 2);
  if (h >= 9) {
    b.put("parasol", cx + 4 + 0.5 - 28 / 32, cy + 2, 28, 32, { block: [cx + 4, cy + 2] });
    b.put("bush", cx - 5 - 0.06, cy + 2, 18, 14, { block: [cx - 5, cy + 2] });
    b.put("rock", cx - 4 + 0.1, cy + 3, 12, 8, { block: [cx - 4, cy + 3] });
  }
  b.put("bicycle", x + w - 4, y + 1, 24, 14, { block: [x + w - 4, y + 1, 2, 1] });
}

function townSquare(b, sy) {
  const TW = b.TW;
  const cx = Math.floor(TW / 2);
  const x0 = FOREST;
  const w = TW - FOREST * 2;
  b.square = { x: x0, y: sy, w, h: SQUARE_H, cx };
  b.zone(x0, sy, w, SQUARE_H, "square");
  // the paved plaza around the fountain, with seams and a border
  const px = cx - 9;
  const pw = 19;
  b.zone(px, sy + 1, pw, SQUARE_H - 2, "plaza");
  b.rect(px - 0.15, sy + 0.85, pw + 0.3, SQUARE_H - 1.7, GROUND.plazaEdge, { rad: 1.2 });
  b.rect(px, sy + 1, pw, SQUARE_H - 2, GROUND.plaza, { rad: 1.05 });
  for (let i = 2; i < pw; i += 2) b.rect(px + i, sy + 1.4, 1 / 16, SQUARE_H - 2.8, GROUND.plazaSeam);
  for (let j = 2; j < SQUARE_H - 2; j += 2) b.rect(px + 0.4, sy + 1 + j, pw - 0.8, 1 / 16, GROUND.plazaSeam);
  // a ring of cobbles around the fountain
  b.rect(cx - 3, sy + 3.6, 7, 5, GROUND.plazaSeam, { rad: 2.4, op: 0.7 });
  b.rect(cx - 2.6, sy + 4, 6.2, 4.2, GROUND.plaza, { rad: 2.1 });

  // fountain (3×2 footprint), its spray, and spots at its edge
  const fx = cx - 1;
  const fy = sy + 5;
  b.fountain = { x: fx, y: fy, w: 3, h: 2, spray: { x: cx + 0.5, y: fy + 2 - 40 / 16 } };
  b.put("fountain", fx, fy + 1, 48, 40, { block: [fx, fy, 3, 2] });
  b.act({ id: "fountain", kind: "fountain", box: { x: fx - 0.05, y: fy + 2 - 2.5, w: 3.1, h: 2.55 }, useRing: { x: fx, y: fy, w: 3, h: 2 }, label: "Make a wish" });
  b.spot({ x: fx - 1, y: fy + 1, dir: "right", kind: "fountain", sit: false, from: { x: fx - 1, y: fy + 1 } });
  b.spot({ x: fx + 3, y: fy + 1, dir: "left", kind: "fountain", sit: false, from: { x: fx + 3, y: fy + 1 } });
  b.spot({ x: fx + 2, y: fy + 2, dir: "up", kind: "fountain", sit: false, from: { x: fx + 2, y: fy + 2 } });
  b.spawn = { x: cx, y: sy + 8 };

  // benches: two above the fountain facing it, two below facing the forest
  const bench = (bx, by, fromDy) => {
    b.put("bench", bx, by, 32, 16, { block: [bx, by, 2, 1] });
    b.spot({ x: bx, y: by, dir: "down", kind: "bench", sit: true, from: { x: bx, y: by + fromDy } });
    b.spot({ x: bx + 1, y: by, dir: "down", kind: "bench", sit: true, from: { x: bx + 1, y: by + fromDy } });
  };
  bench(cx - 4, sy + 3, 1);
  bench(cx + 3, sy + 3, 1);
  bench(cx - 4, sy + 9, 1);
  bench(cx + 3, sy + 9, 1);

  // flower beds at the plaza's corners
  for (const [fx2, fy2] of [
    [cx - 7, sy + 2],
    [cx + 6, sy + 2],
    [cx - 7, sy + 10],
    [cx + 6, sy + 10],
  ]) {
    b.put("flowerbed", fx2, fy2, 32, 14, { fb: "flowers", block: [fx2, fy2, 2, 1] });
    b.flowerbeds.push({ x: fx2, y: fy2, w: 2, h: 1 });
  }

  // lamps around the plaza
  for (const [lx, ly] of [
    [cx - 9, sy + 1],
    [cx + 9, sy + 1],
    [cx - 9, sy + 11],
    [cx + 9, sy + 11],
  ]) lamp(b, lx, ly);

  // the lounge corner, left: rug, sofa, armchairs, coffee table, a sleeping cat
  const lx = cx - 16;
  b.gimg("rug-b", lx - 0.25, sy + 5.4, 64, 40, { fb: "rug" });
  b.put("sofa", lx, sy + 5, 48, 20, { fb: "couch", block: [lx, sy + 5, 3, 1] });
  for (let i = 0; i < 3; i++) b.spot({ x: lx + i, y: sy + 5, dir: "down", kind: "sofa", sit: true, from: { x: lx + i, y: sy + 6 } });
  b.put("coffee-table", lx + 0.75, sy + 7, 24, 12, { block: [lx + 1, sy + 7] });
  b.put("armchair", lx - 1.06, sy + 7, 18, 18, { block: [lx - 1, sy + 7] });
  b.put("armchair", lx + 3 - 0.06, sy + 7, 18, 18, { block: [lx + 3, sy + 7] });
  b.spot({ x: lx - 1, y: sy + 7, dir: "down", kind: "armchair", sit: true, from: { x: lx - 1, y: sy + 8 } });
  b.spot({ x: lx + 3, y: sy + 7, dir: "down", kind: "armchair", sit: true, from: { x: lx + 3, y: sy + 8 } });
  b.put("cat", lx + 2.1, sy + 8, 12, 9, { dy: -0.2 });
  b.put("lamp", lx + 3.2, sy + 5, 12, 28, { block: [lx + 3, sy + 5] });
  b.put("plant-big", lx - 1.1, sy + 5, 20, 30, { fb: "plant", block: [lx - 1, sy + 5] });

  // the noticeboard: "+ New room"
  const nx = cx - 13;
  const ny = sy + 1;
  b.put("noticeboard", nx, ny, 32, 30, { fb: "sign", block: [nx, ny, 2, 1] });
  b.label({ x: nx - 1, y: ny + 1 - 30 / 16 - 0.62, w: 4, h: 0.56, text: "+ New room", size: 0.3, color: "#231d33", weight: 800, kind: "board", bg: "#fff6dcf2", z: ny + 1.01 });
  b.act({ id: "noticeboard", kind: "noticeboard", box: { x: nx - 0.05, y: ny + 1 - 30 / 16 - 0.05, w: 2.1, h: 30 / 16 + 0.1 }, useRing: { x: nx, y: ny, w: 2, h: 1 }, label: "Open a new room" });
  b.spot({ x: nx + 1, y: ny + 1, dir: "up", kind: "board", sit: false, from: { x: nx + 1, y: ny + 1 } });

  // the arcade cabinet
  const ax = cx - 16;
  const ay = sy + 2;
  b.put("arcade", ax - 0.125, ay, 20, 34, { block: [ax, ay] });
  b.act({ id: "arcade", kind: "arcade", box: { x: ax - 0.17, y: ay + 1 - 34 / 16 - 0.05, w: 20 / 16 + 0.1, h: 34 / 16 + 0.1 }, useRing: { x: ax, y: ay, w: 1, h: 1 }, label: "Arcade" });
  b.spot({ x: ax, y: ay + 1, dir: "up", kind: "arcade", sit: false, from: { x: ax, y: ay + 1 } });
  b.put("vending", ax + 1.4, ay, 20, 32, { block: [ax + 1, ay, 2, 1] });

  // the coffee kiosk, right, with a queue and parasol tables
  const kx = cx + 11;
  const ky = sy + 2;
  b.put("kiosk", kx, ky + 1, 48, 44, { fb: "coffee", block: [kx, ky, 3, 2] });
  b.act({ id: "kiosk", kind: "kiosk", box: { x: kx - 0.05, y: ky + 2 - 44 / 16 - 0.05, w: 3.1, h: 44 / 16 + 0.1 }, useRing: { x: kx, y: ky, w: 3, h: 2 }, label: "Coffee" });
  b.spot({ x: kx + 1, y: ky + 2, dir: "up", kind: "kiosk", sit: false, cup: true, from: { x: kx + 1, y: ky + 2 } });
  b.spot({ x: kx + 1, y: ky + 3, dir: "up", kind: "kiosk", sit: false, cup: true, from: { x: kx + 1, y: ky + 3 } });
  b.put("bicycle", kx + 3.3, ky + 1, 24, 14, { block: [kx + 3, ky + 1] });
  b.put("trash", kx - 0.6, ky + 1, 8, 10, { block: [kx - 1, ky + 1] });
  for (const tx of [cx + 11, cx + 15]) {
    const ty = sy + 7;
    b.put("parasol", tx + 0.5 - 28 / 32, ty, 28, 32, { block: [tx, ty] });
    b.spot({ x: tx - 1, y: ty, dir: "right", kind: "parasol", sit: false, cup: true, from: { x: tx - 1, y: ty } });
    b.spot({ x: tx + 1, y: ty, dir: "left", kind: "parasol", sit: false, cup: true, from: { x: tx + 1, y: ty } });
  }

  // the pond, bottom right, with lily pads
  const pdx = cx + 11;
  const pdy = sy + 9;
  b.pond = { x: pdx, y: pdy, w: 4, h: 2.5 };
  b.gimg("pond", pdx, pdy, 64, 40, { fb: "water" });
  b.block(pdx, pdy, 4, 3);
  b.unblock(pdx, pdy + 2, 1, 1);
  b.unblock(pdx + 3, pdy + 2, 1, 1);
  b.gimg("lilypad", pdx + 0.9, pdy + 0.8, 6, 4);
  b.gimg("lilypad", pdx + 2.6, pdy + 1.5, 6, 4);
  b.spot({ x: pdx - 1, y: pdy + 1, dir: "right", kind: "pond", sit: false, from: { x: pdx - 1, y: pdy + 1 } });
  b.put("rock", pdx + 4.1, pdy + 1, 12, 8, { block: [pdx + 4, pdy + 1] });
  b.put("bush", pdx - 1.4, pdy + 2, 18, 14, { block: [pdx - 1, pdy + 2] });

  // trees and bushes at the square's edges
  const trees = [
    ["tree-blossom", cx - 18, sy + 11],
    ["tree-orange", cx + 17, sy + 4],
    ["tree-blossom", cx + 17, sy + 11],
    ["tree-orange", cx - 18, sy + 1],
    ["tree-blossom", cx - 11, sy + 12],
    ["tree-orange", cx + 7, sy + 12],
  ];
  for (const [s, tx, ty] of trees) {
    if (!b.free(tx, ty) || b.zoneAt(tx, ty) !== ZONE.square) continue;
    b.put(s, tx + 0.5 - 1, ty, 32, 40, { fb: "tree", block: [tx, ty] });
  }
  // the square's outer sides on a wide town: an orchard of trees, bushes and flowers
  const kinds = ["tree-blossom", "tree-orange", "tree", "tree-blossom", "bush", "tree-orange", "flowers"];
  for (let gx = x0 + 1; gx < x0 + w - 1; gx += 3) {
    if (gx >= cx - 19 && gx <= cx + 18) continue;
    for (let gy = sy + 2; gy < sy + SQUARE_H - 1; gy += 3) {
      const h = mix(gx, gy, 31);
      const tx = gx + (h % 2);
      const ty = gy + ((h >>> 3) % 2);
      if (ty >= sy + SQUARE_H - 1 || !b.free(tx, ty) || b.zoneAt(tx, ty) !== ZONE.square) continue;
      const kind = kinds[(h >>> 6) % kinds.length];
      if (kind === "bush") b.put("bush", tx - 0.06, ty, 18, 14, { block: [tx, ty] });
      else if (kind === "flowers") {
        b.gimg("flowers", tx, ty + 0.3, 10, 6);
        b.gimg("flowers-b", tx + 0.5, ty + 0.65, 10, 6, { fb: "flowers" });
      } else b.put(kind, tx + 0.5 - 1, ty, 32, 40, { fb: "tree", block: [tx, ty] });
    }
  }
  // potted plants by the plaza's corners
  for (const [qx, qy] of [
    [cx - 8, sy + 1],
    [cx + 8, sy + 1],
    [cx - 8, sy + 11],
    [cx + 8, sy + 11],
  ]) if (b.free(qx, qy)) b.put("plant", qx, qy, 16, 24, { block: [qx, qy] });
  for (const [bx, by] of [
    [cx - 11, sy + 4],
    [cx + 10, sy + 12],
    [cx - 14, sy + 11],
    [cx + 16, sy + 1],
  ]) {
    if (b.free(bx, by)) b.put("bush", bx - 0.06, by, 18, 14, { block: [bx, by] });
  }
}

function lamp(b, x, y) {
  if (!b.free(x, y)) return;
  b.put("streetlamp", x + 0.5 - 10 / 32, y, 10, 44, { fb: "lamp", block: [x, y] });
  b.lamps.push({ x, y, gx: x + 0.5, gy: y + 1 - 44 / 16 + 0.35 });
}

function streetFurniture(b, streetRows, lotX, cw, cols, sqY) {
  const TW = b.TW;
  const vcols = new Set();
  for (let c = 0; c < cols - 1; c++) for (let k = -1; k <= STREET; k++) vcols.add(lotX[c] + cw[c] + k);
  const doorCols = new Set();
  for (const r of b.rooms) for (let k = -1; k <= 2; k++) doorCols.add(`${r.door.x + k},${r.mat.y}`);
  // horizontal streets: lamps on the far edge, benches and planters on the near edge
  streetRows.forEach((sy) => {
    for (let x = FOREST + 3; x < TW - FOREST - 1; x += 8) {
      if (vcols.has(x)) continue;
      lamp(b, x, sy + STREET - 1);
    }
    let k = 0;
    for (let x = FOREST + 6; x < TW - FOREST - 3; x += 8) {
      if (vcols.has(x) || vcols.has(x + 1) || doorCols.has(`${x},${sy}`) || doorCols.has(`${x + 1},${sy}`)) continue;
      // only under a room's bottom wall (not in the open)
      if (b.zoneAt(x, sy - 1) !== ZONE.wall || b.zoneAt(x + 1, sy - 1) !== ZONE.wall) continue;
      if (!b.free(x, sy) || !b.free(x + 1, sy)) continue;
      if (k++ % 2 === 0) b.put("bench", x, sy, 32, 16, { block: [x, sy, 2, 1] });
      else {
        b.put("flowerbed", x, sy, 32, 14, { fb: "flowers", block: [x, sy, 2, 1] });
        b.flowerbeds.push({ x, y: sy, w: 2, h: 1 });
      }
    }
  });
  // a mailbox beside every door
  for (const r of b.rooms) {
    const mx = r.door.x + 3;
    if (b.free(mx, r.mat.y) && !vcols.has(mx) && b.zoneAt(mx, r.mat.y - 1) === ZONE.wall) b.put("mailbox", mx + 0.2, r.mat.y, 10, 16, { block: [mx, r.mat.y] });
  }
  // vertical streets: lamps on alternating sides, between the rows
  for (const s of b.streets) {
    if (s.dir !== "v") continue;
    let k = 0;
    for (let y = s.y + 2; y < sqY - 3; y += 7) {
      if (b.zoneAt(s.x, y) !== ZONE.street || b.zoneAt(s.x - 1, y) !== ZONE.wall && b.zoneAt(s.x - 1, y) !== ZONE.grass) continue;
      const side = k++ % 2 ? s.x + STREET - 1 : s.x;
      if (streetRowsHas(streetRows, y)) continue;
      lamp(b, side, y);
    }
  }
}

function streetRowsHas(rows, y) {
  return rows.some((sy) => y >= sy - 1 && y <= sy + STREET);
}

/** Streets: a stone base per street and a cobble per tile (before rooms: mats go on top). */
function streetBase(b) {
  for (const s of b.streets) b.rect(s.x, s.y, s.w, s.h, GROUND.street);
  const TW = b.TW;
  for (let y = 0; y < b.TH; y++) {
    for (let x = 0; x < TW; x++) {
      if (b.zones[y * TW + x] !== ZONE.street) continue;
      b.ground.push({ s: "cobble", x, y, w: 1, h: 1 });
    }
  }
}

/** Curbs where streets meet grass or walls (after rooms: doorways are known). Edges only. */
function curbs(b) {
  const TW = b.TW;
  const open = (x, y) => {
    const z = b.zoneAt(x, y);
    return z === ZONE.street || z === ZONE.square || z === ZONE.plaza || (b.in(x, y) && b.roomAt[y * TW + x] >= 0);
  };
  const runH = (x0, x1, y, ny, off, color) => {
    let run = -1;
    for (let x = x0; x <= x1; x++) {
      const edge = x < x1 && !open(x, ny);
      if (edge && run < 0) run = x;
      if (!edge && run >= 0) {
        b.rect(run, y + off, x - run, 1 / 8, color);
        run = -1;
      }
    }
  };
  const runV = (y0, y1, x, nx, off, color) => {
    let run = -1;
    for (let y = y0; y <= y1; y++) {
      const edge = y < y1 && b.zoneAt(x, y) === ZONE.street && !open(nx, y);
      if (edge && run < 0) run = y;
      if (!edge && run >= 0) {
        b.rect(x + off, run, 1 / 8, y - run, color);
        run = -1;
      }
    }
  };
  for (const s of b.streets) {
    if (s.dir === "h") {
      runH(s.x, s.x + s.w, s.y, s.y - 1, 0, GROUND.curbLight);
      runH(s.x, s.x + s.w, s.y + s.h - 1, s.y + s.h, 1 - 1 / 8, GROUND.curb);
    } else {
      runV(s.y, s.y + s.h, s.x, s.x - 1, 0, GROUND.curbLight);
      runV(s.y, s.y + s.h, s.x + s.w - 1, s.x + s.w, 1 - 1 / 8, GROUND.curb);
    }
  }
}

/** The forest belt: two rows of mixed trees all around, hedges on the inside. */
function forest(b) {
  const { TW, TH } = b;
  b.block(0, 0, TW, FOREST);
  b.block(0, TH - FOREST, TW, FOREST);
  b.block(0, 0, FOREST, TH);
  b.block(TW - FOREST, 0, FOREST, TH);
  const kinds = ["tree-pine", "tree-blossom", "tree-pine", "tree-orange", "tree", "tree-pine"];
  const tree = (cx, base, k) => {
    const s = kinds[hash(`tk${k}`) % kinds.length];
    const w = s === "tree-pine" ? 24 : 32;
    const hh = s === "tree-pine" ? 44 : 40;
    b.things.push({ s, fb: "tree", x: cx - w / 32, y: base - hh / 16, w: w / 16, h: hh / 16, z: base });
  };
  let k = 0;
  // top and bottom belts: a back row and a staggered front row
  for (let x = -0.4; x < TW + 1; x += 1.45) {
    const j = (hash(`ft${k}`) % 5) / 10;
    tree(x + j, 1.15, k++);
    tree(x + 0.75 + j, 2.05, k++);
    tree(x + j, TH - 0.95, k++);
    tree(x + 0.75 + j, TH - 0.1, k++);
  }
  for (let y = 2.8; y < TH - 1; y += 1.3) {
    const j = (hash(`fl${k}`) % 4) / 10;
    tree(0.7 + j, y, k++);
    tree(1.6 - j, y + 0.65, k++);
    tree(TW - 0.7 - j, y, k++);
    tree(TW - 1.6 + j, y + 0.65, k++);
  }
  // hedges along the top of the grass, broken where streets leave town
  for (let x = FOREST; x < TW - FOREST; x++) {
    if (b.zoneAt(x, FOREST) !== ZONE.grass || !b.free(x, FOREST)) continue;
    if (hash(`hg${x}`) % 7 === 0) continue;
    b.put("hedge", x, FOREST, 16, 14, { block: [x, FOREST] });
  }
}

/** Grass decals (tufts, flowers, clover, pebbles), a few bushes and rocks. */
function decals(b) {
  const { TW, TH } = b;
  for (let y = FOREST; y < TH - FOREST; y++) {
    for (let x = FOREST; x < TW - FOREST; x++) {
      const z = b.zones[y * TW + x];
      if (z !== ZONE.grass && z !== ZONE.square && z !== ZONE.lot) continue;
      if (!b.free(x, y)) continue;
      const h = mix(x, y, 77);
      const r = h % 1000;
      const ox = ((h >>> 10) % 9) / 16;
      const oy = ((h >>> 14) % 9) / 16;
      if (r < 70) b.gimg("tuft", x + ox, y + oy, 8, 5);
      else if (r < 92) b.gimg("flowers", x + ox, y + oy, 10, 6);
      else if (r < 108) b.gimg("flowers-b", x + ox, y + oy, 10, 6, { fb: "flowers" });
      else if (r < 122) b.gimg("clover", x + ox, y + oy, 8, 5, { fb: "tuft" });
      else if (r < 130) b.gimg("pebbles", x + ox, y + oy, 10, 5);
      else if (z === ZONE.grass && r < 136 && nearOpen(b, x, y)) b.put("bush", x - 0.06, y, 18, 14, { block: [x, y] });
      else if (z === ZONE.grass && r < 140 && nearOpen(b, x, y)) b.put("rock", x + 0.12, y, 12, 8, { block: [x, y] });
    }
  }
}

/** A bush or rock may only go where all 8 neighbors are open grass (never cut a path). */
function nearOpen(b, x, y) {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    if (b.zoneAt(x + dx, y + dy) !== ZONE.grass || !b.free(x + dx, y + dy)) return false;
  }
  return true;
}

/** Interactables' use tiles, the lookup maps, things sorted by baseline. */
function finish(b) {
  const actAt = new Map();
  const add = (x, y, i) => {
    if (!b.free(x, y)) return false;
    const k = `${x},${y}`;
    const list = actAt.get(k);
    if (list) list.push(i);
    else actAt.set(k, [i]);
    return true;
  };
  for (const a of b.acts) {
    a.use = [];
    if (a.useRect) {
      const r = a.useRect;
      for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) if (add(r.x + i, r.y + j, a.i)) a.use.push({ x: r.x + i, y: r.y + j });
    }
    if (a.useRing) {
      const r = a.useRing;
      for (let j = -1; j <= r.h; j++) {
        for (let i = -1; i <= r.w; i++) {
          if (j >= 0 && j < r.h && i >= 0 && i < r.w) continue;
          if (add(r.x + i, r.y + j, a.i)) a.use.push({ x: r.x + i, y: r.y + j });
        }
      }
    }
    delete a.useRect;
    delete a.useRing;
  }
  b.actAt = actAt;
  b.things.sort((p, q) => p.z - q.z || p.x - q.x);
}

// ---------------------------------------------------------------- walking

export function walkable(w, x, y) {
  return x >= 0 && y >= 0 && x < w.TW && y < w.TH && !w.grid[y * w.TW + x];
}

/** Steps from a to b (a excluded, b included) over walkable tiles, or null. 4-way BFS. */
export function route(w, a, b) {
  if (!walkable(w, b.x, b.y)) return null;
  const TW = w.TW;
  const prev = new Int32Array(TW * w.TH).fill(-1);
  const start = a.y * TW + a.x;
  const goal = b.y * TW + b.x;
  if (start === goal) return [];
  const q = new Int32Array(TW * w.TH);
  let head = 0;
  let tail = 0;
  q[tail++] = start;
  prev[start] = start;
  while (head < tail) {
    const c = q[head++];
    if (c === goal) break;
    const cx = c % TW;
    const cy = (c - cx) / TW;
    // prefer continuing in the same rough direction: fixed order is fine for BFS
    if (cx + 1 < TW && !w.grid[c + 1] && prev[c + 1] < 0) (prev[c + 1] = c), (q[tail++] = c + 1);
    if (cx > 0 && !w.grid[c - 1] && prev[c - 1] < 0) (prev[c - 1] = c), (q[tail++] = c - 1);
    if (cy + 1 < w.TH && !w.grid[c + TW] && prev[c + TW] < 0) (prev[c + TW] = c), (q[tail++] = c + TW);
    if (cy > 0 && !w.grid[c - TW] && prev[c - TW] < 0) (prev[c - TW] = c), (q[tail++] = c - TW);
  }
  if (prev[goal] < 0) return null;
  const steps = [];
  for (let c = goal; c !== start; c = prev[c]) steps.push({ x: c % TW, y: Math.floor(c / TW) });
  return steps.reverse();
}

/** The walkable tile nearest to (x, y) (Chebyshev rings), or the spawn. */
export function nearest(w, x, y) {
  x = Math.round(x);
  y = Math.round(y);
  for (let r = 0; r < Math.max(w.TW, w.TH); r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (walkable(w, x + dx, y + dy)) return { x: x + dx, y: y + dy };
      }
    }
  }
  return { ...w.spawn };
}

/** The walkable tile next to (x, y) to talk from: below first, then the sides, then above. */
export function beside(w, x, y) {
  const fx = Math.round(x);
  const fy = Math.round(y);
  for (const [dx, dy] of [
    [0, 1],
    [-1, 0],
    [1, 0],
    [0, -1],
    [-1, 1],
    [1, 1],
  ]) {
    if (walkable(w, fx + dx, fy + dy)) return { x: fx + dx, y: fy + dy };
  }
  return nearest(w, fx, fy + 1);
}

/** Where (x, y) is: { room, pod, square, street }. */
export function placeOf(w, x, y) {
  if (x < 0 || y < 0 || x >= w.TW || y >= w.TH) return { room: -1, pod: -1, square: false, street: false };
  const k = y * w.TW + x;
  const z = w.zone[k];
  return {
    room: w.roomAt[k],
    pod: w.podAt.get(`${x},${y}`) ?? -1,
    square: z === ZONE.square || z === ZONE.plaza,
    street: z === ZONE.street,
  };
}

/** "dawn" | "day" | "dusk" | "night" from the local hour, unless `mode` pins day or night. */
export function timeOfDay(mode, date = new Date()) {
  if (mode === "day") return "day";
  if (mode === "night") return "night";
  const h = date.getHours();
  return h >= 6 && h < 8 ? "dawn" : h >= 8 && h < 17 ? "day" : h >= 17 && h < 19 ? "dusk" : "night";
}
