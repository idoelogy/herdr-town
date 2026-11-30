// The people panel: two tabs.
//   People    you, then every agent grouped like a virtual office's participant
//             list (needs you, just finished, working, idle). Hover a row for
//             Locate (walk there) and Talk (put the keyboard in its terminal).
//   Activity  the town's feed of status changes (shared "herdr-town.feed", written
//             by the town copy), newest first; click a row to walk there.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, terminals, theme, shared, setAgentOrder, window as appWindow } from "herdr";
import { face, agentLooks, looks, myLooks, myName, myPresence, STATUS, statusWord } from "./kit.js";
import { icon, alpha, byUrgency, focusTown, locate, talkToAgent, openWardrobe } from "./chrome.js";
import { withHelpers, teams } from "./npcs.js";

const GROUPS = [
  ["blocked", "Needs you"],
  ["done", "Just finished"],
  ["working", "Working"],
  ["idle", "Idle"],
];

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, String(value));
  } catch {
    return null;
  }
  return null;
}

function feed() {
  const f = shared("herdr-town.feed");
  return Array.isArray(f) ? f.filter((x) => x && typeof x === "object" && Number(x.at) > 0) : [];
}

function ago(at, now) {
  const s = Math.max(0, (now - at) / 1000);
  if (s < 45) return "now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

/** An activity line: what passed between a lead and its team, else the status change. */
function line(it) {
  if (it.lead && it.kind === "joined") return `started helping ${it.lead}`;
  if (it.lead && it.kind === "task") return `got a task from ${it.lead}`;
  if (it.lead && it.kind === "report") return `reported back to ${it.lead}`;
  if (it.lead && it.kind === "stuck") return `needs you · helping ${it.lead}`;
  const { from, to } = it;
  return verb(from, to);
}

function verb(from, to) {
  if (to === "blocked") return "needs you";
  if (to === "done") return "finished";
  if (to === "working") return from === "blocked" ? "is back at it" : "started working";
  if (to === "idle") return from === "done" ? "checked off" : "went idle";
  return statusWord(to);
}

export default class People {
  init(_p, cx) {
    this.tab = store("tab") === "activity" ? "activity" : "people";
    this.hover = null;
    this.seen = Number(store("seenFeed")) || 0;
    // Relative times ("3m") are data: refresh them while the feed is on screen.
    cx.timer.every(30000, (cx) => {
      if (this.tab === "activity" && feed().length && appWindow()?.visible !== false) cx.notify();
    });
  }

  hovered(id) {
    return (on, cx) => {
      if (on) this.hover = id;
      else if (this.hover === id) this.hover = null;
      cx.notify();
    };
  }

  /** A small round action shown on a hovered row. */
  action(t, id, name, tip, fn) {
    return div()
      .id(id)
      .flex_none()
      .size(28)
      .rounded(14)
      .flex()
      .items_center()
      .justify_center()
      .cursor_pointer()
      .bg(t.raised)
      .text_color(t.foreground)
      .hover((s) => s.bg(t.accent).text_color(t.accent_foreground))
      .tooltip(tip)
      .on_click((_e, cx) => {
        fn();
        cx.notify();
      })
      .child(icon(name, 14));
  }

  row(t, o) {
    const hot = this.hover === o.id;
    return h_flex()
      .id(o.id)
      .w_full()
      .h(50)
      .pr(8)
      .gap(4)
      .items_center()
      .rounded(10)
      .when(Boolean(o.active), (el) => el.bg(t.selected))
      .hover((s) => s.bg(o.active ? t.selected : t.hover))
      .on_hover(this.hovered(o.id))
      .child(
        h_flex()
          .id(`${o.id}-main`)
          .flex_1()
          .min_w(0)
          .h_full()
          .pl(8)
          .gap(10)
          .items_center()
          .cursor_pointer()
          .on_click((_e, cx) => {
            o.onClick();
            cx.notify();
          })
          .child(
            div()
              .relative()
              .flex_none()
              .child(face(`${o.id}-f`, o.look, 34))
              .child(
                div()
                  .absolute()
                  .right(-1)
                  .bottom(-1)
                  .size(12)
                  .rounded(6)
                  .border(2)
                  .border_color(t.chrome)
                  .bg(o.dot)
                  .when(o.pulse, (el) => el.loop("opacity", { from: 0.35, to: 1, period: 900 })),
              ),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(1)
              .child(div().truncate().text_size(13).font_weight(600).text_color(t.foreground).child(o.name))
              .child(div().truncate().text_size(11.5).text_color(o.subColor ?? t.dim).child(o.sub)),
          ),
      )
      .when(hot && Boolean(o.actions?.length), (el) => el.child(h_flex().flex_none().gap(4).children(o.actions.map((a) => this.action(t, `${o.id}-${a.id}`, a.icon, a.tip, a.fn)))));
  }

  header(t, n, unread) {
    const seg = (key, name, label, extra) => {
      const on = this.tab === key;
      return h_flex()
        .id(`seg-${key}`)
        .flex_1()
        .h_full()
        .gap(6)
        .items_center()
        .justify_center()
        .rounded(8)
        .cursor_pointer()
        .bg(on ? t.raised : "#00000000")
        .when(on, (el) => el.shadow_sm())
        .text_color(on ? t.foreground : t.dim)
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          this.tab = key;
          store("tab", key);
          cx.notify();
        })
        .child(icon(name, 14))
        .child(div().text_size(12.5).font_weight(600).child(label))
        .when(Boolean(extra), (el) => el.child(extra));
    };
    return h_flex()
      .flex_none()
      .h(52)
      .px(12)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .child(
        h_flex()
          .w_full()
          .h(34)
          .p(3)
          .gap(2)
          .rounded(11)
          .bg(t.canvas)
          .child(seg("people", "users", "People", div().px(6).rounded(8).bg(t.hover).text_size(10.5).font_weight(700).text_color(t.muted).child(String(n))))
          .child(seg("activity", "activity", "Activity", unread ? div().size(7).rounded(4).bg(t.blocked) : null)),
      );
  }

  /** The ones an agent started, as small pills under its row (a click walks you there). */
  teamStrip(t, a, kids) {
    return h_flex()
      .id(`pp-team-${a.address}`)
      .w_full()
      .pl(52)
      .pr(8)
      .pb(6)
      .gap(4)
      .flex_wrap()
      .children(
        kids.map((k) => {
          const name = k.helper ? k.name : k.program?.name ?? k.app ?? "Agent";
          return h_flex()
            .id(`pp-kid-${k.address}`)
            .flex_none()
            .h(20)
            .px(7)
            .gap(5)
            .items_center()
            .rounded(10)
            .bg(t.surface)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .tooltip(`${name} · ${statusWord(k.status)} · walk there`)
            .on_click((_e, cx) => {
              locate(k);
              cx.notify();
            })
            .child(div().flex_none().size(6).rounded(3).bg(STATUS[k.status] ?? STATUS.idle))
            .child(div().text_size(10.5).text_color(k.status === "blocked" ? t.blocked : t.muted).child(name));
        }),
      );
  }

  people(t, list) {
    const pres = myPresence();
    const sections = [];
    const ordered = [];
    // teams: who each agent started (helpers, and agents with a desk of their own)
    const all = terminals();
    const everyone = withHelpers(list, all);
    const team = teams(everyone, all);
    const kidsOf = (a) => (team.size.get(a.address) ? everyone.filter((k) => team.lead.get(k.address) === a.address) : []);
    const leadName = (k) => {
      const l = everyone.find((x) => x.address === team.lead.get(k.address));
      return l ? (l.helper ? l.name : l.program?.name ?? l.app ?? "Agent") : "an agent";
    };
    for (const [st, label] of GROUPS) {
      const agentsHere = byUrgency(list.filter((a) => a.status === st));
      // a stuck helper needs you as much as a stuck agent does
      const group = st === "blocked" ? [...agentsHere, ...everyone.filter((a) => a.helper && a.status === "blocked")] : agentsHere;
      if (!group.length) continue;
      ordered.push(...agentsHere);
      sections.push(
        v_flex()
          .gap(1)
          .child(
            h_flex()
              .px(8)
              .pt(10)
              .pb(3)
              .gap(6)
              .items_center()
              .text_size(10.5)
              .font_weight(700)
              .text_color(st === "blocked" ? t.blocked : t.dim)
              .child(`${label.toUpperCase()}`)
              .child(div().text_color(t.dim).font_weight(600).child(`${group.length}`)),
          )
          .children(
            group.flatMap((a) => {
              if (a.helper) {
                return [
                  this.row(t, {
                    id: `pp-${a.address}`,
                    look: agentLooks(a),
                    name: `↳ ${a.name}`,
                    sub: `needs you · helping ${leadName(a)}`,
                    subColor: t.blocked,
                    dot: STATUS.blocked,
                    pulse: true,
                    active: false,
                    onClick: () => locate(a),
                    actions: [{ id: "loc", icon: "locate", tip: "Locate · walk there", fn: () => locate(a) }],
                  }),
                ];
              }
              const kids = kidsOf(a);
              const row = this.row(t, {
                id: `pp-${a.address}`,
                look: agentLooks(a),
                name: a.program?.name ?? a.app ?? "Agent",
                sub: `${statusWord(a.status)} · ${a.space_name} › ${a.tab_name}`,
                subColor: a.status === "blocked" ? t.blocked : null,
                dot: STATUS[a.status] ?? STATUS.idle,
                pulse: a.status === "blocked",
                active: a.focused,
                onClick: () => {
                  locate(a);
                  talkToAgent(a);
                },
                actions: [
                  { id: "loc", icon: "locate", tip: "Locate · walk there", fn: () => locate(a) },
                  { id: "talk", icon: "message", tip: "Talk · put the keyboard in its terminal", fn: () => talkToAgent(a) },
                ],
              });
              return kids.length ? [row, this.teamStrip(t, a, kids)] : [row];
            }),
          ),
      );
    }
    setAgentOrder(ordered.map((a) => a.address));
    return v_flex()
      .id("people-list")
      .flex_1()
      .min_h(0)
      .overflow_y_scroll()
      .p(8)
      .gap(2)
      .child(
        this.row(t, {
          id: "pp-me",
          look: myLooks(),
          name: `${myName()} (you)`,
          sub: pres.label,
          subColor: pres.color,
          dot: pres.color,
          onClick: () => focusTown(),
          actions: [{ id: "look", icon: "shirt", tip: "Change your look", fn: () => openWardrobe() }],
        }),
      )
      .children(sections)
      .when(!list.length, (el) =>
        el.child(
          v_flex()
            .mt(8)
            .mx(4)
            .p(14)
            .gap(6)
            .rounded(12)
            .bg(t.surface)
            .child(div().text_size(13).font_weight(600).text_color(t.foreground).child("Nobody's at work yet"))
            .child(div().text_size(11.5).text_color(t.dim).child("Start one with New agent below, or walk up to a free desk in any room.")),
        ),
      );
  }

  activity(t, items) {
    const now = Date.now();
    const byAddr = new Map(agents().map((a) => [a.address, a]));
    if (!items.length) {
      return v_flex()
        .flex_1()
        .min_h(0)
        .items_center()
        .justify_center()
        .px(28)
        .gap(10)
        .child(div().size(52).rounded(26).bg(alpha(t.accent, 0.14)).text_color(t.accent).flex().items_center().justify_center().child(icon("activity", 22)))
        .child(div().text_size(13.5).font_weight(700).text_color(t.foreground).child("All quiet so far"))
        .child(div().text_center().text_size(11.5).text_color(t.dim).child("When an agent starts, finishes or needs you, it shows up here. Click a line to walk over."));
    }
    return v_flex()
      .id("feed-list")
      .flex_1()
      .min_h(0)
      .overflow_y_scroll()
      .p(8)
      .gap(2)
      .children(
        items.slice(0, 40).map((it, i) => {
          const a = byAddr.get(it.address);
          const look = a ? agentLooks(a) : looks(it.address);
          const color = STATUS[it.to] ?? STATUS.idle;
          const name = it.name || a?.program?.name || "Agent";
          const where = [it.space, it.tab].filter(Boolean).join(" › ");
          const gone = !a;
          return h_flex()
            .id(`fd-${i}-${it.at}`)
            .w_full()
            .px(8)
            .py(7)
            .gap(10)
            .items_center()
            .rounded(10)
            .when(!gone, (el) =>
              el
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => {
                  locate({ address: it.address });
                  cx.notify();
                }),
            )
            .child(
              div()
                .relative()
                .flex_none()
                .when(gone, (el) => el.opacity(0.55))
                .child(face(`fd-${i}-f`, look, 30))
                .child(div().absolute().right(-2).bottom(-2).size(12).rounded(6).border(2).border_color(t.chrome).bg(color)),
            )
            .child(
              v_flex()
                .flex_1()
                .min_w(0)
                .gap(1)
                .child(
                  h_flex()
                    .min_w(0)
                    .gap(8)
                    .items_center()
                    .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_weight(600).text_color(t.foreground).child(name))
                    .child(div().flex_none().text_size(10.5).text_color(t.dim).child(ago(Number(it.at), now))),
                )
                .child(
                  h_flex()
                    .min_w(0)
                    .gap(5)
                    .text_size(11.5)
                    .child(div().flex_none().whitespace_nowrap().font_weight(600).text_color(it.to === "blocked" ? t.blocked : it.to === "done" ? t.done : it.to === "working" ? t.working : t.muted).child(line(it)))
                    .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${where || "somewhere in town"}`)),
                ),
            );
        }),
      );
  }

  render(_cx) {
    const t = theme();
    const list = agents();
    const items = feed().sort((a, b) => b.at - a.at);
    const newest = Number(items[0]?.at) || 0;
    if (this.tab === "activity" && newest > this.seen) {
      this.seen = newest;
      store("seenFeed", newest);
    }
    const unread = this.tab !== "activity" && newest > this.seen;
    return v_flex()
      .id("people")
      .size_full()
      .bg(t.chrome)
      .child(this.header(t, list.length + 1, unread))
      .child(this.tab === "activity" ? this.activity(t, items) : this.people(t, list));
  }
}
