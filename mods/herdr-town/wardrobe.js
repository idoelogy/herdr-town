// The wardrobe: pick your avatar's skin, hair and shirt and your name.
// Opened as a dialog (role "wardrobe"); Save writes shared "herdr-town.look" and
// "herdr-town.name", which the town, the toolbar and the people list all read.

import { div, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, props, closeOverlay, setShared, shared } from "herdr";
import { SKIN, HAIR, SHIRT, FLOORS, SPRITES, avatar, myLooks, myName, darken } from "./kit.js";
import { icon, alpha, pill } from "./chrome.js";

const DIRS = ["down", "left", "up", "right"];
const BOB = [1500, 1700, 1600, 1800];
const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
const same = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();

export default class Wardrobe {
  init(_p, cx) {
    this.look = { ...myLooks() };
    this.focused = false;
    const n = shared("herdr-town.name");
    this.input = InputState.new({ placeholder: myName(), value: typeof n === "string" ? n : myName() });
    this.input.on("submit", () => this.save());
    this.input.on("focus", (_e, cx) => {
      this.focused = true;
      cx.notify();
    });
    this.input.on("blur", (_e, cx) => {
      this.focused = false;
      cx.notify();
    });
    this.handle = cx.focus_handle();
  }

  save() {
    const name = (this.input.value() ?? "").trim().slice(0, 24);
    setShared("herdr-town.look", { skin: this.look.skin, hair: this.look.hair, shirt: this.look.shirt });
    if (name !== (shared("herdr-town.name") ?? "")) setShared("herdr-town.name", name);
    closeOverlay(props()?.overlay);
  }

  randomize() {
    this.look = { skin: pickOne(SKIN), hair: pickOne(HAIR), shirt: pickOne(SHIRT) };
  }

  stage(t) {
    const floor = FLOORS[0];
    const sprite = (name, w, h) => image(`${SPRITES}/${name}.svg`).absolute().w(w).h(h);
    return div()
      .relative()
      .flex_none()
      .w_full()
      .h(138)
      .rounded(14)
      .border(1)
      .border_color(t.border)
      // a little room: wall cap, wall, baseboard, wood floor
      .child(
        v_flex()
          .absolute()
          .left(0)
          .top(0)
          .size_full()
          .child(div().flex_none().w_full().h(6).rounded_t(13).bg("#3c3557"))
          .child(div().flex_none().w_full().h(34).bg("#f1e6d0"))
          .child(div().flex_none().w_full().h(4).bg("#b49870"))
          .children(
            [0, 1, 2, 3].map((i) =>
              div()
                .flex_none()
                .w_full()
                .h(i === 3 ? 22 : 23)
                .bg(i % 2 ? floor[1] : floor[0])
                .when(i > 0, (el) => el.border_t(1).border_color(floor[2]))
                .when(i === 3, (el) => el.rounded_b(13)),
            ),
          ),
      )
      .child(sprite("window", 48, 28).left(70).top(8))
      .child(sprite("clock", 20, 20).right(76).top(12))
      .child(sprite("plant", 32, 48).left(8).bottom(6))
      .child(sprite("plant", 32, 48).right(8).bottom(6))
      .child(
        h_flex()
          .absolute()
          .left(0)
          .top(0)
          .size_full()
          .px(50)
          .pb(10)
          .items_end()
          .justify_between()
          .children(
            DIRS.map((d, i) =>
              div()
                .relative()
                .w(64)
                .h(82)
                .child(div().absolute().left(0).top(0).loop("top", { from: 2, to: 0, period: BOB[i] }).child(avatar(`wd-${d}`, this.look, d, 64))),
            ),
          ),
      );
  }

  swatches(t, label, key, colors) {
    return h_flex()
      .gap(10)
      .items_center()
      .child(div().flex_none().w(46).text_size(11.5).font_weight(600).text_color(t.dim).child(label))
      .child(
        h_flex()
          .flex_1()
          .gap(6)
          .items_center()
          .children(
            colors.map((c, i) => {
              const on = same(this.look[key], c);
              return div()
                .id(`sw-${key}-${i}`)
                .flex_none()
                .size(26)
                .rounded(13)
                .flex()
                .items_center()
                .justify_center()
                .cursor_pointer()
                .border(2)
                .border_color(on ? t.accent : "#00000000")
                .hover((s) => s.border_color(on ? t.accent : alpha(t.accent, 0.45)))
                .on_click((_e, cx) => {
                  this.look = { ...this.look, [key]: c };
                  cx.notify();
                })
                .child(div().size(on ? 16 : 20).rounded(10).bg(c).border(1).border_color(darken(c, 0.7)));
            }),
          ),
      );
  }

  render(_cx) {
    const t = theme();
    const overlay = props()?.overlay;
    return v_flex()
      .id("wardrobe")
      .track_focus(this.handle)
      .size_full()
      .p(18)
      .gap(12)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .items_center()
          .gap(8)
          .child(div().size(26).rounded(8).bg(alpha(t.accent, 0.18)).text_color(t.accent).flex().items_center().justify_center().child(icon("shirt", 15)))
          .child(
            v_flex()
              .flex_1()
              .child(div().text_size(15).font_weight(700).child("Wardrobe"))
              .child(div().text_size(11.5).text_color(t.dim).child("How you look and what the town calls you")),
          )
          .child(pill(t, "wd-x", "x", null, () => closeOverlay(overlay), { h: 28, iconSize: 14, ghost: true, tip: "Close · Esc" })),
      )
      .child(this.stage(t))
      .child(
        v_flex()
          .gap(8)
          .child(this.swatches(t, "Skin", "skin", SKIN))
          .child(this.swatches(t, "Hair", "hair", HAIR))
          .child(this.swatches(t, "Shirt", "shirt", SHIRT)),
      )
      .child(
        h_flex()
          .gap(10)
          .items_center()
          .child(div().flex_none().w(46).text_size(11.5).font_weight(600).text_color(t.dim).child("Name"))
          .child(
            Input.new(this.input)
              .flex_1()
              .h(34)
              .px(10)
              .rounded(9)
              .border_1()
              .border_color(this.focused ? t.accent : t.input)
              .bg(t.background)
              .text_size(13)
              .text_color(t.foreground),
          ),
      )
      .child(div().flex_1())
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .child(
            pill(
              t,
              "wd-random",
              "shuffle",
              "Randomize",
              () => {
                this.randomize();
              },
              { h: 34, iconSize: 15, tip: "Try a random look" },
            ),
          )
          .child(div().flex_1())
          .child(pill(t, "wd-close", "x", "Close", () => closeOverlay(overlay), { h: 34, icon: false, tip: "Close without saving · Esc" }))
          .child(pill(t, "wd-save", "sparkles", "Save", () => this.save(), { h: 34, iconSize: 15, primary: true, tip: "Wear it · Enter" })),
      );
  }
}
