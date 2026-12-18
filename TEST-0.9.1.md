# notaWrite 0.9.1

Merge into the 0.9.0 repository root and deploy as usual. Reopen the hosted iPad app online. Keep local site data intact.

## Web and iPad checks

- [ ] Start an empty SATB score. Verify blank bars on both staves in Tap and Pencil, including after zooming.
- [ ] Choose a 64th in Tap, switch to Pencil and verify the duration buttons disappear. Draw a filled oval with a separate stem. Pause for 0.85 seconds and check for a quarter note.
- [ ] Draw an open oval with and without a stem. Check half and whole notes. Use Slow for longer pauses or Review first for manual conversion.
- [ ] Tap the middle note with Pencil or a finger. Press Delete. Confirm both neighboring notes remain. Press Delete again and verify nothing else disappears. Undo.
- [ ] Tap one head of a chord and delete it. Check remaining pitches and Undo.
- [ ] Delete the final note. Check the bar is blank. Insert an intentional rest and verify it remains visible.
- [ ] Return to Tap and verify duration controls, playback and saving after reopening.

Automatic empty-bar rests are hidden in the editor. Playback timing and exported rest data are unchanged. Recognition uses the drawing. A filled head without a stem defaults to a quarter. Pending ink must be finished or cleared before deletion.
