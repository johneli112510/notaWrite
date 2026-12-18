# notaWrite 0.9.2 • Pencil phrases

Merge this patch into the existing 0.9.1 repository root and redeploy. Open the hosted iPad app online. No server key or new IPA is required for handwriting.

## Test list

- [ ] Choose Pencil, then open the timing menu and choose Phrase · slur to finish. Check one wide bar per line and no automatic rests. Use a blank 4/4 treble bar.
- [ ] Make eight short rising / marks about half a staff space wide at A4 F5 E5 D5 C5 B4 C5 D5. Leave about three spaces horizontally between marks and extra room before C5.
- [ ] Pause between strokes. The ink should remain. Add a separate downward stem just to the left of each head. Connect the lower tips of stems 1–4 with one line and 5–8 with another.
- [ ] Add a sharp immediately before heads 2 and 5 using two short vertical strokes and two crossing strokes each.
- [ ] Draw one smooth arch above all eight heads, spanning first to last. Lift and wait about half a second. Expect two groups of four eighth notes and a single slur. Check pitch and playback.
- [ ] Undo and redo the entire phrase. Export MusicXML and check both slur endpoints.
- [ ] Try another group without a slur and press Convert. Try an incomplete stem or a bar with insufficient room and check the ink remains for correction.
- [ ] Switch back to Auto for ordinary ovals and the original layout.

This first shorthand mode targets a single voice within one measure. It uses stroke geometry and staff position. Keep beams close to the stem tips. Use Undo stroke for a stray mark. No cross-bar slurs or arbitrary handwriting recognition is promised. The automated test uses synthetic pen paths based on the example.
