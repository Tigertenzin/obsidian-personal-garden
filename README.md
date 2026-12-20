# Personal Garden

An Obsidian plugin for tending a **private digital garden**: every note can carry a growth stage
(a tag like `#garden/Sapling🌱`), and the plugin draws your notes as a little garden, lists them,
and helps you grow the ones that need work. It isn't for publishing a website. It's for keeping
track of the thoughts in your vault that still need developing.

> **Status:** 0.1.0, first beta. Install with [BRAT](https://github.com/TfTHacker/obsidian42-brat):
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
images, emoji and the growth path (Sapling → Sprout → Thriving, Pruning → Thriving) are all
editable in settings. Each status can use an image from your vault (pixel art is drawn crisp);
without one, its emoji is used.

## Features

- **The garden** (ribbon flower icon, or *Open the garden*): every note drawn on a diamond of
  ground tiles, isometric or flat. Hover for the name (Ctrl/Cmd-hover for a page preview), click
  to open, right-click to change the status. Arrange scattered, by status, folder or date;
  reshuffle; zoom.
- **Filters** like the graph view: status chips (click = only this, shift-click = add), folder,
  tag, text search (`#tag` works in the search box too), and presets (*Needs tending*, *Lonely
  saplings*, *Unplanted*…). Notes that don't match are dimmed, or hidden with the eye button.
- **The list** under the garden: sortable by status, name, folder, links, modified or created,
  optionally grouped by status or folder. Click the icon to change a note's status.
- **The sidebar** (*Open the garden sidebar*): the current note's stage with one-click actions
  (Grow, Wither, Prune, Stone, Toolbox), garden counts, and a "to tend" list of the
  longest-untouched saplings and notes to prune (or a random handful).
- **Change status** (*Change garden status of current note…*): grow one stage, wither, prune,
  turn to stone, put in the toolbox, or any other status. Also direct commands for each, the
  status bar item, and the file explorer's right-click menu (works on several notes at once).
- **Watched folders**: notes in these folders should always have a status. New notes there (and
  notes moved in) are planted automatically after a short delay, so templates finish first and a
  status a template sets is kept. *Find notes missing a garden status* lists the ones without, to
  plant in bulk.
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
