# notaWrite 0.6.0 · Build 5

## Update from Studio 0.5.0

Export a MusicXML backup of important work. Extract the ZIP into your existing 0.5.0 repository root, where package.json is located. Merge folders and replace the matching files. Commit and push to your connected branch. Deploy the existing Cloudflare Worker, reopen the app online and refresh. Check the menu for web version 0.6.0 build 5. The installed iPad shell loads the same website. This update has no Swift changes and needs no new signing step.

## Write a melody

1. Choose Piano. It opens in Listen so you can explore pitches safely.
2. Tap the bar number and choose a staff and bar. Choose Write and a duration, then tap keys to add notes. Write enters written pitch. A transposing instrument may sound different in playback.
3. When the status says Editing, a duration change edits the selected note. Use Next note first to choose a new duration without changing the previous note. Piano entry continues after the selected note or appends to the current bar if no position is selected.
4. Select a note and enable Chord to add more pitches one by one. Use Next note to leave Chord mode. Use Tap for rests. Piano keys use sharp spelling for black keys.
5. Use From bar to hear the current passage. Play starts from the beginning. Use the minus and plus beside the percentage to resize the score. Finish any Pencil strokes before navigating or resizing.

## Device test checklist

- [ ] Open an existing score on Windows and iPad. Search by part of its title in Scores.
- [ ] Try Piano in Listen. Verify sound and no new notation. Test both audio outputs in Sound.
- [ ] Choose Write. Enter C4 as a quarter. Choose Next note, Eighth, then D sharp 4. Verify the quarter is unchanged and the meter shows 1.5 / 4 in common time.
- [ ] Jump to another bar on the bass staff. Add a pitch, undo, redo, then play from that bar.
- [ ] Try zoom at 80%, 120% and 160%. Reload and check the last size is retained.
- [ ] Switch to Pencil, review and convert a phrase. Check finger scrolling and Apple Pencil input in portrait and landscape.
- [ ] Create another score, restore the first, export MusicXML and reopen it.

Browser checks passed with Python Playwright and Chromium using test/workspace.py, test/studio.py and test/pencil.py. These include simulated pen events, playback signal checks and widths from 390 to 1376 pixels. Physical device sound, real handwriting, WebKit and deployment remain unverified. The piano is for step entry and auditioning individual notes. Listen retriggers with each key.
