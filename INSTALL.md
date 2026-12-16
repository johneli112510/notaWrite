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

## Put it on your own domain

The domain has to already be in the same Cloudflare account. Edit
`wrangler.jsonc`, uncomment the `routes` line and set the hostname:

```jsonc
"routes": [{ "pattern": "notawrite.eligioardales.app", "custom_domain": true }],
```

Then `npx wrangler deploy` again. Cloudflare creates the DNS record itself.

---

## Install it on the iPad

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
- [ ] **Play** sounds the notes and highlights them in amber as they pass.
- [ ] **Score settings → Export MusicXML** downloads a file.
- [ ] Reloading the page brings the score back.
- [ ] Turning off Wi-Fi and reloading still opens the app.

If all eight pass, the install is sound.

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
