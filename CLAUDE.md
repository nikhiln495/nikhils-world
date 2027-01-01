# Rules for working on Nikhil's World

**Start every build session by reading `feedback:app`** (the "Feedback for the app" box on the System tab and the
Feedback button at the bottom of every tab; `{ entries: [{ id, at, date, screen, text, status }] }`, status
`new | planned | done`; format in `docs/DATA-FORMAT.md`). Read it through the Firestore REST recipe in that file, then
plan from what is `new`. Feedback is append-only: never delete an entry; a build session may set `status`.

The app is one file, `index.html` (React via Babel in the browser, Firestore for data). Grep for what
you need; don't read it end to end.

## Pull requests and merges

Merging to `main` deploys to the live app. Codex and Claude should open a pull request and leave it open
unless Nikhil explicitly authorizes a merge. He can authorize a specific PR or give permission up front
to merge all the PRs needed for a particular job. In the latter case, carry that permission through every
part of the job until it is complete, without asking again. Keep unrelated PRs out of scope.

For each authorized PR, wait for the test harness and required checks to pass on the latest revision.
Respect branch protections and required reviews. Fix failures within scope and rerun the checks. If a
blocker remains, leave the PR open and explain what is blocking it. Otherwise merge through GitHub,
verify the result and continue with the next part.

## Two addresses, no build step

The same `main` branch is served at two addresses, and **every change must work at both**:

- **https://nikhils-world.web.app/** — Firebase Hosting, deployed by `.github/workflows/firebase-deploy.yml`
  on every push to `main`. This is the one Nikhil uses.
- **https://nikhiln495.github.io/nikhils-world/** — GitHub Pages, straight from `main`'s root, under the
  `/nikhils-world/` sub-path. There is no build step.

So: every path is relative (`sw.js`, `manifest.webmanifest`, `icons/…` — never a leading `/`), nothing
depends on which host serves the page, and nothing needs a build step. `scripts/sw-test.js` serves the repo
at `/` and at `/nikhils-world/` and checks both.

## Offline

The app opens and saves without internet (`sw.js`, registered at the end of `index.html`):

- The page is network first (a new deploy reaches the device on its next online open); the stored copy is
  used offline, or when the network hasn't answered in 3 seconds.
- Scripts, styles and fonts from other sites are stored on their first load and served from storage after
  that. **Outside scripts use pinned versions in the URL** (`react@18.3.1`, `firebasejs/10.12.2`), so a
  stored copy is never stale. (The one exception is `accounts.google.com/gsi/client`, which Google doesn't
  version; it is never stored. If its first load fails, `nwGsiLoad()` loads it again; every sign-in goes through `nwGsiToken()`, never `google.accounts` directly.) Firestore, other Google APIs, `accounts.google.com` and
  `cloudfunctions.net` are never stored.
- **Every feature must open and save offline using this device's copy.** Read through `window.storage`
  (offline, `get`/`getAll` answer from this device's copy at once) and never wait on a network call before
  showing the screen. A save offline returns `'device-only'` and uploads when the device is back online.
  This device's copy is in IndexedDB behind an in-memory copy loaded before the first screen (`docs/DEVICE-STORAGE.md`);
  localStorage is only the fallback when IndexedDB is unavailable. The System tab shows what it holds (offline copy,
  caches that can be cleared, what is waiting to upload) and the browser's real numbers. The "device full" message
  shows only at 85% or when a save did not fit. A write that does not fit returns `false` ("nothing was stored");
  never swallow it.
- The System tab shows the running version: a short hash of the page's scripts. The same file gives the
  same version at both addresses; any code change gives a new one. Nothing to bump by hand.
- **If loading ever breaks because of the service worker**, propose this replacement for `sw.js` in a PR.
  After deployment, both addresses pick it up on their next online open. It removes its stored copies, unregisters itself
  and reloads open tabs from the network. Restore the real `sw.js` once the fix is in.

  ```js
  // sw.js — kill switch: removes the offline copy and unregisters.
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
      const ours = (await caches.keys()).filter(k => k.endsWith(':' + self.registration.scope));
      await Promise.all(ours.map(k => caches.delete(k)));
      await self.registration.unregister();
      // Reload open tabs only if there was a copy to remove (the page registers sw.js again on every load,
      // so this keeps it from reloading forever).
      if (ours.length) for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url);
    })());
  });
  ```

## Data

1. **Every read and write goes through `window.storage`.** No feature calls Firestore
   (`db.collection(...)`) or `localStorage.setItem` itself. The only exceptions are the storage layer
   (between `NW-STORAGE-LAYER START` and `NW-STORAGE-LAYER END`), the Drive token cache
   (`NW-TOKEN-CACHE`) and the device-only cache (`NW-DEVICE-CACHE`, see below).
   `scripts/storage-layer-check.js` fails the harness otherwise.
   - **`NW-DEVICE-CACHE`** holds what must stay on one device and never reach Firestore (appdata is publicly
     readable): the Ledger link (`__nw_ledger_link`), the last Ledger read with its time (`__nw_ledger_cache`, work
     rows already left out), changes waiting to be sent to the Ledger (`__nw_ledger_pending`), Brain Dump
     `confidential:` captures (sent only to the private `Brain Dump Confidential <Mon YYYY>` doc) and their status (`__nw_dump_queue`; every other capture, work: included since Nov 25, is in `dump:captures:<YYYY_MM>` through
     `window.storage`, since build v5), the Brain Dump history (`__nw_dump_hist`), photos and recordings on their way to Drive (`__nw_media_list`, `__nw_media:<id>`; the files
     themselves never go to Firestore) and drafts of text that is
     Ledger or Brain Dump text (`useDeviceDraft`, `__nw_dev_draft:*`). Those inputs do **not** use `window.useDraft`
     (it saves to Firestore). All keys start with `__nw`, so a fallback backup leaves them out. It is read and written
     through `nwDev.get/set/del`, which stay synchronous: IndexedDB behind an in-memory copy loaded before the first
     screen (`window.storage.dev`; `docs/DEVICE-STORAGE.md`). `nwDev.set` returns `false` when nothing was stored.
     **A cache** (`__nw_dump_hist`, `__nw_ledger_cache`, or a new key named `__nw_cache:<name>`) can be thrown away and
     read again; "Clear caches" on the System tab removes only those. **Pending sends** (`__nw_ledger_pending`,
     `__nw_dump_queue`, device drafts, the upload queue) are never removed by the app.
   - `get(key)` → `{ value } | null` — the whole value (for a key in `SEALED_LOG_KEYS`: the active doc).
   - `getAll(key)` → the whole history (sealed parts + active, merged in order, deleted items left out).
     Use it on every screen that shows history.
   - `set(key, value)` → `'cloud' | 'device-only' | false`.
   - `deleteItem(key, { date } | { id } | { index }, { value })`, `restoreItem(key, …)`,
     `deletedItems(key)` — deletes for keys in `SEALED_LOG_KEYS` (see 2).
   - `listPrefix(prefix)`, `exportRawDocs()`, `setDoc(id, fields)`, `setExact(key, value)` (backups only).
2. **Nothing seals unless its key is in `SEALED_LOG_KEYS`** (one constant in the storage layer; today only
   `kaizen4:logs`). Every other key is stored whole: over 900,000 bytes it is split into pieces by itself,
   and a banner warns when a key passes 5 MB. Add a key to `SEALED_LOG_KEYS` only for a log that grows
   forever and is read with `getAll`; for those, the oldest items move into read-only sealed parts at
   800,000 bytes. Don't build your own rollover or archive docs, and never write, rewrite or delete a part
   doc.
   **Every item stays editable and deletable.** An edit is saved in the active doc and wins over the copy
   in a part. A delete of an item that has a copy in a part goes through `window.storage.deleteItem`: it
   removes the item from the active doc and adds a deleted marker there; the part keeps the original, and
   `restoreItem` (removing the marker) brings it back. Kaizen's Reflect shows "Deleted days" with Restore.
3. **Every save shows cloud vs device.** Check what `set` returned: say "saved" only for `'cloud'`; for
   `'device-only'` say it is on this device only, not in the cloud yet; for `false` say nothing was
   stored. (A banner on every tab and the status line also report it, but the screen that saved must
   not claim "saved".)
4. How parts, sealed docs, deleted markers, split values and conflict copies are stored, and the backup
   file format: **`docs/DATA-FORMAT.md`**. Read it before touching the storage layer or reading the data
   from outside the app. The Drive backup that runs on its own is `tools/drive-backup.gs`
   (setup: `docs/DRIVE-AUTO-BACKUP.md`); its merge must keep matching `getAll`. After each confirmed backup it also rewrites `nikhil-world-digest.txt` (the last 14 days as plain text, one file that keeps its ID, for other assistants to read from Drive); a digest problem never fails or undoes a backup. A separate Apps Script project, "NW Inbox" (voice memos to text, Fireflies to Drive), lives in `tools/inbox/` (setup: `docs/INBOX-SETUP.md`). Since Nov 27, 2026 its `Sort.gs` also files what a voice memo says (joys, predictions and outcomes, Went wrong, practice reps) into `appdata` the way the app does, by the outside-writer rules in `docs/DATA-FORMAT.md`; entries it writes carry `source: "voice"` and `device: "NW Inbox (voice memo)"`.
   Since Nov 29, 2026 its `Consolidate.gs` reads the Brain Dump, everything saved in the app (since Dec 24, 2026), Gmail and everything that lands in Google Drive (`Drive.gs`, since Dec 24, 2026) once an hour and files tasks into the Ledger and wins, predictions and outcomes into `appdata` (`device: "NW Consolidator"`; never work items), marks what he finished done (also things that were never a task; since Dec 24, 2026; words older than a week make no new task and close only what was there then: `nwcOldWords_`, Dec 25, 2026), and writes the brief and the handoff Doc, with a dry run on until he turns it off; shapes in `docs/DATA-FORMAT.md`, setup in `docs/INBOX-SETUP.md`.
   Since Dec 25, 2026 its `Edits.gs` reads what he changes later, in the app or in the Doc, as said when he changes it: only the changed sentences are new, what they became follows, and a question about what he took out stays only while its result is still there.
   Since Dec 25, 2026 its `Provider.gs` writes a private draft update for the people who treat him (names, ids and settings are in the private log sheet only; it never sends).
   Since Dec 25, 2026 its `Talks.gs` tells who was in a recording from the recorder's own transcript, minutes after it ends, reads his words in it, and knows when he last spoke with one of them.
   Since Dec 26, 2026 only what is his own is filed as his: another person's life, a question to an assistant and how something is right now are no struggle or prediction of his (`nwcNotAhead_`, `nwcNoFiller_`).
   Since Dec 26, 2026 the card with people to call and the line about it in that draft count only what he says himself (`nwkWhose_`), and the draft dates a note by when its words were written (`nwpWritten_`).
   Since Dec 26, 2026 its `Calendar.gs` puts what has a day into his calendar by itself, from every source: private, no guests, how sure it is in the title, nothing twice. Only an entry it made
   and he has not touched may be moved or taken out. `Watch.gs` says in the brief when a source stopped coming in.
   Since Dec 26, 2026 its `Learn.gs` writes what can be learned from his edits, corrections, taps and remarks into his rules page (a line he deletes there never comes back, one he changes is his), and
   `Now.gs` keeps one short list of what is true now for the handoff. Nothing about other people's lives, his health or his character is learned; neither goes to Firestore, except up to eight
   lines on how he likes messages and answers (`brief:today` `how`), which `pHow()` adds to every Claude call of the app.
   Since Dec 26, 2026 its `Recorder.gs` reads every recording that nothing has read 12 hours after it ended, and takes the recorder's own transcript (ElevenLabs) unless the switch in the app says Gemini
   (`settings:recordings`); the cloud worker is the fallback. Words of somebody else that he pasted under "her post:" are not his (`nwcNotPasted_`). A day without a year is the one that comes, or one of the last 90 days.
   Since Dec 26, 2026 its `Close.gs` closes worries, predictions, challenges, what went wrong and items for the session when what he said or did shows it (`settled` in `docs/DATA-FORMAT.md`): with the proof, undone in one tap,
   never because time went by. A worry and a prediction close separately. The words of an old worry never stand on the first screen. The brief (`asks` in `brief:today`) asks only when waiting could cost him something. The rest wait behind "Catch up" for up to two weeks.
   Since Dec 26, 2026 the part of its messages to the model that is the same for a run (rules and lists) is sent once (`nwcSameStart_`, `nwcKept_`): put what is the same for every text before `NWC_SPLIT`, what belongs to one text after it.
   Since Dec 30, 2026 its `Fallback.gs` keeps the brief moving when there is no full run (the day's run time is used up, or Google stopped the run before): the Ledger and the calendar are read, no model is
   asked, and `partial` in `brief:today` says what is new and what is from the last full brief. It runs inside the hourly run, under its lock. The Ledger lines of both come from `nwcBriefRows_`: change them there.
   When the brief is over 90 minutes old the app also shows today's steps from this device's own Ledger and calendar copy (`nwbBehind`); it never writes `brief:today`.
   **A new key or field the app saves goes into `NWA_FIELDS`** in `tools/inbox/Consolidate.gs`, with what the consolidator does with it (read as his
   words, context, read elsewhere, or skipped and why). `scripts/dec24-coverage-test.js` runs last in the harness, sees what every page test saved,
   and fails on one that isn't listed.

## No secrets

The repo may be public. Never commit secrets: no tokens, passwords, service-account files or private keys.
(The Firebase web config in `index.html` is a public identifier, not a secret; the data is guarded by the
Firestore rules. The Drive token stays in the browser only.) `tools/drive-backup.gs` holds no keys: it runs
as Nikhil's own Google account.

## Tests

5. **New screens get harness tests** (`scripts/p1-test.js` for screens, `scripts/storage-test.js` for
   the storage layer, `scripts/backup-test.js` for backups and Drive, `scripts/sw-test.js` for offline,
   `scripts/notes-test.js` for drafts, notes, the Saved bar, the cost tracker and room on this device).
   In `p1-test.js`, the Practice tab may read and write `practice:` and `notes:` keys and nothing else.
   Use the in-memory mock or the fake Firestore in `scripts/p1-check.js` (`openPage({ fakeFirestore })`
   runs the real `window.storage`). Never touch the live Firestore, its rules, the Cloud Functions or
   Google Drive from a test; mock every Google request.
6. **Run the full harness before any PR** and put the result in the PR:
   `NODE_PATH=$(npm root -g) node scripts/harness.js`
   It runs the storage-layer check, the page-load check (no console errors), every screen scenario, the
   storage, backup and offline tests, and checks that `index.html` has no direct `api.anthropic.com` calls.
   Several files run at once (`HARNESS_JOBS`, by default one for each processor, 2 to 4), so a test file may not use a fixed port or a
   shared temp file. Words after the command run only the files whose name holds one of them (`… harness.js sw-test`).
7. **`bash scripts/check.sh` runs the fast checks** (no browser, about 10 seconds): the two `index.html` checks
   above, a scan for keys and tokens, the storage-layer check and the NW Inbox tests. In a cloud session it also
   runs by itself each time you try to finish (the Stop hook in `.claude/settings.json`). If it fails, fix the
   cause rather than the check; if a check looks wrong or you can't reach something, stop and say what's blocking
   you. The browser tests stay in the full harness, which CI runs on every pull request.
8. `.claude/settings.json` blocks direct pushes to `main`, direct Firebase deployments, throwing away work
   (`reset --hard`, `clean`, `stash drop`) and editing the checks themselves (`scripts/check.sh`, `.claude/`,
   `.github/workflows/`). For PR merges, follow **Pull requests and merges** above.

## Screens

Every entry the app records can be edited later, including the date and time it happened, and can carry a note. A new entry type gets a date-and-time control, a note field and an edit path when it is added.

**Everything should be editable and undoable.** Keep an edit path for writing regardless of who supplied it, including predictions, quoted results, the brief and AI suggestions. Preserve the original evidence. Each action needs an Undo that reverses its related changes together, including actions that leave the current screen. Cancel pending work by id. For applied work, check the identity and what was saved before restoring earlier values. Keep later edits intact. Say when something outside the app can no longer be reversed.

- Sized for a 390-px phone screen; plain, literal words; fewest taps.
- **Every text input uses the drafts hook** (`window.useDraft(tab, id, initial)`, or `window.useDraftForm`
  for a form; a flow in progress is one draft object). It saves about 1 s after typing stops into one small
  doc per tab (`practice:drafts` for Practice, `drafts:<tab>` elsewhere), restores when the screen opens, and
  `clear()` goes on submit. Search boxes and pickers that only filter what's shown are not drafts. Drafts and
  notes docs merge across devices in the storage layer (never a conflict copy); see `docs/DATA-FORMAT.md`.
- **Every log action uses the shared Saved / Add note / Undo bar** (`window.nwLog({ tab, what, scope, sig,
  run })`, or `window.nwShowBar(...)` for a save that already happened). `run()` returns `{ where, undo,
  addNote?, ref }`; the bar says "Saved" only for `'cloud'`. "Add note" goes on the entry when its shape has
  a note field (`myNote` on Practice entries), otherwise to `notes:<YYYY_MM_DD>` with a `ref`. "Undo" removes
  exactly that entry (for keys in `SEALED_LOG_KEYS`, whole items go through `window.storage.deleteItem`).
  Disable the button while its save runs (`window.useBusy()`); a repeat of the same entry within 60 s shows
  "Already logged · Log again".
- **Text that is Ledger or Brain Dump text uses `useDeviceDraft`, not `useDraft`** (drafts sync to Firestore; the Ledger
  link, Ledger comments and steps, and Brain Dump captures must stay on the device). See `NW-DEVICE-CACHE` above.
- **Every flow starts with the optional "What's going on right now?" line** and every step screen has
  "Ask about this step". Claude calls pass `screen` to `pCallClaude`; `cache_control` is set only on a follow-up
  within 5 minutes on the same screen.
- **Every step screen gets "+ Note"** (`window.NwStepNote`, closed by default); step notes are saved on the
  entry as `stepNotes: [{ step, text, note }]`.
- **An entry keeps the day and clock of where he was** (Dec 25, 2026): a practice entry, joy or Went wrong entry is saved with `time` (that clock) and `happenedAt`
  (the moment), always both together. Show and edit it through `pTimeOf`, `pWhenDay`, `pOnClock` and `pFromClock`, never with the device's clock alone.
- **A box where he can write several things** (joys, wins, worries, predictions, feedback …) takes several: `useSeveral` and `NwSplit`, one entry each, one Undo.
- A day's entries are shown, and sent to Claude, in time order (no time last) without reordering what's
  stored (`window.nwByTime`).
- The Note button (left of the status line, every tab) saves to `notes:<YYYY_MM_DD>`; a tab says where it is
  with `window.nwSetContext(tab, { screen, practice, step })`.
- **Claude calls never force a tool.** The current models answer 400 to `tool_choice` of type `tool` or `any` (`auto` is fine).
  A fixed JSON shape goes through `pCallClaude({ format })` (`output_config.format`, `json_schema`): `additionalProperties: false`
  on every object, nullable as `anyOf` with null, no `minimum`/`maximum`/`minLength`/`maxLength`, `minItems` only 0 or 1, no
  property that asks for reasoning. A non-200 from the proxy shows the API's own message (`pProxyError`). The harness fails if
  `index.html` ever sends a forced tool choice.
- **The web app's Google Calendar access is read only and device only** (`__nw_cal_token`, `__nw_cal_cache`; titles can hold other people's names).
  Calendar items are givens: the day's three are chosen around them, and Claude is told they are fixed. Work events go to
  Claude as "Work event, busy" with times only. The separate NW Inbox Apps Script has a Calendar writer (`CONSOLIDATE_CALENDAR`).
  Limit it to private entries on the owner's primary calendar. Only an entry that Inbox made itself and he has not changed may be
  moved or taken out: when a later message says so, or he corrects it. Never invite guests, notify others, edit an entry
  of his or copy Calendar data to app storage. Gmail writes are limited to creating unsent drafts when enabled.
  Never send mail from these automations. See docs/INBOX-SETUP.md.
- **Today's three** (`practice:three:<YYYY_MM>`, `practice:three-start`; shape in `docs/DATA-FORMAT.md`). Every other tab that
  adds to the one-line context for Claude does it through `pContextLine`, which now includes the three (a Ledger step is not
  named there, because that line is saved with the answer).
- **Home is the first tab** (his Dec 24 feedback): Wake up, the brief, and a button to Pending (which has no tab of its own). The tab bar stays at eight.
- **The brief** (`brief:today`, `brief:answers`, `brief:talk:<month>`, `brief:days:<month>`; Dec 24, 2026; shapes in `docs/DATA-FORMAT.md`). The consolidator writes
  `brief:today` and keeps each day in `brief:days`; the app only reads them and saves each tap as an entry in `brief:answers`. Any line can be written about at any time
  (`brief:talk`): Claude answers there from this device's Ledger copy, a change he asked for is a tap or is made by the consolidator, and a comment on a work line
  stays on the device. Every comment goes straight into the Ledger row from the app (`nwbLedgerNow`, `led: "app"`); without a Google sign-in the consolidator puts it there. Work names never go into either: the app takes them from its device copy of the
  Ledger by the row's tag (`nwbTag` = `nwcKeyTag_`). The card with people to call (`NwCareCard`) shows by itself over every screen, with a date and time
  and numbers, never his words, and the person to call stays on the device. "Write it" (Dec 26, 2026) writes the message a step is about; the app never sends it, it opens WhatsApp, Messages or Mail with it. Its word lists are the same as `nwiCare_` in `tools/inbox/Code.gs`
  (`scripts/dec24-app-test.js` compares them): change both.
- **Every block of the daily schedule opens in place** (Jan 1, 2027, his feedback myblitotmzn6; `NwDayOpen`): what it is about, its link, the Ledger rows behind it, what he wrote earlier in
  the thread, a timer, a place to write, comments with Claude's answers, and Edit. The plan is a private sheet (`Daily`, `DayLog`; shapes in `docs/DATA-FORMAT.md`). His edits, comments and words
  are appended to `DayLog`, never written over `Daily`; a comment on a Ledger step also goes into that row, any other comment and what he writes also go to the Brain Dump. Nothing of it goes
  into appdata, and the shared bar gets only a general name for it. A new kind of block must open too.
- **`Completed_At` is written as `YYYY-MM-DD HH:mm` in local time** (`nwLedgerStamp`), the Ledger's own format.

## Matching incoming Ledger tasks

The source of the shared rule is the block marked `BEGIN shared Ledger matching` in
`tools/inbox/Consolidate.gs`. Keep its copy in `index.html` identical. Both runtimes
run directly from source. `node scripts/task-match-test.js` compares the blocks and
exercises both writers. Preserve the quote mark, the previous row identity in Comments,
and the work boundary. Keep Undo details in the private log or device storage.
