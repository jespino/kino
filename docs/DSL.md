# The Kino language

A `.kino` file describes a video as a **sequence of scene states**. You declare
widgets, then change them step by step. The engine animates every change for
you: it matches what's on screen before and after each step and morphs between
the two ("magic move").

```kino
video { size: (1280, 720), fps: 30, theme: dark }

frame "start" {
  s: struct at (100, 200) { title: "s", fields: { ptr: "•", len: 0, cap: 4 } }
  data: array at right-of(s, 120) { capacity: 4 }
  s.ptr -> data[0]
}

step "append" (800ms, ease-out) {
  data.push(1)
  s.len = 1
}
```

## File structure

| Item | Meaning |
|---|---|
| `video { ... }` | Global settings (any position in the file). |
| `frame ["name"] [(options)] { ... }` | A **fresh** scene: everything not declared here disappears. Widgets with the same name as in the previous scene morph into their new state. |
| `step ["name"] [(options)] { ... }` | **Changes** to the current scene (alias: `transition`). |
| `wait <duration>` | Hold the current picture. |
| `say "text" [(voice options)]` | Narration over the current picture (see [Narration](#narration-tts)). |
| `note "text"` | Speaker notes (inside frames and steps, alias `notes`): shown in the speaker view, never on the slide. See [Presenting](#presenting). |
| `voice { speaker: ..., ... }` | Change the default voice from here on. |
| `effect name { 0% { ... } 100% { ... } }` | A keyframed enter/exit effect (any position in the file). See [Custom effects and actions](#custom-effects-and-actions). |
| `action name { 0% { ... } 100% { ... } }` | A keyframed emphasis method every widget gets: `w.name()`. |

Each `frame`/`step` becomes a chapter in the player, named by its string, and
is followed by an automatic pause (`hold`).

### `video` settings

| Key | Default | |
|---|---|---|
| `size` | `(1280, 720)` | or `width`, `height` |
| `fps` | `30` | |
| `theme` | `neon` | `neon` (navy, cyan glows), `sketch` (hand-drawn on paper), `comic` (comic book: inked outlines, hard shadows, halftone dots), `blueprint` (engineering blueprint: blue paper, drafting grid, white line work), `whiteboard` (a marker doodle on a whiteboard), `pixel` (8-bit pixel art), `paper-cut` (layered cut paper with soft shadows), `dark`, `light`, or `{ base: sketch, accent: "#ff0", ... }` to override tokens. `render`/`check --theme <name>` and the studio's theme selector override it. |
| `background` | theme `bg` | color or theme token |
| `transition` | `700ms` | default step duration |
| `hold` | `900ms` | default pause after each step |
| `easing` | `ease-in-out` | default easing |
| `voice` | `{ speaker: Jasper }` | default narration voice, see below |
| `narrationHold` | `400ms` | pause after a step's narration ends |
| `padding` | theme's | space kept clear around every slide, e.g. for a template's header, footer or side bars: `40` (all sides), `[top, right, bottom, left]` (CSS-like, also `[v, h]` and `[top, h, bottom]`) or `{ top: 80, bottom: 60 }`. The picture is scaled down evenly to fit inside it, centered; themes can bring their own, `padding: 0` turns it off. See [Positioning](#positioning). |

### Step options

Write the options in parentheses, in any order: `step "x" (1s, back-out, fade, hold: 2s)`.

- **duration**: `500ms`, `1.2s`. A bare duration also works: `step 1s { ... }`.
- **easing**: `linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`, `back-out`, `back-in-out`, `spring`, `bounce`, `step`,
  `sine-in`, `sine-out`, `sine-in-out`, or a CSS-style curve `cubic-bezier(x1, y1, x2, y2)` (x1 and x2 within 0..1;
  y values outside 0..1 overshoot), e.g. `step (600ms, cubic-bezier(0.2, 0.8, 0.2, 1)) { ... }`.
- **kind**: `morph` (default: keyed interpolation), `fade` (crossfade the whole picture), `cut` (no animation),
  or a slide transition of the whole picture:
  - `wipe`: a moving edge reveals the next picture. `direction:` where the edge goes (default `right`).
  - `iris`: a growing shape from the center reveals it. `shape: circle` (default), `diamond`, `square` or `star`.
  - `slide`: the next picture slides in over the current one. `direction:` where it moves (default `left`, so it comes in from the right).
  - `push`: like `slide`, but it pushes the current picture out.
  - `zoom-in`: Prezi-style. The camera flies into `target:` (a widget of the current slide) and the
    next slide opens up out of it. Without a target it zooms into the middle.
  - `zoom-out`: the way back. The current slide shrinks into `target:` (a widget of the next slide)
    while the camera pulls back to show it.
- `hold: <dur>`: the pause after the step.
- `stagger: <dur>`: each statement starts this much after the one before (morph transitions only). See
  [Stagger](#stagger).

```kino
frame "Results" (wipe, 800ms) { ... }
frame "Q&A" (iris, 1s, shape: star) { ... }
frame "Part 2" (push, direction: up) { ... }
frame "Storage" (zoom-in, target: storage, 1.2s) { ... }   // fly into the `storage` box
frame "Overview" (zoom-out, target: storage) { ... }       // and back out of it
```

The first `frame` appears instantly unless it has options such as `(fade)` or `(600ms)`.

### `then`: sequential sub-steps

Statements inside a step animate **simultaneously**. Use `then` to split a step
into consecutive transitions, each with the step's duration and easing:

```kino
step "grow" {
  data2: array at (480, 470) { capacity: 8 }
then
  data2.copyFrom(data)
then
  ptr.to = data2[0]
}
```

## Statements

```kino
name: type [at <position>] [{ prop: value, ... }]   // declare (or replace) a widget
name.prop = value                                    // set a property
name[2] = value          name[1][3] = value          // set an indexed part (array cell, matrix cell, table row)
name.part = value                                    // widget-specific: struct fields (s.len = 3)
name { prop: value, other: value }                   // set several properties
name.method(args...)                                 // call a widget method
name[2].method(args...)                              // same as name.method(2, args...)
a.part -> b[0] [{ props }]                           // arrow between anchors (-->: dashed)
p: a.part -> b[0] [{ props }]                        // named arrow (so you can change it later)
note "Mention the 3x speedup."                       // speaker notes for this (sub)step
remove a, b                                          // delete widgets (they play their exit effect); a group goes with its members, arrows with what they point at
say "Some narration" [(speaker: Luna)]               // spoken while this (sub)step animates
then                                                 // (steps only) start a new sub-step
```

Statements are separated by newlines or `;`. Comments are `// ...`, `/* ... */`, or `# ...` (hash followed by a space).

## Values

| Syntax | Value |
|---|---|
| `42`, `-3.5`, `0xFF`, `0b1010_0001` | number (hex and binary too; `_` separates digits) |
| `"text"`, `'text'` | string (`\n` for newline) |
| `` `multi-line` `` | raw multi-line string, common indentation removed (great for code) |
| `#7aa2f7` | color (also any CSS color as a string, or theme tokens: `accent`, `good`, ...) |
| `500ms`, `2s` | duration |
| `true`, `false`, `_` / `null` | booleans / empty |
| `[1, 2, 3]` | list |
| `{ a: 1, b: "x" }` | object (ordered) |
| `(100, 200)` | point |
| `data[0]`, `s.len`, `todo` | reference to a widget or a part of it |
| `below(s, 40)` | function value (used for positions) |

**Bare words.** A bare identifier is a reference, but if the property expects
text it means the word itself. So `color: warn`, `font: mono`, `origin: center`
and `fields: [ptr, len, cap]` all work without quotes.

## Text styles

Text in `label`, `box`, `list` items and `callout` can mix styles, Markdown-like:

| Write | Shows |
|---|---|
| `**bold**` | bold |
| `*italic*` | slanted |
| `` `code` `` | code font on a small chip |
| `{good: text}` | text in a color: a theme color (`accent`, `bad`, ...) or `#hex` |

```kino
t: label { text: "Latency is **down** by {good: 40%} after `zstd`" }
```

Text without markup is unchanged; `*` between words or digits (`2*3`) stays as written.

## Positioning

Every non-overlay widget has `at` and `origin`:

- `at (x, y)`: put the widget's `origin` point at (x, y). The default origin is
  `top-left`. Others: `top`, `top-right`, `left`, `center`, `right`,
  `bottom-left`, `bottom`, `bottom-right`.
- `at below(w, gap)`, `above(w, gap)`, `right-of(w, gap)`, `left-of(w, gap)`:
  relative to another widget or part (`below(data[2])`). Edges are aligned to the
  start. Use `origin: center` (or `top`/`left`...) to center-align instead.
- `at center()`: center the widget on the canvas.
- `at someWidget`: center on another widget or part.

Changing `at` in a step moves the widget smoothly. The coordinate system is the
video size, e.g. 1280×720.

Padding (`video { padding }` or the theme's) doesn't change coordinates: you
still lay out on the whole canvas, and the finished picture (camera included) is
scaled down evenly to fit inside the padded area, centered. With
`padding: [0, 100]` on 1280×720, the canvas is drawn at 1080×608 between x=100
and x=1180. The background and the theme's chrome (side bars, footer) still fill
the screen.

### Common properties (all widgets)

| Prop | |
|---|---|
| `at`, `origin` | position, see above |
| `opacity` | 0..1 (`w.hide()` / `w.show()` are shortcuts) |
| `z` | stacking order (higher is on top; cursors default to 100) |
| `enter`, `exit` | effect when parts appear/disappear: `fade`, `pop`, `draw`, `slide-up`, `slide-down`, `slide-left`, `slide-right`, `none`, or one of the script's [`effect`s](#custom-effects-and-actions) |
| `stagger` | `60ms`: the widget's new parts (cells, items, rows, lines) enter one after another. See [Stagger](#stagger) |
| `clip` | a mask: show the widget only inside another widget or part (`clip: viewport`), `inset(top, right, bottom, left)` or `circle(size)`. Animates. See [Masks](#masks) |
| `clipRadius`, `clipInvert` | round the mask's corners (px); `true`: show only what's *outside* the mask |
| `trim` | show only part of the widget's lines: `0.5` (the first half), `[start, end]` or `[start, end, offset]`, as fractions of the length. Animates. See [Trim](#trim) |
| `group` | the [`group`](#group) the widget belongs to: it moves, scales, turns, fades and leaves with it |
| `link` | while presenting, clicking it jumps to that frame or step (by name, with that slide's transition), or opens a URL: `link: "Storage"`, `link: "https://..."` |
| `minZoom`, `maxZoom` | shown only while the camera zoom is at least / at most this (details that appear as you zoom in, labels that only the overview needs). Changing zoom fades them. |
| `panel` | wrap the widget in a panel: `panel: "Register file · one M1 core"` (uppercase caption) or `panel: true` (no caption) |
| `panelGlow` | `true` or a color: glowing panel border (animates on/off) |
| `panelColor`, `panelPadding` | caption color (default `caption`), inner padding (22) |

## Narration (TTS)

`say` adds a spoken line. The audio is generated with
[Kitten TTS 2](https://github.com/KittenML/KittenTTS) (`KittenML/kitten-tts-2`,
running on the GPU when available) the first time it's needed. It's cached by text + voice, so
each line is synthesized only once.

```kino
video { voice: { speaker: Jasper } }

step "append" {
  say "Appending writes into the spare capacity."   // starts with the step's animation
  data.push(1)
then
  say "No allocation was (((needed))) at all."       // starts with the second sub-step; stressed word
  s.len = 1
}

say "[excited] A line over a still picture!"         // top-level: holds until it's spoken
voice { speaker: Victoria }                          // new default from here on
say "Now with another voice." (preset: expressive)   // per-line overrides
say "Hola a todos." (language: Spanish)              // other languages use that language's voice
```

**Expression markup inside the text** (Kitten TTS 2; subtitles hide it):
- A leading emotion tag sets the tone: `[angry]`, `[contemplative]`, `[excited]`,
  `[joyful]`, `[mundane]`, `[nervous]`, `[sad]`, `[stern]`, `[surprised]`, `[tender]`.
- Inline sounds: `<gasp>`, `<giggle>`, `<growl>`, `<gulp>`, `<laugh>`,
  `<pause>`, `<scoff>`, `<sigh>`, `<sob>`, `<um>`.
- Stress a word: `(((never)))`.

Timing rules:
- A clip starts when its step (or `then` sub-step) starts.
- A step lasts until both its animations and its narration have finished. Then
  it pauses for `narrationHold` (400ms), or for the step's own `hold:` if given.
- Until a clip has been generated, its duration is estimated from the text
  length, and the studio shows its subtitle in italics.

Voice settings (in `video { voice: {...} }`, `voice {...}` or `say "..." (...)`):

| Key | |
|---|---|
| `speaker` | a built-in voice (default `Jasper`). The original eight are `Bella`, `Jasper`, `Luna`, `Bruno`, `Rosie`, `Hugo`, `Kiki`, `Leo`. Character voices include `Victoria` (regal narrator), `Marcus` (radio DJ), `Herbert` (professor), `Maeve` (storyteller), `Miles` (librarian), `Claire`, `Grace`, `Diana`, `Dante`, `Saoirse` and more (38 English voices in total). |
| `language` | `Auto`/`English`, or `Spanish`, `German`, `French`, `Italian`, `Portuguese`, `Russian`, `Chinese`, `Arabic`, `Hindi`: uses that language's voice |
| `instruct` | an emotion applied to every line (`joyful`, `tender`, `stern`...; same as a leading `[tag]`). With a Qwen model: free-form style direction. |
| `preset` | `stable` (default) or `expressive` |
| `reference`, `referenceText` | voice cloning: a path to a 5–30s WAV of one speaker (relative to where you run kino), and optionally its transcript |
| `model` | default `KittenML/kitten-tts-2`. `Qwen/...` models (Qwen3-TTS) also work if installed (`tts/setup.sh --with-qwen`). With a hosted provider: its model id (see below). |
| `provider` | who speaks: `local` (the server above), `elevenlabs`, `openai`, `espeak` or `festival`. Usually chosen per project (see below), which wins over `video { voice }`; a `voice {}` block or `say (...)` option overrides it from there on. |
| `speed` | speaking rate, `1` = normal (`1.2` faster, `0.8` slower). Every provider except `local` (Kitten has no rate control). |

### Narration providers

A project chooses who speaks its lines in **Settings → This project** in the studio, saved as
`kino.json` in the project folder (the CLI reads it too, from the script's folder). It also holds
the project's voice, which wins over the script's `video { voice }` (speaker and model names belong
to one provider, so a header written for another one would break). Later `voice {}` blocks and
`say "..." (...)` options still apply over it:

```json
{ "tts": { "provider": "elevenlabs", "voice": { "speaker": "Rachel", "model": "eleven_v3" } } }
```

A project without a provider uses Kino's default (**Settings → Kino**, `local` unless changed).

| Provider | `speaker` | `model` (default) | Notes |
|---|---|---|---|
| `local` | Kitten voices (`Jasper`...) | `KittenML/kitten-tts-2` | The AI server above (`npm run tts`). Supports all the markup, emotions and voice cloning. |
| `elevenlabs` | a voice name from your account (`Rachel`, `Sarah`...) or a voice id | `eleven_multilingual_v2`; also `eleven_v3`, `eleven_flash_v2_5`... | `eleven_v3` keeps leading `[emotion]` tags and turns `instruct` into one; other models get the text without markup. The language is detected from the text. `speed` 0.7–1.2. |
| `openai` | `alloy` (default), `ash`, `coral`, `echo`, `fable`, `nova`, `onyx`, `sage`, `shimmer`... | `gpt-4o-mini-tts`; also `tts-1`, `tts-1-hd` | `instruct` is sent as free-form style direction. Any OpenAI-compatible server works through its URL. |
| `espeak` | an espeak-ng voice: `en-us`, `es`, `en+f3`... (default: from `language`) | – | Classic, robotic, offline and instant. Needs `espeak-ng` installed (`apt install espeak-ng`, `brew install espeak-ng`). |
| `festival` | a festival voice: `kal_diphone`, `cmu_us_slt_arctic_hts`... (default: festival's) | – | Classic, offline. Needs festival installed (`apt install festival`); kino runs its `text2wave`. |

Kitten markup (`(((stress)))`, `<laugh>`) is stripped for the other providers, and voice cloning
(`reference`) is local only: clone the voice in the provider and use it as the `speaker`.

Provider credentials are global and never go in the script or the project: set them in
**Settings → Kino**, saved in `~/.config/kino/config.json` (`~/Library/Application Support/kino/config.json`
on macOS, `%AppData%\kino\config.json` on Windows, readable only by you). The same dialog sets the
espeak/festival programs, the local server URL, a narration cache folder shared by all projects,
and the MP4/PDF export quality. Environment variables win over the file: `ELEVENLABS_API_KEY`,
`OPENAI_API_KEY`, `ELEVENLABS_BASE_URL`, `OPENAI_BASE_URL`, `KINO_TTS_URL`, `KINO_CACHE`.

Clips are cached by text + voice + provider, so each line is generated (and billed) once.

## Presenting

Present mode (and the exported HTML) plays one transition per click. While presenting:

- **Links**: a widget with `link: "Step name"` jumps there when clicked, playing that slide's
  transition from the current one. With `zoom-in`/`zoom-out` transitions and an overview slide that
  links to each topic, this is a Prezi-style deck: fly into a topic, then link back to the overview.
- **Speaker view** (`s`, or **Speaker** in the studio): a second window with the current and next
  slide, the notes (`note "..."`) and narration of the current step, a timer (click to restart) and
  the clock. It follows the presentation, and its keys move it too.

```kino
frame "Overview" {
  note "Three parts; we'll zoom into each."
  ing: box at (150, 280) { text: "Ingest", link: "Ingest" }
  sto: box at (500, 280) { text: "Storage", link: "Storage" }
  hint: label at below(sto, 10) { text: "parts, merges", size: 14, minZoom: 2 }
}
frame "Storage" (zoom-in, target: sto) {
  back: label at (40, 30) { text: "← Overview", link: "Overview" }
  ...
}
```

## Emphasis actions

Every widget has these methods. They play during the step that calls them and
end where they started (like Keynote's "action builds"):

`bounce()`, `jump()`, `shake()`, `pulse()`, `spin()`, `wiggle()`, `tada()`

```kino
step { arr.highlight(1, bad); arr.shake() }
step { result.tada(); badge.pulse() }
```

Scripts can add their own with an [`action` block](#custom-effects-and-actions).

## Stagger

Statements in a step normally animate together. `stagger` spreads them out,
like start offsets on a timeline:

```kino
step (500ms, stagger: 150ms) {
  a.highlight(0, good)     // starts at 0ms
  b.highlight(0, good)     // starts at 150ms
  c.highlight(0, good)     // starts at 300ms; the step lasts 800ms
}
```

- Each statement animates over the step's duration, starting `stagger` after the
  previous one, so the step lasts `duration + (statements - 1) × stagger`.
- A widget follows the first statement in the step that changes it. Widgets no
  statement changes follow the widgets they point at (arrows, pointers,
  `at below(x)`), so they stay attached. The camera moves over the whole step.
- `then` still splits a step into sub-steps; `stagger` applies inside each.

The `stagger` prop of a widget does the same for its own parts: new cells,
items, rows, bars or code lines enter one after another, in order.

```kino
frame (600ms) { nums: array at center() { values: [5, 2, 8, 1, 9], stagger: 80ms } }
step { nums.push(4) }   // one new part: no stagger
```

It only staggers parts that are new in that transition, and adds to the step's
stagger. A first frame has no transition unless you give it a duration.

## Trim

`trim` shows only a stretch of a widget's lines (arrows, braces, tree edges,
chart lines), like Lottie's trim paths: `[start, end, offset]` as fractions of
each line's length. Arrow heads stay on the end of the visible stretch. Change
it in a step to animate it:

```kino
frame { req: client -> server { trim: 0 } }
step { req.trim = 1 }                     // the arrow grows towards the server
step { req.trim = [0.7, 1] }              // only its last 30% is left
step { req.trim = [0, 0.2, 0.8] }         // a 20% stretch that has travelled 80% of the way
```

- A single number is the end: `trim: 0.5` = `[0, 0.5]`.
- `offset` moves the stretch along the line and wraps around at the end, so
  tweening it from 0 to 1 sends a pulse along an arrow.
- Trimmed lines lose their own dash pattern (`dashed: true`).

## Masks

`clip` shows a widget only inside a shape, like Lottie's masks and track
mattes. The shape tweens when you change it in a step, so it's also how you
reveal one widget without touching the rest of the slide.

```kino
frame {
  win: box at (640, 40) { width: 260, height: 140 }
  feed: list at (660, 60) { items: ["one", "two", "three", "four", "five"], clip: win, clipRadius: 12 }
  nums: array at (60, 420) { values: [1, 2, 3, 4], clip: inset(0, 1, 0, 0) }
  src: code at (640, 400) { code: "print(42)", clip: circle(0) }
}
step { feed.at = (660, -40) }                    // scrolls inside the window
step { nums.clip = inset(0); src.clip = circle(1) }   // a wipe and an iris, just for these two
```

- **A widget or part** (`clip: win`, `clip: arr[2]`): its box. The mask follows
  it when it moves.
- **`inset(top, right, bottom, left)`**: the widget's own box cut in from each
  side, as fractions of its size (`inset(0, 1, 0, 0)` hides it all from the
  right). One to four values, like CSS: `inset(0.2)` is every side.
- **`circle(size)`**: a circle at the widget's center; `1` just covers its box.
- `clipRadius: 12` rounds the corners of box and inset masks; `clipInvert: true`
  keeps what's outside the shape instead (a hole).
- On a [`group`](#group), the mask applies to all its members.
- The mask moves with the widget's effects: a `pop` or a `pulse()` scales it too.
- Masks of the same kind tween (inset to inset, box to box, circle to circle);
  switching kinds swaps halfway. `w.clip = null` removes the mask at the end of its step.

## Custom effects and actions

Enter/exit effects and emphasis actions are keyframes, like CSS `@keyframes`
or Lottie's transform tracks. Define your own at the top level of the file
(anywhere: they apply to the whole script):

```kino
effect rise {
  0%   { opacity: 0, y: 40, scale: 0.9, ease: cubic-bezier(0.2, 0.8, 0.2, 1) }
  100% { opacity: 1, y: 0, scale: 1 }
}

action nod {
  0%   { rotate: 0, ease: sine-out }
  30%  { rotate: -12, ease: sine-in-out }
  70%  { rotate: 8, ease: sine-in }
  100% { rotate: 0 }
}

frame { card: box at center() { text: "Hello", enter: rise, exit: rise } }
step { card.nod() }
```

- **`effect`**: an `enter`/`exit` effect. The keyframes run from `0%` (not shown
  yet) to `100%` (the widget at rest), and an exit plays them backwards. Make
  `100%` the rest state (`opacity: 1`, no offset, `scale: 1`, `rotate: 0`) so
  the widget ends up where it belongs.
- **`action`**: a method every widget gets (`card.nod()`). It plays over the
  step that calls it, from `0%` to `100%`, and should start and end at rest.
- **Properties**: `opacity` (multiplies the widget's own), `x`, `y` (offset in
  px), `scale`, `scaleX`, `scaleY` (multiply `scale`), `rotate` (degrees).
  Scale and rotation turn around the center: each part's center for effects,
  the widget's for actions.
- **Tracks**: every property is its own track. A property missing from a keyframe
  is interpolated between the keyframes that do set it, holds its first value
  before them and its last one after, and is at rest if no keyframe sets it.
- **`ease`** on a keyframe eases the segments that leave it (towards the next
  keyframe of each property); the default is `linear`. Any step easing works,
  including `cubic-bezier(...)`. With keyframes at a wave's peaks and zeros,
  `sine-out` (zero to peak), `sine-in` (peak to zero) and `sine-in-out` (peak
  to peak) follow a sine exactly.
- The built-in `fade`, `pop`, `slide-*` effects and every built-in action are
  keyframes too (see `BUILTIN_SOURCE` in `src/core/effects.ts`). A script can
  redefine them, e.g. a softer `pop` for the whole deck. `draw`, `grow`, `none`
  and the particle effects are drawn in code and can't be redefined; an action
  can't be called `hide`, `show` or `moveTo`.

## Camera

`camera` is built in:

```kino
camera.focus(todo, 1.8)     // center on a widget/part, zoom 1.8x
camera.zoom = 1.5
camera.center = (400, 300)
camera.reset()
```

## Widgets

Theme color tokens can be used wherever a color is expected: `fg`, `muted`,
`accent`, `accent2`, `pink`, `highlight`, `good`, `bad`, `warn`, `info`,
`caption`, `glow`, `surface`, `surface2`, `border`, `panel`, `panelBorder`, `bg`.

Highlights (`highlight(...)` on arrays, structs, matrices) draw a tinted cell
with a colored border and a soft glow.

### `label`
Text. `text`, `size` (28), `color`, `weight`, `font` (`sans`|`mono`), `align` (`start`|`middle`|`end`), `lineHeight`, `caps` (uppercase), `spacing` (letter spacing in px).

### `box`, `circle`
A shape with text. `text`, `width`/`height` (auto), `r` (circle), `fill`, `stroke`, `color`, `radius`, `size`, `font`, `dashed`.

### `button`
`text`, `variant` (`primary`|`secondary`|`danger`|any color), `pressed`, `disabled`, `size`, `width`.
Methods: `click()` (flash), `press()`, `release()`.

### `array`
A row (or column) of cells whose items **keep identity**, so moving values slide instead of crossfading.
- Props: `values`, `capacity` (extra empty slots, e.g. a Go slice's cap), `cell` (64), `width` (cell width multiplier), `gap`, `indices` (true), `label`, `direction` (`horizontal`|`vertical`), `size`.
- Assign: `a[i] = v`, `a.values = [...]`.
- Methods: `push(v...)`, `pop()`, `shift()`, `unshift(v...)`, `insert(i, v)`, `remove(i)`, `set(i, v)`, `swap(i, j)`, `move(from, to)`, `clear()`, `reverse()`, `sort("desc"?)`, `highlight(i | [i, j] | all, color?)`, `unhighlight(i?)`, `range(name, from, to, color?, label?)` (bracket marking cells [from, to)), `unrange(name)`, `copyFrom(other, start?)` (copies fly out of the source), `moveFrom(other, count?)` (items fly over; all of them, or the first `count`).
- `combine(op, a, b, ..., lanes?, options?)`: lane k becomes `a[k] op b[k]`. Copies of the inputs fly into
  the lane, line up as an expression (`1 + 10`) with the operator between them, then merge into
  the result, which is computed for you. Pass the lanes (`[0]`, `[2, 3]`) to do only some of
  them (one lane per step is the scalar picture; all at once, the default, is SIMD). Operators:
  `+ - * / min max`, bitwise `and or xor andnot` (`a &^ b`), comparisons `< > <= >= == !=`
  (give `T`/`F`), and three-input `fma` (`a*b + c`) and `ifelse` (`a ? b : c`, `a` is a
  `T`/`F` or 0/1 mask). The destination can be one of the inputs: `acc.combine("fma", x, y, acc)`.

```kino
out.combine("+", a, b, [0])        // scalar: one lane
out.combine("+", a, b)             // SIMD: every lane at once
m.combine(">", a, five)            // mask of T/F
r.combine("ifelse", m, x, y)       // blend
acc.combine("fma", x, y, acc)      // acc = x*y + acc
```

The optional final object configures the animation independently of the enclosing step:

```kino
out.combine("+", a, b, {
  fly: 700ms, hold: 900ms, merge: 500ms,
  flyEasing: ease-out, mergeEasing: ease-in-out,
  operator: fade, result: pop
})
out.combine("+", a, b, [0], { hold: 1.2s })  // options also work with selected lanes
```

| Option | Default | Meaning |
|---|---|---|
| `style` | `expression` | `expression` moves operand copies into the result cell; `arrows` keeps inputs in place and draws arrows through a boxed operator. |
| `label` | `""` | Optional text inside the arrow mode box; empty uses the operator sign(s). |
| `fly` | `600ms` | Time for copies of the operands to reach the destination. The operator appears during the second half. |
| `hold` | `700ms` | Pause with the complete expression visible, before computing the result. |
| `merge` | `400ms` | Time for the expression to fade out as the result appears. |
| `flyEasing` | `ease-in-out` | Easing for the operand flight and operator entrance. |
| `mergeEasing` | `ease-in-out` | Easing for the expression fade and result entrance. |
| `operator` | `fade` | Entrance effect for the operator sign. |
| `result` | `pop` | Entrance effect for the computed value. |

Durations must be non-negative and their sum must be positive. Easing names are the
same as step easings; effects are `fade`, `pop`, `none`, `slide-up`, `slide-down`,
`slide-left`, or `slide-right`. Omitted fields use their defaults. Existing calls
without options remain valid and use the more readable default animation.

For a dataflow view, use `out.combine("+", a, b, { style: arrows })`, or
`out.combine("+", a, b, [0], { style: arrows, label: "ADD" })`. Arrows draw
from the selected source lanes through the operator box to the destination,
pause on the complete diagram, then reveal the computed result. Source values stay in place. Leave space between
arrays for the box and use a lane `gap` of at least 24px so arrows from earlier
rows/columns can pass around nearer inputs. Connectors disappear when the
operation finishes and do not replay on later steps.

These phases use actual elapsed time: the step's easing cannot compress the reading
pause. A morph transition automatically lasts at least `fly + hold + merge`; a
longer enclosing transition keeps its remaining time after the combine finishes.
Multiple combines in one transition run together, and the longest sets the minimum
duration. The step's `hold:` still pauses on the final result. Whole-scene
transitions (`fade`, `cut`, wipes, etc.) keep their usual behavior and do not play
the combine phases. Use the default `morph` transition to show the operation.

- Anchors: `a[i]`, `a.<rangeName>`. Negative indexes count from the end.

### `struct`
A record with named fields (slice headers, structs, objects, register files). Each
field is a rounded cell with the name on the left and the value on the right;
zero/empty values are dimmed.
- Props: `title`, `fields` (`{ name: value }` or `[names]`), `columns` (grid; default 1, or all for `direction: horizontal`), `size`,
  `colors` (`{ sp: accent2 }` name colors), `notes` (`{ x29: fp }` small annotations), `span` (`{ pc: 4 }` cells spanning columns),
  `cellWidth`, `dimZero` (true), `gap`.
- Assign: `s.field = v`, `s { len: 2, cap: 4 }`.
- Methods: `highlight(field?, color?)`, `unhighlight(field?)`, `addField(name, v)`, `removeField(name)`.
- Anchors: `s.field`.

### `matrix`
A 2D grid (DP tables, boards, images).
- Props: `values` (`[[..], [..]]`) or `rows`/`cols` for an empty grid, `cell`, `labels` (show indexes), `size`.
- Assign: `m[r][c] = v`. Methods: `set(r, c, v)`, `fill(v)`, `highlight(r, c, color?)`, `highlightRow(r, color?)`, `highlightCol(c, color?)`, `unhighlight(r?, c?)`.
- Anchors: `m[r][c]`, `m[r]`.

### `table`
Rows keep identity, so sorting and inserting animate rows moving.
- Props: `columns`, `rows`, `size`, `mono`, `widths` (minimum px per column, e.g. `[180, 260, 100]`), `width` (minimum total px; the extra is spread over the columns). Set them when you fill a table with `addRow` so it has its final width from the start instead of growing; wider content still widens a column.
- Assign: `t[r][c] = v` (c may be a column name), `t[r] = [...]`.
- Methods: `addRow(...)`, `insertRow(i, ...)`, `removeRow(i)`, `setRow(i, ...)`, `set(r, c, v)`, `highlightRow(i, color?)`, `unhighlight(i?)`, `sortBy(column, "desc"?)`, `clear()`.
- Anchors: `t[r]`, `t[r][c]`.

### `list`
Bullet, numbered or check list.
- Props: `items`, `bullet` (`dot`|`number`|`check`|`none`), `size`, `gap`, `color`.
- Methods: `push`, `insert(i, v)`, `remove(i)`, `set(i, v)`, `highlight(i, color?)`, `unhighlight(i?)`, `check(i)`, `uncheck(i)`, `clear()`. Anchors: `l[i]`.

### `code`
A syntax-highlighted code block. Lines are keyed by content, so assigning new
`code` moves unchanged lines to their new place (like Keynote Magic Move).
- Props: `code`, `lang` (`go`, `js`, `ts`, `python`, `rust`, `c`, `cpp`, `sql`, `sh`, `asm`/`arm64`/`x86`), `size`, `lineNumbers`, `highlight` (`3`, `"2-4"`, `[1, "5-6"]`), `focus` (dim other lines), `title` (header bar), `titleSize`, `glow` (`true` or a color), `width`, `height`.
- `asm` colors a leading address, the mnemonic, registers and immediates.
- Methods: `highlight(from, to?)`, `focus(from, to?)`, `unfocus()`, `unhighlight()`.
- Anchors: `c[line]` (1-based).

### `title`
An opening or section card: eyebrow caption between two rules, a big headline
with a white→accent gradient and a soft halo, an accent bar that draws itself,
and a subtitle. The parts come in one after another.
In the `comic` theme the headline is lettered in Bangers with an ink outline and pops out of a red starburst (it replaces the accent bar).
With `titleStyle: bar` the card is drawn like a slide template's cover: a vertical bar, a heavy headline, the `eyebrow` as a light second line, the `subtitle` below, left-aligned over the theme's `titleBackdrop` gradient (`backdrop: false` keeps the plain page, for section headers).
`text` (headline, `\n` for several lines), `eyebrow`, `subtitle`, `size` (84), `align` (`center`|`start`), `color` (accent), `gradient` (true), `halo` (true). Its origin defaults to `center`.

```kino
frame "title" (1500ms, ease-out, hold: 1800ms) {
  cover: title at center() { eyebrow: "Go internals", text: "How slices work", subtitle: "headers, backing arrays, and append" }
}
frame "content" (fade) { ... }   // crossfades from the card
```

Theme tokens `titleFrom` / `titleTo` change the gradient.

### `emoji`
Emoji drawn as artwork (bundled [Twemoji](https://github.com/jdecked/twemoji)
SVGs), so they look the same everywhere and scale, rotate and flip smoothly.
- Props: `char` (`"🚀"`, ZWJ sequences, skin tones and flags work), `size` (96), `count` (repeat it; changing it pops copies in/out), `gap`, `rotate` (degrees), `flip` (mirror; animates as a flip), `label` (caption below), `labelSize`, `glow` (`true` or a color).
- Changing `char` swaps the artwork with a pop.
- Methods: `set(char)`, `add(n?)`, `remove(n?)`, `burst(n?, char?)` (copies fly out in all directions), `float(char?)` (a reaction drifts up and fades), plus the [emphasis actions](#emphasis-actions).
- Emoji inside ordinary text (`label`, `box`, `code`) are not drawn by the bundled fonts. Use the `emoji` widget instead.

```kino
apples: emoji at (960, 300) { char: "🍎", size: 120, count: 3, origin: top }
step { apples.add(2); apples.label = "five apples" }
step { heart.burst(14); party.burst(12, "✨"); like.float() }
```

### `image`
A picture from a file or a URL: PNG, JPEG, GIF, WebP or SVG. Paths are relative
to the `.kino` file (the CLI also tries the working directory; the studio looks
in the project folder, the one holding the script). The picture is embedded in the frames, so
previews, exported MP4s and CLI renders all match.
- Props: `src`, `width`, `height` (give one and the other follows the aspect ratio; neither = natural size), `fit` (`contain`|`cover`|`fill`, when both are given), `radius` (rounded corners; a big value makes a square picture a circle, `fit: cover` fills it), `border` (`true` or a color), `padding` (a mat around the picture, like a mounted photo), `rotate` (degrees), `label` (caption below), `labelSize`, `glow`.
- Assigning `src` (or `img.set("other.png")`) crossfades to another picture.
- A picture that can't be loaded is drawn as a dashed placeholder with its path; `check` and `render` print why.

```kino
shot: image at (960, 120) { src: "images/dashboard.png", width: 1200, origin: top, padding: 12, border: true, label: "the query UI" }
step { shot.src = "images/dashboard-zoomed.png" }
```

### `merge`
Many things becoming one: compression, aggregation, joins. A rounded hub with a
ribbon converging from each source.
- Props: `label`, `width`/`height` (default: fits the label), `color`, `size`, `spread` (0..1: how much of the hub's side the ribbons land on).
- `z.from(sources...)`: draws a ribbon from each widget or part (e.g. `cols.level`) into the hub. Ribbons draw in one after another.
- `z.flow()`: in that step, a pulse runs down every ribbon into the hub, staggered, and the hub swells as they arrive. Show the result in a following `then`.
- Anchors: `z.in`, `z.out` (e.g. `z.out -> result`).

```kino
z: merge at (1290, 470) { label: "zstd", origin: center }
z.from(cols._time, cols.level, cols.status)
step {
  z.flow()
then
  out: box at right-of(z, 90) { text: "compressed", origin: left }
  z.out -> out
}
```

### `tabs`
Chapter pills like `① REGISTERS ② THE STACK ③ THE CACHE`; the active one glows.
`items`, `active` (0-based), `numbers` (true), `size`, `color`. Methods: `select(i)`, `next()`, `prev()`. Anchors: `t[i]`.

### `tree`
A tree with automatic layout: BSTs, heaps, tries, linked lists. Nodes keep
identity, so inserts, deletes, rotations and swaps re-lay the tree out and the
nodes slide to their new places.
- Props: `values` (a BST built by inserting these in order) or `nodes` (`{ id: [children] }`; `_` keeps an empty left/right slot), `root`, `binary` (true: children are left/right, laid out in in-order), `labels` (`{ id: "text" }`), `shape` (`circle`|`box`), `r`, `size`, `levelGap`, `siblingGap`, `direction` (`vertical`|`horizontal`, e.g. linked lists), `arrows` (directed edges).
- Methods: `insert(v...)` (BST), `delete(v)` (BST; with two children the in-order successor moves up), `add(parent, child, side?)`, `remove(id)` (with its subtree), `rotateLeft(id)`, `rotateRight(id)`, `swap(a, b)` (exchange places: heap sift), `search(v)` (highlights the BST search path; the target is `good`, or the last node `bad` if missing), `highlight(id, color)`, `highlightPath([ids], color)`, `unhighlight(id?)`, `label(id, text)`.
- Anchors: `t[id]`.

```kino
t: tree at (960, 200) { values: [50, 30, 70, 20, 40, 60, 80], origin: top }
step { t.search(65) then t.insert(65) }
step { t.delete(50) }                            // 60 moves up into the root
list: tree { nodes: { a: [b], b: [c] }, binary: false, direction: horizontal, shape: box, arrows: true }
```

### `memory`
A hex dump: an address column and byte cells (zero bytes dimmed), typed
writes with endianness, and named regions for fields, padding and cache lines.
Written bytes flash during their step.
- Props: `size` (number of bytes) or `bytes` (`[0x41, ...]`), `base` (address of byte 0, e.g. `0x7ffc1000`), `columns` (8), `cell`, `fontSize`, `endian` (`little`|`big`), `ascii` (character column), `addresses`, `label`.
- Methods: `write(offset, value, type?, endian?)` where type is `u8 u16 u32 u64 i8 i16 i32 i64 f32 f64 str bytes`; `set(offset, byte)`, `fill(byte, from?, len?)`, `copy(src, dst, len)`, `region(name, from, len, color?, label?)`, `unregion(name?)`, `highlight(from, len?, color?)`, `unhighlight()`.
- Anchors: `m[offset]`, `m.<region>`.

```kino
mem: memory at (980, 200) { size: 16, base: 0x7ffc1000 }
step { mem.write(4, 258, i32); mem.region(n, 4, 4, warn, "int n") }   // 02 01 00 00
step { mem.write(8, 3.14, f32) }                                        // C3 F5 48 40
```

### `bits`
The bits of an integer or a float. Bit cells keep identity, so shifts and
rotates slide them, while logic ops flip them in place (changed bits flash).
Bit 0 is the least significant, drawn on the right.
- Props: `value` (number, `0b1010`, `0xFF` or a `"0101"` string), `width` (8), `format` (`dec`|`hex`|`signed`|`float`|`none`, the value shown on the right), `cell`, `fontSize`, `nibbles` (gap every 4 bits), `indices`, `groups`, `label`.
- Methods: `set(v)`, `setFloat(f)` (IEEE-754, width 32 or 64), `shl(n)`, `shr(n)`, `sar(n)`, `rol(n)`, `ror(n)`, `and(mask)`, `or(mask)`, `xor(mask)`, `not()`, `setBit(i)`, `clearBit(i)`, `flip(i)`, `group(name, hi, lo, color?, label?)` (labeled bracket over bits hi..lo), `ungroup(name?)`, `highlight(hi, lo?, color?)`, `unhighlight()`. Also `b[i] = 1`.
- Anchors: `b[i]` (bit i), `b.<group>`.

```kino
f: bits at (80, 430) { width: 32, format: float }
step { f.setFloat(3.14); f.group(sign, 31, 31, pink); f.group(exponent, 30, 23, warn); f.group(mantissa, 22, 0) }
n: bits { value: 22 }     step { n.shl(1) }       // 44
```

### `group`

Widgets that move together. Members join with `group: name`; the group itself
draws nothing (except its `panel`).

- Members lay out as usual: `at` points are canvas coordinates, and relative
  positions (`right-of(a)`) between members follow the group.
- Without `at`, the group stays where its members are. With `at` (and
  `origin`), the box around the members goes there: `g.at = (600, 200)` moves
  them all.
- `scale` (1) and `rotate` (degrees) apply around the group's center.
- `opacity`, `hide()`/`show()`, emphasis actions (`g.pulse()`) and `panel:
  "Caption"` apply to the whole group. `remove g` removes its members too.
- Arrows can point at the group (`g`) or at members; they follow them.
- Groups can contain groups.

```kino
cluster: group at (120, 160) { panel: "Cluster" }
n1: box { text: "node 1", group: cluster }
n2: box at right-of(n1) { text: "node 2", group: cluster }
step { cluster.at = (500, 120); cluster.scale = 1.3 }
step { cluster.rotate = -8; cluster.pulse() }
```

### `chart`

Bar, line and pie charts. Items keep identity, so changing values grows and
shrinks bars, moves points and turns pie slices.

- Props: `type` (`bar`|`line`|`pie`), `values` + `labels`, or `data: { Mon: 3, Tue: 7 }`, `max` (auto: a round number above the data), `width` (560), `height` (300), `color`, `colors` (a list, or `auto` for one theme color each; pies use `auto` unless given), `unit` (`"ms"`, appended to values), `valueLabels` (true), `grid` (true), `hole` (pie: 0..0.9 for a donut), `size` (18).
- Methods: `set(i, v)` (also `c[i] = v`), `push(label, v)`, `remove(i)`, `highlight(i, color)`, `unhighlight(i?)`. Assigning `values` keeps bars by position; assigning `data` keeps them by label.
- Anchors: `c[i]` (a bar, point or slice).

```kino
lat: chart at (80, 120) { values: [120, 80, 95], labels: ["v1", "v2", "v3"], unit: "ms" }
step { lat.values = [60, 40, 55]; lat.push("v4", 25); lat.highlight(3, good) }
mix: chart { type: pie, data: { Logs: 50, Metrics: 30, Traces: 20 }, colors: auto, hole: 0.5 }
```

### `callout` (overlay)
A note attached to anything: a rounded bubble, a dashed leader line and a dot
on the target. It stays inside the frame.
`target`, `text` (`\n` for lines), `side` (`auto`|`left`|`right`|`above`|`below`), `distance` (70), `color`, `size`, `mono`.

### `brace` (overlay)
A curly brace spanning one or more targets, with a label at its tip.
`from`, `to` (optional), `side` (`below`|`above`|`left`|`right`), `label`, `color`, `depth`, `gap`, `size`.
`size: brace { from: mem[0], to: mem[11], side: below, label: "12 bytes" }`

### `spotlight` (overlay)
Dims everything except its target and puts a glowing ring around it.
Assigning `target` slides the hole; `remove` fades it out.
`target`, `padding` (14), `dim` (0.7), `radius`, `color`.
`spot: spotlight { target: f.sign }  …  spot.target = mem.pad  …  remove spot`

### `arrow` (overlay)
`from`, `to` (references or points), `label`, `curve` (-1..1), `color`, `width`, `dashed`, `glow` (true), `head` (`end`|`both`|`none`). Draws itself in on enter. Retargeting (`p.to = other[0]`) animates.

### `pointer` (overlay)
A labeled marker pointing at a part: loop indexes, `head`/`tail`, `top`.
`target`, `label`, `side` (`below`|`above`|`left`|`right`), `color`, `size`, `distance`.

### `cursor` (overlay)
A mouse pointer. `at` (point or widget), `color`, `scale`. Methods: `moveTo(target)`, `click(target?)` (ripple).

## Grammar (EBNF)

```ebnf
program   = { item } ;
item      = "video" props
          | ("frame" | "step" | "transition") [ STRING ] [ DURATION ] [ "(" opts ")" ] body
          | "wait" DURATION
          | "say" STRING [ "(" opts ")" ]
          | "voice" props
          | ("effect" | "action") IDENT "{" { PERCENT props } "}" ;
opts      = opt { "," opt } ;            opt = expr | IDENT ":" expr ;
body      = "{" { stmt [";"] } "}" ;
stmt      = IDENT ":" IDENT [ "at" expr ] [ props ]          (* declaration *)
          | [ IDENT ":" ] path ("->" | "-->") expr [ props ]  (* arrow *)
          | path "=" expr | path "(" args ")" | path props
          | "remove" IDENT { "," IDENT } | "then"
          | "say" STRING [ "(" opts ")" ] | ("note" | "notes") STRING ;
path      = IDENT { "." IDENT | "[" expr "]" } ;
props     = "{" { (IDENT | STRING) ":" expr [ "," | ";" ] } "}" ;
PERCENT   = NUMBER "%" ;                (* keyframe position: 0% .. 100% *)
expr      = NUMBER | DURATION | STRING | COLOR | "true" | "false" | "_" | "null"
          | "[" args "]" | props | "(" args ")" | IDENT "(" args ")" | path ;
```
