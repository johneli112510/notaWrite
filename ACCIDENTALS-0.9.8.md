# notaWrite 0.9.8 • Clear accidentals

Merge this update into the 0.9.7 repository root and deploy. Reopen the website or hosted iPad app online. No IPA or server settings changes are needed.

Tap an existing notehead, then tap None in Notes → Accidentals. Scroll the toolbar sideways if needed. Tapping the highlighted accidental again also clears it. None follows the key signature. For example, in G major an unmarked F sounds F sharp. Choose ♮ when you want an explicit F natural.

With the insertion cursor ready for a new note, these controls set or clear the next accidental. Tap a previously entered notehead to edit that specific pitch.

## Test list

- [ ] Tap each of ♯, ♭, ♮, 𝄪 and ♭♭ twice before entry. Confirm None is active.
- [ ] Select a sharp note, tap None, then check the sign disappears and the note remains.
- [ ] Apply ♮ and tap ♮ again. Check the explicit natural disappears.
- [ ] Undo and redo. Confirm the highlight matches the note each time.
- [ ] Change one pitch of a chord. Confirm neighboring notes remain intact.
- [ ] Enter a new note and confirm the cleared accidental does not carry over.
