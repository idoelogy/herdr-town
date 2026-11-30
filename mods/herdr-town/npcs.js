// Where every agent is in town. The town keeps one npc per agent address and
// draws it; this module decides where each one belongs ("goal") from its
// status, and keeps the model in step with agents(). How an npc gets to a new
// goal is the caller's `move(npc, goal)`: the town passes life.js's walker
// (a BFS route at NPC_MS a step, walk frames, hopping on and off seats);
// the default, placeNpc, jumps.
//
// npc = {
//   address,          agent address (terminal), the key
//   x, y,             feet tile, floats allowed (a lone agent sits centered: desk.x + 0.5)
//   dir,              "down" | "up" | "left" | "right"
//   frame,            0 standing | 1, 2 walk steps (avatar(..., {frame}))
//   flip,             which walk frame comes next
//   pose,             null | "hand" (raised hand; facing down only)
//   seated,           drawn sitting: "desk" (behind a desk, lowered so it covers the legs),
//                     "seat" (on a bench/sofa/armchair, raised a little) or null
//   hopFrom,          while seated (or hopping on): the walkable tile it hopped on from
//   spot,             index into world.spots while hanging out, else -1
//   pod,              pod index of the agent's tab, or -1
//   path,             remaining steps [{x, y, hop?}] while walking (empty: still)
//   moving,           true while walking: the view animates position changes only then
//                     (a jump, e.g. placeNpc, snaps instead of gliding across the map)
//   goal,             { x, y, from {x,y}, dir, pose, seated, spot, kind: "desk" | "beside" | "spot", pod }
//                     from: the walkable tile to walk to (the seat itself is hopped onto)
//   status,           last status seen
//   since,            ms when that status began (Date.now())
//   gone,             ms when the agent left (the town fades it out, then drops it), else 0
//   info,             what the town last drew it as (kept so a leaving agent can fade out)
// }

import { hash } from "./kit.js";

// ---------------------------------------------------------------- sub-agents

const MAX_HELPERS = 24; // in the whole town
const MAX_KIDS = 6; // per parent
const MAX_DEPTH = 3;
const HELPER_REACH = 4; // tiles (walking) from the one who started them

/** A sub-agent's status as the agents list shows it: error needs you, done reports to its parent. */
export function kidStatus(k) {
  const s = k?.status;
  if (s === "error" || s === "blocked") return "blocked";
  if (s === "done" || s === "idle") return "idle";
  return "working"; // working, or a plain program that runs without reporting
}

/**
 * The town's people: agents() plus their sub-agents (terminals an agent started
 * with `hc run`, live, without a pane of their own: a kept one is in agents()
 * already). A sub-agent comes as an AgentInfo-like object of its root agent's
 * space and tab, with helper: true, parent (address) and depth (1 = a child).
 * `all` is terminals().
 */
export function withHelpers(list, all) {
  const out = [...list];
  if (!Array.isArray(all) || !all.length || !list.length) return out;
  const seen = new Set(list.map((a) => a.address));
  const kidsOf = new Map();
  for (const k of all) {
    if (!k || !k.parent || k.state !== "live" || seen.has(k.address)) continue;
    if (!kidsOf.has(k.parent)) kidsOf.set(k.parent, []);
    kidsOf.get(k.parent).push(k);
  }
  if (!kidsOf.size) return out;
  let n = 0;
  const walk = (root, parent, depth) => {
    const kids = (kidsOf.get(parent) ?? []).slice().sort((p, q) => (p.address < q.address ? -1 : 1)).slice(0, MAX_KIDS);
    for (const k of kids) {
      if (n >= MAX_HELPERS || seen.has(k.address)) continue;
      seen.add(k.address);
      n++;
      out.push({
        address: k.address,
        pane: "",
        space: root.space,
        space_name: root.space_name,
        tab: root.tab,
        tab_index: root.tab_index,
        tab_name: root.tab_name,
        status: kidStatus(k),
        app: k.report?.app ?? null,
        program: k.program ?? null,
        title: k.title ?? "",
        seq: 0,
        pinned: false,
        focused: false,
        helper: true,
        parent,
        depth,
        name: String(k.name || k.template || k.program?.name || k.address),
      });
      if (depth < MAX_DEPTH) walk(root, k.address, depth + 1);
    }
  };
  for (const a of list) walk(a, a.address, 1);
  return out;
}

/**
 * Who answers to whom among `people` (withHelpers' result): `lead` maps an
 * address to the address that started it, `size` a lead to how many it started.
 * Helpers carry their parent; an agent with a desk of its own (a kept child, or
 * one a lead started straight into a tab) is looked up in `all` (terminals()).
 * Only leads that are in town count.
 */
export function teams(people, all) {
  const here = new Set(people.map((a) => a.address));
  const parentOf = new Map();
  if (Array.isArray(all)) for (const k of all) if (k?.parent) parentOf.set(k.address, k.parent);
  const lead = new Map();
  const size = new Map();
  for (const a of people) {
    const p = a.helper ? a.parent : parentOf.get(a.address);
    if (!p || p === a.address || !here.has(p)) continue;
    lead.set(a.address, p);
    size.set(p, (size.get(p) ?? 0) + 1);
  }
  return { lead, size };
}

/** Walkable tiles reachable from `base` within `reach` steps, nearest first (base itself left out). */
function around(world, base, reach) {
  const out = [];
  if (!free(world, base)) return out;
  const key = (p) => p.y * world.TW + p.x;
  const room = world.roomAt ? world.roomAt[key(base)] : -1;
  const dist = new Map([[key(base), 0]]);
  const q = [base];
  for (let i = 0; i < q.length; i++) {
    const p = q[i];
    const d = dist.get(key(p));
    if (d >= reach) continue;
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
      const n = { x: p.x + dx, y: p.y + dy };
      if (!free(world, n) || dist.has(key(n))) continue;
      dist.set(key(n), d + 1);
      q.push(n);
      // in a room, a helper stays in it
      if (room == null || room < 0 || world.roomAt[key(n)] === room) out.push(n);
    }
  }
  return out;
}

function faceTo(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (!dx && !dy) return "down";
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
}

/**
 * Sub-agents huddle around whoever started them: standing on free tiles next to
 * the parent's place (its chair's step-off tile when it sits), facing it, a
 * raised hand when they need you. Grandchildren gather around their parent.
 * A helper keeps its tile while it stays free and close. Parents not in town:
 * their helpers aren't either.
 */
function placeHelpers(world, helpers, goals, npcs) {
  const used = new Set();
  const mark = (p) => p && used.add(`${p.x},${p.y}`);
  for (const g of goals.values()) {
    mark({ x: Math.round(g.x), y: Math.round(g.y) });
    mark(g.from);
  }
  // the talk tiles stay free: that's where you stand at a desk
  for (const p of world.pods) for (const t of p.talk ?? []) mark(t);
  const order = [...helpers].sort((p, q) => p.depth - q.depth || (p.address < q.address ? -1 : 1));
  for (const a of order) {
    const pg = goals.get(a.parent);
    if (!pg) continue;
    const base = pg.seated && pg.from ? pg.from : { x: Math.round(pg.x), y: Math.round(pg.y) };
    const near = around(world, base, HELPER_REACH);
    let tile = null;
    const old = npcs?.get(a.address)?.goal;
    if (old?.kind === "helper" && old.parent === a.parent && !used.has(`${old.x},${old.y}`) && near.some((t) => t.x === old.x && t.y === old.y)) tile = { x: old.x, y: old.y };
    if (!tile) tile = near.find((t) => !used.has(`${t.x},${t.y}`)) ?? null;
    if (!tile) continue; // no room around them (a packed corner): left out rather than stacked
    mark(tile);
    const blocked = a.status === "blocked";
    goals.set(a.address, {
      x: tile.x,
      y: tile.y,
      from: { x: tile.x, y: tile.y },
      dir: blocked ? "down" : faceTo(tile, { x: Math.round(pg.x), y: Math.round(pg.y) }),
      pose: blocked ? "hand" : null,
      seated: null,
      spot: -1,
      kind: "helper",
      pod: pg.pod,
      parent: a.parent,
    });
  }
}

const SQUARE_KINDS = new Set(["bench", "sofa", "armchair", "kiosk", "fountain", "arcade", "parasol", "pond", "board"]);

/** The seat x positions at a pod for `n` agents at its tab: one centered, or two side by side. */
export function podSeats(pod, n) {
  return n >= 2 ? [pod.desk.x, pod.desk.x + 1] : [pod.desk.x + 0.5];
}

function free(world, p) {
  return p && p.x >= 0 && p.y >= 0 && p.x < world.TW && p.y < world.TH && !world.grid[p.y * world.TW + p.x];
}

/** The walkable tile beside a desk seat to hop on from: the chair row's end on the seat's side. */
export function seatFrom(world, pod, sx) {
  const y = pod.desk.y - 1;
  const left = { x: pod.desk.x - 1, y };
  const right = { x: pod.desk.x + 2, y };
  const order = sx < pod.desk.x + 0.25 ? [left, right] : [right, left];
  for (const p of [...order, pod.talk[sx < pod.desk.x + 0.25 ? 0 : 1], pod.stand, pod.stand2]) if (free(world, p)) return { x: p.x, y: p.y };
  return { x: pod.stand.x, y: pod.stand.y };
}

/**
 * Where each agent belongs right now: Map address → goal.
 * `npcs` (optional, the town's Map) keeps hangout spots sticky: an idle agent
 * keeps the spot it already has (or is walking to) instead of being bumped
 * when someone else goes idle.
 */
export function goalsFor(world, everyone, npcs) {
  const goals = new Map();
  const list = everyone.filter((a) => !a.helper);
  const helpers = everyone.filter((a) => a.helper);
  const podOfTab = new Map();
  for (const p of world.pods) if (p.tab) podOfTab.set(p.tab, p);
  // everyone at each pod, idle ones included (their chair stays theirs), in a stable order
  const atPod = new Map();
  const idle = [];
  for (const a of list) {
    const pod = podOfTab.get(a.tab);
    if (!pod) {
      idle.push(a);
      continue;
    }
    if (!atPod.has(pod.i)) atPod.set(pod.i, []);
    atPod.get(pod.i).push(a);
  }
  for (const [pi, group] of atPod) {
    const pod = world.pods[pi];
    group.sort((p, q) => (p.address < q.address ? -1 : 1));
    const slots = podSeats(pod, group.length);
    // who stands where: with two seats, the left one's agent stands left of the desk
    const sides = slots.length > 1 ? [pod.stand2, pod.stand, pod.talk[0], pod.talk[1]] : [pod.stand, pod.stand2, pod.talk[1], pod.talk[0]];
    const used = new Set();
    group.forEach((a, k) => {
      if (a.status === "idle") {
        idle.push(a);
        return;
      }
      if (a.status === "working" && k < slots.length) {
        const x = slots[k];
        goals.set(a.address, { x, y: pod.desk.y - 1, from: seatFrom(world, pod, x), dir: "down", pose: null, seated: "desk", spot: -1, kind: "desk", pod: pi });
        return;
      }
      // blocked / done (and any third worker) stand beside the desk, on their seat's side
      let s = sides[Math.min(k, sides.length - 1)];
      for (let n = 0; used.has(s) && n < sides.length; n++) s = sides[(sides.indexOf(s) + 1) % sides.length];
      used.add(s);
      const hand = a.status === "blocked" || a.status === "done";
      goals.set(a.address, { x: s.x, y: s.y, from: { x: s.x, y: s.y }, dir: "down", pose: hand ? "hand" : null, seated: null, spot: -1, kind: "beside", pod: pi });
    });
  }
  // idle: a hangout spot in the square by hash(address), first free one onward
  const spots = world.spots.filter((s) => s.room == null && s.park == null && SQUARE_KINDS.has(s.kind));
  const taken = new Set();
  const pick = new Map();
  idle.sort((p, q) => (p.address < q.address ? -1 : 1));
  // first, everyone who already has (or is heading for) a spot keeps it
  if (npcs) {
    for (const a of idle) {
      const g = npcs.get(a.address)?.goal;
      if (g?.kind !== "spot" || g.spot < 0) continue;
      const k = spots.findIndex((s) => s.i === g.spot);
      if (k < 0 || taken.has(k)) continue;
      taken.add(k);
      pick.set(a.address, k);
    }
  }
  for (const a of idle) {
    if (pick.has(a.address) || !spots.length) continue;
    let k = hash(a.address) % spots.length;
    for (let n = 0; n < spots.length && taken.has(k); n++) k = (k + 1) % spots.length;
    taken.add(k);
    pick.set(a.address, k);
  }
  for (const a of idle) {
    const pod = podOfTab.get(a.tab);
    const k = pick.get(a.address);
    if (k == null) {
      const s = world.spawn;
      goals.set(a.address, { x: s.x, y: s.y, from: { x: s.x, y: s.y }, dir: "down", pose: null, seated: null, spot: -1, kind: "spot", pod: pod?.i ?? -1 });
      continue;
    }
    const s = spots[k];
    goals.set(a.address, { x: s.x, y: s.y, from: { x: s.from.x, y: s.from.y }, dir: s.dir, pose: null, seated: s.sit ? "seat" : null, spot: s.i, kind: "spot", pod: pod?.i ?? -1 });
  }
  if (helpers.length) placeHelpers(world, helpers, goals, npcs);
  return goals;
}

/** Puts an npc exactly at its goal, standing still. */
export function placeNpc(npc, g) {
  npc.x = g.x;
  npc.y = g.y;
  npc.dir = g.dir;
  npc.pose = g.pose;
  npc.seated = g.seated;
  npc.hopFrom = g.seated ? g.from ?? null : null;
  npc.spot = g.spot;
  npc.pod = g.pod;
  npc.frame = 0;
  npc.path = [];
  npc.moving = false;
}

function sameGoal(a, b) {
  return a && b && a.x === b.x && a.y === b.y && a.dir === b.dir && a.pose === b.pose && a.seated === b.seated && a.spot === b.spot;
}

/**
 * Brings `npcs` (Map address → npc) in line with agents `list` in `world`.
 * New agents appear in place; a changed goal is applied with `move(npc, goal)`
 * (default: jump there). An agent that left is dropped, unless
 * `hooks.removed(npc)` returns true: then it stays with `gone` set (the town
 * fades it out and deletes it). `hooks.added(npc)` hears of new ones,
 * `hooks.back(npc)` of a leaving one that came back.
 * Returns the status changes since the last call: [{ address, from, to }].
 */
export function syncNpcs(npcs, world, list, now = Date.now(), move = placeNpc, hooks = {}) {
  const goals = goalsFor(world, list, npcs);
  const changes = [];
  const alive = new Set();
  for (const a of list) {
    const g = goals.get(a.address);
    if (!g) continue; // a sub-agent with no place to stand (its parent isn't in town)
    alive.add(a.address);
    let npc = npcs.get(a.address);
    if (!npc) {
      npc = { address: a.address, x: 0, y: 0, dir: "down", frame: 0, flip: false, pose: null, seated: null, hopFrom: null, spot: -1, pod: -1, path: [], moving: false, goal: g, status: a.status, since: now, gone: 0, info: null };
      placeNpc(npc, g);
      npcs.set(a.address, npc);
      hooks.added?.(npc);
      continue;
    }
    if (npc.gone) {
      npc.gone = 0;
      hooks.back?.(npc);
      // it stopped where it was when it left (maybe mid-walk): head for its place again
      npc.goal = null;
    }
    if (npc.status !== a.status) {
      changes.push({ address: a.address, from: npc.status, to: a.status });
      npc.status = a.status;
      npc.since = now;
    }
    if (!sameGoal(npc.goal, g)) {
      npc.goal = g;
      move(npc, g);
    }
  }
  for (const [k, npc] of [...npcs]) {
    if (alive.has(k) || npc.gone) continue;
    npc.gone = now;
    if (!hooks.removed?.(npc)) npcs.delete(k);
  }
  return changes;
}

/** Re-places every npc at its goal (after the world itself changed shape). */
export function resetNpcs(npcs, world, list) {
  const goals = goalsFor(world, list, null);
  for (const a of list) {
    const npc = npcs.get(a.address);
    const g = goals.get(a.address);
    if (npc && g) {
      npc.goal = g;
      placeNpc(npc, g);
    }
  }
}
