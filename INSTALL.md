# Installing notaWrite

Two paths. Pick the first unless you need scores stored in your Cloudflare
account rather than in the browser.

| | Path A — just deploy | Path B — with cloud save |
|---|---|---|
| Commands | `npx wrangler deploy` | `./setup.sh` once, then `npx wrangler deploy` |
| Scores live | in the browser, autosaved | in your R2 bucket, openable from any device |
| Needs | a Cloudflare account | the same, plus R2 and D1 enabled |
| Cost | free tier | free tier |

Everything else in the app — writing, playback, MusicXML, MIDI, offline — works
identically either way.

---

## Before you start

**Node 22.19 or newer.** Wrangler 4 refuses to run on anything older.

```bash
node -v
```

If that prints less than `v22.19.0`, install a current Node from
[nodejs.org](https://nodejs.org) or via `nvm install 22`.

**A Cloudflare account.** The free plan is enough. No payment details are needed
for Path A.

You do not need to install wrangler. Every command below uses `npx`, which
fetches it on demand.

---

## Path A — deploy, nothing else

### 1. Unpack and enter the folder

```bash
unzip notaWrite.zip
cd notaWrite
```

### 2. Sign in to Cloudflare

```bash
npx wrangler login
```

A browser window opens; approve the access and come back to the terminal.

<details>
<summary>On a machine with no browser</summary>

Create an API token at **My Profile → API Tokens** with the *Edit Cloudflare
Workers* template, then:

```bash
export CLOUDFLARE_API_TOKEN=your_token_here
```

Skip `wrangler login` entirely.
</details>

### 3. Deploy

```bash
npx wrangler deploy
```

It prints a URL ending in `.workers.dev`. Open it. That is the whole install.

---

## Path B — add cloud save

Do Path A first and confirm it works, then:

```bash
./setup.sh
npx wrangler deploy
```

`setup.sh` creates the R2 bucket and the D1 database, writes the database id
into `wrangler.jsonc`, turns on the two binding lines that ship commented out,
and applies `schema.sql`. It is safe to run again, and it never touches the
Cloudflare dashboard.

> If this is the first time R2 has been used on this account, Cloudflare may ask
> you to enable R2 once in the dashboard before `setup.sh` can create a bucket.
> That is an account setting, not a notaWrite one, and it only happens once.

To check it worked, open the app, press **Score settings → Save to cloud**. You
should get *Saved to cloud* rather than a fallback message.

---

## Putting it on GitHub

The repo is ready to push as it stands — `.gitignore` already excludes
`node_modules/`, `.wrangler/` and any `.dev.vars` files, so no secrets or build
junk go up.

With the GitHub CLI:

```bash
cd notaWrite
git init -b main
git add .
git commit -m "notaWrite: notation editor, playback, MusicXML"
gh repo create notawrite --private --source=. --push
```

Without it, create an empty repo at [github.com/new](https://github.com/new)
(no README, no .gitignore — this folder has both), then:

```bash
cd notaWrite
git init -b main
git add .
git commit -m "notaWrite: notation editor, playback, MusicXML"
git remote add origin git@github.com:YOUR_USERNAME/notawrite.git
git push -u origin main
```

### One thing to know before you push

`public/vendor/verovio-toolkit-wasm.js` is about 7 MB. That is well inside
GitHub's limits — the warning threshold is 50 MB and the hard block is 100 MB —
so it commits normally and needs no Git LFS. It is vendored on purpose: the app
has to engrave with no network, and keeping it in the repo is what makes
`wrangler deploy` work with nothing installed first.

### Deploying on push

Cloudflare Workers Builds does this already: connect the repo once in
Cloudflare, and every push rebuilds and deploys on its own. That is the setup
in use, and it needs no GitHub secret and no workflow file.

Deploying by hand with `npx wrangler deploy` still works whenever you want it.

---

## Put it on your own domain

The domain has to already be in the same Cloudflare account. Edit
`wrangler.jsonc`, uncomment the `routes` line and set the hostname:

```jsonc
"routes": [{ "pattern": "notawrite.eligioardales.app", "custom_domain": true }],
```

Then `npx wrangler deploy` again. Cloudflare creates the DNS record itself.

---

## Getting sheet music in

notaWrite reads **MusicXML**, which is what every notation program speaks. Open
a file with the folder button next to the wordmark, or drag it onto the window.

Both shapes work:

| Extension | What it is | Who writes it |
|---|---|---|
| `.mxl` | MusicXML zipped into a container | Audiveris, MuseScore — usually the default |
| `.musicxml`, `.xml` | the plain text form | most programs, on request |

The `.mxl` form matters because it is what the converters hand you without
being asked, and a program that cannot open it is a program you have to fight
before you start.

### From a PDF or a photo

notaWrite does not read PDFs. That work — optical music recognition — needs a
real engine, and the honest options cost either money or a machine you control.
The free one that works is **Audiveris**: open source, actively maintained, and
it runs on Windows.

1. Install Audiveris on your PC: <https://github.com/Audiveris/audiveris>
2. Open the PDF or scan in it and let it transcribe.
3. Fix what it got wrong in its own editor — no engine is perfect, and this is
   much faster than retyping.
4. Export to MusicXML. You get an `.mxl`.
5. Open that file here, on the iPad, and carry on: edit, add lyrics, play it,
   export it again.

That split is deliberate. Recognition wants a desktop and a lot of compute;
everything after it wants to be on the iPad with you.

---

## Install it on the iPad (web app)

notaWrite is a Progressive Web App, so it installs from the browser rather than
the App Store.

1. Open the URL in **Safari**. This only works in Safari — Chrome and Firefox on
   iOS cannot install web apps.
2. Tap the **Share** button.
3. Tap **Add to Home Screen**, then **Add**.

It now launches full screen with no browser chrome, keeps working with no
network, and shows up in the app switcher like any other app.

---

## Check it actually works

Open the app and run through this. It takes a minute.

- [ ] A staff appears with a treble clef and four empty bars, with a line
      underneath offering to open a MusicXML file.
- [ ] **Open a `.mxl` exported from Audiveris or MuseScore** — the folder button
      beside the wordmark, or just drag the file onto the window. The score
      appears engraved, and the toast names the title, the parts and the bars.
- [ ] Open a plain `.musicxml` or `.xml` the same way.
- [ ] Tapping between the staff lines places a note at that pitch.
- [ ] Tapping a note selects it; it turns blue.
- [ ] `↑` and `↓` move the selected note by step.
- [ ] **Drag a note up or down** — on any bar, including the last. A chip names
      the pitch while you drag, and the note lands where you let go.
- [ ] The **▲ ▼ 8va 8vb** buttons in the Notes tab move the selected note.
- [ ] **Play** sounds the notes and highlights them in amber as they pass.
- [ ] **Score settings → Export MusicXML** downloads a file.
- [ ] **Score settings** lists the staves, and **Add staff** adds one.
- [ ] **New from template** → *SATB with accompaniment* gives six staves,
      bracketed for the voices and braced for the piano.
- [ ] Place a note, select it, turn on **Chord** in the Notes tab, then tap two
      more pitches in the same bar. They stack into one chord on one stem, and
      **Play** sounds all three.
- [ ] **Lyrics** → tap a note, type `Glo`, press `-`, type `ri`, press `-`, type
      `a`, press space. The three syllables appear under the notes joined by
      hyphens, and the cursor has moved on.
- [ ] Set **Verse** to 2 and type again — a second line appears below the first.
- [ ] **Notes → Voice 2**, then tap low on the same staff. A second voice appears
      with its own stems, and bar 1 still refuses a fifth beat.
- [ ] Reloading the page brings the score back.
- [ ] Turning off Wi-Fi and reloading still opens the app.
- [ ] The bottom of **Score settings** shows a build line ending in
      `audio running @ 44100Hz` once you have pressed Play. If it still says
      `suspended` or `not started` after pressing Play, the system refused the
      audio engine — that is the thing to report, not "no sound".

If all of those pass, the install is sound.

---

## Running it locally while you work on it

```bash
npx wrangler dev
```

Serves on `http://localhost:8787` with the same routing as production. There is
no build step — the browser loads the source files as written, so a save and a
refresh is the whole edit loop.

---

## Updating

Change files, then:

```bash
npx wrangler deploy
```

Open pages pick up the new version on their next load. You do not need to bump
any cache version by hand; the service worker fetches the app from the network
first and only falls back to its cache when there is no network.

The one exception is `public/vendor/verovio-toolkit-wasm.js`, which is cached
hard because it is 7 MB and pinned to a version. If you ever replace it, bump
`VERSION` in `public/sw.js` in the same commit.

---

## When something goes wrong

### "npm ci can only install packages when your package.json and package-lock.json are in sync"

Cloudflare's build runs `npm clean-install` whenever it finds a lock file, and
that command refuses outright if the lock file and the manifest disagree — it
will not quietly fix the difference.

This project has **no dependencies**, so the simplest cure is also the right
one: there is no `package-lock.json` in it, and `package.json` declares nothing
to install. The app imports nothing from npm — Verovio is vendored in
`public/vendor/` — and `wrangler` is run through `npx`, which fetches it on
demand rather than installing it into the project.

If you ever run `npm install` and it writes a lock file, delete it again. A lock
file with nothing to lock has no upside here and is one more thing that can
drift out of step.

**`Unsupported Node.js version` / wrangler won't start**
Node is older than 22.19. Check with `node -v` and upgrade.

**`Could not resolve binding` or `bucket does not exist` on deploy**
The binding lines in `wrangler.jsonc` are uncommented but the resources were
never created. Either run `./setup.sh`, or comment those two lines back out.

**`database_id` is invalid / still says `PASTE_FROM_SETUP`**
Same cause. Run `./setup.sh`, or run `npx wrangler d1 info notawrite` and paste
the uuid in yourself.

**App loads but the score area is empty, or says *Could not start the engraver***
`public/vendor/verovio-toolkit-wasm.js` did not get uploaded. Confirm the file is
there and is about 7 MB, then deploy again.

**Tapping the staff does nothing**
You are probably tapping outside the staff — the writable area reaches about
three ledger lines above and below, and no further. If it is dead everywhere,
force a reload (hold the reload button in Safari, choose *Reload Without Content
Blockers*) to shake off an old service worker.

**Toast says cloud save is unavailable**
Expected on Path A — the score is still autosaved in the browser. Run
`./setup.sh` if you want it stored in your account.

**No sound on the iPad**
Check the silent switch and the volume. Audio also cannot start until you tap
something, so press **Play** rather than expecting sound on load.

**A redeploy doesn't show up**
Close the app fully (swipe it away in the app switcher) and reopen. If it
persists, delete it from the Home Screen and add it again.

---

## Removing it

```bash
npx wrangler delete                        # removes the Worker and its URL
npx wrangler r2 bucket delete notawrite-media   # Path B only
npx wrangler d1 delete notawrite                # Path B only
```

On the iPad, press and hold the icon and choose *Delete App* — this clears the
browser-stored scores too, so export anything you want to keep first.
