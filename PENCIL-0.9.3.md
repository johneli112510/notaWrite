# notaWrite 0.9.3 • Pencil recognition

Merge the patch at your existing 0.9.2 repository root and redeploy. Reopen the hosted app online. No server or IPA changes.

Choose Pencil → Phrase · auto 2.2 s for shorthand in one bar. The app waits after a readable group before converting it. A long slur finishes sooner. For longer pauses while adding beams or accidentals choose Phrase · slur to finish and draw an arch or press Convert. Ordinary Auto remains the initial setting for oval notes. The chosen mode persists on that device.

## Test list

- [ ] Start in a blank 4/4 bar. Write two short diagonal heads in opposite directions. Pause before adding stems. Check incomplete shorthand remains ink.
- [ ] Add separate tilted stems and a beam across the free tips. Check the pitch preview and wait 2.2 seconds. Expect two eighth notes.
- [ ] Select Phrase · slur to finish. Try the eight-note example with uneven spacing, one filled oval among diagonal heads, two beam groups, two sharps and one arch. Check playback, Undo and Redo.
- [ ] Confirm tap and Delete, ordinary oval notes, and blank bars still work.
- [ ] Reopen and confirm your timing choice remains.
- [ ] Test the sample option below on iPad.

## Help tune recognition

Immediately after a bad reading, while still in Pencil, open ? and choose Save current ink sample or Save last ink sample. Save to Files. Attach the JSON with the pitches and durations you meant. A useful set includes an ordinary note, beamed notes and one failure with accidentals. Use a blank test score. Opening help pauses automatic conversion. Continue writing or press Convert after closing.

The sample contains stroke coordinates and pressure, nearby staff geometry, recognition mode and results. It can reveal the handwriting and musical fragment. It excludes the score file, title, lyrics and credentials. Only one example is held in memory until replaced or the site reloads. There is no automatic upload or training.

Browser checks use synthetic pointer paths. Recognition still depends on stroke geometry. Write each head and stem separately for shorthand and stay in one bar and voice.
