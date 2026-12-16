# notaWrite

Music notation on an iPad: open a MusicXML file or tap the staff to write one,
edit it, hear it back, export it again. A Progressive Web App on Cloudflare
Workers — no App Store, no build step, no signing, no recurring fee.

It pairs with a desktop converter rather than replacing one. Turn a PDF into
MusicXML with [Audiveris](https://github.com/Audiveris/audiveris) on a PC, then
do everything else here: fix the notes, add the words, play it, export it.
Recognition wants a desktop; editing wants to be where you are.

---

## What works today

- **Chords.** Turn on **Chord** in the Notes tab, select a note, and every tap
  stacks another notehead onto it. Each head keeps its own id, because Verovio's
  timemap reports a chord one note at a time and a head without an id would
  draw but never sound.
- **Multi-staff scores.** Nine templates, from a single staff to a twelve-staff
  orchestra, including SATB with braced piano accompaniment. Staves are
  bracketed by family and braced where one player reads two staves.
- **Add or remove staves while composing.** Nineteen instrument presets, each
  with the right clef, timbre and transposition. The staff you are writing on is
  highlighted; tap any staff in the score to switch to it.
- **Tap entry.** Tap anywhere on a staff to place a note at that pitch, including
  three ledger lines above and below. Tap an existing note to select it.
- **Drag a note to change its pitch.** Any note, in any bar, in any voice. The
  note follows your finger by step and a chip names the pitch as it moves, since
  noteheads sit too close together to judge by eye. There are also step and
  octave buttons for precision, because no iPad has arrow keys. The whole drag
  is one undo step, and the score is re-engraved once on release rather than on
  every frame.
- **Real engraving.** Verovio handles beaming, spacing, collision avoidance and
  page layout. The notation is publication quality, not a hand-rolled approximation.
- **Exact durations.** Rationals throughout, never floats, so tuplets and dotted
  ties stay correct.
- **Undo and redo** over an operation log, not snapshots — the same log that will
  carry sync and, later, a replayable writing history.
- **Playback** with a moving highlight, driven by Verovio's own timemap, so tempo,
  ties, dots and meter changes are resolved before audio sees them. Each staff
  plays with its own timbre, and transposing instruments sound where they should
  while staying written as the player reads them.
- **Several time signatures, keys and tempos in one score.** Each change holds
  from its bar until the next one, the way every notation program works. Clefs
  change per staff; meter, key and tempo change for the whole score. Tap a
  signature or clef in the score to jump the inspector to that bar.
- **Playback follows the changes** — a tempo mark at bar 9 actually speeds the
  playback up there, and accidentals implied by a key change are sounded right.
- **Bars cannot overflow.** A 4/4 bar holds four beats and no more, whether you
  tap, draw or paste. When a bar is full the note flows into the next one, and a
  new bar appears if the score runs out. Changing a note's value, or dotting it,
  is held to the same rule.
- **Lyrics.** Up to four verses under a staff. Tap a note and type: space ends a
  word, `-` hyphenates into the next syllable, `_` holds an extender line. Words
  stay attached to their notes through every edit, and a hyphenated word keeps
  its break when it crosses a barline.
- **Up to four voices per staff.** Soprano and alto on one staff, each with its
  own stems and its own bar capacity. A voice is created where you first write
  in it, so an unused voice never prints a rest you did not ask for.
- **Opens what the converters write.** MusicXML in and out, including the
  compressed `.mxl` that Audiveris and MuseScore hand you by default — unzipped
  in the browser with no library, because `.mxl` is an ordinary archive and the
  browser already has an inflater. Drag a file onto the window, or use the
  folder button. Lyrics, chords, voices and part names all survive the trip.
- **MEI and MIDI export.**
- **Offline.** Everything including the engraver is served from your own origin
  and cached, so the app works on a plane.
- **Autosave** to the browser, plus optional cloud save to R2 and D1.

## Keyboard

| Key | Does |
|---|---|
| `1`–`6` | Whole, half, quarter, eighth, sixteenth, thirty-second |
| `.` | Toggle dot |
| `T` | Toggle tie |
| `R` | Rest mode |
| `S` `F` `N` | Sharp, flat, natural |
| `↑` `↓` | Move the selected note by step (`⇧` for an octave) |
| `←` `→` | Move the selection |
| `⌫` | Delete |
| `Space` | Play / stop |
| `⌘Z` / `⇧⌘Z` | Undo / redo |
| `⌘S` | Save to cloud |

## Install and deploy

See **[INSTALL.md](INSTALL.md)** for the full walkthrough, including putting it
on the iPad's Home Screen and what to do when something fails.

The short version, which is genuinely the whole thing:

```bash
npx wrangler login
npx wrangler deploy
```

Cloud save is optional and adds one command — `./setup.sh` — before that.

## Run it locally

```bash
npx wrangler dev
```

There is no build step. The client is plain ES modules; the browser loads them
as written, which is also why `wrangler deploy` needs nothing but the files.

## Layout

```
worker/index.js          API only: /api/* . Never parses notation.
public/
  index.html             the shell
  css/app.css
  vendor/                Verovio, vendored so the app engraves offline
  js/
    model/
      rational.js        exact fractions for durations
      score.js           the score graph - the single source of truth
      templates.js       starting scores and instrument presets
      ops.js             every mutation, with its own inverse
      history.js         undo and redo over the op log
    render/
      mei.js             model to MEI, for Verovio
      musicxml.js        MusicXML in and out
      mxl.js             reads .mxl - a zip reader over DecompressionStream
      engraver.js        Verovio wrapper, staff geometry
    ui/editor.js         clicks and keys to operations
    audio/playback.js    timemap to Web Audio
    app.js               wiring
schema.sql               D1: an index of scores. The notation lives in R2.
tools/bump.mjs           advances the build number, names the zip
package.json             three convenience scripts - no dependencies at all
setup.sh                 optional: turns on cloud save
INSTALL.md               install, deploy, iPad, troubleshooting
```

### How the pieces fit

The score model is the only source of truth. MEI is generated for rendering,
MusicXML for exchange, and a timemap for playback — none of them is ever held as
the live document. The Worker stores bytes and resolves share links; it does not
understand notation. That is what keeps deployment to one command.

## What comes next

| Phase | Work | Gate to pass |
|---|---|---|
| ~~1~~ | ~~Editable score~~ | ~~done~~ |
| ~~2~~ | ~~Playback~~ | placeholder synth; swap in sampled instruments |
| 3 | Sync and offline | an edit survives a reload on a second device |
| ~~4~~ | ~~Import~~ | ~~`.mxl` and `.musicxml` open, lyrics and parts intact~~ |
| 5 | Score craft | ~~multi-staff~~, ~~multi-voice~~, ~~lyrics~~, ~~chords~~ done; parts extraction, chord symbols, page layout |

**Phase 2 finish.** `playback.js` has one function, `voice()`, that makes a sound.
Replacing its body with a sampler is the whole job; nothing else moves. Use
[VCSL](https://github.com/sgossner/VCSL) or
[VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/) — both
CC0, so they can be shipped and sold. Convert to 48 kHz Opus, keep one or two
articulations per instrument, store under `samples/` in R2 and cache on first play.

**On reading PDFs.** notaWrite deliberately does not. Optical music recognition
needs a real engine, and a Cloudflare Worker cannot run one — Workers execute
short JavaScript jobs with no arbitrary binaries. Use
[Audiveris](https://github.com/Audiveris/audiveris) on a desktop to turn a PDF
or scan into MusicXML, then open that here. It is free, maintained, and better
at the job than anything worth building alongside this. Note that Audiveris is
AGPL-3.0: running it yourself is unencumbered, but offering it as a service to
others carries source-sharing obligations.

## Build numbers

Two numbers, each answering a different question. Both show at the bottom of
**Score settings**, next to the audio state.

| Shown as | Comes from | Changes when |
|---|---|---|
| `notaWrite 0.3.0 build 1` | `public/version.json` | the source changes — this is the zip you unpacked |
| `web a3f91c2b` | Cloudflare's own version metadata | you push and Cloudflare deploys |

`node tools/bump.mjs` advances the source build and prints the name the zip
should carry; `--minor` starts a new minor version at build 1.

## Licences

- **notaWrite** — yours.
- **Verovio** (`public/vendor/`) — LGPL-3.0-only, vendored unmodified from npm
  `verovio@6.4.1`. Shipping it unchanged alongside your own code, where it can be
  swapped for another build, is what LGPL asks. Keep this note, and do not edit
  that file in place; to upgrade, replace it wholesale from npm.
- Sample libraries are not bundled yet; pick CC0 ones as above.
