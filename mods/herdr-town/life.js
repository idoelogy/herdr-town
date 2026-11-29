// Herdr Town's people on the move. When an agent's place changes (npcs.js
// goalsFor: its desk chair, beside the desk, or a hangout spot in the square)
// it walks there instead of jumping: off its chair or bench first, along a
// BFS route (out through the room's door, down the streets), and onto the
// new seat. The town runs ONE step timer while anybody walks (stepNpcs every
// NPC_MS) and stops it when everyone has arrived.
//
// A walking npc has moving = true and path = [{x, y, hop?}] (hop: onto a seat,
// a blocked tile). Each step moves one tile and alternates walk frames 1/2;
// the step after the last one is the arrival: the goal's exact spot, facing,
// pose and seat, frame 0, moving = false. The view glides left/top over
// NPC_MS only while moving, so the arrival's small seat offset snaps.

import { route, walkable, nearest } from "./world.js";
import { placeNpc } from "./npcs.js";

/** One NPC step, ms (the view's left/top transition uses the same). */
export const NPC_MS = 180;

function faceTo(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (!dx && !dy) return null;
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
}

/** The walkable tile an npc stands on now; `off` when it must first step off a seat to reach it. */
function standing(w, npc) {
  const rx = Math.round(npc.x);
  const ry = Math.round(npc.y);
  if (npc.x === rx && npc.y === ry && walkable(w, rx, ry)) return { at: { x: rx, y: ry }, off: false };
  const h = npc.hopFrom;
  if (h && walkable(w, h.x, h.y)) return { at: { x: h.x, y: h.y }, off: true };
  return { at: nearest(w, rx, ry), off: true };
}

/** Puts the npc exactly at goal g, still. */
export function arrive(npc, g) {
  const from = npc.hopFrom;
  placeNpc(npc, g);
  if (g.seated && !g.from && from) npc.hopFrom = from;
}

/**
 * Sets npc walking to goal g (the `move` for npcs.js syncNpcs). Returns true
 * when it walks, false when it was placed at once (already there, or no way).
 */
export function walkNpc(w, npc, g) {
  if (!w) {
    placeNpc(npc, g);
    return false;
  }
  const { at, off } = standing(w, npc);
  const dest = g.from && walkable(w, g.from.x, g.from.y) ? g.from : { x: g.x, y: g.y };
  const steps = route(w, at, dest);
  if (!steps) {
    placeNpc(npc, g);
    return false;
  }
  const path = [];
  if (off) path.push({ x: at.x, y: at.y });
  path.push(...steps);
  if (g.x !== dest.x || g.y !== dest.y) path.push({ x: g.x, y: g.y, hop: true });
  if (!path.length) {
    // already standing on the goal: just turn, raise a hand, sit...
    arrive(npc, g);
    return false;
  }
  npc.path = path;
  npc.moving = true;
  npc.seated = null;
  npc.pose = null;
  npc.spot = -1;
  npc.pod = g.pod;
  return true;
}

/** One step for one npc. Returns true if it changed. */
export function stepNpc(w, npc) {
  if (!npc.moving) return false;
  if (!npc.path.length) {
    arrive(npc, npc.goal);
    return true;
  }
  const s = npc.path.shift();
  // the world changed under the route (a new desk where the path was): walk again from here
  if (!s.hop && !walkable(w, s.x, s.y)) {
    walkNpc(w, npc, npc.goal);
    return true;
  }
  const d = faceTo(npc, s);
  if (d) npc.dir = d;
  if (s.hop) npc.hopFrom = { x: Math.round(npc.x), y: Math.round(npc.y) };
  npc.x = s.x;
  npc.y = s.y;
  npc.flip = !npc.flip;
  npc.frame = npc.flip ? 1 : 2;
  return true;
}

/** Steps everyone who walks. Returns how many are still on their way. */
export function stepNpcs(w, npcs) {
  let walking = 0;
  for (const npc of npcs.values()) {
    if (!npc.moving) continue;
    if (npc.gone) {
      // leaving town: stop where it is
      npc.moving = false;
      npc.path = [];
      npc.frame = 0;
      continue;
    }
    stepNpc(w, npc);
    if (npc.moving) walking++;
  }
  return walking;
}
