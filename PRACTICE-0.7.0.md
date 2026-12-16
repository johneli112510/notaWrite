# notaWrite 0.7.0 · Build 6

## Update from 0.6.0

Export important scores as MusicXML first. Extract the ZIP into the root of the existing 0.6.0 repository beside package.json. Merge folders and overwrite matching files. Keep the rest of the project. Commit and push to your existing Cloudflare deployment branch. Reopen online and refresh. Check the menu for web version 0.7.0 build 6. The iPad shell loads the hosted editor. This patch requires no new IPA, signing or database changes.

## First rehearsal

Open Scores and choose Try Evening Light. This creates an editable eight-bar example and opens Practice. The current score remains in local Scores. Try Focus Tenor, 75% speed and bars 1 through 4. Focus sets the chosen staff to 100% and all others to 25%. Choose Solo to isolate one or several staves. Use Mute for singing against the remaining parts.

The range includes both endpoints. Repeat passage loops until Stop. Tap the bar range during practice to stop and adjust the mix. To change the focus staff, stop, open the bar selector, choose a staff and reopen Practice. Regular Play uses the complete mix and written tempo. The practice settings are per score for the current session and reset on reload. Changes to the notation stop the rehearsal.

Staff controls operate on separate staves. Choose open SATB for individual singer controls. Voices sharing a staff share its level. Compatibility uses piano and supports up to five minutes of rendered audio per pass. Device audio buffering may affect the join between repeats. Live playback now schedules in short windows. Octave-down treble playback sounds an octave below written pitch.

## Device test list

- [ ] Confirm the web build in both the browser and the installed app.
- [ ] Open Evening Light from Scores and return to the original piece afterward.
- [ ] Focus Tenor. Compare Solo, Mute and Reset with both Sound outputs.
- [ ] Repeat bar 4 at 75%. Check the final rest and note highlights.
- [ ] Turn repeat off. Verify automatic stop, then use normal Play at the written tempo.
- [ ] Choose another staff and range, reopen Practice and check the mix.
- [ ] Check speaker and headphone output, Pencil conversion, piano entry, undo, offline reopening and MusicXML export.

## Automated checks

Run the Python Playwright tests in test/practice.py, test/studio.py, test/workspace.py and test/pencil.py. CHROMIUM_PATH can point to a custom browser. All four passed in Chromium. Tests included loop timing, tenor pitch, muted staff filtering, compatibility playback, example recovery, score integrity, simulated Pencil entry, offline reload and responsive layouts. Physical hardware, iOS WebKit and live deployment remain unverified.
