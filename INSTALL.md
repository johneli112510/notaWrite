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

## The native iPad app (.ipa)

`ios/` holds a native iOS shell, built the same way as Voice Guides Pro: an
XcodeGen manifest, no committed `.xcodeproj`, and a GitHub Actions workflow that
compiles it on a macOS runner and produces an **unsigned `.ipa`**.

It is a wrapper, not a rewrite. A native rewrite is not realistic here — the
engraving is Verovio, and there is no Swift equivalent to port it to.

### The app loads your live site

This is the important design choice. The shell points at
`https://notawrite.johneli112510.workers.dev` rather than bundling a copy of the
web files. That means:

- **Deploying updates the installed app.** Push to GitHub, Cloudflare rebuilds,
  and the app picks it up next launch. No new IPA, no re-signing, no reinstall.
- **It still works offline.** The service worker caches everything on first
  launch. Only the very first run needs a connection.
- **You almost never rebuild the IPA** — only when the native shell itself
  changes, which is rare.

If the address ever changes, it is one line in `ios/App/WebHost.swift`:

```swift
static let siteURL = URL(string: "https://notawrite.johneli112510.workers.dev")!
```

### Getting the IPA from GitHub

1. Open the **Actions** tab on your repo.
2. Pick **iOS build** in the left sidebar.
3. Press **Run workflow** → **Run workflow**.
4. Wait 5–10 minutes. macOS runners are slow to start.
5. Open the finished run and scroll to **Artifacts**.
6. Download `notaWrite-unsigned-ipa-<number>`. The `.ipa` is inside the zip.

To publish a release at the same time, put a tag such as `v0.1.0` in the
**release_tag** box when you press Run workflow.

### Build numbers

Three numbers, shown together at the bottom of **Score settings**:

```
notaWrite 0.2.0 build 1 · app 0.1.0 (7) · web a3f91c2b · 16 Dec 14:32
```

- **notaWrite 0.2.0 build 1** — the source. It matches the zip you unpacked, so
  if you are unsure which download is on the iPad, this is the answer. It lives
  in `public/version.json`.
- **app 0.1.0 (7)** — this IPA, from Actions run 7. Changes only when you
  install a new one.
- **web a3f91c2b** — the Cloudflare deployment currently loaded, and when it
  went out. Changes on every push, with nothing to bump by hand.

The last one answers "is the iPad showing my latest work?" — compare it with
the version id in your Cloudflare deploy log.

Each zip is named for the source build (`notaWrite-0.2.0-build1.zip`), so the
file in your Downloads folder and the line in the app always agree.

### When the Actions tab is not telling you anything

**An empty log download.** If "Download logs" gives you a zip of about 22 bytes
that unpacks to nothing, the run produced no job logs at all. That means one of:

- the run was **cancelled** before any job wrote anything;
- every job was **skipped**;
- the run **never started a job** — usually no runner, or the workflow did not
  apply to that push.

It does not mean the build failed. A failed build has logs.

The workflow now runs a short **preflight** job on a Linux runner before the
macOS build. It always produces logs, and it lists what the repository actually
contains. If the IPA is missing, open that job first — it answers the question
the macOS job cannot when it never starts, namely whether `ios/` and
`.github/` made it into the repo at all. Both are easy to leave behind: `.github`
is a hidden folder and some file managers skip it silently.

**No runs at all.** Check the branch. The workflow fires on pushes to `main` and
to `master`; if your default branch is named something else, add it under
`on: push: branches:` in `.github/workflows/ios.yml`.

### When you actually need a new IPA

The workflow runs on every push, so there is always a fresh one waiting. But
you rarely need it: **the app loads your live site**, so editing `public/` and
pushing reaches the installed app on its next launch, with no IPA and no
re-signing.

A new IPA is only required when the native shell itself changes — the Swift in
`ios/`, the app icon, the bundle name. If you later want to stop building on
every push, the workflow file shows how to narrow it to `ios/` alone.

### Installing it from Windows

The IPA is unsigned and will not install as it stands. Sideloadly signs it with
your own Apple ID on the way in.

**Once, to set up:**

1. Install **iTunes** and **iCloud** from apple.com — not the
   Microsoft Store versions, which do not let Sideloadly talk to the device.
   If you have the Store versions, remove them first.
2. Install **Sideloadly** from [sideloadly.io](https://sideloadly.io).
   Windows 7 and up; 10 or 11 recommended.

**Each time you install:**

3. Connect the iPad by USB and unlock it.
4. Open Sideloadly, drag the `.ipa` in, enter your Apple ID, press **Start**.
   The password is asked separately and goes to Apple, not to Sideloadly.
5. On the iPad: **Settings → General → VPN & Device Management** → tap your
   Apple ID → **Trust**.

### The 7-day problem, and how much it matters

A free Apple ID signs apps for **7 days**. After that the app stops opening and
has to be signed again. A computer is needed for each install, though Sideloadly
can refresh over Wi-Fi once the first USB install is done.

Because the app loads the live site, this is less painful than it sounds: the
weekly refresh is only to keep the *shell* alive. Your actual work — scores,
features, fixes — flows in through Cloudflare and never waits on a signature.

If the weekly refresh becomes annoying, the alternatives are:

| | Free Apple ID | Apple Developer Program |
|---|---|---|
| Cost | nothing | **US$99 a year** |
| Install | Sideloadly from the PC | TestFlight, straight onto the iPad |
| Lasts | 7 days | a year |
| Others can install | no | yes |

With the paid account you never touch the PC again; without it, you do, weekly.

### A caveat worth stating plainly

The Swift in `ios/` has never been compiled — this workspace has no Xcode and no
iOS SDK. That is exactly the gap flagged in the Voice Guides Pro audit, so the
workflow compiles on every push rather than only when someone remembers to try.
Expect the first run to surface something; the error will be in the Actions log.

It is deliberately small — under 200 lines across three files — so there is not
much that can be wrong.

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

- [ ] A staff appears with a treble clef and four empty bars.
- [ ] Tapping between the staff lines places a note at that pitch.
- [ ] Tapping a note selects it; it turns blue.
- [ ] `↑` and `↓` move the selected note by step.
- [ ] **Drag a note up or down** — on any bar, including the last. A chip names
      the pitch while you drag, and the note lands where you let go.
- [ ] The **▲ ▼ 8va 8vb** buttons in the Notes tab move the selected note.
- [ ] With the pencil on, **dragging with a finger scrolls** the score, and
      **drawing with the pencil does not move the page**.
- [ ] **Play** sounds the notes and highlights them in amber as they pass.
- [ ] **Score settings → Export MusicXML** downloads a file.
- [ ] **Score settings** lists the staves, and **Add staff** adds one.
- [ ] **New from template** → *SATB with accompaniment* gives six staves,
      bracketed for the voices and braced for the piano.
- [ ] The pencil button turns blue, and drawing a notehead with a stem on a
      staff produces a note at that pitch after a short pause.
- [ ] Draw **four notes in a row without pausing**. After one pause all four
      appear, in order, and the message reads `4 symbols`.
- [ ] **Scribble back and forth** over a note. It is erased, and one undo
      brings it back.
- [ ] Place a note, select it, turn on **Chord** in the Notes tab, then tap two
      more pitches in the same bar. They stack into one chord on one stem, and
      **Play** sounds all three.
- [ ] With the pencil, draw **three noteheads in one column** and one stem from
      the lowest one. They come out as a chord.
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
