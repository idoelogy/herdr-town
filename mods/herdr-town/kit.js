// Herdr Town's shared bits: the town's own colors, the layered pixel avatars,
// who you are, and small helpers every role uses.

import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { home, shared, setShared, run, layout, settings } from "herdr";

export const MOD = "mods/herdr-town";
export const SPRITES = `${MOD}/sprites`;
export const ICONS = `${MOD}/icons`;

// The town is a place, so it keeps its colors whatever the theme.
export const P = {
  grass: "#6cb862",
  path: "#e6d3a3",
  pathEdge: "#cdb784",
  wallTop: "#3c3557",
  wallLip: "#5a5280",
  wallFace: "#f1e6d0",
  wallFace2: "#e6d8bc",
  base: "#b49870",
  ink: "#231d33",
  tag: "#231d33d9",
  white: "#ffffff",
};

// Floors cycle per room: [plank, plank alt, seam].
export const FLOORS = [
  ["#dcae78", "#d4a56e", "#b88752"],
  ["#c9d3e6", "#c0cbdf", "#a6b2cb"],
  ["#9aa6e0", "#919dd8", "#7a87c6"],
  ["#a8cf9c", "#a0c794", "#86ae7b"],
  ["#e8b9b2", "#e0b0a9", "#c8948d"],
];

export const STATUS = {
  working: "#ffc861",
  blocked: "#ff5f6d",
  done: "#38d996",
  idle: "#9aa0c6",
};

export const SKIN = ["#f7d5b8", "#f0c09a", "#e0a57b", "#c68a5e", "#a06a43", "#7a4b2e"];
export const HAIR = ["#2b2233", "#4a2f24", "#7b4a2a", "#b5652e", "#e5c06a", "#d8d4cc", "#c64f5a", "#4e64b8", "#2f7d5b"];
export const SHIRT = ["#ef6c57", "#5c7cfa", "#40c057", "#fab005", "#be4bdb", "#15aabf", "#fd7e14", "#e64980", "#20c997", "#7c83f7"];

/** Your presence, chosen in the toolbar (shared "herdr-town.presence"). */
export const PRESENCE = {
  available: { label: "Available", color: "#38d996" },
  busy: { label: "Focusing", color: "#ff8a3d" },
  away: { label: "Away", color: "#9aa0c6" },
};

/** Reactions: keys 1-6 in the town, or the toolbar's reaction button (shared "herdr-town.emote"). */
export const EMOTES = [
  { key: "1", e: "👋", name: "Wave" },
  { key: "2", e: "❤️", name: "Love" },
  { key: "3", e: "🎉", name: "Celebrate" },
  { key: "4", e: "👍", name: "Thumbs up" },
  { key: "5", e: "😂", name: "Laugh" },
  { key: "6", e: "☕", name: "Coffee" },
];
/** How long a reaction shows over your head, ms. */
export const EMOTE_MS = 3200;

export function hash(s) {
  let h = 2166136261;
  const str = String(s ?? "");
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function darken(hex, k = 0.74) {
  const m = /^#?([0-9a-f]{6})/i.exec(hex ?? "");
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, "0");
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
}

/** How someone looks: skin and hair from their name, shirt from their program's color. */
export function looks(key, shirt) {
  const h = hash(key);
  const ok = typeof shirt === "string" && /^#[0-9a-f]{6}/i.test(shirt);
  return {
    skin: SKIN[h % SKIN.length],
    hair: HAIR[(h >>> 5) % HAIR.length],
    shirt: ok ? shirt.slice(0, 7) : SHIRT[(h >>> 11) % SHIRT.length],
  };
}

/** An agent's look: its program's tile color is its shirt (Claude orange, ...). */
export function agentLooks(a) {
  return looks(a.address, a.program?.tile ?? a.program?.color);
}

/**
 * A pixel avatar, `w` wide (and 1.25 w tall), facing `dir`. Layers are
 * masks tinted in code, so any skin, hair and shirt works.
 * `o.frame`: 0 standing, 1 or 2 the walk cycle's steps (sprites `<layer>-<dir>-w1|w2.svg`).
 * `o.pose`: "hand" raises a hand (facing down only: `<layer>-down-hand.svg`).
 */
export function avatar(id, look, dir, w, o = {}) {
  const h = w * 1.25;
  const d = ["down", "up", "left", "right"].includes(dir) ? dir : "down";
  const suffix = o.pose === "hand" && d === "down" ? "-hand" : o.frame === 1 ? "-w1" : o.frame === 2 ? "-w2" : "";
  const layer = (name, color) =>
    svg(`${SPRITES}/${name}-${d}${suffix}.svg`).absolute().top(0).left(0).w(w).h(h).text_color(color);
  return div()
    .id(id)
    .relative()
    .flex_none()
    .w(w)
    .h(h)
    .child(image(`${SPRITES}/shadow.svg`).absolute().left(0).top(h - w * 0.3).w(w).h(w * 0.375))
    .child(layer("skin", look.skin))
    .child(layer("shirt", look.shirt))
    .child(layer("shade", darken(look.shirt)))
    .child(layer("hair", look.hair))
    .child(image(`${SPRITES}/line-${d}${suffix}.svg`).absolute().top(0).left(0).w(w).h(h));
}

/** A round face for lists: the avatar's head and shoulders in a circle. */
export function face(id, look, size, ring) {
  const w = size * 1.05;
  return div()
    .id(id)
    .relative()
    .flex_none()
    .size(size)
    .rounded(size / 2)
    .overflow_hidden()
    .bg("#ffffff1f")
    .when(Boolean(ring), (el) => el.border(2).border_color(ring))
    .child(div().absolute().left((size - w) / 2 - (ring ? 2 : 0)).top(size * 0.12 - (ring ? 2 : 0)).child(avatar(`${id}-a`, look, "down", w)));
}

/** You: the name shown under your avatar. */
export function myName() {
  const n = shared("herdr-town.name");
  if (typeof n === "string" && n.trim()) return n.trim();
  const h = (home() ?? "").split(/[\\/]/).filter(Boolean).pop();
  return h || "You";
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Your look: what you picked in the wardrobe (shared "herdr-town.look"), else one from your name. */
export function myLooks() {
  const base = looks(`me:${myName()}`, "#7c83f7");
  const l = shared("herdr-town.look");
  if (!l || typeof l !== "object") return base;
  return {
    skin: HEX.test(l.skin ?? "") ? l.skin : base.skin,
    hair: HEX.test(l.hair ?? "") ? l.hair : base.hair,
    shirt: HEX.test(l.shirt ?? "") ? l.shirt : base.shirt,
  };
}

/** Your presence key ("available" | "busy" | "away") and how it shows. */
export function myPresence() {
  const p = shared("herdr-town.presence");
  const key = typeof p === "string" && PRESENCE[p] ? p : "available";
  return { key, ...PRESENCE[key] };
}

/**
 * Ask the town to do something (the town copy reads shared "herdr-town.cmd"):
 * { name: "next" }            walk to the next agent that needs you (else one that's done)
 * { name: "zoom", by: 1|-1 }  zoom the map in or out
 * { name: "minimap" }         show or hide the minimap
 * { name: "emote", e }        show a reaction over your head (also sets "herdr-town.emote")
 * { name: "walk", x, y }      walk to a tile
 */
export function townCmd(cmd) {
  setShared("herdr-town.cmd", { ...cmd, at: Date.now() });
}

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

/** Whether a node of the shown layout is shown. */
export function shown(id) {
  const n = find(layout(), id);
  return Boolean(n) && !n.hidden;
}

/** A press on a control inside a window_drag bar is the control's, not a drag. */
export function own(el) {
  return el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
}

/** A pill-shaped toolbar button with an icon and an optional label. */
export function button(t, id, icon, label, onClick, o = {}) {
  const on = Boolean(o.on);
  return own(
    h_flex()
      .id(id)
      .flex_none()
      .h(o.h ?? 36)
      .px(label ? 12 : 0)
      .when(!label, (el) => el.w(o.h ?? 36).justify_center())
      .gap(7)
      .items_center()
      .rounded((o.h ?? 36) / 2)
      .cursor_pointer()
      .bg(o.bg ?? (on ? t.accent : t.raised))
      .text_color(o.fg ?? (on ? t.accent_foreground : t.foreground))
      .hover((s) => s.bg(o.hover ?? (on ? t.accent : t.hover)))
      .when(Boolean(o.tip), (el) => el.tooltip(o.tip))
      .on_click((_e, cx) => {
        onClick(cx);
        cx.notify();
      })
      .child(svg(`${ICONS}/${icon}.svg`).size(o.icon ?? 16).flex_none())
      .when(Boolean(label), (el) => el.child(div().text_size(12.5).font_weight(600).child(label))),
  );
}

/** Pick the agent or terminal to talk to at a desk, and put the keyboard there. */
export function talkTo(tab, agentList, paneList) {
  const here = agentList.filter((a) => a.tab === tab.id);
  const pick = here.find((a) => a.status === "blocked") ?? here.find((a) => a.status === "done") ?? here[0];
  if (pick) return run("agent.focus", { terminal: pick.address });
  const p = paneList.find((x) => x.tab === tab.id && x.focused) ?? paneList.find((x) => x.tab === tab.id);
  if (p) run("pane.focus", { pane: p.pane });
}

export function statusWord(s) {
  return s === "blocked" ? "needs you" : s === "done" ? "done" : s === "working" ? "working" : "idle";
}

/**
 * The person's app zoom (settings.json `zoom`, 0.5..3). Sizes from on_size_change
 * and pointer positions come in window px; the px a mod writes are scaled by this.
 * Divide window px by it before mixing them with written px (tiles, camera, boxes).
 */
export function appZoom() {
  const z = Number(settings()?.zoom);
  return z > 0 && Number.isFinite(z) ? z : 1;
}
