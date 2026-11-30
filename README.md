<h1 align="center">Herdr Town</h1>

<p align="center">
  <b>Your coding agents, as people in a little pixel-art office.</b><br>
  A layout for the <a href="https://herdr.dev">Herdr</a> app: spaces are rooms, tabs are desks,
  agents are the people working at them, and you walk around as your own avatar.
</p>

<p align="center">
  <img src="media/hero.png" alt="Herdr Town: an office room with agents at their desks, live terminal cards over the map, the desk's terminal on the right and the people list" width="100%">
</p>

You run a handful of agents at once. Some are working, one is stuck on a
question, another finished ten minutes ago and nobody noticed. Herdr Town turns
that into a place you can glance at: the one who needs you is standing by their
desk with a raised hand, the ones who are done are waving, and the idle ones have
wandered off to the square for a coffee. Walk up to a desk and that tab's
terminal opens right beside the map.

<p align="center">
  <img src="media/walk.gif" alt="The avatar walks out of a room, down the street between the rooms and into the town square" width="100%">
</p>

## A town that shows what your agents are doing

| | |
|---|---|
| **Working** | at their desk, typing, a little bubble of dots over their head |
| **Needs you** | standing beside the desk with a raised hand, a red **!** and a pulsing ring on the floor; their room's banner pulses too |
| **Just finished** | waving beside the desk, a green ✓ and some sparkles |
| **Idle** | out in the town square: on a bench, on the sofa, at the coffee kiosk |

<p align="center">
  <img src="media/helpers.png" alt="Close-up: an agent at the auth desk with three smaller helpers around it, one raising a hand; a Codex agent with a red exclamation mark; a Claude Code agent waving with a check mark" width="100%">
</p>

**Sub-agents show up too.** When an agent starts helpers with `hc run`, they
stand around its desk as smaller people and follow it when it moves. Above, the
agent at *auth* has three: *scout* and *tester* are busy, *review* is waiting for
you.

## Agents that manage agents

One agent can run a whole team: start helpers, hand each a task, wait for their
reports and step in when one is stuck. The town shows that as it happens. A
letter flies from the lead to each helper it sends off, a green one flies back
when a helper reports, and a red one when a helper gets stuck (it raises a hand
too, and counts as needing you). The People list shows every team under its
lead, and the Activity tab logs each hand-off. Helpers can have helpers of
their own, three levels deep.

<p align="center">
  <img src="media/delegation.gif" alt="A lead agent at its desk starts three helpers: letters fly from the lead to each helper, a green letter comes back when one reports, a red one when a helper gets stuck and raises a hand" width="100%">
</p>

<p align="center">
  <img src="media/team.png" alt="The People list with a stuck helper under Needs you and the team as small pills under its lead; the bottom bar counts four who need you" width="100%">
</p>

The letters are drawn from what the town can see, the helpers' status changes.
It does not read what agents send each other.

## Walk up and talk

Arrow keys or WASD walk, a click walks there. Stand at a desk and the desk
panel shows that tab's terminal; press **X** to put the keyboard in it. Up to
four live terminal cards float over the map for whoever is standing near you,
so you can read what three agents are doing without opening anything.

**N** walks you to the next agent that needs you. Chips on the edge of the view
point at anyone out of sight who is waiting or done, and the minimap shows every
room with its most urgent status.

<p align="center">
  <img src="media/needs-you.png" alt="At night, standing next to an agent that needs you: its terminal card says it needs a GPU node, chips on the left edge point at other agents, the minimap shows the whole town" width="100%">
</p>

## The whole campus

Every space gets its own room, laid out on streets around a town square with a
fountain, a coffee kiosk, a lounge, a pond with ducks and an arcade cabinet.
Rooms come in five styles (Studio, Lab, Garden, Loft, Café), each with a
whiteboard that shows the branch you're on. A new tab adds a desk, a new space
adds a room.

<p align="center">
  <img src="media/campus.png" alt="The whole campus from above: six rooms on cobblestone streets and the town square at the bottom" width="100%">
</p>

Drag the map (or scroll with two fingers) to look around without walking;
**C** brings the camera back to you.

## Day and night

The town follows your clock: warm mornings, pink evenings, and at night the
street lamps and windows light up and fireflies come out.

<p align="center">
  <img src="media/night.png" alt="The town square at night: glowing street lamps, lit windows, fireflies, agents resting on benches" width="100%">
</p>

## The little things

<table>
  <tr>
    <td width="55%"><img src="media/panel-wardrobe.png" alt="The wardrobe: your avatar from four sides, skin, hair and shirt colours, your name, Randomize and Save"></td>
    <td><img src="media/panel-activity.png" alt="The Activity tab: who finished and who needs you, with how long ago"></td>
  </tr>
  <tr>
    <td><b>Wardrobe.</b> Click your face in the bottom bar to pick your skin, hair and shirt, and the name under your avatar.</td>
    <td><b>Activity.</b> Every time an agent finishes or starts waiting for you, it shows up here.</td>
  </tr>
  <tr>
    <td><img src="media/panel-presence.png" alt="Your status: Available, Focusing or Away"></td>
    <td><img src="media/panel-keys.png" alt="The keys card"></td>
  </tr>
  <tr>
    <td><b>Your status.</b> Available, Focusing or Away, as a dot next to your name.</td>
    <td><b>Keys.</b> Press <b>?</b> any time to see them all.</td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="media/panel-reactions.png" alt="Reactions: wave, heart, party, thumbs up, laugh, coffee" width="60%"><br><b>Reactions.</b> Press 1–6 and the emoji pops up over your head.</td>
  </tr>
</table>

## Install

Ask the agent working in your Herdr app:

> Add herdr.dev/layouts/idoelogy/herdr-town

Or copy it by hand into your Herdr home (`~/.config/herdr-app`):

```sh
cp layouts/herdr-town.json layouts/herdr-town.svg ~/.config/herdr-app/layouts/
cp themes/herdr-town.json ~/.config/herdr-app/themes/
cp -R mods/herdr-town ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/herdr-town
herdr-app do layout.switch --name herdr-town
```

`ctrl-shift-l` cycles through your layouts, and the exit button in the bottom
bar takes you back to Herdr's own.

## Keys

| Key | |
|---|---|
| ↑ ↓ ← → or W A S D | walk (hold Shift to run) |
| Click | walk there |
| Drag, two-finger scroll | look around |
| C | camera back to you |
| X, Enter, Space | talk to whoever is at the desk, or use what glows |
| N | go to the next agent who needs you |
| M | minimap on / off |
| 1 – 6 | reactions: 👋 ❤️ 🎉 👍 😂 ☕ |
| + − 0 | zoom in, out, reset |
| ? | all the keys |

Click your face in the bottom bar to change your look and name, and the arrow
next to it to set yourself available, focusing or away.

## What it does on your machine

- It runs `id -F` once, to start you off with your first name.
- For the terminal cards it runs `hc read` on the agents standing near you,
  every 2 seconds, only while those cards are on screen and the window is
  visible.
- It reads its own `sprites/` folder.
- It doesn't use the network.

## Made with

Herdr mods are small JavaScript programs that describe native GPU UI. All 148
sprites are original pixel art, drawn as plain SVG rectangles. `RECIPE.md`
describes the whole layout, so you (or your agent) can rebuild it or bend it
into something else.

## License

MIT
