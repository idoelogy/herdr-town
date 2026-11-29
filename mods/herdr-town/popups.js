// Two small popups opened from the toolbar:
//   emotes    six reactions; the pick shows over your head in the town
//             (shared "herdr-town.emote" plus a town request). Keys 1-6 work here too.
//   presence  your status: Available, Focusing or Away (shared "herdr-town.presence"),
//             and a way into the wardrobe.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, props, closeOverlay, setShared } from "herdr";
import { EMOTES, PRESENCE, myPresence, townCmd } from "./kit.js";
import { icon, alpha, openWardrobe } from "./chrome.js";

const PRESENCE_ABOUT = {
  available: "Around and reachable",
  busy: "Heads down on something",
  away: "Stepped away for a bit",
};

export class Emotes {
  init(_p, cx) {
    this.handle = cx.focus_handle();
    cx.timer.after(30, () => this.handle.focus());
  }

  pick(e) {
    setShared("herdr-town.emote", { e, at: Date.now() });
    townCmd({ name: "emote", e });
    closeOverlay(props()?.overlay);
  }

  render(_cx) {
    const t = theme();
    return v_flex()
      .id("emotes")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const m = EMOTES.find((x) => x.key === e.key);
        if (m) {
          this.pick(m.e);
          cx.stop_propagation();
        }
      })
      .size_full()
      .px(10)
      .pt(9)
      .pb(10)
      .gap(6)
      .bg(t.popover)
      .child(
        h_flex()
          .w_full()
          .px(4)
          .items_center()
          .child(div().flex_1().text_size(11).font_weight(700).text_color(t.dim).child("REACT"))
          .child(div().text_size(11).text_color(t.dim).child("keys 1–6 in town")),
      )
      .child(
        h_flex()
          .w_full()
          .gap(4)
          .children(
            EMOTES.map((m) =>
              v_flex()
                .id(`em-${m.key}`)
                .flex_1()
                .h(56)
                .gap(2)
                .items_center()
                .justify_center()
                .rounded(12)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .tooltip(m.name)
                .on_click((_e, cx) => {
                  this.pick(m.e);
                  cx.notify();
                })
                .child(div().text_size(24).child(m.e))
                .child(div().px(5).rounded(4).bg(t.raised).text_size(9.5).font_weight(700).text_color(t.dim).child(m.key)),
            ),
          ),
      );
  }
}

export class Presence {
  init() {}

  set(key) {
    setShared("herdr-town.presence", key);
    closeOverlay(props()?.overlay);
  }

  render(_cx) {
    const t = theme();
    const cur = myPresence().key;
    return v_flex()
      .id("presence")
      .size_full()
      .p(6)
      .gap(2)
      .bg(t.popover)
      .child(div().px(10).pt(6).pb(4).text_size(11).font_weight(700).text_color(t.dim).child("YOUR STATUS"))
      .children(
        Object.entries(PRESENCE).map(([key, p]) => {
          const on = key === cur;
          return h_flex()
            .id(`pr-${key}`)
            .h(46)
            .px(10)
            .gap(11)
            .items_center()
            .rounded(9)
            .cursor_pointer()
            .when(on, (el) => el.bg(alpha(t.accent, 0.14)))
            .hover((s) => s.bg(on ? alpha(t.accent, 0.2) : t.hover))
            .on_click((_e, cx) => {
              this.set(key);
              cx.notify();
            })
            .child(div().flex_none().size(11).rounded(6).bg(p.color).border(2).border_color(alpha(p.color, 0.35)))
            .child(
              v_flex()
                .flex_1()
                .min_w(0)
                .child(div().text_size(13).font_weight(600).text_color(t.foreground).child(p.label))
                .child(div().truncate().text_size(11).text_color(t.dim).child(PRESENCE_ABOUT[key] ?? "")),
            )
            .when(on, (el) => el.child(div().flex_none().text_size(13).font_weight(700).text_color(t.accent).child("✓")));
        }),
      )
      .child(div().mx(8).my(4).h(1).bg(t.border))
      .child(
        h_flex()
          .id("pr-look")
          .h(38)
          .px(10)
          .gap(11)
          .items_center()
          .rounded(9)
          .cursor_pointer()
          .text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => {
            closeOverlay(props()?.overlay);
            openWardrobe();
            cx.notify();
          })
          .child(icon("shirt", 15))
          .child(div().flex_1().text_size(12.5).font_weight(500).child("Change your look…")),
      );
  }
}
