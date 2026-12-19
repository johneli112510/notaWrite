# notaWrite 0.9.5 • Smart notation entry

Merge into the existing 0.9.4 repository root. Keep the public/js/ui folder structure, including entry.js. Deploy through your normal GitHub and Cloudflare workflow. Open the web app and hosted iPad app online to refresh. No database change, new secrets or new IPA required. Keep website data intact to retain local scores and Pencil calibration.

## Using the editor

In Tap, choose a note value and point at the staff. The blue vertical line shows the insertion point. The preview shows the pitch under your pointer. Press and release to write. A touch scroll can cancel the preview. Drag an existing note up or down to move it. Tap an existing note to select it for editing or deletion.

After entering a note, the next duration applies to the following note. To edit the previous duration, tap that note first. More shows 32nd and 64th values. Chord holds the position while you add pitches. Piano starts in Listen. Choose Write to enter music.

Insert places a new event after the selected note. If a full bar needs space in the middle, later events move into following bars in the same voice. Notes stay whole. Insertion can leave unused beats at the end of a bar. The editor blocks overflow through grouped notes such as beams, slurs, tuplets or ties when it cannot safely preserve the grouping. Use an open bar in that case.

Replace changes one selected note or rest to the next pitch you enter. It keeps the existing duration and then returns to Insert. Whole chords are excluded from Replace. Select the note first, choose Replace and enter the new pitch on empty staff space or a piano key in Write.

On a computer, focus the score and use A–G for the nearest pitch, 1–7 for durations, Shift+C for chord mode and Shift+F for flat. S is sharp, N natural, R rest, period dot. Delete and Backspace remove the selection. Pencil keeps its own handwriting controls.

## Acceptance checks on web and iPad

- [ ] Start a blank score. Verify empty bars have no automatic rests and the blue cursor appears.
- [ ] Preview a pitch without entering it, release to add it, then listen for feedback. Check Sound → Hear notes as I write.
- [ ] Write a quarter followed by an eighth. Verify the first note remains a quarter.
- [ ] Complete a 4/4 bar, check the cursor advances and continue in the next bar.
- [ ] Insert between two notes in a full bar. Check order across bars and Undo and Redo.
- [ ] Replace one pitch in Tap and Piano Write. Verify the duration and neighboring notes remain unchanged.
- [ ] Drag a note vertically, select it, press Delete and Undo.
- [ ] Verify Chord stacks pitches. Verify More shows short durations.
- [ ] Open Pencil and check My Pencil examples and phrase recognition. Return to Tap and reopen the saved score.

Automated checks used Chromium, synthetic pointer input and audio signal measurement. Physical iPad, Apple Pencil and speaker testing remain pending.
