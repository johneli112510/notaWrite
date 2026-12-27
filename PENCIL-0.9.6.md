# notaWrite 0.9.6 • Check rhythm and pitch

Extract this update into your existing 0.9.5 repository root. Keep public/js/ink/check.js in its folder. Deploy normally, then reopen the web app and hosted iPad app online. Keep site data to preserve scores and My Pencil examples. No new secrets, database changes or IPA are required.

## Try it

Choose Pencil → Review first. Write your notes and tap Edit reading. Check the bar and voice totals. A full 6/8 bar displays six eighth-note units. Listen plays the pending symbols in reading order at score tempo, including rests and simultaneous chord pitches. It does not play the surrounding score. Change pitches with the arrows, adjust accidentals or edit note lengths. Apply commits your reading. Back to ink keeps the strokes and discards review edits.

Pencil keeps an overfull reading in ink. In Auto, open Edit reading when prompted. Convert opens the review directly for an overfull bar. If possible, the app suggests a duration for the final symbol or equal durations for the group. Choose a suggestion to preview it. Nothing is applied until you press Apply. A completely full voice has no available duration. Return to the ink, clear or undo the excess strokes and write in an open bar.

## Web and iPad test list

- [ ] In 4/4 enter three quarter notes, then write a half note in the same bar. Verify the display shows 5 / 4 and Apply is disabled.
- [ ] Choose the quarter-note suggestion. Check the full-bar indicator and press Listen.
- [ ] Raise or lower a pitch, listen again and verify the score remains unchanged.
- [ ] Use Back to ink. Confirm the original drawing remains.
- [ ] Review and apply two notes in the same empty bar. Undo once to remove the reviewed group.
- [ ] Try 6/8 and separate voices. Check dotted notes, rests and chords.
- [ ] Confirm Tap preview, Insert, Replace, Piano Write, My Pencil, playback and saved scores.
- [ ] Verify speaker output and physical Apple Pencil behavior on iPad.

The release adds rhythm validation and manual pitch correction. It uses the existing handwriting model and personal examples. It cannot infer the intended melody. Automatic corrections are never required.
