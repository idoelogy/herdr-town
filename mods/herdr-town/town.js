// The town: every space is a room, every tab a desk pod, every agent someone
// in it. You walk around (arrows / WASD, Shift runs, click to walk), the
// camera follows you, and standing in a desk's private area opens that tab
// beside the map. world.js lays the campus out; npcs.js says where agents
// belong and life.js walks them there; ambient.js lights the hour and adds
// the small living things; this file draws it and handles you, input and
// requests.
//
// Inside the moving world element (world px = tiles × T), back to front:
//   ground   static floor, walls, streets (world.ground, culled), wall text,
//            then dynamic floor bits (pod areas, rings, ducks)
//   things   static standing things + people (+ the fountain's spray), sorted by baseline z
//   sky      the hour's tint, cloud shadows, lamp/window glows, fireflies, butterflies
//   fx       the gold glow on what X would use
//   tags     banners, nameplates, bubbles, name tags (above the night, so they stay readable)
// Then hudLayer(cx): fixed over the map, not moving with the camera.
//
// Agents are alive: when an agent's status changes, its npc walks (life.js,
// one tile per NPC_MS, one step timer while anyone walks) to its new place:
// working → its chair (typing), blocked / done → beside the desk (hand up),
// idle → out the door to a hangout spot in the square. Agents that appear or
// leave fade in / out. Status changes also go to shared herdr-town.feed.
//
// State the HUD can read (all tiles unless noted):
//   this.world, this.T (px per tile), this.size {width, height} (px as written:
//   the block's window px over the app zoom; this.rawSize is the window px),
//   this.cam {x, y} (px: the world's offset; view px = world px - cam),
//   this.look {x, y} | null (tiles: where the camera looks after you dragged the
//   map, or scrolled it, instead of following you; null follows you),
//   this.me {x, y}, this.dir, this.frame, this.moving, this.stepMs,
//   this.npcs (Map address → npc, see npcs.js; npc.gone set while one fades out),
//   this.near (pod index | -1), this.where { room, pod, square, street },
//   this.focusTarget (what X uses), this.tod ("dawn" | "day" | "dusk" | "night").
// Helpers: this.walkTo(cx, {x, y}, then, keepLook), this.walkToAgent(cx, address, talk),
//   this.zoom(by), this.emoteNow(e), this.toTile(viewX, viewY), this.sprite(name, fb),
//   this.lookHome() (the camera follows you again).

import { div, image } from "gpui-kit";
import { spaces, agents, terminals, panes, run, openOverlay, shared, setShared, checking, exec, nextCommand, appHome, window as appWindow } from "herdr";
import * as fs from "fs/promises";
import { P, STATUS, SPRITES, EMOTES, EMOTE_MS, avatar, agentLooks, myLooks, myName, myPresence, talkTo, statusWord, shown, hash, appZoom } from "./kit.js";
import { plan, planKey, walkable, route, nearest, beside, placeOf, timeOfDay, GROUND } from "./world.js";
import { syncNpcs, resetNpcs, podSeats, withHelpers, teams } from "./npcs.js";
import { walkNpc, stepNpcs, NPC_MS } from "./life.js";
import { ambience } from "./ambient.js";
import { WORLDS, SPR, GroundLayer, groundProps, sameProps, drawItem, drawLabel, spriteFor } from "./layers.js";
import { hudInit, hudParts } from "./hud.js";

export { NPC_MS };
export const ZOOMS = [20, 24, 28, 32, 40, 48];
export const WALK_MS = 150;
export const RUN_MS = 85;
/** How long an agent takes to fade in or out, ms. */
export const FADE_MS = 450;
/** How often the time of day is looked at again when nothing else redraws the town, ms. */
const TOD_MS = 5 * 60 * 1000;
const CULL = 3;
const HOLD_MS = 1100;
/** How far (px) a press has to move before it drags the map instead of clicking. */
const DRAG_PX = 6;
/** The camera's motion while you drag or scroll the map, and when it glides back to you. */
const PAN_MOTION = { duration: 70, easing: "linear" };
const HOME_MOTION = { duration: 380, easing: "ease-out" };
// letters between a lead and the ones it started (handoffs)
const COURIER_TILE_MS = 260; // per tile of distance
const COURIER_MIN = 780;
const COURIER_MAX = 1800;
const COURIER_FADE = 220;
const COURIER_GAP = 150; // between letters sent in the same moment
const MAX_COURIERS = 16;
const GOLD = "#ffd76a";
const ACCENT = "#7c83f7";
const DIRS = { up: "up", down: "down", left: "left", right: "right", w: "up", s: "down", a: "left", d: "right" };
const DELTA = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const DAYLIGHT_NEXT = { auto: "night", night: "day", day: "auto" };
const AV_LAYERS = ["skin", "shirt", "shade", "hair", "line"];

function load(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function faceTo(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (!dx && !dy) return null;
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
}

function agentName(a) {
  if (a?.helper) return a.name;
  return a?.program?.name ?? a?.app ?? "Agent";
}

/** What an npc is drawn as, from its agent (the previous object is reused while nothing changed). */
function agentInfo(a, prev, lead = null, team = 0) {
  const name = agentName(a);
  const shirt = a.program?.tile ?? a.program?.color ?? "";
  if (prev && prev.status === a.status && prev.name === name && prev.shirt === shirt && prev.space === a.space_name && prev.tab === a.tab_name && prev.lead === lead && prev.team === team) return prev;
  // lead: the address that started this one (a helper's parent, or the agent that gave this one a desk); team: how many it started itself
  return { name, shirt, look: agentLooks(a), status: a.status, space: a.space_name, tab: a.tab_name, helper: Boolean(a.helper), parent: a.parent ?? null, lead, team };
}

function daylightMode() {
  const m = shared("herdr-town.daylight");
  return m === "day" || m === "night" ? m : "auto";
}

export default class Town {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.size = null;
    this.rawSize = null;
    const z = Number(load("zoom", 32));
    this.T = ZOOMS.includes(z) ? z : 32;
    const saved = load("me", null);
    this.me = saved && Number.isInteger(saved.x) && Number.isInteger(saved.y) ? { x: saved.x, y: saved.y } : null;
    this.dir = DELTA[saved?.dir] ? saved.dir : "down";
    this.frame = 0;
    this.flip = false;
    this.path = [];
    this.then = null;
    this.held = new Map();
    this.shift = false;
    this.runPath = false;
    this.moving = false;
    this.moveToken = 0;
    this.stepMs = WALK_MS;
    this.npcs = new Map();
    this.world = null;
    this.worldKey = null;
    this.near = -1;
    this.inRoom = -1;
    this.where = { room: -1, pod: -1, square: false, street: false };
    this.focusTarget = null;
    this.cam = { x: 0, y: 0 };
    this.look = null;
    this.drag = null;
    this.panAt = 0;
    this.homeUntil = 0;
    this.wheelAcc = 0;
    this.pinchAcc = 0;
    this.nextIdx = 0;
    this.emote = null; // { e, at, phase }
    this.synced = false;
    this.couriers = []; // letters in flight: { id, kind, fx, fy, tx, ty (tiles), ms, phase }
    this.courierSeq = 0;
    this.team = { lead: new Map(), size: new Map() };
    this.npcWalking = false;
    this.npcToken = 0;
    this.tod = timeOfDay(daylightMode());
    this.jobs = [];
    this.kick = null;
    this.planning = null;
    const at = (k) => Number(shared(k)?.at) || 0;
    this.seen = { cmd: at("herdr-town.cmd"), goto: at("herdr-town.goto"), focus: Number(shared("herdr-town.focus")) || 0, emote: 0 };
    this.groundEntity = null;
    this.groundP = null;
    this.hudOff = Boolean(load("hud-off", false));
    // the keys card: open on the first visit, then as you left it (? or H toggles it)
    this.helpOn = load("help-on", true) !== false;
    if (checking()) return;
    this.groundEntity = cx.new(GroundLayer, {});
    // Your name under your avatar: the account's full name, else the home folder's.
    if (!shared("herdr-town.name")) {
      cx.spawn(async () => {
        try {
          const r = await exec("id", ["-F"], { timeout: 3000 });
          const name = r.code === 0 ? r.stdout.trim().split(/\s+/)[0] : "";
          if (name) setShared("herdr-town.name", name);
        } catch {}
      });
    }
    // Work asked for during render runs here, just after it (a timer made in render can be dropped).
    cx.spawn(async (cx) => {
      for (;;) {
        if (!this.jobs.length) await new Promise((r) => (this.kick = r));
        this.kick = null;
        const jobs = this.jobs;
        this.jobs = [];
        for (const job of jobs) {
          try {
            job(cx);
          } catch (e) {
            this.fail("job", e);
          }
        }
        cx.notify();
      }
    });
    // The first plan right away, not from a render.
    cx.spawn(async (cx) => {
      try {
        this.replan();
      } catch (e) {
        console.log(`town: plan failed: ${e?.stack ?? e}`);
      }
      cx.notify();
    });
    // Which sprites exist: missing ones fall back or aren't drawn.
    this.scanSprites(cx);
    // The HUD over the map (hud.js): its screens re-read their terminals on a timer of their own.
    hudInit(this, cx);
    // Dawn, day, dusk and night follow the clock even when nothing else redraws the town.
    cx.timer.every(TOD_MS, (cx) => {
      if (appWindow()?.visible === false || timeOfDay(daylightMode()) === this.tod) return;
      this.syncGround();
      cx.notify();
    });
    // `herdr-app do herdr-town.<command>` and pane.go's "focus".
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        this.command(String(c ?? ""), cx);
        cx.notify();
      }
    });
  }

  scanSprites(cx) {
    cx.spawn(async (cx) => {
      try {
        const names = await fs.readdir(`${appHome()}/${SPRITES}`);
        const next = new Set(names.filter((n) => n.endsWith(".svg")).map((n) => n.slice(0, -4)));
        const have = SPR.set;
        const same = have && have.size === next.size && [...next].every((n) => have.has(n));
        if (same) return;
        SPR.set = next;
        SPR.v++;
        this.syncGround();
        cx.notify();
      } catch {}
    });
  }

  /** The sprite to draw for `name` (else its fallback), or null when neither exists yet. */
  sprite(name, fb) {
    return spriteFor(name, fb);
  }

  /** Walk frames / the raised hand exist for every avatar layer. */
  canFrame(dir, suffix) {
    const have = SPR.set;
    if (!have) return false;
    return AV_LAYERS.every((l) => have.has(`${l}-${dir}-${suffix}`));
  }

  avatarOpts(dir, frame, pose) {
    if (pose === "hand" && dir === "down" && this.canFrame("down", "hand")) return { pose: "hand" };
    if (frame && this.canFrame(dir, `w${frame}`)) return { frame };
    return {};
  }

  // ---------------------------------------------------------------- requests

  command(c, cx) {
    const i = c.indexOf(":");
    const name = i < 0 ? c : c.slice(0, i);
    const arg = i < 0 ? "" : c.slice(i + 1);
    switch (name) {
      case "focus":
        this.handle.focus();
        return;
      case "zoom-in":
        return this.zoom(1);
      case "zoom-out":
        return this.zoom(-1);
      case "zoom-reset":
        return this.zoomTo(32);
      case "next":
        return this.next(cx);
      case "minimap":
        return this.toggleMinimap();
      case "emote": {
        const m = EMOTES.find((x) => x.key === arg) ?? EMOTES.find((x) => x.e === arg);
        if (m) this.emoteNow(m.e);
        return;
      }
      case "walk": {
        const [x, y] = arg.split(",").map((v) => parseInt(v, 10));
        if (Number.isFinite(x) && Number.isFinite(y)) this.walkTo(cx, { x, y });
        return;
      }
      case "daylight":
        if (["auto", "day", "night"].includes(arg)) setShared("herdr-town.daylight", arg);
        return;
      case "interact":
        return this.interact(cx);
      case "stop":
        return this.stop();
      case "help":
        // `herdr-app do herdr-town.help`: the keys card
        return this.toggleHelp();
      case "hud":
        // the HUD off or on (kept): `herdr-app do herdr-town.hud`
        this.hudOff = arg === "off" ? true : arg === "on" ? false : !this.hudOff;
        store("hud-off", this.hudOff);
        return;
      case "debug":
        this.debug = !this.debug;
        return;
      case "camlock": {
        // debug: hold the camera on a tile (camlock:x,y) whoever walks where; camlock:off lets it follow you again
        const [x, y] = arg.split(",").map((v) => parseInt(v, 10));
        this.camLock = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
        this.syncGround();
        return;
      }
      case "dump":
        // debug: what the town knows, into localStorage "dump" (data/herdr-town/store-*.json)
        store("dump", {
          at: Date.now(),
          tod: this.tod,
          me: this.me,
          walking: this.npcWalking,
          count: this.lastCount,
          letters: this.couriers.map((c) => ({ kind: c.kind, phase: c.phase })),
          teams: [...this.team.size].map(([lead, n]) => ({ lead, n })),
          renderMs: this.renderMs,
          npcs: [...this.npcs.values()].map((n) => ({ a: n.address, st: n.status, x: n.x, y: n.y, dir: n.dir, seated: n.seated, pose: n.pose, spot: n.spot, moving: n.moving, left: n.path.length, gone: n.gone, fade: n.fade })),
          feed: shared("herdr-town.feed"),
        });
        return;
      case "preview-empty":
        // debug: lay the town out as if there were no spaces yet (nothing is closed)
        this.previewEmpty = !this.previewEmpty;
        this.replan();
        return;
    }
  }

  /** Shared requests from the other copies: herdr-town.cmd, herdr-town.goto, herdr-town.focus. */
  requests(cx) {
    const cmd = shared("herdr-town.cmd");
    const cat = Number(cmd?.at) || 0;
    if (cmd && cat > this.seen.cmd) {
      this.seen.cmd = cat;
      switch (cmd.name) {
        case "next":
          this.next(cx);
          break;
        case "zoom":
          this.zoom(Number(cmd.by) >= 0 ? 1 : -1);
          break;
        case "minimap":
          this.toggleMinimap();
          break;
        case "emote": {
          const cur = shared("herdr-town.emote");
          const fresh = cur?.e === cmd.e && Math.abs((Number(cur?.at) || 0) - cat) < 3000;
          if (typeof cmd.e === "string" && !fresh) this.emoteNow(cmd.e);
          break;
        }
        case "walk":
          if (Number.isFinite(Number(cmd.x)) && Number.isFinite(Number(cmd.y))) this.walkTo(cx, { x: Math.round(cmd.x), y: Math.round(cmd.y) });
          break;
      }
    }
    const g = shared("herdr-town.goto");
    const gat = Number(g?.at) || 0;
    if (g && gat > this.seen.goto) {
      this.seen.goto = gat;
      if (typeof g.address === "string") this.walkToAgent(cx, g.address, false);
    }
    const f = Number(shared("herdr-town.focus")) || 0;
    if (f > this.seen.focus) {
      this.seen.focus = f;
      this.handle.focus();
    }
    cx.notify();
  }

  /** herdr-town.emote: a new one pops in and is cleared after EMOTE_MS. Returns the one shown. */
  emoteState(cx) {
    const em = shared("herdr-town.emote");
    const at = Number(em?.at) || 0;
    if (em && typeof em.e === "string" && at > this.seen.emote) {
      this.seen.emote = at;
      const left = at + EMOTE_MS - Date.now();
      if (left > 0) {
        this.emote = { e: em.e, at, phase: 0 };
        this.later(cx, 40, (cx) => {
          if (this.emote?.at === at) this.emote.phase = 1;
          cx.notify();
        });
        this.later(cx, left, (cx) => {
          if (this.emote?.at === at) this.emote = null;
          cx.notify();
        });
      }
    }
    if (this.emote && Date.now() > this.emote.at + EMOTE_MS + 250) this.emote = null;
    return this.emote;
  }

  /** Remembers the last error (localStorage "error", and `herdr-app do herdr-town.debug` shows it). */
  fail(where, e) {
    this.lastError = `${where}: ${e?.message ?? e}`;
    store("error", { where, at: Date.now(), error: String(e?.stack ?? e) });
  }

  /** Runs `job(cx)` just after this render (or handler), on the town's own task. */
  defer(job) {
    this.jobs.push(job);
    const k = this.kick;
    if (k) {
      this.kick = null;
      k();
    }
  }

  /** A one-shot timer `ms` from now, safe to ask for from render. */
  later(_cx, ms, f) {
    this.defer((cx) => cx.timer.after(Math.max(0, ms), f));
  }

  emoteNow(e) {
    setShared("herdr-town.emote", { e, at: Date.now() });
  }

  toggleHelp() {
    this.helpOn = !this.helpOn;
    store("help-on", this.helpOn);
  }

  /** Everyone in town: agents() and their sub-agents (npcs.js withHelpers). */
  people() {
    return withHelpers(agents(), terminals());
  }

  /** Whether `address` is someone in town right now. */
  isPerson(address) {
    return this.people().some((x) => x.address === address);
  }

  /** Talks to someone: an agent's terminal in the call panel, a sub-agent's in a peek. */
  talkToPerson(address) {
    const p = this.people().find((x) => x.address === address);
    this.talk(() => {
      if (p?.helper) {
        run("terminal.peek", { terminal: address });
        return;
      }
      run("agent.focus", { terminal: address });
      if (!shown("call")) run("layout.show", { id: "call" });
    });
  }

  toggleMinimap() {
    setShared("herdr-town.minimap", !shared("herdr-town.minimap"));
  }

  zoom(by) {
    const i = ZOOMS.indexOf(this.T);
    const j = Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 3 : i) + by));
    this.zoomTo(ZOOMS[j]);
  }

  zoomTo(T) {
    if (T === this.T) return;
    this.T = T;
    store("zoom", T);
    this.syncGround();
  }

  /** Points the retained ground layer at the current world, zoom and camera chunk (not from render). */
  syncGround() {
    if (!this.groundEntity || !this.size || !this.world || !this.me) return;
    const p = groundProps(this.worldKey, this.T, this.camera(this.world), this.size, this.isNight());
    if (sameProps(p, this.groundP)) return;
    this.groundP = p;
    this.groundEntity.set_props(p);
  }

  isNight() {
    return timeOfDay(shared("herdr-town.daylight")) === "night";
  }

  // ---------------------------------------------------------------- the world

  /** The world for the current spaces; a new plan is made just after this render (null until the first). */
  /** The spaces the town is laid out from (none while previewing the empty state). */
  townSpaces() {
    return this.previewEmpty ? [] : spaces();
  }

  ensureWorld(cx) {
    const key = planKey(this.townSpaces());
    const stale = this.planning && Date.now() - this.planning.at > 2000;
    // the world drawn this render no longer matches the spaces (a new plan is on its way)
    this.stale = key !== this.worldKey;
    if (key !== this.worldKey && (key !== this.planning?.key || stale)) {
      this.planning = { key, at: Date.now() };
      this.defer(() => this.replan());
    }
    return this.world;
  }

  replan() {
    const list = this.townSpaces();
    const key = planKey(list);
    this.planning = null;
    if (key === this.worldKey && this.world) return;
    const fresh = !this.world;
    const w = plan(list);
    this.world = w;
    this.worldKey = key;
    WORLDS.clear();
    WORLDS.set(key, w);
    if (!this.me) this.me = { ...w.spawn };
    else if (!walkable(w, this.me.x, this.me.y)) this.me = nearest(w, Math.min(this.me.x, w.TW - 1), Math.min(this.me.y, w.TH - 1));
    this.path = this.path.filter((s) => walkable(w, s.x, s.y));
    if (!fresh) {
      // everyone to their place in the new layout (no walking across a reshaped town); leavers go at once
      for (const [k, npc] of [...this.npcs]) if (npc.gone) this.npcs.delete(k);
      resetNpcs(this.npcs, w, this.people());
    }
    this.where = placeOf(w, this.me.x, this.me.y);
    this.near = this.where.pod;
    this.inRoom = this.where.room;
    this.syncGround();
  }

  /**
   * Keeps npcs in step with agents() (from render): a changed place starts a
   * walk, newcomers fade in, leavers fade out; status changes go to herdr-town.feed.
   * The first look at the town isn't news: no fades, no feed entries.
   */
  syncAgents(_cx, w, list) {
    const now = Date.now();
    let walks = false;
    const joined = [];
    const left = [];
    const changes = syncNpcs(
      this.npcs,
      w,
      list,
      now,
      (npc, g) => {
        if (walkNpc(w, npc, g)) walks = true;
      },
      {
        added: (npc) => {
          if (!this.synced) return;
          this.fadeIn(npc);
          joined.push(npc.address);
        },
        removed: (npc) => {
          left.push(npc);
          return this.fadeOut(npc);
        },
        back: (npc) => {
          npc.fade = 1;
        },
      },
    );
    // what each agent looks like now (one that leaves keeps its last look to fade out with)
    const team = (this.team = teams(list, terminals()));
    for (const a of list) {
      const npc = this.npcs.get(a.address);
      if (npc) npc.info = agentInfo(a, npc.info, team.lead.get(a.address) ?? null, team.size.get(a.address) ?? 0);
    }
    if (walks) this.defer((cx) => this.startNpcMover(cx));
    if (!this.synced) {
      this.synced = true;
      return;
    }
    const news = this.handoffs(changes, joined, left, team);
    if (changes.length || news.length) this.recordFeed(changes, list, now, news);
  }

  /**
   * What passed between a lead and the ones it started (its helpers, and agents
   * it gave a desk of their own), read from what changed: a newcomer or a new
   * turn is a task going out, the end of a turn a report coming back, a stuck
   * one a call for help. Each becomes a letter flying across the map; the ones
   * returned also go to the activity feed. The town sees statuses, not the
   * messages themselves.
   */
  handoffs(changes, joined, left, team) {
    const news = [];
    let out = 0;
    for (const address of joined) {
      const lead = team.lead.get(address);
      if (!lead) continue;
      this.courier(lead, address, "task", out++ * COURIER_GAP);
      news.push({ address, lead, kind: "joined" });
    }
    for (const c of changes) {
      const lead = team.lead.get(c.address);
      if (!lead || !c.from || c.from === c.to) continue;
      if (c.to === "blocked") {
        this.courier(c.address, lead, "stuck");
        news.push({ address: c.address, lead, kind: "stuck" });
      } else if (c.to === "working" && c.from !== "blocked") {
        // a new turn: the lead sent it on (an answered question isn't the lead's doing)
        this.courier(lead, c.address, "task", out++ * COURIER_GAP);
        news.push({ address: c.address, lead, kind: "task" });
      } else if (c.from === "working") {
        this.courier(c.address, lead, "report");
        news.push({ address: c.address, lead, kind: "report" });
      }
    }
    // one that left while still at work: its exit reaches the lead too
    for (const npc of left) {
      const lead = npc.info?.lead;
      if (lead && npc.status === "working") this.courier(npc.address, lead, "report");
    }
    return news;
  }

  /**
   * A letter from one person in town to another: it waits `wait` ms, shows at
   * `from` for a frame, glides to `to` and fades. False when either isn't in town.
   */
  courier(from, to, kind, wait = 0) {
    const a = this.npcs.get(from);
    const b = this.npcs.get(to);
    if (!a || !b || b.gone) return false;
    const fx = a.x + 0.5;
    const fy = a.y + 0.2;
    const tx = b.x + 0.5;
    const ty = b.y + 0.2;
    const ms = Math.round(Math.max(COURIER_MIN, Math.min(COURIER_MAX, Math.hypot(tx - fx, ty - fy) * COURIER_TILE_MS)));
    const c = { id: ++this.courierSeq, kind, fx, fy, tx, ty, ms, phase: wait > 0 ? -1 : 0 };
    this.couriers.push(c);
    if (this.couriers.length > MAX_COURIERS) this.couriers.splice(0, this.couriers.length - MAX_COURIERS);
    const step = (at, phase) =>
      this.later(null, at, (cx) => {
        const i = this.couriers.indexOf(c);
        if (i < 0) return;
        if (phase === null) this.couriers.splice(i, 1);
        else c.phase = phase;
        cx.notify();
      });
    if (wait > 0) step(wait, 0);
    step(wait + 40, 1);
    step(wait + 40 + ms + 260, 2);
    step(wait + 40 + ms + 260 + COURIER_FADE + 60, null);
    return true;
  }

  /** A newcomer: drawn transparent for one frame, then faded in. */
  fadeIn(npc) {
    npc.fade = 0;
    this.later(null, 40, (cx) => {
      if (npc.fade === 0) npc.fade = 1;
      cx.notify();
    });
  }

  /** An agent left: keep its npc while it fades out, then drop it. */
  fadeOut(npc) {
    if (!npc.info) return false;
    npc.fade = 1;
    const gone = npc.gone;
    this.later(null, FADE_MS + 120, (cx) => {
      if (npc.gone === gone && this.npcs.get(npc.address) === npc) this.npcs.delete(npc.address);
      cx.notify();
    });
    return true;
  }

  /** Starts the one step timer for walking agents (from a handler or task; it stops when all have arrived). */
  startNpcMover(cx) {
    if (this.npcWalking) return;
    this.npcWalking = true;
    const token = ++this.npcToken;
    cx.spawn(async (cx) => {
      try {
        for (;;) {
          await cx.sleep(NPC_MS);
          if (token !== this.npcToken || !this.world) break;
          const walking = stepNpcs(this.world, this.npcs);
          cx.notify();
          if (!walking) break;
        }
      } catch (e) {
        this.fail("npc walk", e);
      }
      if (token === this.npcToken) this.npcWalking = false;
    });
  }

  /**
   * Prepends status changes to shared herdr-town.feed (newest first, at most 40),
   * just after this render. Each entry is captured now; a change another copy
   * of the town already wrote (same agent, from, to, within 5 s) isn't repeated.
   */
  recordFeed(changes, list, now, news = []) {
    const by = new Map(list.map((a) => [a.address, a]));
    const entries = [];
    // what passed between a lead and its team says more than the bare status change
    const teamed = new Set(news.map((n) => n.address));
    for (const c of changes) {
      const a = by.get(c.address);
      if (!a || a.helper || teamed.has(a.address) || !c.from || c.from === c.to) continue;
      entries.push({ at: now, address: a.address, name: agentName(a), space: a.space_name, tab: a.tab_name, from: c.from, to: c.to });
    }
    for (const n of news) {
      const a = by.get(n.address);
      const lead = by.get(n.lead);
      if (!a || !lead) continue;
      const to = n.kind === "stuck" ? "blocked" : n.kind === "report" ? "done" : "working";
      entries.push({ at: now, address: a.address, name: agentName(a), space: a.space_name, tab: a.tab_name, from: null, to, kind: n.kind, lead: agentName(lead) });
    }
    if (!entries.length) return;
    this.defer(() => {
      const old = shared("herdr-town.feed");
      const feed = Array.isArray(old) ? old.filter((e) => e && typeof e === "object") : [];
      const fresh = entries.filter((e) => !feed.some((f) => f.address === e.address && f.from === e.from && f.to === e.to && (f.kind ?? null) === (e.kind ?? null) && Math.abs((Number(f.at) || 0) - e.at) < 5000));
      if (!fresh.length) return;
      setShared("herdr-town.feed", [...fresh.reverse(), ...feed].slice(0, 40));
    });
  }

  camera(w) {
    const T = this.T;
    const vw = this.size.width;
    const vh = this.size.height;
    const W = w.TW * T;
    const H = w.TH * T;
    const at = this.camLock ? { x: this.camLock.x + 0.5, y: this.camLock.y + 0.5 } : this.look ?? { x: this.me.x + 0.5, y: this.me.y + 0.5 };
    const fx = at.x * T;
    const fy = at.y * T;
    const x = W <= vw ? -(vw - W) / 2 : Math.max(0, Math.min(W - vw, fx - vw / 2));
    const y = H <= vh ? -(vh - H) / 2 : Math.max(0, Math.min(H - vh, fy - vh / 2));
    return { x: Math.round(x), y: Math.round(y) };
  }

  /** The town block's size in window px (on_size_change): kept, and seen in written px. */
  resized(raw) {
    this.rawSize = { width: raw.width, height: raw.height };
    this.fitZoom();
    this.syncGround();
  }

  /** this.size from the window px and the app zoom now (the zoom can change without a resize). */
  fitZoom() {
    if (!this.rawSize) return false;
    const z = appZoom();
    const w = this.rawSize.width / z;
    const h = this.rawSize.height / z;
    if (this.size && Math.abs(this.size.width - w) < 0.01 && Math.abs(this.size.height - h) < 0.01) return false;
    this.size = { width: w, height: h };
    return true;
  }

  /** The point (tiles) at the middle of the view now. */
  viewCenter() {
    const T = this.T;
    return { x: (this.cam.x + this.size.width / 2) / T, y: (this.cam.y + this.size.height / 2) / T };
  }

  /** Whether the map is bigger than the view, so there is somewhere to drag it. */
  canPan() {
    const w = this.world;
    if (!w || !this.size) return false;
    return w.TW * this.T > this.size.width + 1 || w.TH * this.T > this.size.height + 1;
  }

  /** `l` (tiles, the view's middle) kept where the view stays on the map. */
  clampLook(l) {
    const w = this.world;
    const T = this.T;
    const hw = this.size.width / 2 / T;
    const hh = this.size.height / 2 / T;
    const x = w.TW * T <= this.size.width ? w.TW / 2 : Math.max(hw, Math.min(w.TW - hw, l.x));
    const y = w.TH * T <= this.size.height ? w.TH / 2 : Math.max(hh, Math.min(w.TH - hh, l.y));
    return { x, y };
  }

  /** The camera follows you again, gliding back. */
  lookHome() {
    if (!this.look) return false;
    this.look = null;
    this.homeUntil = Date.now() + HOME_MOTION.duration + 40;
    return true;
  }

  /** Moves where the camera looks by a distance in view px (the map follows the pointer). */
  panBy(from, dx, dy) {
    if (!this.canPan()) return;
    this.look = this.clampLook({ x: from.x - dx / this.T, y: from.y - dy / this.T });
    this.panAt = Date.now();
  }

  /** The tile under a point of the town view (px, relative to the town block). */
  toTile(vx, vy) {
    return { x: Math.floor((vx + this.cam.x) / this.T), y: Math.floor((vy + this.cam.y) / this.T) };
  }

  // ---------------------------------------------------------------- moving

  save() {
    if (this.me) store("me", { x: this.me.x, y: this.me.y, dir: this.dir });
  }

  stop() {
    this.path = [];
    this.then = null;
    this.held.clear();
  }

  heldDir() {
    const now = Date.now();
    let best = null;
    let bestAt = 0;
    for (const [d, t] of this.held) {
      if (now - t.seen > HOLD_MS) {
        this.held.delete(d);
        continue;
      }
      if (t.down > bestAt) {
        best = d;
        bestAt = t.down;
      }
    }
    return best;
  }

  startMover(cx) {
    if (this.moving) return;
    this.moving = true;
    const token = ++this.moveToken;
    cx.spawn(async (cx) => {
      try {
        for (;;) {
          if (token !== this.moveToken) return;
          const changed = this.tick();
          if (changed === null) break;
          if (changed) cx.notify();
          await cx.sleep(this.stepMs);
        }
      } catch (e) {
        this.fail("walk", e);
      }
      if (token !== this.moveToken) return;
      this.moving = false;
      this.frame = 0;
      this.save();
      const then = this.then;
      this.then = null;
      try {
        if (then) then(cx);
      } catch (e) {
        this.fail("arrive", e);
      }
      cx.notify();
    });
  }

  /** One step: true if something changed, false if nothing did, null when there's nothing to do. */
  tick() {
    const w = this.world;
    if (!w) return null;
    if (this.path.length) {
      const s = this.path[0];
      if (!walkable(w, s.x, s.y)) {
        // the world changed under the route: route again to its end
        const goal = this.path[this.path.length - 1];
        this.path = walkable(w, goal.x, goal.y) ? route(w, this.me, goal) ?? [] : [];
        if (!this.path.length) return null;
      }
      this.stepMs = this.runPath || this.shift ? RUN_MS : WALK_MS;
      this.stepTo(this.path.shift());
      return true;
    }
    const d = this.heldDir();
    if (!d) return null;
    this.then = null;
    this.stepMs = this.shift ? RUN_MS : WALK_MS;
    const to = { x: this.me.x + DELTA[d][0], y: this.me.y + DELTA[d][1] };
    if (walkable(w, to.x, to.y)) {
      this.stepTo(to);
      return true;
    }
    const changed = this.dir !== d || this.frame !== 0;
    this.dir = d;
    this.frame = 0;
    return changed;
  }

  stepTo(to) {
    const d = faceTo(this.me, to);
    if (d) this.dir = d;
    this.me = { x: to.x, y: to.y };
    this.flip = !this.flip;
    this.frame = this.flip ? 1 : 2;
    this.arrived();
    this.syncGround();
  }

  /** Where you stand decides what the call panel shows (and which space is selected). */
  arrived() {
    const w = this.world;
    if (!w) return;
    const p = placeOf(w, this.me.x, this.me.y);
    this.where = p;
    if (p.pod !== this.near) {
      this.near = p.pod;
      const pod = w.pods[p.pod];
      if (pod) this.selectPod(pod, true);
    }
    if (p.room !== this.inRoom) {
      this.inRoom = p.room;
      const room = w.rooms[p.room];
      if (room && p.pod < 0) {
        const s = spaces().find((x) => x.id === room.id);
        if (s && !s.active) {
          const had = this.handle.is_focused();
          run("space.select", { id: s.id });
          if (had) this.keepFocus();
        }
      }
    }
  }

  /** Selects a pod's space and tab; `call` shows the call panel too. The map keeps the keyboard. */
  selectPod(pod, call) {
    const had = this.handle.is_focused();
    const s = spaces().find((x) => x.id === pod.space);
    let ran = false;
    if (s && !s.active) {
      run("space.select", { id: s.id });
      ran = true;
    }
    if (pod.tab) {
      const tab = s?.tabs.find((t) => t.id === pod.tab);
      if (tab && !tab.active) {
        run("tab.select", { id: tab.id });
        ran = true;
      }
      if (call && !shown("call")) run("layout.show", { id: "call" });
    }
    if (had && ran) this.keepFocus();
  }

  /** Takes the keyboard back right after a selection moved it to a terminal. */
  keepFocus() {
    const since = this.talkAt ?? 0;
    const again = () => {
      if ((this.talkAt ?? 0) === since) this.handle.focus();
    };
    again();
    this.defer((cx) => {
      again();
      cx.timer.after(80, again);
    });
  }

  /** Puts the keyboard in a terminal on purpose (the map stops taking it back). */
  talk(f) {
    this.talkAt = Date.now();
    f();
  }

  walkTo(cx, target, then, keepLook = false) {
    const w = this.world;
    if (!w || !this.me) return false;
    if (!keepLook) this.lookHome();
    const tx = Math.max(0, Math.min(w.TW - 1, Math.round(target.x)));
    const ty = Math.max(0, Math.min(w.TH - 1, Math.round(target.y)));
    const goal = walkable(w, tx, ty) ? { x: tx, y: ty } : nearest(w, tx, ty);
    const steps = route(w, this.me, goal);
    if (!steps) return false;
    this.held.clear();
    this.path = steps;
    this.then = then ?? null;
    if (!steps.length) {
      this.then = null;
      this.arrived();
      if (then) then(cx);
      return true;
    }
    if (!this.moving) this.startMover(cx);
    return true;
  }

  /** Walks up to an agent; `talk` puts the keyboard in its terminal on arrival. */
  walkToAgent(cx, address, talk) {
    const w = this.world;
    const npc = this.npcs.get(address);
    if (!w || !npc) return;
    const pod = w.pods[npc.pod];
    let spot;
    if (pod && npc.goal?.kind !== "spot") {
      // in front of the desk, in their column (seated) or below where they stand
      if (npc.seated === "desk") spot = { x: Math.max(pod.desk.x, Math.min(pod.desk.x + 1, Math.round(npc.x))), y: pod.desk.y + 1 };
      else spot = beside(w, npc.x, npc.y);
      this.selectPod(pod, true);
    } else {
      spot = beside(w, npc.x, npc.y);
    }
    this.walkTo(cx, spot, () => {
      const d = faceTo(this.me, { x: Math.round(npc.x), y: Math.round(npc.y) });
      if (d) this.dir = d;
      this.save();
      if (talk && this.isPerson(address)) this.talkToPerson(address);
    });
  }

  next(cx) {
    const list = this.people();
    const order = (p, q) => String(p.space_name).localeCompare(String(q.space_name)) || p.tab_index - q.tab_index || (p.address < q.address ? -1 : 1);
    const need = list.filter((a) => a.status === "blocked").sort(order);
    const pool = need.length ? need : list.filter((a) => a.status === "done").sort(order);
    if (!pool.length) return;
    const a = pool[this.nextIdx % pool.length];
    this.nextIdx = (this.nextIdx + 1) % pool.length;
    this.walkToAgent(cx, a.address, false);
  }

  // ---------------------------------------------------------------- input

  keyDown(e, cx) {
    const m = e.modifiers ?? {};
    if (m.control || m.alt || m.platform || m.function) return;
    this.shift = Boolean(m.shift);
    const k = (e.key ?? "").toLowerCase();
    const ch = e.key_char ?? "";
    const d = DIRS[k];
    if (d) {
      cx.stop_propagation();
      this.lookHome();
      const now = Date.now();
      const h = this.held.get(d);
      if (h && e.is_held) h.seen = now;
      else {
        this.held.set(d, { down: now, seen: now });
        this.path = [];
        this.then = null;
      }
      if (!this.moving) this.startMover(cx);
      return;
    }
    let used = true;
    if (k === "x" || k === "enter" || k === "space") {
      if (!e.is_held) this.interact(cx);
    } else if (k === "escape") {
      if (this.helpOn) this.toggleHelp();
      else this.stop();
    } else if (ch === "?" || k === "?" || (k === "/" && m.shift) || k === "h") {
      if (!e.is_held) this.toggleHelp();
    }
    else if (ch === "+" || k === "+" || k === "=") this.zoom(1);
    else if (ch === "-" || k === "-" || k === "_") this.zoom(-1);
    else if (k === "0") this.zoomTo(32);
    else if (k === "c") this.lookHome();
    else if (k === "m") {
      if (!e.is_held) this.toggleMinimap();
    } else if (k === "n") {
      if (!e.is_held) this.next(cx);
    } else if (/^[1-6]$/.test(k)) {
      if (!e.is_held) this.emoteNow(EMOTES[Number(k) - 1].e);
    } else used = false;
    if (used) {
      cx.stop_propagation();
      cx.notify();
    }
  }

  keyUp(e, _cx) {
    this.shift = Boolean(e.modifiers?.shift);
    const d = DIRS[(e.key ?? "").toLowerCase()];
    if (d) this.held.delete(d);
  }

  /** A press on the map: a click (walk there) on release, or a drag (look around) once it moves. */
  press(e, cx) {
    this.handle.focus();
    const raw = e.local_position ?? (e.bounds && e.position ? { x: e.position.x - e.bounds.x, y: e.position.y - e.bounds.y } : null);
    if (!raw || !e.position || !this.size) return;
    // pointer positions are window px: in the px the town is written in
    const z = appZoom();
    const lp = { x: raw.x / z, y: raw.y / z };
    this.drag = {
      x: e.position.x / z,
      y: e.position.y / z,
      from: this.look ?? this.viewCenter(),
      moved: false,
      ev: { local_position: lp, position: { x: e.position.x / z, y: e.position.y / z }, modifiers: { ...(e.modifiers ?? {}) } },
    };
  }

  dragMove(e, cx) {
    const d = this.drag;
    if (!d) return;
    // released outside the window: no release comes, the next move says so
    if (e.pressed_button !== "left") {
      this.drag = null;
      if (d.moved) cx.notify();
      return;
    }
    const z = appZoom();
    const dx = e.position.x / z - d.x;
    const dy = e.position.y / z - d.y;
    if (!d.moved) {
      if (dx * dx + dy * dy < DRAG_PX * DRAG_PX) return;
      d.moved = true;
    }
    this.panBy(d.from, dx, dy);
    cx.notify();
  }

  release(_e, cx) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (d.moved) cx.notify();
    else this.click(d.ev, cx);
  }

  click(e, cx) {
    this.handle.focus();
    const w = this.world;
    if (!w) return;
    const lp = e.local_position ?? (e.bounds ? { x: e.position.x - e.bounds.x, y: e.position.y - e.bounds.y } : null);
    if (!lp) return;
    const t = this.toTile(lp.x, lp.y);
    if (t.x < 0 || t.y < 0 || t.x >= w.TW || t.y >= w.TH) return;
    this.runPath = Boolean(e.modifiers?.shift);
    // a click on something you can use walks you to it (and talks at a desk)
    const fx = (lp.x + this.cam.x) / this.T;
    const fy = (lp.y + this.cam.y) / this.T;
    const act = !walkable(w, t.x, t.y) ? w.interactables.find((a) => fx >= a.box.x && fx < a.box.x + a.box.w && fy >= a.box.y && fy < a.box.y + a.box.h && a.use.length) : null;
    if (act) {
      let best = act.use[0];
      let bd = Infinity;
      for (const u of act.use) {
        const dd = Math.abs(u.x - t.x) + Math.abs(u.y - t.y) * 0.9;
        if (dd < bd) {
          bd = dd;
          best = u;
        }
      }
      const pod = act.pod != null ? w.pods[act.pod] : null;
      if (pod) best = pod.talk.find((p) => walkable(w, p.x, p.y) && p.x === Math.max(pod.desk.x, Math.min(pod.desk.x + 1, t.x))) ?? best;
      this.walkTo(
        cx,
        best,
        (cx) => {
          const d = faceTo(this.me, { x: act.box.x + act.box.w / 2 - 0.5, y: act.box.y + act.box.h - 0.5 });
          if (d) this.dir = d;
          if (act.kind === "desk") this.interact(cx);
        },
        true,
      );
    } else {
      this.walkTo(cx, t, null, true);
    }
    cx.notify();
  }

  wheel(e, cx) {
    const m = e.modifiers ?? {};
    if (!(m.control || m.platform)) {
      // two fingers on a trackpad (or the wheel; with Shift, sideways) look around like a drag
      if (this.drag?.moved || !this.canPan() || !this.size) return;
      cx.stop_propagation();
      const z = appZoom();
      let dx = e.delta_lines ? e.delta_lines.x * 40 : (e.delta?.x ?? 0) / z;
      let dy = e.delta_lines ? e.delta_lines.y * 40 : (e.delta?.y ?? 0) / z;
      if (m.shift && !dx) {
        dx = dy;
        dy = 0;
      }
      if (!dx && !dy) return;
      this.panBy(this.look ?? this.viewCenter(), dx, dy);
      cx.notify();
      return;
    }
    cx.stop_propagation();
    const dy = e.delta_lines ? e.delta_lines.y * 20 : e.delta.y;
    this.wheelAcc += dy;
    if (Math.abs(this.wheelAcc) >= 24) {
      this.zoom(this.wheelAcc > 0 ? 1 : -1);
      this.wheelAcc = 0;
      cx.notify();
    }
  }

  pinch(e, cx) {
    cx.stop_propagation();
    if (e.touch_phase === "started" || e.touch_phase === "ended") this.pinchAcc = 0;
    this.pinchAcc += e.delta;
    if (Math.abs(this.pinchAcc) >= 0.14) {
      this.zoom(this.pinchAcc > 0 ? 1 : -1);
      this.pinchAcc = 0;
      cx.notify();
    }
  }

  // ---------------------------------------------------------------- what X does

  /** What X would use from where you stand: { kind, text, sub?, act?, pod?, address?, npc? } or null. */
  target() {
    const w = this.world;
    if (!w || !this.me) return null;
    const { x, y } = this.me;
    // an agent hanging out next to you (the one you face wins)
    const ahead = { x: x + DELTA[this.dir][0], y: y + DELTA[this.dir][1] };
    let agentT = null;
    let people = null;
    for (const npc of this.npcs.values()) {
      if (npc.gone || (npc.goal?.kind !== "spot" && npc.goal?.kind !== "helper")) continue;
      const nx = Math.round(npc.x);
      const ny = Math.round(npc.y);
      if (Math.abs(nx - x) > 1 || Math.abs(ny - y) > 1) continue;
      const a = (people ??= this.people()).find((q) => q.address === npc.address);
      if (!a) continue;
      const facing = nx === ahead.x && ny === ahead.y;
      // a desk's own talk tile is the desk's (the helpers around it don't take it over)
      if (a.helper && !facing && w.actAt.get(`${x},${y}`)?.length) continue;
      if (!agentT || facing) agentT = { kind: "agent", address: a.address, text: a.helper ? `Peek at ${agentName(a)}` : `Talk to ${agentName(a)}`, sub: a.helper ? `helper · ${a.tab_name}` : a.tab_name, npc };
      if (facing) break;
    }
    if (agentT) return agentT;
    const ids = w.actAt.get(`${x},${y}`);
    if (!ids?.length) return null;
    const act = w.interactables[ids[0]];
    switch (act.kind) {
      case "desk": {
        const pod = w.pods[act.pod];
        const here = agents().filter((a) => a.tab === pod.tab);
        const pick = here.find((a) => a.status === "blocked") ?? here.find((a) => a.status === "done") ?? here.find((a) => a.status === "working") ?? here[0];
        return { kind: "desk", act, pod, text: pick ? `Talk to ${agentName(pick)}` : "Open the terminal", sub: pod.name, address: pick?.address };
      }
      case "free":
        return { kind: "free", act, pod: w.pods[act.pod], text: "New agent at this desk", sub: w.rooms[act.room]?.name };
      case "noticeboard":
        return { kind: "noticeboard", act, text: "Open a new room" };
      case "firstroom":
        return { kind: "firstroom", act, text: "Open your first room" };
      case "kiosk":
        return { kind: "kiosk", act, text: "Grab a coffee ☕" };
      case "fountain":
        return { kind: "fountain", act, text: "Toss a coin 🎉" };
      case "arcade": {
        const next = DAYLIGHT_NEXT[daylightMode()];
        return { kind: "arcade", act, text: next === "night" ? "Play: switch to night" : next === "day" ? "Play: switch to day" : "Play: follow the clock" };
      }
    }
    return null;
  }

  interact(cx) {
    const t = this.target();
    if (!t) return;
    switch (t.kind) {
      case "agent":
        this.talkToPerson(t.address);
        break;
      case "desk":
        this.talk(() => {
          this.selectPod(t.pod, true);
          talkTo({ id: t.pod.tab }, agents(), panes());
        });
        break;
      case "free": {
        const s = spaces().find((x) => x.id === t.pod.space);
        if (s && !s.active) run("space.select", { id: s.id });
        openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 });
        break;
      }
      case "noticeboard":
      case "firstroom":
        run("space.new", {});
        break;
      case "kiosk":
        this.emoteNow("☕");
        break;
      case "fountain":
        this.emoteNow("🎉");
        break;
      case "arcade":
        setShared("herdr-town.daylight", DAYLIGHT_NEXT[daylightMode()]);
        break;
    }
    cx.notify();
  }

  // ---------------------------------------------------------------- drawing

  render(cx) {
    const root = div()
      .id("town")
      .relative()
      .size_full()
      .overflow_hidden()
      .bg(GROUND.forestDark)
      .track_focus(this.handle)
      .on_size_change((size, cx) => {
        this.resized(size);
        cx.notify();
      })
      .on_key_down((e, cx) => this.keyDown(e, cx))
      .on_key_up((e, cx) => this.keyUp(e, cx))
      .on_modifiers_changed((e, _cx) => {
        this.shift = Boolean(e.modifiers?.shift);
      })
      .on_mouse_down("left", (e, cx) => this.press(e, cx))
      .on_window_mouse_move((e, cx) => this.dragMove(e, cx))
      .on_window_mouse_up("left", (e, cx) => this.release(e, cx))
      .when(Boolean(this.drag?.moved), (el) => el.cursor_grabbing())
      .on_scroll_wheel((e, cx) => this.wheel(e, cx))
      .on_pinch((e, cx) => this.pinch(e, cx));
    this.fitZoom();
    if (!this.size) return root;
    const r0 = Date.now();
    const w = this.ensureWorld(cx);
    if (!w) return root.child(div().absolute().left(12).top(12).text_color("#ffffffaa").text_size(12).child("Laying out the town…"));
    // shared requests: handled once per new `at`, just after this render
    const cmdAt = Number(shared("herdr-town.cmd")?.at) || 0;
    const gotoAt = Number(shared("herdr-town.goto")?.at) || 0;
    const focusAt = Number(shared("herdr-town.focus")) || 0;
    if (cmdAt > this.seen.cmd || gotoAt > this.seen.goto || focusAt > this.seen.focus) this.defer((cx) => this.requests(cx));
    const list = this.people();
    this.lastPeople = list;
    // agents are placed in the world they belong to: wait for the new plan when the spaces changed
    if (!this.stale) this.syncAgents(cx, w, list);
    const T = this.T;
    const cam = this.camera(w);
    this.cam = cam;
    const v = {
      x0: cam.x / T - CULL,
      y0: cam.y / T - CULL,
      x1: (cam.x + this.size.width) / T + CULL,
      y1: (cam.y + this.size.height) / T + CULL,
    };
    const vis = (x, y, ww, hh) => x < v.x1 && x + ww > v.x0 && y < v.y1 && y + hh > v.y0;
    const tod = timeOfDay(daylightMode());
    this.tod = tod;
    const night = tod === "night";
    const ground = [];
    const things = []; // [z, element]
    const sky = [];
    const fx = [];
    const tags = [];
    // extra: elements nested inside the ones in the lists (avatars' layers, clouds' puffs...), for the debug count
    const ctx = { w, T, v, vis, night, tod, ground, things, sky, fx, tags, extra: 0, list, byAddr: new Map(list.map((a) => [a.address, a])) };

    // the static ground is a retained layer; keep it pointed at this camera (just after render)
    if (!sameProps(groundProps(this.worldKey, T, cam, this.size, night), this.groundP)) this.defer(() => this.syncGround());
    // static standing things, culled
    for (const it of w.things) {
      if (!vis(it.x, it.y, it.w, it.h)) continue;
      const el = drawItem(it, T, night);
      if (el) things.push([it.z, el]);
    }
    for (const l of w.labels) if (l.kind !== "whiteboard" && vis(l.x, l.y, l.w, l.h)) this.label(ctx, l);
    // rooms, pods, people
    const sp = new Map(spaces().map((s) => [s.id, s]));
    for (const r of w.rooms) if (vis(r.x, r.y, r.w, r.h)) this.roomBits(ctx, r, sp.get(r.id));
    for (const p of w.pods) if (vis(p.area.x, p.area.y - 1, p.area.w, p.area.h + 1)) this.pod(ctx, p, sp.get(p.space));
    for (const npc of this.npcs.values()) {
      if (!npc.info || !vis(npc.x - 1, npc.y - 2, 3, 4)) continue;
      this.npc(ctx, npc, npc.gone ? null : ctx.byAddr.get(npc.address));
    }
    this.drawCouriers(ctx);
    this.drawMe(ctx, cx);
    // the hour's light and the small living things
    ambience(ctx, tod);
    // what X would use glows
    this.focusTarget = this.target();
    this.glow(ctx, this.focusTarget);

    things.sort((p, q) => p[0] - q[0]);
    // the camera: quick while you drag or scroll the map, a glide back to you, else in step with your walk
    const now = Date.now();
    const camMotion = this.drag?.moved || now - this.panAt < 200 ? PAN_MOTION : now < this.homeUntil ? HOME_MOTION : { duration: this.stepMs, easing: "linear" };
    const world = div()
      .id(`world-${T}`)
      .absolute()
      .left(-cam.x)
      .top(-cam.y)
      .w(w.TW * T)
      .h(w.TH * T)
      .transition("left", camMotion)
      .transition("top", camMotion)
      .when(Boolean(this.groundEntity), (el) => el.child(this.groundEntity))
      .children(ground)
      .children(things.map((t) => t[1]))
      .children(sky)
      .children(fx)
      .children(tags);
    this.lastCount = ground.length + things.length + sky.length + fx.length + tags.length + ctx.extra;
    this.renderMs = Date.now() - r0;
    const out = root.child(world).children(this.hudLayer(cx));
    if (!this.debug) return out;
    // `herdr-app do herdr-town.debug`: render cost and element count (the ground layer not included)
    return out.child(div().absolute().left(6).bottom(6).px(6).rounded(4).bg("#000000aa").text_color("#fff").text_size(11).child(`${this.renderMs} ms · ${this.lastCount} el · T ${T} · (${this.me.x},${this.me.y})${this.moving ? " moving" : ""}${this.lastError ? ` · ${this.lastError}` : ""}`));
  }

  label(ctx, l) {
    const el = drawLabel(l, ctx.T);
    if (!el) return;
    if (l.kind === "banner") ctx.tags.push(el);
    else ctx.things.push([l.z ?? l.y + l.h + 1.2, el]);
  }

  roomBits(ctx, r, s) {
    const T = ctx.T;
    if (!s) return;
    // the banner on the top wall: name (· branch) and the most urgent status
    const label = s.branch && s.branch !== s.name ? `${s.name} · ${s.branch}` : s.name;
    const st = s.status;
    const blocked = st === "blocked";
    const size = Math.max(10, T * 0.34);
    const h = Math.max(16, T * 0.56);
    const pill = div()
      .id(`banner-in-${r.id}`)
      .relative()
      .flex()
      .flex_row()
      .items_center()
      .gap(Math.max(4, T * 0.15))
      .max_w(r.w * T - T * 2)
      .h(h)
      .px(Math.max(7, T * 0.3))
      .rounded(h / 2)
      .border(1)
      .border_color(s.active ? "#9aa0ff" : "#ffffff30")
      .bg(s.active ? "#3d3a8ef2" : "#231d33e6")
      .text_color(P.white)
      .text_size(size)
      .font_weight(700)
      .cursor_pointer()
      .tooltip(s.machine ? `${s.name} on ${s.machine}` : s.folder || s.name)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        this.handle.focus();
        run("space.select", { id: s.id });
        this.walkTo(cx, { x: r.door.x, y: r.door.y - 1 }, null, true);
        cx.notify();
      })
      .when(blocked, (el) =>
        el.child(div().absolute().left(0).top(0).size_full().rounded(h / 2).bg(STATUS.blocked).loop("opacity", { from: 0.25, to: 0.95, period: 1000 })),
      )
      .when(Boolean(st), (el) => el.child(div().relative().flex_none().size(Math.max(7, T * 0.22)).rounded(T).bg(blocked ? P.white : STATUS[st])))
      .child(div().relative().truncate().child(label));
    ctx.tags.push(
      div()
        .id(`banner-${r.id}`)
        .absolute()
        .left(r.x * T)
        .top(r.y * T + T * 0.21 - h / 2)
        .w(r.w * T)
        .flex()
        .justify_center()
        .child(pill),
    );
  }

  pod(ctx, pod, s) {
    const T = ctx.T;
    const a = pod.area;
    const inIt = this.near === pod.i;
    const tab = s?.tabs.find((t) => t.id === pod.tab);
    const active = Boolean(s?.active && tab?.active);
    // the private area: a faint outline; lit when you're in it
    ctx.ground.push(
      div()
        .absolute()
        .left((a.x + 0.06) * T)
        .top((a.y + 0.06) * T)
        .w((a.w - 0.12) * T)
        .h((a.h - 0.12) * T)
        .rounded(T * 0.32)
        .border(Math.max(1, T / 16))
        .border_dashed()
        .border_color(inIt ? ACCENT : active ? "#7c83f780" : "#0000002a")
        .bg(inIt ? "#7c83f73a" : active ? "#7c83f714" : "#ffffff0c"),
    );
    if (pod.free) {
      ctx.tags.push(
        div()
          .absolute()
          .left((pod.desk.x - 0.5) * T)
          .top((pod.desk.y - 0.3) * T)
          .w(3 * T)
          .h(T)
          .flex()
          .flex_col()
          .items_center()
          .justify_center()
          .text_color(inIt ? "#3d3a8e" : "#231d33b0")
          .font_weight(800)
          .child(div().text_size(Math.max(12, T * 0.5)).line_height(1).child("+"))
          .when(T >= 24, (el) => el.child(div().text_size(Math.max(9, T * 0.27)).child("New desk"))),
      );
      return;
    }
    // helpers stand around the desk: they take no seat here
    const here = ctx.list.filter((x) => x.tab === pod.tab && !x.helper);
    const seats = podSeats(pod, here.length);
    const desk = pod.desk;
    const chair = this.sprite("chair");
    const mon = this.sprite("monitor-back", "laptop");
    const mw = 14;
    const mh = mon === "laptop" ? 10 : 11;
    const mtop = desk.y + 0.42 - mh / 16;
    for (const sx of seats) {
      let occupant = null;
      for (const n of this.npcs.values()) if (n.seated === "desk" && n.pod === pod.i && Math.abs(n.x - sx) < 0.01) occupant = n;
      // the chair behind the seat
      if (chair) ctx.things.push([desk.y + 0.2, image(`${SPRITES}/${chair}.svg`).absolute().left((sx + 0.5 - 7 / 16) * T).top((desk.y + 0.05 - 1) * T).w((14 / 16) * T).h(T)]);
      // the monitor on the desk (we see its back), a soft screen glow while someone works
      if (occupant && occupant.status === "working") {
        ctx.things.push([
          desk.y + 1.025,
          div()
            .absolute()
            .left((sx + 0.5 - 0.5) * T)
            .top((mtop - 0.1) * T)
            .w(T)
            .h(0.45 * T)
            .rounded(T * 0.22)
            .bg("#9fe1ff")
            .opacity(0.25)
            .loop("opacity", { from: 0.1, to: 0.38, period: 1300 }),
        ]);
      }
      if (mon) ctx.things.push([desk.y + 1.03, image(`${SPRITES}/${mon}.svg`).absolute().left((sx + 0.5 - mw / 32) * T).top(mtop * T).w((mw / 16) * T).h((mh / 16) * T)]);
      // nobody in the chair because they're off idling: a "brb" sticky
      if (!occupant && here.some((x) => x.status === "idle") && this.sprite("sticky")) {
        ctx.things.push([desk.y + 1.04, image(`${SPRITES}/sticky.svg`).absolute().left((sx + 0.5 + 0.05) * T).top((mtop + 0.06) * T).w((6 / 16) * T).h((6 / 16) * T)]);
      }
    }
    if (here.length > 2) {
      ctx.tags.push(this.pillTag(`+${here.length - 2}`, null, Math.max(9, T * 0.28)).absolute().left((desk.x + 2) * T - T * 0.2).top((desk.y - 0.1) * T));
    }
    // the nameplate on the desk's front: the tab's name
    ctx.tags.push(
      div()
        .absolute()
        .left((desk.x - 0.5) * T)
        .top((desk.y + 0.64) * T)
        .w(3 * T)
        .flex()
        .justify_center()
        .child(
          div()
            .max_w(2.6 * T)
            .px(Math.max(4, T * 0.14))
            .rounded(Math.max(3, T * 0.12))
            .bg(active ? "#3d3a8ef0" : "#231d33b8")
            .text_color(P.white)
            .text_size(Math.max(9, T * 0.27))
            .font_weight(600)
            .truncate()
            .child(pod.name ?? ""),
        ),
    );
  }

  /** The letters in flight between a lead and the ones it started (handoffs()). */
  drawCouriers(ctx) {
    const T = ctx.T;
    const s = Math.max(12, Math.round(T * 0.62));
    const h = Math.round(s * 0.8);
    for (const c of this.couriers) {
      if (c.phase < 0) continue;
      const at = c.phase === 0 ? { x: c.fx, y: c.fy } : { x: c.tx, y: c.ty };
      const move = { duration: c.ms, easing: "ease-in-out" };
      const name = this.sprite(`letter-${c.kind}`);
      const art = name
        ? image(`${SPRITES}/${name}.svg`).w(s).h(h)
        : div()
            .w(s)
            .h(h)
            .rounded(2)
            .border(1)
            .border_color(P.ink)
            .bg(c.kind === "stuck" ? STATUS.blocked : c.kind === "report" ? STATUS.done : P.white);
      ctx.tags.push(
        div()
          .id(`cour-${c.id}`)
          .absolute()
          .left(at.x * T - s / 2)
          .top(at.y * T - h / 2)
          .w(s)
          .h(h)
          .opacity(c.phase === 2 ? 0 : 1)
          .transition("left", move)
          .transition("top", move)
          .transition("opacity", { duration: COURIER_FADE, easing: "ease-out" })
          .child(
            div()
              .id(`cour-in-${c.id}`)
              .relative()
              .w(s)
              .h(h)
              .loop("top", { from: 0, to: -Math.max(2, T * 0.14), period: 360, easing: "ease-in-out" })
              .child(art),
          ),
      );
      ctx.extra += 2;
    }
  }

  /** Where an npc's avatar box goes: { left, top, aw, ah (px), z (tiles) }. */
  npcBox(npc, T) {
    // a sub-agent is a smaller person
    const k = npc.goal?.kind === "helper" ? 0.74 : 1;
    const aw = T * k;
    const ah = T * 1.25 * k;
    let feet = (npc.y + 1) * T;
    let z = npc.y + 1.001;
    if (npc.seated === "desk") {
      feet += 0.3 * T;
      z = npc.y + 1.35;
    } else if (npc.seated === "seat") {
      feet -= 0.28 * T;
      z = npc.y + 1.02;
    }
    return { left: npc.x * T + (T - aw) / 2, top: feet - ah - T / 16, z, aw, ah };
  }

  /**
   * One agent: avatar (typing bob at the desk, waving bob when done, breathing
   * on a bench), the blocked ring, done sparkles, name tag and status bubble.
   * `a` is the live agent, or null while a leaving one fades out (drawn from
   * npc.info). Everything follows the npc with the same transition: a glide
   * over NPC_MS while it walks, a snap otherwise.
   */
  npc(ctx, npc, a) {
    const T = ctx.T;
    const info = npc.info;
    const st = info.status;
    const id = npc.address;
    const b = this.npcBox(npc, T);
    const still = !npc.moving;
    const tr = npc.moving ? { duration: NPC_MS, easing: "linear" } : { duration: 1, easing: "linear" };
    const fade = { duration: FADE_MS, easing: "ease-out" };
    const op = npc.gone || npc.fade === 0 ? 0 : 1;
    const h = hash(id);
    // blocked, standing at the desk: a pulsing red ring on the floor
    if (st === "blocked" && !npc.seated && still && !npc.gone) {
      ctx.ground.push(
        div()
          .id(`ring-${id}`)
          .absolute()
          .left((npc.x - 0.1) * T)
          .top((npc.y + 0.55) * T)
          .w(1.2 * T)
          .h(0.55 * T)
          .rounded(T)
          .border(Math.max(2, T / 10))
          .border_color(STATUS.blocked)
          .bg("#ff5f6d33")
          .loop("opacity", { from: 0.3, to: 1, period: 900 }),
      );
    }
    // the avatar, with a little life of its own while it stays put
    let bob = null;
    if (still && st === "working" && npc.seated === "desk") bob = { from: 0, to: Math.max(1, T / 32), period: 340 + (h % 90), easing: "ease-in-out" };
    else if (still && st === "done" && !npc.seated) bob = { from: 0, to: -Math.max(2, T / 14), period: 560 + (h % 80), easing: "ease-in-out" };
    else if (still && st === "idle" && npc.seated) bob = { from: 0, to: Math.max(1, T / 32), period: 2400 + (h % 900), easing: "ease-in-out" };
    let body = div().id(`bob-${id}`).relative().w(b.aw).h(b.ah);
    if (bob) body = body.loop("top", bob);
    body = body.child(avatar(`ag-av-${id}`, info.look, npc.dir, b.aw, this.avatarOpts(npc.dir, npc.frame, npc.pose)));
    let el = div()
      .id(`ag-${id}`)
      .absolute()
      .left(b.left)
      .top(b.top)
      .opacity(op)
      .transition("left", tr)
      .transition("top", tr)
      .transition("opacity", fade);
    if (a) {
      el = el
        .cursor_pointer()
        .tooltip(
          info.helper
            ? `${info.name} · ${statusWord(st)} · helper of ${this.npcs.get(info.parent)?.info?.name ?? info.parent} · click to peek`
            : `${info.name} · ${statusWord(st)} · ${info.space} › ${info.tab}${info.lead ? ` · started by ${this.npcs.get(info.lead)?.info?.name ?? info.lead}` : ""}${info.team ? ` · leads ${info.team}` : ""}`,
        )
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          this.handle.focus();
          this.walkToAgent(cx, a.address, true);
          cx.notify();
        });
    }
    ctx.things.push([b.z, el.child(body)]);
    ctx.extra += 8;
    const cxp = b.left + b.aw / 2;
    // done: sparkles twinkling around the raised hand (top-left of the avatar)
    if (st === "done" && still && !npc.seated && !npc.gone) {
      const s = Math.max(11, T * 0.44);
      const star = (k, seq) => div().id(`spark-${id}-${k}`).absolute().text_color(k === 1 ? "#fff6c2" : "#ffd76a").text_size(s * (k === 1 ? 0.75 : 1)).font_weight(800).line_height(1).frames(seq, 150);
      ctx.tags.push(
        div()
          .id(`sparks-${id}`)
          .absolute()
          .left(b.left - T * 0.55)
          .top(b.top - T * 0.42)
          .w(T * 1.3)
          .h(T)
          .child(star(0, ["✦", "✧", "·", " ", " ", " ", " "]).left(0).top(T * 0.3))
          .child(star(1, [" ", " ", "✦", "✧", "·", " ", " "]).left(T * 0.42).top(0))
          .child(star(2, [" ", " ", " ", " ", "✦", "✧", "·"]).left(T * 0.08).top(T * 0.66)),
      );
      ctx.extra += 3;
    }
    // name tag above the head, status bubble beside it
    const near = this.me && Math.abs(npc.x - this.me.x) <= 3 && Math.abs(npc.y - this.me.y) <= 3;
    // helpers: only when they need you or you're close (a crowd of tags would hide the room)
    const showTag = info.helper ? st === "blocked" || near : st === "blocked" || st === "done" || T >= 24 || near;
    if (showTag) {
      const size = Math.max(9, T * (info.helper ? 0.25 : 0.29));
      ctx.tags.push(
        div()
          .id(`tag-${id}`)
          .absolute()
          .left(cxp - 70)
          .top(b.top - size - 9)
          .w(140)
          .flex()
          .justify_center()
          .opacity(op)
          .transition("left", tr)
          .transition("top", tr)
          .transition("opacity", fade)
          .child(this.pillTag(info.helper ? `↳ ${info.name}` : info.name, STATUS[st], size, st === "blocked" ? "#b8323ff2" : null)),
      );
      ctx.extra += 3;
    }
    // walking somewhere, only a "!" still shows (the rest would trail along oddly)
    if (still || st === "blocked") {
      ctx.tags.push(
        div()
          .id(`bubw-${id}`)
          .absolute()
          .left(cxp + b.aw * 0.3)
          .top(b.top + T * 0.02)
          .opacity(op)
          .transition("left", tr)
          .transition("top", tr)
          .transition("opacity", fade)
          .child(this.bubble(id, st, npc, T)),
      );
      ctx.extra += 3;
    }
  }

  bubble(id, st, npc, T) {
    const size = Math.max(9, T * 0.32);
    const h = size + 7;
    const color = STATUS[st] ?? STATUS.idle;
    const pill = div()
      .flex()
      .items_center()
      .justify_center()
      .h(h)
      .min_w(h)
      .px(Math.max(3, T * 0.1))
      .rounded(h / 2)
      .border(2)
      .border_color(P.ink)
      .bg(st === "blocked" ? color : P.white)
      .text_color(st === "blocked" ? P.white : st === "done" ? "#13955f" : P.ink)
      .text_size(size)
      .font_weight(800);
    if (st === "working") return div().id(`bub-${id}`).child(pill.child(div().id(`dots-${id}`).frames(["•  ", "•• ", "•••"], 330)));
    if (st === "blocked") return div().id(`bub-${id}`).loop("top", { from: 0, to: -Math.max(3, T * 0.12), period: 650 }).child(pill.child("!"));
    if (st === "done") return div().id(`bub-${id}`).child(pill.child("✓"));
    const spot = this.world?.spots[npc.spot];
    return div().id(`bub-${id}`).opacity(0.85).child(pill.text_color("#6b7096").child(spot?.cup ? "☕" : "z"));
  }

  pillTag(text, dot, size, bg) {
    return div()
      .flex()
      .flex_row()
      .items_center()
      .gap(4)
      .px(6)
      .py(1)
      .rounded(6)
      .bg(bg ?? P.tag)
      .text_color(P.white)
      .text_size(size)
      .font_weight(600)
      .whitespace_nowrap()
      .when(Boolean(dot), (el) => el.child(div().flex_none().size(6).rounded(3).bg(dot)))
      .child(text);
  }

  drawMe(ctx, cx) {
    const T = ctx.T;
    const look = myLooks();
    const aw = T;
    const ah = T * 1.25;
    const left = this.me.x * T;
    const top = (this.me.y + 1) * T - ah - T / 16;
    const tr = { duration: this.stepMs, easing: "linear" };
    ctx.things.push([
      this.me.y + 1.002,
      div()
        .id("me")
        .absolute()
        .left(left)
        .top(top)
        .transition("left", tr)
        .transition("top", tr)
        .child(avatar("me-av", look, this.dir, aw, this.avatarOpts(this.dir, this.moving ? this.frame : 0, null))),
    ]);
    // your name with your presence dot
    const pres = myPresence();
    const size = Math.max(9.5, T * 0.32);
    ctx.tags.push(
      div()
        .id("me-tag")
        .absolute()
        .left(left + T / 2 - 80)
        .top(top - size - 9)
        .w(160)
        .flex()
        .justify_center()
        .transition("left", tr)
        .transition("top", tr)
        .child(this.pillTag(myName(), pres.color, size, "#231d33f0")),
    );
    // your reaction, popping in above the name
    const em = this.emoteState(cx);
    if (em) {
      const s = Math.max(18, T * 0.7);
      const on = em.phase === 1;
      ctx.tags.push(
        div()
          .id("me-emote")
          .absolute()
          .left(left + T / 2 - s)
          .top(top - size - 12 - s * 1.45)
          .w(s * 2)
          .h(s * 1.5)
          .transition("left", tr)
          .transition("top", tr)
          .child(
            div()
              .id(`me-emote-in-${em.at}`)
              .absolute()
              .left(0)
              .top(on ? 0 : s * 0.5)
              .w(s * 2)
              .h(s * 1.4)
              .opacity(on ? 1 : 0)
              .transition("top", { duration: 220, easing: "ease-out" })
              .transition("opacity", { duration: 160, easing: "ease-out" })
              .flex()
              .justify_center()
              .child(
                div()
                  .flex()
                  .items_center()
                  .justify_center()
                  .w(s * 1.4)
                  .h(s * 1.3)
                  .rounded(s * 0.45)
                  .bg(P.white)
                  .border(2)
                  .border_color(P.ink)
                  .text_size(s * 0.78)
                  .child(em.e),
              ),
          ),
      );
    }
  }

  glow(ctx, t) {
    if (!t) return;
    const T = ctx.T;
    let box = t.act?.box;
    if (t.kind === "agent" && t.npc) {
      const b = this.npcBox(t.npc, T);
      box = { x: b.left / T - 0.1, y: b.top / T - 0.05, w: 1.2, h: 1.4 };
    }
    if (!box) return;
    ctx.fx.push(
      div()
        .id("glow")
        .absolute()
        .left(box.x * T - 2)
        .top(box.y * T - 2)
        .w(box.w * T + 4)
        .h(box.h * T + 4)
        .rounded(Math.max(4, T * 0.18))
        .border(2)
        .border_color(GOLD)
        .bg("#ffd76a1a")
        .loop("opacity", { from: 0.35, to: 1, period: 1100 }),
    );
  }

  /**
   * Fixed over the map: hud.js's parts (nearby agents' screens, the room toast,
   * the minimap, arrows to agents out of view, zoom buttons), then the prompt
   * pill. A HUD that throws is dropped for this render, never the map with it;
   * `herdr-app do herdr-town.hud` turns the HUD off and on.
   */
  hudLayer(cx) {
    const out = [];
    if (!this.hudOff) {
      try {
        for (const el of hudParts(this, cx, ZOOMS, this.lastPeople)) out.push(el);
      } catch (e) {
        // once per distinct error, not on every render
        if (this.lastError !== `hud: ${e?.message ?? e}`) this.fail("hud", e);
        out.length = 0;
        if (this.hud) this.hud.showing = [];
      }
    } else if (this.hud) this.hud.showing = [];
    const pill = this.promptPill();
    if (pill) out.push(pill);
    return out;
  }

  promptPill() {
    const focused = this.handle.is_focused();
    const t = this.focusTarget;
    let body;
    if (!focused) {
      body = [div().text_color("#ffffffd9").child("Click the map to walk around")];
    } else if (t) {
      body = [
        div()
          .flex()
          .items_center()
          .justify_center()
          .min_w(20)
          .h(20)
          .px(5)
          .rounded(5)
          .bg("#ffffff")
          .border_b(2)
          .border_color("#b9b4cc")
          .text_color(P.ink)
          .text_size(11.5)
          .font_weight(800)
          .child("X"),
        div().font_weight(700).child(t.text),
      ];
      if (t.sub) body.push(div().text_color("#ffffff99").child(`· ${t.sub}`));
    } else return null;
    return div()
      .id("prompt")
      .absolute()
      .bottom(14)
      .left(0)
      .w_full()
      .flex()
      .justify_center()
      .child(
        div()
          .id("prompt-in")
          .flex()
          .flex_row()
          .items_center()
          .gap(8)
          .px(12)
          .h(32)
          .rounded(16)
          .bg("#231d33eb")
          .border(1)
          .border_color(t && focused ? "#ffd76a80" : "#ffffff20")
          .text_color(P.white)
          .text_size(12.5)
          .whitespace_nowrap()
          .cursor_pointer()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => {
            this.handle.focus();
            if (focused && t) this.interact(cx);
            cx.notify();
          })
          .children(body),
      );
  }
}
