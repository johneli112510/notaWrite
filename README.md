# notaWrite

Music notation you write on an iPad: tap the staff to place notes, hear them back,
export MusicXML. A Progressive Web App on Cloudflare Workers — no App Store, no
build step, no recurring platform fee.

This is **phase 1 of 6** from the build spec: a working notation editor with
playback, sync and MusicXML in both directions. Handwriting recognition is
phase 4 and is not here yet, by design — see *What comes next*.

---

## What works today

- **Chords, both ways in.** Draw two or more noteheads in one column on a
  single stem and they come out as a chord. Or turn on **Chord** in the Notes
  tab, select a note, and every tap stacks another notehead onto it. Each head
  keeps its own id, because Verovio's timemap reports a chord one note at a
  time and a head without an id would draw but never sound.
- **Write a phrase, not a symbol.** Draw several notes in one go and they all
  convert on a single pause, in the order you wrote them. Strokes are grouped
  into symbols by how close they sit — a head, its stem and its flag belong
  together; the next note is a staff space away. Each group is read against the
  score the previous ones already changed, so nothing lands on top of anything
  else, and you get one message rather than one per note.
- **Scribble something out to erase it.** Scrub back and forth over a note, or
  across several, and they go. Scoring the gesture on direction reversals keeps
  it clear of everything else in the alphabet — no notehead, stem, rest or
  accidental doubles back that often. A scribble over four notes is one undo.
- **Pencil writes, finger scrolls.** While the pencil is active the page cannot
  be panned by the pen, so a stroke never gets dragged out from under itself. A
  finger still scrolls the score, and a finger tap still selects.
- **Pencil entry.** Draw a notehead and a stem; pause, and it becomes notation
  on the right staff at the right pitch. A filled head gives a crotchet, a
  hollow one a minim, flags shorten it further. Accidentals, dots, rests, ties
  and barlines are recognised too. Finger taps still select; the pencil writes.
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
- **MusicXML in and out** — the format your OMR server speaks, lyrics included.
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
    ink/
      features.js        strokes to 34 numbers - shared by training and runtime
      classify.js        the trained network, 27 KB, 0.05 ms per symbol
      recognize.js       staff context, pitch, beat constraints
      inkcanvas.js       the pencil layer
      model.json         trained weights
    render/
      mei.js             model to MEI, for Verovio
      musicxml.js        MusicXML in and out
      engraver.js        Verovio wrapper, staff geometry
    ui/editor.js         clicks and keys to operations
    audio/playback.js    timemap to Web Audio
    app.js               wiring
ios/                     native iPad shell - loads the live site, XcodeGen
\.github/workflows/       iOS build - compiles the shell, produces the IPA
schema.sql               D1: an index of scores. The notation lives in R2.
tools/                   synthetic stroke generator and the training script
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
| ~~4~~ | ~~Handwriting~~ | first pass done - 96% on held-out synthetic strokes |
| 5 | Import and export | OMR server wired to PDF import |
| 6 | Score craft | ~~multi-staff~~, ~~multi-voice~~, ~~lyrics~~ done; parts extraction, chord symbols, page layout |

**Phase 2 finish.** `playback.js` has one function, `voice()`, that makes a sound.
Replacing its body with a sampler is the whole job; nothing else moves. Use
[VCSL](https://github.com/sgossner/VCSL) or
[VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/) — both
CC0, so they can be shipped and sold. Convert to 48 kHz Opus, keep one or two
articulations per instrument, store under `samples/` in R2 and cache on first play.

**Phase 4 note.** Pen recognition does not reuse the OMR server. Strokes are
classified on device from [HOMUS](https://grfia.dlsi.ua.es/homus/) trajectory
data; the OMR server keeps the PDF and photo import path, where latency does not
matter. Confirm HOMUS's terms with its author before shipping a commercial model,
and do not train on MUSCIMA++ or CVC-MUSCIMA — both are CC BY-NC-SA.

## Build numbers

Three numbers, each answering a different question. All three show at the bottom
of **Score settings**.

| Shown as | Comes from | Changes when |
|---|---|---|
| `notaWrite 0.2.0 build 1` | `public/version.json` | the source changes — this is the zip you unpacked |
| `app 0.1.0 (7)` | the IPA's `CFBundleVersion`, set by CI to the Actions run number | you install a new IPA |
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
