# notaWrite 0.5.0 · Build 4

## Install from 0.3.0 build 2 or 0.4.0

1. Export important scores as MusicXML before updating. Keep the same site address and browser profile so local drafts remain accessible.
2. Extract this cumulative ZIP at the repository root beside wrangler.jsonc. Merge folders and overwrite matching files. Keep the other repository files, including the original handwriting weights, vendor scripts, Worker settings and GitHub workflows.
3. Commit and push the changes. Deploy the existing Cloudflare Worker through your usual connected branch. No new server resources are needed.
4. Reopen online and refresh. Under the menu, check the web version reads 0.5.0 build 4. The existing iPad wrapper loads the same hosted UI. Local Scores belong to the current browser or app data store and are separate on each device. Export backups before clearing site data or uninstalling.
5. For the additional iOS audio session activation on first appearance, run the existing iOS build workflow on the updated main branch. Sign its unsigned IPA with your usual method and install over the existing app with the same identity. The web changes can be tested before installing the new IPA.

## Test list for Windows and iPad

- [ ] Open an existing score, add a note and listen for immediate feedback. In Pencil mode, convert pending strokes before switching.
- [ ] Choose New, cancel, and verify that the title and notation are unchanged.
- [ ] Choose New again, enter a title, select SATB, 12 measures and 3/4. Choose Create score. Check all four staves.
- [ ] Reopen the app. Choose Scores, reopen the first piece and verify your last change. Check both drafts again after a refresh.
- [ ] Choose Sound and set the slider to 80%. Use Test sound. Listen for three rising notes. Test Live instruments and Compatibility separately.
- [ ] Close Sound. Enter notes on the first bar, press Play and check highlighting and Stop. Repeat with each output. Compatibility synthesizes piano for every part and is limited to five minutes. Volume changes there apply to the next playback.
- [ ] Return from another app and retry. Check iPad speakers and headphones separately. If still silent, record the selected output, diagnostic message, whether the score highlights and which device output is selected.
- [ ] Check tap entry, Pencil review, Undo, export and reopen MusicXML. Check offline reload after caching online.

## Verification

Chromium tests passed for live signal at the compressor, note preview, advancing media playback and non-silent decoded WAV data, new score, cancel, restore, saved audio preference, four viewport widths, simulated handwriting, MusicXML round trip and offline reload. Tests use Python Playwright with Chromium. Run python test/studio.py and python test/pencil.py. A custom executable may be selected through CHROMIUM_PATH.

The original browser build produced a signal in this environment. The reported speaker silence could not be reproduced directly. The iOS build, physical Apple Pencil, system audio routing and Cloudflare deployment remain unverified.
