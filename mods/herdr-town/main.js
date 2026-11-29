// Herdr Town: spaces are rooms, tabs are desks and agents sit at them; you
// walk around as a pixel avatar and the desk you stand at opens beside the map.
// The layout (and the overlays this mod opens) give each copy props { role }:
//   town      the map (arrow keys / WASD / click to walk, X or Enter to talk)
//   people    everyone in town, plus the Activity feed
//   top       the title strip (where you are, who's online, the time)
//   bar       the toolbar (you, Town, reactions, New agent, panels, Leave)
//   call      the strip over the terminals: whose desk you're at
//   wardrobe  dialog: your look and name
//   emotes    popup: reactions
//   presence  popup: Available / Focusing / Away
// Overlays also get props().overlay, their id for closeOverlay().

import { View, div } from "gpui-kit";
import { props } from "herdr";
import Town from "./town.js";
import People from "./people.js";
import { Top, Bar, Call } from "./chrome.js";
import Wardrobe from "./wardrobe.js";
import { Emotes, Presence } from "./popups.js";

const ROLES = {
  town: Town,
  people: People,
  top: Top,
  bar: Bar,
  call: Call,
  wardrobe: Wardrobe,
  emotes: Emotes,
  presence: Presence,
};

export default class HerdrTown extends View {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    const R = ROLES[pr.role];
    this.role = R ? new R() : null;
    this.role?.init?.(pr, cx);
  }

  render(cx) {
    if (!this.role) return div().child(`herdr-town: no role "${props()?.role}"`);
    return this.role.render(cx);
  }

  async close(cx) {
    await this.role?.close?.(cx);
  }
}
