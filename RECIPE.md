# Herdr Town

Your Herdr window becomes a small pixel-art office campus seen from above. Every
space is a room, every tab is a desk in it, and every agent is a person: at their
desk while working, beside it with a raised hand when they need you, out in the
town square when idle. You walk around as your own avatar; walk up to a desk and
that tab's terminals open beside the map. Sub-agents stand next to the agent that
started them as smaller helpers.

![Herdr Town](preview.png)

## What you see

Top to bottom, left to right (sizes at zoom 1):

- **Top strip** (40 px, drags the window, no system title bar; macOS traffic
  lights at 14,13): "Herdr Town" with a small icon, a breadcrumb of where you
  stand (room › desk), and on the right the faces of the people in town, an
  online count and the local time with a sun or moon.
- **Body**, a row:
  - **The town** (weight 3, min 360): the map. A campus of rooms on a grid of
    lots with 3-tile cobblestone streets, street lamps, benches and planters; a
    town square at the bottom with a fountain, benches, flower beds, a coffee
    kiosk, a lounge corner, a noticeboard ("+ New room"), a pond with ducks, an
    arcade cabinet, parasol tables and a sleeping cat; a forest belt around it
    all. Rooms are themed by a hash of the space id: Studio (wood, cream
    walls), Lab (blue tiles, server rack), Garden (green carpet, plants), Loft
    (dark wood, brick, bookshelves), Café (checker tiles, pink walls). Each room
    has a banner with the space name, branch and its most urgent status, a
    whiteboard with the branch name, windows, decor, and one desk pod per tab
    plus a free "New desk" pod. Tiles are 32 px by default (zoom steps 20, 24,
    28, 32, 40, 48); every sprite is a crisp rect-only pixel SVG.
    Over the map (fixed, the HUD): up to 4 live terminal cards (208×124) at the
    top centre for agents within 3 tiles of you; a minimap (200 px wide) top
    right; a toast top left naming the room you walked into; chips on the edges
    pointing at agents out of view who need you or just finished; a prompt pill
    bottom centre saying what X does; zoom +/− bottom right, with a "back to
    you" target button above them while you have dragged the map away; a "?"
    button bottom left that opens the keys card (shown on first run).
  - **The desk panel** (weight 1.5, min 380, padding 10, gap 8): a 40 px header
    with the faces of the agents at this desk, "At ‘tab’ · space", Talk and
    Leave; under it the shown tab's panes as rounded cards (radius 14, 1 px
    border, 2 px accent border on focus) with Herdr's `pane` header (30 px).
  - **People** (280 px, 240–420): tabs People | Activity. People lists you,
    then Needs you / Just finished / Working / Idle groups (face, status dot,
    name, "status · space › tab"); hovering a row shows Locate and Talk.
    Under an agent that started others, a strip of small pills names its team
    (status dot + name; a click walks you there); a stuck helper is also a row
    of its own under Needs you ("↳ review · needs you · helping Claude Code").
    Activity lists status changes ("Codex needs you · api-server › tests",
    relative time) and the hand-offs between a lead and its team.
- **Bottom bar** (64 px, drags the window): on the left you (face with presence
  dot, name, presence with a chevron); in the middle Town, Reactions, Minimap,
  **New agent** (primary), New room, the desk panel and People toggles; on the
  right chips "N need you" (pulsing; stuck helpers count), "N done", "N working", a daylight toggle
  and Leave the town. On Linux and Windows it also draws minimize, maximize and
  close.

Colours come from the layout's own theme `herdr-town`: background `#1b1e36`,
canvas `#14172b`, chrome `#1f2341`, accent `#7c83f7`, working `#ffc861`,
blocked `#ff6b81`, done `#3ddc97`, idle `#8f95c2`. UI font Geist.

## How it behaves

- **Agent statuses** (agents walk between spots along real paths, ~180 ms a
  step; they appear in place on first load and fade in or out when they come or
  go):
  - working: seated at their desk, typing bob, flickering monitor, a bubble
    with animated dots.
  - blocked: standing beside the desk with a raised hand, a bouncing red "!",
    a pulsing red ring on the floor, a red name tag; their room's banner and
    minimap border pulse red; an edge chip points at them when out of view.
  - done: standing beside the desk waving, a green ✓, twinkling sparkles.
    Becomes idle once someone looks at it (Herdr's own rule).
  - idle: walks out to a hangout spot in the square (bench, sofa, kiosk queue,
    fountain edge, arcade) with a "z" or ☕ bubble; their desk shows an empty
    chair and a sticky note.
- **Sub-agents** (terminals an agent started with `hc run`, live, without a pane
  of their own): smaller people (0.74×) standing 1–4 tiles from their parent,
  following it when it moves; error/blocked raise a hand, done shows as idle.
  Their tags show only when they need you or you are near ("↳ name"). Up to 6
  per parent, 24 in town, 3 levels deep.
- **Teams and letters**: whoever started someone is its lead (a helper's
  parent; for an agent with a desk of its own, its terminal's parent, when
  that one is in town). What passes between them is read from status changes
  and drawn as a small letter gliding from one to the other (520–1500 ms by
  distance, a little bob, then a fade): a new arrival or a new turn (idle or
  done → working) is a task going out from the lead (white letter, indigo
  seal; several at once leave 150 ms apart); the end of a turn (working →
  idle or done) is a report coming back (green letter with a check); blocked
  is a call for help (red letter with a "!"), and the helper raises a hand. A
  blocked one that starts working again sends nothing (someone answered it).
  Each hand-off is also a line in the activity feed ("scout reported back to
  Claude Code"). At most 16 letters in the air.
- **You**: arrows or WASD walk (Shift runs), click walks there by pathfinding,
  walk frames per step. A click on a desk walks up and talks; a click on a room
  banner selects the space and walks to its door. Standing in a desk pod
  lights it up and the desk panel shows that tab.
- **Looking around**: press and drag the map, or scroll with two fingers, to
  move the camera without walking (it stops at the map's edge). Walking with
  the keys, C, the target button, N, the minimap or an edge chip bring the
  camera back to you, gliding; a click on the map while looking away walks
  there and keeps the view.
- **Keys** in the town: X / Enter / Space use what glows (talk at a desk,
  "New agent" at a free desk, "+ New room" at the noticeboard, ☕ at the kiosk,
  🎉 at the fountain, day/night at the arcade); N goes to the next agent who
  needs you (else one that's done); M minimap; 1–6 reactions (👋 ❤️ 🎉 👍 😂 ☕,
  3.2 s over your head); + − 0 zoom (also Ctrl/Cmd + scroll, pinch); C camera
  back to you; ? or H the keys card; Esc closes it, else stops walking.
- **Interactables** glow with a pulsing gold outline when you are next to them;
  the prompt pill names what X does.
- **HUD cards** show the last lines of each nearby agent's terminal (`hc read`,
  every 2 s, only while shown and the window is visible); click one to walk up
  and talk. The minimap shows streets, rooms (border = most urgent status),
  everyone as dots, you, and the camera's view; click it to walk there.
- **Daylight** follows the local clock (dawn 6–8, dusk 17–19, night 19–6 with
  glowing lamps, lit windows and fireflies; drifting cloud shadows, butterflies
  and ducks by day). The bar's toggle and the arcade switch auto → day → night.
- **You, personalised**: click your face to open the wardrobe (skin, hair,
  shirt, name, randomize); the chevron sets available / focusing / away. Your name
  starts as your account's first name.
- Window title "Herdr Town"; the macOS Dock badge shows how many agents need you.

## Built from

- `layouts/herdr-town.json`: a root column (`titlebar: none`,
  `traffic_lights: [14, 13]`, theme `herdr-town`, ui_font Geist,
  terminal_padding [12, 10]) of: block `top` (40 px, `window_drag`); row `body`
  (1 px `border` divider) of block `town` (weight 3, min 360), column `call`
  (weight 1.5, min 380, not resizable) holding block `call-head` (40 px) and
  block `main` (`{ "tab": "active" }` with the pane frame above), block
  `people` (280 px, 240–420); block `bar` (64 px, `window_drag`).
  `preview: layouts/herdr-town.svg`.
- `themes/herdr-town.json`: the layout's own theme (named like the layout).
- `mods/herdr-town/` (one mod, `place: none`, `focusable: true`); `main.js`
  routes by `props().role`: `town` (town.js + world.js, rooms.js, npcs.js,
  life.js, layers.js, ambient.js, hud.js), `top`, `bar`, `call` (chrome.js),
  `people` (people.js), and overlay roles `wardrobe` (dialog 460×440),
  `presence` and `emotes` (popups) opened with
  `openOverlay({ mod: "herdr-town", props: { role } })`.
- Shipped mod used: `pane` (the pane header).
- `herdr` functions: spaces, agents, terminals, panes, layout, theme, settings,
  window, shared / setShared, props, run, openOverlay / closeOverlay,
  nextCommand, setAgentOrder, setWindowTitle, setBadge, exec, hc, checking,
  appHome, home. Commands: agent.focus, terminal.peek, space.select, space.new,
  tab.select, pane.focus, layout.show / hide / toggle, layout.switch (`main`,
  to leave). New agent opens Herdr's shipped `new-menu` mod as a popup
  (`openOverlay({ mod: "new-menu", kind: "popup" })`).
- Shared state (all `herdr-town.*`): name, look, presence, daylight, emote,
  goto, focus, cmd, minimap, feed. Per-copy prefs in localStorage.
- **Programs it runs**: `id -F` once (your name; falls back to the home folder's
  name where it doesn't exist) and `hc read <agent> --lines 30` for the HUD
  cards. It reads its own `sprites/` folder once at start. No network.
- Art: 148 original rect-only pixel SVGs in `sprites/` (16 sprite px = 1 tile,
  ink outline `#231d33`, light from top left) and 33 stroke icons in `icons/`.

## Watch out

- Pointer positions and `on_size_change` sizes are window px; everything the
  town draws is written px. Divide by `settings().zoom` before mixing them, or
  clicks land on the wrong tile at any zoom but 1. The zoom can change without
  a resize: recompute the size on render.
- One redraw redraws the whole window. Cull everything outside the view + 3
  tiles, keep the static ground in a retained nested View, animate with
  `.transition`, `.loop` and `.frames`, and only run a step timer while
  someone is walking. Pause polling while `window()?.visible === false`.
- A press on the map is a click only on release and only if it moved less
  than 6 px; otherwise it is a drag. Use `on_window_mouse_move` /
  `on_window_mouse_up` so a drag survives leaving the block, and cancel on a
  move that reports no left button (released outside the window).
- Never `setShared` from a plain render path (every mod re-renders: loops).
  The town copy alone writes the activity feed.
- `herdr-app check` renders a mod with no props, so it never runs the town's
  render; test the roles with a harness that renders them.
- Claude Code's own built-in sub-agents run inside its process and are not
  terminals: they don't appear. Only `hc run` children do.
- A mod sees statuses, not what agents send each other (`hc send`, the notes
  herdr-core passes to a parent). The letters are drawn from status changes;
  don't present them as the messages themselves. Nothing flies on the first
  look at the town: only changes seen after it are news.
- A status change of an agent that has a lead is one feed line (the hand-off),
  not two (the hand-off and the bare status change).
- The world is planned again from spaces and tabs whenever they change; wait
  for the new plan before placing agents in it (a render with the old world
  and the new list puts people in the wrong rooms).
- Sprite and icon paths are `mods/herdr-town/...` relative to the Herdr home;
  renaming the folder means renaming those paths, the overlay `mod` names and
  the `herdr-town.*` shared keys.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/herdr-town` prints check passed and
  `layout.switch {name: "herdr-town"}` shows the town with no errors in
  `herdr-app status`.
- Each space is a room with one desk per tab plus a free one; a new tab adds
  a desk, a new space a room.
- An agent reporting working sits at its desk; blocked stands with a raised
  hand and a red "!", and N walks you to it; done waves with a ✓; idle walks
  out to the square.
- Walking into a desk pod shows that tab in the desk panel; X there puts the
  keyboard in its terminal.
- Dragging the map moves the camera without moving you; C brings it back.
- At app zoom 1.5 a click walks to the tile under the pointer.
- An agent's `hc run` child appears next to it as a smaller person and goes
  when it ends. A letter flies from the lead to it when it starts, back when
  it finishes, and a red one when it is stuck; the People list shows it under
  its lead and the "need you" count goes up while it is stuck.
- Night (or the arcade) turns on lamps, lit windows and fireflies.
