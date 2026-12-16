# notaWrite 0.4.0 · Build 3

## Update from 0.3.0 build 2

1. Back up any important score with Export MusicXML. Extract the update into your existing repository root beside wrangler.jsonc. Merge public and test, keeping all other files.
2. Commit and push to your connected Cloudflare branch. Deploy the existing Worker with its current settings. No database migration, API key or new runtime dependency is needed.
3. Open the site online. Reload once and check Score settings for 0.4.0 build 3. The included iOS project loads https://notawrite.johneli112510.workers.dev directly. If your installed shell points there, reopen it after deployment. An iOS rebuild is unnecessary for these web changes.

## First iPad session

Use a blank score. Tap Pencil next to Play and choose Review first. Write on the actual staff. Make each oval about one staff space high and leave at least one clear space between notes. Preview shows a proposed reading. Convert commits it. Undo stroke removes ink, while the main Undo removes committed edits one symbol at a time. Finish ink before rotating, editing or leaving the score. Only committed notation is saved.

- [ ] Draw two small loops on the bottom treble line and add a vertical stem about three spaces high. Check for E4 quarter.
- [ ] Add G4 and B4 on the next two lines. Check order, convert and play. Check Undo and Redo.
- [ ] In another bar draw a single hollow oval. Check whole, then add a stem and check half. Try Undo stroke and Clear ink.
- [ ] Stack two filled heads a line apart with a shared stem. Confirm a chord. Add a short separate curved flag to a single quarter note to try an eighth.
- [ ] Try Auto, then Slow. Check that a pause converts the note. Use the bottom pitch arrows and note values to correct a selected note.
- [ ] Check finger scrolling on a long score, resting your palm while writing, and writing again after scrolling. Try bass G2 on the lowest line.
- [ ] Turn Pencil off and check regular tap entry. Export MusicXML, reopen it and compare pitches and durations.
- [ ] After loading online, check offline reopening in Safari and the installed app separately. WebKit cache behavior may differ.

## Scope and verification

The included classifier was trained on synthetic strokes. Geometry rules supplement it. Recognition runs locally. Results depend on pen style. Mixed gestures, joined beams, dense polyphony and arbitrary handwriting are outside the tested set. Draw one gesture at a time. Erase and bar insertion require Convert. Bar fitting can shorten a note or move it to another bar. Check the result after conversion.

Browser smoke test with simulated pen events requires Python, Playwright and Chromium. Run python test/pencil.py from the repository. Set CHROMIUM_PATH for a custom Chromium executable. It serves a temporary local copy and checks preview, phrase conversion, undo, redo, chord entry, automatic conversion, offline reload after server shutdown, MusicXML round trip, eighth notes, bass pitch and a narrow viewport. Hardware checks above remain open.
