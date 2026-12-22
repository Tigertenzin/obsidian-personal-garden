# Personal Garden

An Obsidian plugin for tending a **private digital garden**: every note can carry a growth stage
(a tag like `#garden/Sapling🌱`), and the plugin draws your notes as a little garden, lists them,
and helps you grow the ones that need work. It isn't for publishing a website. It's for keeping
track of the thoughts in your vault that still need developing.

> **Status:** 0.2.0, beta. Install with [BRAT](https://github.com/TfTHacker/obsidian42-brat):
> *Add beta plugin* → `Tigertenzin/obsidian-personal-garden`.

## Growth stages

Statuses are ordinary tags in a note's frontmatter `tags`. The defaults:

| Status | Tag | Meaning |
|---|---|---|
| Sapling | `garden/Sapling🌱` | A fledgling idea, often just a title |
| Sprout | `garden/Sprout🌷` | Cohesive, but can be expanded |
| Thriving | `garden/Thriving🌺` | A blooming permanent note |
| Withered | `garden/Withered🥀` | Replaced or no longer makes sense; kept for history |
| Pruning | `garden/Pruning🔪` | Needs condensing and revising |
| Stone | `garden/Stone🪨` | Extracted from elsewhere (highlights…); growth is irrelevant |
| Toolbox | `garden/Toolbox🧰` | Changes but doesn't "grow": how-tos and tools |
| Grove | `garden/Grove🦉` | Overview and navigation notes (not drawn in the garden by default) |

Matching ignores case and emoji, so `#garden/sapling` counts as a sapling too. Names, tags,
images, emoji and where each stage can move on to are all editable in settings. Defaults:
Sapling → Sprout → Thriving; Pruning can be *revised* into Sapling, Sprout or Thriving; Withered
can be *revived* as a Sapling or sent to Pruning.

Icons (Settings → Garden → Icons): each status's own image from your vault (pixel art is drawn
crisp; without one, its emoji is used), the built-in **line art** set (a sapling, a tulip bud, a
five-petal bloom, a wilted stem, a pruned plant, two rocks, a toolbox, three pines, and a bare
mound of soil for unplanted notes, all drawn for this plugin), or each status's **emoji**.

## Features

- **The garden** (ribbon flower icon, or *Open the garden*): every note drawn as its status icon,
  laid out in a diamond (isometric or flat), on the page's own background (or a checkered grass
  ground, a setting). Hover for the name,
  status and folder (Ctrl/Cmd-hover for a page preview), click (on a touch screen: tap to see its name, with a ring under the plant; tap again to open) to open in a new tab (or switch to
  its tab if it's already open, so no tab, pinned or not, is ever replaced), right-click to change the
  status. Hovering picks the plant nearest the pointer, so moving in any direction (diagonally
  too, with a trackpad on an iPad) never lands between plants or flickers; taps work the same way.
  Arrange scattered, by status, folder or date; reshuffle; zoom.
- **Status buttons** above the garden, one per stage with its count: click to show only that
  stage, shift-click to add more; with a folder, tag or search filter on, each shows
  matching/total. *Clear filters* appears whenever anything is filtered.
- **Display** (above the garden, folded by default; click it to unfold): icons (your images, line art or emoji), shape (isometric,
  diamond or square), spacing, zoom, grass ground.
- **Filter** and **Sort** (below the garden, right above the list they act on): search (name,
  folder, `#tag`), folders and tags (pick from suggestions; a note in any of them matches), quick
  filters (*Needs tending*, *Lonely saplings*, *Unplanted*…), include unplanted notes, hide instead
  of dim; sort and group the list, arrange the garden, reshuffle. Each row has its own reset
  button and folds with its chevron (showing a short summary instead), and everything is
  remembered after closing the garden (on each device separately: filters, sorting, zoom
  and folded rows aren't synced, so the phone and the desktop each keep their own). Zoom with the wheel, a trackpad
  pinch or a two-finger pinch; the garden stays centred (no panning), and its box grows taller
  with it until the garden reaches the left and right edges. Click the zoom badge to fit
  it again.
- **The list** under the garden: sortable by status, name, folder, links, modified or created,
  optionally grouped by status or folder. Right-click a note to change its status (clicking or tapping its icon does nothing, so a status is never changed by accident).
- **The sidebar** (*Open the garden sidebar*): the current note's stage, big buttons for the
  stages it moves on to, and a strip of every status in the same order (current one outlined).
  It follows the focused tab of the main area: for a page that isn't a note (the graph, the
  garden page, another plugin's page) it says so, with no buttons. Below that, *Open the garden*,
  and a "to tend" list: *Oldest* (longest untouched), *Recent* (most recently modified) or
  *Random* (click it again for another handful), of saplings, sprouts and/or notes to prune
  (toggle each; saplings and pruning to start), 10 at a time with *Show 10 more*.
- **One command to change a status** (*Change this note’s garden status…*): every status in the same order
  every time (the order in settings), numbered so 1–9 picks one. The current status is marked,
  the stages this note moves on to are tagged (*Grow*, *Revise*, *Revive*, or *Plant* for a note
  without one), and the first of them is preselected, so Enter grows the note. Right-click menus
  (file explorer, garden, list) and the status bar use the same list; select several notes in the
  file explorer to set them all at once.
- **Watched folders**: notes in these folders should always have a status. New notes there (and
  notes moved in) are planted automatically; *Find notes missing a garden status* lists the ones
  without, to plant in bulk (its *Show in garden* button shows them on the garden page instead). Existing notes are never planted on their own. How it works (no
  polling, only Obsidian's vault events):
  - creating a note starts a short timer (2.5 s by default); every edit to the note restarts it,
    so the status is added only once the note has been quiet, after any template has finished.
    A status the template sets is kept;
  - after planting, the note is watched for a minute: if a late template rewrites the
    frontmatter and drops the status, it's planted again;
  - at startup, notes created while Obsidian was closed (synced from a phone, say) are planted:
    watched-folder notes without a status created since Obsidian last ran on that device. More
    than 50 at once (a restored backup, a new device) are only reported, not planted.
- **Tending**: *Tend a random sapling* and *Tend the longest-untouched sapling* open one for you.
- **Code block**: put a small garden in any note:

  ````
  ```garden
  status: sapling, sprout, thriving
  folder: 07 - Reading
  arrange: status
  ```
  ````

  Options: `status` (ids or names, plus `unplanted`), `folder`, `tag`, `arrange`
  (random/status/folder/modified/created), `size` (tile width in px), `legend: false`.

## How a status is written

Changing a status rewrites the frontmatter `tags` list: any status tag is replaced in place,
other tags are left alone. Inline `#garden/...` tags in the body are never edited. When a note's
frontmatter has a status, that one wins over any inline status tags (so a legend note that lists
every status keeps its own).

## Development

```
npm install
npm test          # unit tests (vitest)
npm run build     # main.js
npm run install-plugin -- /path/to/vault
```

Releases: bump `manifest.json`, `package.json` and `versions.json`, then push a tag with the
version number (e.g. `0.1.1`); the workflow builds and attaches the files.
