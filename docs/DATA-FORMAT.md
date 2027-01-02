# How Nikhil's World stores data

Everything lives in one Firestore collection, `appdata`, and goes through `window.storage` in
`index.html` (the block between `NW-STORAGE-LAYER START` and `NW-STORAGE-LAYER END`). This page is
for anyone reading that data from outside the app (a Cloud Function, a script, the Firestore REST API)
and for anyone changing the storage layer.

Firestore rejects any doc over **1,048,576 bytes** (field names and overhead included). The app never
writes a doc over **900,000 bytes**. Anything bigger is *split* into pieces. Only the keys listed in
**`SEALED_LOG_KEYS`** (a constant in the storage layer; today only `kaizen4:logs`) are *sealed* instead:
their oldest items move into read-only parts. **Nothing seals unless its key is in that list, and every
item stays editable and deletable.**

## Doc IDs

A key like `practice:log:2026_10_04` is stored at doc ID `practice_log_2026_10_04`: each of
`: / . # $ [ ]` becomes `_` (other characters, such as `-`, stay). Every doc keeps the original key in its
`key` field.

## A plain doc

| Field | Meaning |
|---|---|
| `key` | the key the app uses |
| `value` | the value, a string (usually JSON) |
| `updatedAt` | when it was last saved (Firestore timestamp) |
| `migratedAt`, `restoredAt` | set by older code and by backup restores; ignore them |

Most docs are only this. The fields below appear only when a doc is big or is a sealed log.

## Sealed parts (keys in `SEALED_LOG_KEYS` only)

A sealed log's value is one of these shapes:

| Shape | Example | What an "item" is |
|---|---|---|
| `array` | `[{…}, {…}]` | one array element |
| `entries` | `{ "date": "…", "entries": [{…}] }` | one element of `entries`; the other fields stay in the active doc |
| `dated` | `{ "2026-10-01": {…}, "2026-10-02": {…} }` (every key starts `YYYY-MM-DD` or `YYYY_MM_DD`) | one date and its value |

When a save would take the doc (the **active doc**) over **800,000 bytes**, the oldest items move into
new **part docs** until the active doc is under **400,000 bytes** (the newest item always stays). Each
part holds at most about 600,000 bytes; a big save can make several parts at once. The order of the
steps is: write each part and wait for Firestore to confirm it, then write the trimmed active doc
together with its updated `parts` list (one write, so the active doc is never trimmed without the
record of its parts).

**Part doc** — ID `<doc id>__part_<n>`, numbered from 1, oldest first. Read-only: `window.storage.set`
refuses to write it (only a backup restore may), and nothing ever rewrites or deletes it.

| Field | Meaning |
|---|---|
| `key` | the key of the data it belongs to (same as the active doc's `key`) |
| `value` | JSON of the items it holds, in the same shape (`entries` parts hold only `{ "entries": [...] }`) |
| `sealed` | `true` |
| `partOf` | the active doc's ID |
| `n` | its number |
| `shape`, `order` | as below |
| `count` | how many items it holds |
| `rangeKind`, `from`, `to` | `"date"` with the first and last date it holds, or `"index"` with the first and last item number in the whole history (0 = oldest) |
| `sealedAt` | when it was sealed |

**Extra fields on the active doc once it has parts:**

| Field | Meaning |
|---|---|
| `parts` | list of `{ id, n, count, rangeKind, from, to, bytes }`, one per part, oldest first. This list is the record of which parts exist. |
| `shape` | `array`, `entries` or `dated` |
| `order` | `oldest-first` (the default, items appended at the end) or `newest-first` (detected when an array's first item has a later date than its last, e.g. a log that adds new items at the front) |
| `deleted` | the deleted markers (below); missing or empty when nothing is deleted |

### Editing and deleting items

Every item stays editable and deletable from the app; a part is never rewritten.

- **Edit:** the edited copy is saved in the active doc. When merged it wins over the copy in a part (same
  date, or same `id`).
- **Delete:** `window.storage.deleteItem(key, target)` removes the item from the active doc and, if a copy
  of it is in a part, adds a **deleted marker** to the active doc's `deleted` list. The marker hides that
  copy; the original stays in its part. `restoreItem` removes the marker and the item shows again.
  `deletedItems(key)` lists the markers with the items they hide. Kaizen's Reflect has "Delete this day"
  and a "Deleted days" list with Restore.

A marker is one of:

| Marker | Hides |
|---|---|
| `{ "date": "2026-09-05", "at": "…" }` | that date in every part (date-keyed logs) |
| `{ "id": "abc", "at": "…" }` | every item in a part whose `id` is `"abc"` (numbers and strings compare as text) |
| `{ "part": "<part doc id>", "index": 3, "hash": "…", "at": "…" }` | the one item at position 3 (from 0, as stored) of that part, but only while the item's JSON still hashes to `hash` (cyrb53 of `JSON.stringify(item)`, hex; `hashOf` in `index.html`). Used for items that have no `id`, so that of two identical items only the one deleted is hidden. |

Markers apply only to parts (and the old Kaizen archives below), never to the active doc's own items:
an item typed in again after it was deleted shows.

### Reading the whole history

`window.storage.getAll(key)` does exactly this (and `tools/drive-backup.gs` has the same steps):

1. Read the active doc. If it has `folding: true` (see below), its value is already whole; stop.
2. Read every part in its `parts` list, by `n` (for `kaizen4:logs`, the old Kaizen archives first).
3. Remove from the parts every item a deleted marker hides.
4. Dated: start from `{}`, copy in each part's object in order, then the active doc's object; a date in
   the active doc wins over the same date in a part (it is a later edit). Sort the dates.
5. Array / entries: put the items in time order — part 1, part 2, …, then the active doc (for
   `newest-first`, reverse each list first). If two items have the same `id` field, keep the later
   copy in the earlier position. For `newest-first`, reverse the result. For `entries`, the other fields
   come from the active doc.

A save that repeats items already in a part unchanged (a screen that read the whole history and saves
it back) has those items dropped before it is written, so nothing is sealed twice (items a marker hides
are not counted, so a deleted item typed in again is kept).

### Old Kaizen archives

Before this format existed, Kaizen's daily log was archived by hand and by an older rollover. Those docs
stay where they are and are read as sealed parts of `kaizen4:logs` (date-keyed), before its numbered
parts, in doc-ID order:

- `kaizen3_logs` (key `kaizen3:logs`, the frozen first log)
- every doc whose ID starts `kaizen3_logs_archive_`
- every doc whose ID starts `kaizen4_logs_archive_` (one of them has key `kaizen4:logs`)

They are read-only too; a `{ date }` marker in `kaizen4_logs` hides a day in them.

## Keys outside `SEALED_LOG_KEYS` that still have parts

Before sealing became opt-in, any growing value could seal. If a key outside the list still has a
`parts` list, the app reads it whole (`get` and `getAll` both return parts + active merged), and the next
save folds it back:

1. The whole value is written (split if needed), keeping the `parts` list and adding `folding: true`, so
   any reader takes the value as whole.
2. Only after Firestore confirms that write, the doc is written again without `parts`, `shape`, `order`
   and `folding`.

The part docs are left where they are (never deleted). If the screen that saved hadn't read the whole
value this session, the parts' items are merged into the value first, so nothing is left out.

## Split values (any other big value)

If a value would make its doc bigger than 900,000 bytes, the string is cut into pieces of at most
700,000 bytes (never inside a character) and stored in **piece docs**. A sealed part with one huge item
is split the same way.

**Piece doc** — ID `<doc id>__split_<gen>_<i>`, where `gen` is new for every save and `i` counts from 0.

| Field | Meaning |
|---|---|
| `key` | the key it belongs to |
| `splitOf` | the main doc's ID |
| `gen`, `index`, `count` | which save it belongs to, its position, how many pieces that save has |
| `value` | its slice of the string |

**The main doc** then has `value: null` and

| Field | Meaning |
|---|---|
| `split` | `{ gen, count, pieces: [piece doc IDs in order], bytes }` |

To read it, fetch the pieces listed in `split.pieces` and join their `value`s in that order. Check that
each piece's `splitOf`, `gen` and `index` match; if any is missing, the value can't be read (the app
then uses the device's copy, or reports an error — it never treats it as empty).

The order of the steps on save: write every new piece (each confirmed), then write the main doc pointing
at them, then delete the previous save's pieces. A save that fails part-way leaves the main doc pointing
at the old, complete pieces; any new pieces it wrote are deleted.

## Conflict copies

A save made while the cloud was unreachable waits on the device (see below). Before it is uploaded, the
cloud copy is read. If it changed since the version this device's copy was based on (its `updatedAt`
differs from the one this device last had; or this device never had a cloud copy of that key and the
values differ), the cloud copy is kept and the device's version is written beside it:

**Conflict doc** — ID `<doc id>__conflict_<timestamp>` (an ISO time with `:` and `.` as `_`, e.g.
`kaizen4_logs__conflict_2026-10-05T14_30_12_123Z`).

| Field | Meaning |
|---|---|
| `key` | the key |
| `value` | the device's version |
| `deleted` | the device's deleted markers (keys in `SEALED_LOG_KEYS` only) |
| `conflictOf` | the doc ID it conflicts with |
| `deviceSavedAt`, `cloudUpdatedAt`, `savedAt` | the device's save time, the cloud copy's time, when the copy was written |

The same check runs when a screen saves a key whose last read came from this device's copy because the
cloud couldn't be reached. The app shows a banner naming the copy and never reads it on its own. Compare
it with the main doc by hand. Backups keep it.

The exception is **drafts, notes and practice entries docs** (`practice:drafts`, `drafts:<tab>`,
`notes:<YYYY_MM_DD>`, `practice:log:<YYYY_MM_DD>`, `practice:asks:<YYYY_MM_DD>`,
`practice:joy:<YYYY_MM>`, `practice:wrong:<YYYY_MM>`): they never get a conflict
copy. Every save of them (online or uploaded later) is merged with the cloud copy first, as described next.
(Before the practice entries docs were merged, a save from a device whose copy was behind the cloud was
kept as `practice_asks_<day>__conflict_<time>` / `practice_log_<day>__conflict_<time>`. Those copies are
still in `appdata`; their entries are not in the main doc.)

## Drafts and notes (merged, never a conflict copy)

**Drafts** — `practice:drafts` (the Practice tab) and `drafts:<tab>` for the other tabs (`drafts:kaizen`,
`drafts:food`, `drafts:health`, `drafts:roulette`, `drafts:pending`, `drafts:system`). One small doc per tab:

```json
{ "drafts": { "forgot": { "v": "Keys in the car", "at": 1791133209696 },
              "flow:sc-break": { "v": { "practiceId": "sc-break", "i": 1, "before": 7, "notes": { "0": "Tight chest" }, "myNote": "" }, "at": 1791133210000 },
              "tada": { "v": null, "at": 1791133211216 } } }
```

`v` is what is typed (a string, a form object, or a flow's progress); `at` is when it was typed (ms).
`v: null` is a cleared draft (cleared on submit); it is kept so it beats an older copy from another device.
Merge: per draft id, the larger `at` wins. Drafts older than 7 days are dropped; the doc is kept under 50 KB
(cleared drafts are dropped first, then the oldest). A single draft over 20,000 characters isn't kept.

**Notes** — `notes:<YYYY_MM_DD>` (the device's local date):

```json
{ "date": "2026-10-04",
  "notes": [ { "id": "note_mux…", "at": "2026-10-04T17:00:44.866Z", "u": 1791133244866, "tab": "practice",
               "screen": "Guided flow", "practice": "countdown", "step": 1, "text": "…" },
             { "id": "note_…", "at": "…", "u": 1791133250000, "tab": "health", "text": "With breakfast",
               "ref": { "tab": "health", "what": "Taken: Etilaam", "day": "2026-10-04" } },
             { "id": "note_old", "deleted": true, "u": 1791133260000 } ] }
```

`tab` is the app tab (`roulette` = Play, `kaizen`, `food` = Fuel, `health` = Vitals, `practice`, `pending`,
`system`); `screen`, `practice`, `step` say where the Note button was pressed; `ref` names the entry a note
from the Saved bar's "Add note" belongs to, when that entry has no note field of its own (tab, what, and its
id, time or day). Merge: per note id, the larger `u` wins; a removed note stays as `{ id, deleted, u }`.
Notes are listed by `at`.

## Practice entries from two devices (practice:log:<day>, practice:asks:<day>)

Both docs are `{ "date", "entries": [ … ] }`. Every save is one Firestore transaction: read the cloud doc,
join this device's entries into it, write it back only if the doc is still the version that was read (if
another device wrote in between, Firestore runs it again). The app joins entries by `id` and preserves
each one. Predictions merge field changes as described below. For other entries the larger `u` (ms, else
`at`) wins, and on a tie this device's copy wins. A split practice log uses the same transaction for its
manifest and pieces. Offline, the save waits on the device and goes through the same merge when it uploads.

- `id` — on every entry. Claude answers: `a_<time><random>`. Reps: `e_<time><random>`. An entry saved before
  ids gets `h_<hash of its text>` (the same on every device) the first time it is saved.
- `device` — a name for the device that saved it, e.g. `"iPhone Safari k3f9"` (kept in this device's
  `__nw_device`). Entries saved before this have none.
- `u` — when the entry was last changed on a device, in ms (it changes on an edit).
- `at` — when it was first saved (ISO). Claude answers now have `at`; old ones only have `time` (HH:MM).
- A removed entry (Undo) stays as `{ "id", "deleted": true, "u" }`, so an older copy from another device
  cannot bring it back. Readers leave these out (`pRead`, `pLive`); a backup keeps them.

### Correcting writing in Practice

The question and Claude's answer stay separate. In `practice:asks`, `words`, `myTry`,
`feedback` and `myNote` are his. The answer is in `text` or the reasons inside
`tools[].input.picks[]`. An answer that came back as JSON stays JSON inside `text`.
In `practice:ramp` the answer lives in `result`. Editing the wording leaves the
original `prompt`, citations, model, usage, practice ids and Ledger references alone.

An edited answer, ramp, Today's three entry or Went wrong turn keeps
`edits: [{ at, writing: true, from }]`. The `from` object holds only the previous
values of changed fields, including the whole original answer field if it changed.
Original wording in the app comes from these records. Undo restores those fields
and the preceding edit list. The app checks the saved values again on both writes.
An edit to a date uses `happenedAt` and `time`. A Went wrong turn uses its existing
`at` and adds `time`. A personal note is `myNote` on an entry or `note` on a turn.

The same writing history can occur on objects in the playbook and its status
history, today's plan, progress, homework and its updates, the session queue and
the gaps list. A dated update keeps its `date` in step with its edited time.
Queue items and gaps use `since`. Old list items that were plain strings stay strings.
These documents still use the ordinary document save. The editor checks the
selected item again even when the list has been reordered. The editable WhatsApp
message is a draft for the current set of requests and queue items. Copying the
draft leaves the underlying items alone.

### Homework (`practice:homework`)

Today and Dr. Shobha share `items[]`. An edit can change the title, due text,
status, assignment date and time (`assigned`, `happenedAt`, `time`), note or
tags. Both an item and its updates can carry `tags: ["Comparison"]` alongside
other labels. Edits keep the source and previous wording as described above.

- **Delete** sets `deletedAt` to an ISO instant. The item stays in place with
  its updates. Restore removes `deletedAt`. Inbox skips updates on deleted items.
- **Dismiss until** converts a future date and time on the device's local clock
  to an ISO instant in `dismissedUntil`. Show now removes the field early.
  Once that instant passes the item returns without another write. Dismissal
  leaves the due date, status and update history alone.

The open list, Wake up and the open homework section of a new Drive digest
omit deleted and currently dismissed items and statuses beginning with
`done` or `replaced`. The app keeps a separate list for each group. A past
due date alone never closes an item.

## Practice log entries (practice:log:<YYYY_MM_DD>)

New entries also carry `id` (for Undo and edits), `at` (ISO time it was logged), and when given `myNote`
(his own note: "Anything else?", the Saved bar's Add note, or an edit) and `stepNotes:
[{ step: <1-based>, text: <step text>, note }]` (only steps with a note; for Waking up, Q1 = 1, Q2 = 2,
steps from 3). `note` keeps its old meaning (e.g. the "Asked Claude" context). An edit of `time` or `myNote`
keeps the old value in `edits: [{ at, field, from }]`. Changes to `stepNotes`, `wakeDone`,
`inTheWay`, `place` and `situation` also use this history. Entries are stored in the order logged; screens show
them in time order (no time last).

### Fields added in build v3 (Nov 2026)

Practice log entries may also carry (all optional, copied as given):

- `wake` — the waking-flow record on the `waking-ladder` level-4 entry: `{ startedAt, upAt, minutesBetween,
  backs, steps: [{ n, text, source, shownAt, outcome, at, trail: [{ k, t }] }], sleeps?: [{ at, backAt? }] }`.
  `n` is the step's place in the queue ("Step n of m" on screen); `source` is the practice the step came from
  (`wake-sequence` for flow items); `outcome` is the last of `done | skipped | back | tried-another`; `trail` is
  every event on that step with its time (`shown`, `done`, `skipped`, `back`, `tried-another`). A Back is
  recorded on the step it was pressed on.
- `eyesOpen` — `{ kind: now|15|30|45|60|time, at (ISO), minutesAgo, plus? }` and `minutesEyesToUp`.
- `wakeDone` — on a `waking-ladder` level-4 entry logged from "What did you do?" (Dec 2, 2026: "I'm up and moving" on the first
  two waking screens): `[{ text, how: did|tried, from }]`, the waking steps he did or tried (`from` the practice, or `typed` for
  "Something else I did"), in the order shown. The note there is `myNote`; `note` reads `Did: …. Tried: ….`. The entry's day and
  time are the "When were you up?" he picked (so a wake-up can be logged later, on another day); when that is before the screen
  opened, `wake.startedAt`, `wake.minutesBetween` and `minutesEyesToUp` are left out (not measured). Editable in History.
  **Days without a wake-up** (Dec 25, 2026; on Home, under Wake up): tapping a day opens "What did you do?" for that day, with only the clock time he got
  up and, if he wants, the time his eyes opened. The entry has the same shape, saved under that day; `eyesOpen` is `{ kind: "time", at }` there. Until it
  is logged it is a draft of its own, `waking:<YYYY-MM-DD>` in `practice:drafts`. A day counts as having a wake-up when it has a `waking-ladder` entry
  that is not "Going back to sleep" and comes from the waking flow or has level 4; read when he opens the list, never before. The two clock times are on
  the clock of where he was that day: the offset most of that day's entries have (see "The clock where he was"), else the nearest day's within a week, else
  the device's; it is shown and can be changed. `happenedAt`, `wake.upAt` and `eyesOpen.at` are the moments, `time` is the clock time he typed. Eyes open
  later on the clock than getting up is the evening before when the two are at most 12 hours apart that way, else it is left out.
  **Since Dec 11, 2026** every "I'm up and moving" (any step screen too) opens "What did you do?", and `wakeDone` lists every
  step of that morning's routine, each with a status: `how: did | tried | none | unmarked` (`none` is Not done; `unmarked` is a
  step he did not mark, saved so History shows what was and was not done). Steps tapped Done in the flow are `did`; steps he
  skipped with Not today are `none`. Typed items are `{ how: "did", from: "typed" }`. Old entries (only `did` and `tried`, no
  `none` or `unmarked`) read as before. In History any step can be changed, including to Not done, and the routine's own steps
  that are not in the entry yet can be added. `wake` (steps with times, counts, sleeps) is unchanged.
- `inTheWay` — on the same entries (Dec 11): the "What's in the way?" answers as an array of labels (the same words as in `note`).
- `wentBetter` holds free text on a `prediction-log` entry. "Edit outcome" offers it for `didn't` or `partly` and
  lets him review an existing value for any result.
- Predict records optional `likelihood` (how sure) and optional `severity` (how bad it would be if it happened) as
  independent whole numbers from 0 to 10. The guided flow also offers these ratings. Zero is a rating.
  An unrated prediction stores `likelihood: null` so the Inbox leaves the old combined score blank.
  Outcomes and follow-up ratings use versioned Practice drafts. Changing a result keeps other fields intact.
  An older or imported `before` score retains its original meaning and is never copied into either field.
  `after` and `consequenceBad` describe the outcome. All ratings are editable from Predictions and History.
  Each change keeps its previous value in `edits`, and clearing a rating sets it to null. When either separate
  field is present, even if cleared, Inbox skips filling a missing `before`.
- Prediction entries use the same `practiceId: "prediction-log"` and store the original wording in `prediction` and
  `outcome`. Existing guided `stepNotes` remain readable. `result` is `came true`, `partly` or `didn't`. The outcome's
  ISO timestamp is `outcomeAt` and its independent Brain Dump capture ID is `outcomeBd`. The original win, chat or
  note remains a separate source. A reference such as `predictionSourceId` or `outcomeSourceId` identifies the source
  item for replay. Voice sources also carry `voice.file` or `outcomeVoice.file`. Marked app captures keep their
  original `consolidator.captureId` and a `revision` fingerprint. Keep these references across edits.
- An optional `est` map holds only unconfirmed guesses, for example `{"before":true,"tags":true,"after":true}`.
  Treat each flag independently. Never present a flagged value as a personal rating. An outcome time inferred from
  the reply timestamp also carries a flag. Factual links and verbatim wording have no flag. An absent map is valid.
- A prediction edit keeps `{at, field, from, to}`. Reviews also keep `wasGuess: true` and `confirmed`. Confirming keeps
  the same value and clears that one flag. Undo restores it and marks the review `undone`. A conflicting offline edit
  is retained with `conflict: true` and excluded from calibration. Deliberate clears have a history entry, so a later
  scan leaves them empty. Missing fields with no evidence, such as a future outcome, stay open.
- **Practice → Predictions → Review guesses** includes entries with any unconfirmed field or a question about
  whose prediction it is. A prediction needs this check when `suggested: true` or when `consolidator.attribution`
  is present and differs from `mine`. **Mine** saves `confirmedMine: true` and clears an active suggestion with
  `suggested: false`. It keeps the original attribution and every guess. Each guessed field still needs its own
  confirmation or edit. **Someone else** removes just the prediction and can be undone (see Deleting below).
  Until ownership is confirmed, suggestions stay out of the personal record, score comparisons, later score
  estimates and automatic outcome matching. Today's review counts include suggestions.
- **How close were the guesses?** uses numeric `before` and `after` reviews on live personal predictions. The gap
  is the mean absolute difference between the guess and the reviewed score. A positive mean of guess minus
  reviewed score means the guesses ran high. A confirmation counts as zero. Clears, conflicts and undone reviews
  are excluded. The app groups the breakdown by local review month and shows before and after separately.
- The Inbox estimates missing scores from wording, similar entries and the user's ratings, including zero. It gives
  more weight to shared terms, tags and people. It skips unconfirmed historical scores and ignores guessed
  historical tags, names and wording when comparing entries. The latest valid correction that still matches the
  current rating can shift future scores by up to two points. Results are rounded and limited to 0–10. A number
  in someone else's reply cannot supply the user's own rating.
- Prediction saves merge changes by field against the current document inside a transaction. A pending note append
  carries `append`, and a rebased change can retain `baseFrom`. A typed rating displaces a concurrent estimate, whose
  value stays in history. The day and any changed linked capture list each get a verified pre-write snapshot. On the
  app side this uses IndexedDB database `nw-prediction-backups`, store `kv`, key `__nw_prediction_backup:<id>:<hash>`.
  Each snapshot contains `id`, `fields` and, for a split document, `assembled`. The localStorage fallback uses the same
  key. These are device-local, separate from normal exports. The Inbox keeps the prior Firestore REST document in
  owner-only Drive storage. Both writers verify the saved version after writing.
- `sleepAt` — on a `waking-ladder` entry with no `level` and `source: "app-waking-sleep"`: the time he went back to sleep.
- `rejuvenate` entries (Nov 25, `source: "app-rejuvenate"`, no `level`): `note` is `off the bed` or `stayed where I was`,
  then what he did, `; `-separated (`mindful orientation`, `learn: <title Claude gave>`). Since Nov 30, 2026 the screen shows that note as
  text he can change before saving (`note` is then his words), and the rep can carry `myNote` (a note for the whole rep) and
  `stepNotes` (step 1 off the bed or not, 2 to 5 the orientation steps, 6 `Spun: <topic>` and its lesson). The Rejuvenate button sits next to
  Stuck. "Teach me one thing" saves its Claude answer as `practice:asks` kind `rejuvenate` (words = the topic spun).
- `pause-contain-return` entries (Nov 25, `source: "app-cascade"`, no `level`): `note` is `Return: <the small action>`, with
  `Cascade parked in the Brain Dump.` in front when he wrote one. The cascade text itself goes only to the Brain Dump
  (a `note:` capture starting `Cascade:`), never into the log. Drafts: `practice` tab, ids `cascade` and `cascade-return`.
- Stuck from anywhere (Nov 25): the bottom bar on every tab has a Stuck button (`data-nw-quick="stuck"`). It fires
  `nw-open-stuck`; the app switches to Practice and puts the Stuck screen on top once. Nothing is written.
- `counts` — count-to-60 attempts: `[{ n, seconds (one decimal), position?: lying|sitting|standing, at, seeded?,
  startedLate? }]`. Used by `passage-of-time` entries and by the waking-ladder entry.
- `place` — on `lights-out` entries: `bed | couch | other` (the line he adds is `myNote`).
- `seeded` / `dateUnknown` — an entry typed by Nikhil from his own notes (`"seeded, typed by Nikhil"`);
  `dateUnknown` marks attempts whose morning is not known (kept on Oct 10, left out of the 14-day chart).
- `situation` — the optional "What's going on right now?" line a flow starts with.

### Later updates on a prediction (Dec 21, 2026)

A prediction keeps evolving after its first outcome. `outcome`, `result`, `after`, `outcomeAt` and `outcomeBd` stay the first
outcome. Later evidence and corrections are separate items of `updates`. Each one has `{ id, at, happenedAt, time?, source: { kind, ref?, file?, captureId?, link? },
speaker: "mine" | "to_me" | "other", quote?, outcome?, result?, wentBetter?, myNote?, fear? (his own 0 to 10), consequences?: [{ text,
severity (how bad, 0 to 10, or null) }], corrects?: { update, field, index?, from, to }, conflict?, reviewed?, deleted?, u }`.

- `id` is stable for the source and excerpt (`upd:<hash>` from the Inbox, `voice:<file>:<hash>` from the voice sorter, `pu_<…>` typed
  in the app), so a retry, a replay or a mirrored copy adds nothing twice.
- Each correction names the source update in `corrects.update`. Its `field` can be `quote`, `outcome`, `result`, `wentBetter`,
  `myNote`, `fear`, `happenedAt`, `time`, or a consequence's `text` or `severity` with its zero-based `index`. For the prediction's
  own `before`, `after` or `consequenceBad` it names `entry` and also records an edit, with `wasGuess` if the old value was a guess.
  `from` and `to` keep both values. The timeline uses the newest live correction of each field. It labels an edited quote as
  the user's wording and keeps the original source, speaker and quote. New app updates record the clock's `time` alongside `happenedAt`.
- One save can append several corrections. Undo marks just those corrections deleted. The original update and other edits stay intact.
  Removing a whole update sets `deleted: true`. Undo clears that flag.
- `conflict: true` marks a result that differs from the saved one. Review guesses lists it until **Keep both** sets `reviewed: true`
  or the user corrects that result. Undo brings back the review when the result is again unresolved.
- Ratings in an update are his only (`speaker: "mine"`); someone else's message can add what happened, never a number.
- Two copies of an entry merge `updates` by `id` (the newer `u` wins), in the storage layer and in the Inbox writer.

### The clock where he was

`time` (`HH:MM`) is what the clock said when a practice entry, joy, win or Went wrong entry was saved or edited, and `happenedAt` is the moment. Their
difference is that place's offset from UTC. Since Dec 25, 2026 the app shows such an entry on the day and at the time of its own clock (`pOwnOffset`), wherever
the device is: an entry of 10:30 AM in Alaska stays 10:30 AM on that day when the phone is in India. Edit forms start from that clock and save on it. An
entry without both, or whose difference is no quarter of an hour, is shown on the device's clock, as before. Whoever writes `happenedAt` writes the
`time` that belongs to it.

## Joys (practice:joy:<YYYY_MM>)

`{ "month", "entries": [{ id, at (ISO), time (HH:MM), what, who: [names], approx?, seeded? }] }`. One doc per
month, append-only, merged by `id` exactly like the practice log (same transaction, same `u` rule). Undo
leaves `{ id, deleted: true, u }`. No ratings.

When two devices edit one Joy, Win or Went wrong entry offline, the larger `u` still wins. On a tie
the uploading device wins. The app keeps each alternate form edit once in the same entry's `edits`
as `{ at, by: "device merge", conflict: true, from: {}, to: { what, who, … } }`. The `to` fields hold
the alternate values for recovery from the saved entry or a backup. No field changed in the active
version, so `from` is empty and Inbox skips it as a new edit. The same merge runs inside the
transaction when a month has split into pieces. If the write would exceed 8 MiB, the app saves the new
pieces first and switches the month to those pieces only if the previous version is still current.
A concurrent edit leaves the local change queued for another merge.

### Wins, joys and challenges

The Wins tab lists each live entry in `practice:joy:<YYYY_MM>` once, newest first. A single entry can describe a struggle,
something accomplished and a moment of joy. For example, `facets: ["joy", "win", "challenge"]` makes that same entry
appear under all three filters. A source filter can narrow any category. Keep the original ID, words and links.

| Field | Meaning |
| --- | --- |
| `facets` | Optional array of distinct category names. The main categories are `joy`, `win` and `challenge`. A challenge means a difficulty or struggle. It can stand alone, even when nothing went wrong. |
| `kind` | Optional primary kind or more specific win type. Values include `joy`, `win`, `challenge`, `done`, `handled` ("Handled well"), `progress`, `relief`, `prediction` ("Didn't come true") and `entry` (no primary category). |
| `win` | The existing `true` flag still marks a win. Adding another category preserves a specific win type. **Since Dec 25, 2026 a joy counts as a win too, with nothing written for it**: it shows the Win label and is under the Win filter. `win: false` on a joy means he turned that off. |
| `change` | Optional. What is different for him since something: see "What changed" below. |
| `source` | `app` (default), `voice`, `braindump`, `email`, `drive`, `chat`, `fireflies` or `sheet`. An HTTPS `link` or `consolidator.link` opens the original when available. |
| `consolidator.attribution` | Optional. Wins, Joys and History show `to_me` as "Said to me", `other` as "Someone else" and `uncertain` as "Who said this?". The badge contains no sender name or evidence. `mine` and older entries without attribution have no badge. |
| `pred` | Optional `{ id, day }` pointing to a prediction in the practice log for `day` (`YYYY-MM-DD`). "Open prediction" uses this link for either the Prediction category or the "Didn't come true" win type. |

The consolidator can also include `prediction`, `went_wrong`, `worry`, `rep`, `task`, `event` or `reminder` in `facets`
when the same passage supports those labels, and since Dec 22, 2026 `humor` (something funny or playful) and `improvement` (something
he does better than before, or made work better). **Prediction** means the passage contains an expectation. The older
`kind: "prediction"` means the expectation did not come true. Each related action has its own evidence checks,
destination and log decision. A Task label alone tells you nothing about whether the Ledger has a row. Changing
these labels in the app only categorizes the entry. It cannot create, move or cancel a task, prediction or event.

Entries without `facets` keep their older display rules. A missing `kind` on those entries means Win when
`win: true` and Joy otherwise. History shows all categories for entries with `facets`. Practice → Joys retains
older entries and shows categorized entries that include Joy. A standalone `{ kind: "challenge", facets: ["challenge"] }`
appears as Challenge in Wins and History and stays out of Joys.

**Humor without a tap (Dec 22, 2026).** An entry whose words say it was funny (`NW_FUNNY`: "laughed", "joke", "lol", 😂) shows the Humor
label, older entries too. Nothing is written for it. Labels he chose himself win: `facets` the app saved, or an edit with `from.facets`.
The Joy form has "Also: Win · Humor · Improvement", the Win form the last two; the choice is saved in `facets` (and `win: false` for a joy with Win off). On an entry that already has its main label, the
consolidator can add either one by itself (`edits: [{ field: "facets", inboxFacet }]`), never over labels he chose.

**What changed (Dec 25, 2026).** `change` on an entry says what is different for him since something:
`{ dir, since?, why?, still?, checks?, quiet? }`. The entry's `what` is the difference in his words.

- `dir`: `easier`, `harder` or `both` (easier, and some of it still hard). `since`: what he ties it to. `why`: his own theory. `still`: what is still hard; with
  it `easier` becomes `both`. Only his words go in; an empty part is not saved.
- Easier and both are a win and an improvement; harder and both are a challenge, so the hard part is never only a footnote of a win. Harder alone has
  `kind: "challenge"` and no win.
- It comes from "What changed" on the Wins tab (`source: "app"`), from "+ What changed" in the edit form of any entry there, or from the consolidator, which
  adds it to the win, joy or challenge it files (each part only when its words are in the source), or to one that was there without it.
- `checks`: his answers to "Is it still like that?", offered under Catch up after 3, 10 and 30 days, one entry at a time. Each check expires after 14 days.
  `[{ id, at, how, note?, u, deleted? }]`. `how` is `still`, `more` (more of it: even easier, or harder), `less` or `gone`; after `gone` it stops asking. Undo sets
  `deleted: true` on the answer. `quiet: true`: he tapped "Don't ask about this one". "Not now" stays on the device (`__nw_change_later`).
  An entry whose words may be someone else's is not asked about until he says they are his. The consolidator reads the answers and never writes one.
- Its Brain Dump line has all of it: `wins: <what> · since: … · why, I think: … · still hard: … (win)`, or `note: …` for one that is harder.

**Several at once (Dec 25, 2026).** The Joy, Win, Went wrong, Predict and Feedback boxes take several: a line each, split by a marker line or words like
"next joy" (as `task:` and `worry:` in the Dump), or all as one, his choice. Each entry has its own `id`
and linked entries have their own `bd`. One Undo takes back the batch. Each prediction has independent
`likelihood`, `severity`, `tags`, `time` and `happenedAt`, even when the wording is identical. Predict writes
one log per selected day and queues the linked captures only after every day is stored. If a later day
fails, it tries to roll back the earlier writes and keeps the draft. Undo checks the saved entries before
removing them. Lines already sent to the Brain Dump stay there.

**`wins:` lines (Dec 22, 2026).** The Wins tab also lists Brain Dump captures tagged `wins:` that have no entry yet: none came from the
capture (`bd`) and none holds its words. Edit capture opens the original Brain Dump entry, including its tags, speaker and
time. If several lines share that capture, they share one editor and one Undo. Once the consolidator files a line, only its Win entry shows.

- The editor keeps earlier field values in `edits: [{ at, from: { field: old } }]`. A category change records the
  previous `facets` array (or `null` if absent) and any affected `win` or `kind` values. Undo appends a restoring edit.
  Removing the last label with no specific win type leaves `kind: "entry"`, `facets: []`, `win: false` and the
  original entry visible as Uncategorized. A note or source edit leaves categories and original wording alone.
  The Inbox respects manual category changes on future scans.
- Remove and Undo work as on the Joys screen. **Work wins never reach the app**: they stay in the private log's `Wins` sheet.
- **The Wins quick-add** (Wins tab, "Add a win") saves a joy entry with `kind` (one tap), `source: "app"`, `bd` (its Brain Dump capture
  id), `happenedAt`, `time` and, for a prediction win, `pred`. The Joy button saves exactly what it saved before (no `kind`, no `source`).
- A win entered in the app produces a **Brain Dump line** `wins: <what> (<kind>)` where `<kind>` is the stored word (`done`, `handled`,
  `progress`, `relief`, `prediction`, `win`); line breaks in `<what>` become ` / `. A joy keeps `joy: <what> · with <who>`. The `wins:`
  tag works exactly as before (one paragraph per typed line, the stamp once at the end; the consolidator reads it). A `wins:` line that
  ends in `(done)` gets its stamp after that `(done)`, so the kind is never read as a done mark. Editing only the categories leaves
  the Brain Dump source untouched. Changing a legacy entry's kind to or from
  `joy` changes its line's tag (`joy:` / `wins:`) while the line is still waiting; a line already in the Doc stays and an `edit:` line
  follows. Older lines (`wins: <what>` from the consolidator) are not rewritten unless the entry's words, who or kind change.

## What now? (practice:ramp:<YYYY_MM_DD>)

`{ "entries": [{ id, at, time, words, result, ... }] }`. Each new answer gets its own entry, merged by `id` like the practice log.
Holds what he typed and Claude's answer (patterns, options, parked worries, new tasks). Only rows the work
filter allows are ever in it (see Ledger below). A step's `kind` is `academic`, `other` or `nourishment`; an older result
may say `recovery`, which is shown as Self-nourishment. Claude's answer is requested as structured output
(`output_config.format`), not a forced tool.

## Comparison labels

Comparison is a label he chooses. A Brain Dump capture stores `comparison:` in its space-separated
`tag` string alongside any other tags. A worry stays a worry, a task keeps its completion controls,
and confidential captures stay on the device. In a joy or win the label is `comparison` in `facets`.
It can accompany any kind of moment. Other entries use an optional `tags` array with `"Comparison"`.
Removing the label preserves the other tags. Older entries need no migration.

Practice History filters the selected day across those three formats. Predictions can have different
labels in the same batch. A note, homework update, plan or comment has its own labels. A label on
a brief comment stays on that comment and never sends a reply. The reader treats labels as app
context. Other uses include Kaizen tasks and projects, sessions, transitions, food, Play and feedback.
A feedback edit appends `tags` in the revision, including an empty array when removing the last tag.

## Brain Dump captures (dump:captures:<YYYY_MM>)

Since Nov 15, 2026 (build v5). `{ "month": "YYYY_MM", "entries": [{ id, at, u, text, tag, status: device|sent, sentAt?, dev }] }`,
one doc per month (by the capture's local date), append-only (`words?`, `pasted?` too), merged by `id` like `practice:joy` (`ENTRIES_KEY`). `status`
`device` means waiting to go to the Brain Dump Doc. `dev` is the device that made it (`window.storage.deviceLabel()`); only
that device sends it, so a capture is never sent twice. Nothing is trimmed. **`confidential:` captures** are never written here:
they stay in `__nw_dump_queue` on the device that made them. Work captures (`work:`, VINE, ASMP, STARR, RTI) are written here
like any other since Nov 25, 2026 (his ask: only confidential: stays on a device). Captures from before were in
`__nw_dump_queue`; the first load moves all but the confidential: ones here with their status. `words` is who said it: absent or `mine`, `ai` (an AI draft) or a person's name. `pasted: true` means the
full text of a long capture is already in the Pastes doc (so a retry only writes the pointer line).

### Any device's capture can be sent by the NW Inbox (Dec 18, 2026)

His ask: "why's it taking so much longer for things to go through to the brain dump from nw?" A capture waited for the device that
made it, which sent it only when it opened the app again with Google connected. Now each capture also carries what the NW Inbox
needs to write it the same way, and the NW Inbox (`tools/inbox/BdSend.gs`, every 15 minutes) sends it when the device has not.
Fields added (all optional):

- `send: { sig, paras, paste?, tz }`, set by the app on every save of a capture that is still `device`, refreshed when the capture
  changes. `paras` are the exact paragraphs the app would write (`nwDumpShape`, stamp included); `paste` is an array containing a
  long capture's heading and full text for the Pastes doc; `tz` is the device's time zone. `sig` is
  `JSON.stringify([text, tag || '', happenedAt || at || '', words || '', !!cascade, taskSplit === 'one' && (tag has 'task:' or 'worry:')])`; when
  it no longer matches the capture (it was edited on a device with an older app), the NW Inbox does not use `send`.
- `madeOn`: the device that made it, kept when the NW Inbox claims it (`dev` becomes `"NW Inbox"`, `claimedAt` the time). `sendTo: { id, title }`
  (Dec 26, 2026): the Doc the claimed line goes to, so a run that was stopped on the last day of a month finishes it there; it goes when the line is sent. If the
  claim cannot finish, or the capture changes after it, `dev` goes back to `madeOn`.
- `delivery: { sig, doc: { id, title }, paras, paste, tz, day, pasteDoc?, previousParas?, previousPaste?, done? }` is the delivery
  receipt (Dec 19 review). Before writing either Google Doc, the sender pins the destination and the exact capture version in a
  conditional database write. A retry finishes that receipt in the same Docs, including across a part or month change. `done`
  records delivery of that snapshot; it does not by itself mean a newer edit has been delivered. Completed receipts remain as
  the destination and exact paragraph baseline for later edits. Ordinary app edits preserve the cloud receipt and an active claim.
- `sentBy: "NW Inbox"` when the NW Inbox wrote it; `foundInDoc: true` when the same capture's identity marker and exact paragraphs
  prove it was already delivered and it was only marked sent. Matching words alone do not establish delivery.

The NW Inbox waits until a capture is 5 minutes old (`BD_APP_WAIT_MINUTES`) and picks it up on its next run, normally within
5–20 minutes when the timer and services are available. The app uses a Firestore transaction through `window.storage.updateCapture`
for delivery transitions; the NW Inbox uses an update-time precondition. Both pin the same authoritative receipt before writing.
The app's transaction also handles a split capture list by reading its manifest and pieces, validating them, and writing a new
piece generation and manifest atomically. Since Dec 22, 2026 the NW Inbox reads and writes a split capture list the same way (Sort.gs,
`nwiFsCommitSplit_`: new pieces and manifest in one commit, only while the list is still the version read; the old pieces go after the
new list was read back). A list it cannot read whole or write is left for the app, with a
reason in the log; it never writes an app capture without first saving its receipt. Offline app saves still use the normal queue.

Both writers use hidden named ranges `nw-app:<id>` for the main entry and `nw-app-paste:<id>` for its full paste. The marker is
written atomically with its paragraphs. A retry verifies that marker's exact paragraphs; a legitimate new capture with identical
words has a different id and is written separately. An edit replaces only its own marked paragraphs and only while they still
match the delivered baseline. A manually changed or ambiguous range is left for review. Google Docs revision checks protect the
read/write interval. The sent mark is conditional on the current capture still matching the delivered signature: a newer edit
stays pending with its original destination and baseline.

A capture without a usable `send` (made on an older app) is never newly written by the NW Inbox. It is checked at most every six
hours and marked sent only when its own marker and exact paragraphs prove delivery. Unmarked manual copies remain waiting for
review or their device; a matching phrase anywhere in a monthly Doc is not sufficient. `confidential:` captures stay on their device.

### Monthly docs and their parts (Dec 18, 2026)

Each month has one Brain Dump doc, `Brain Dump <Mon YYYY>` (`Brain Dump Jan 2027`). When it reaches 400,000 characters
(`BD_PART_CHARS`), the NW Inbox starts `Brain Dump <Mon YYYY> part 2` in the same folder, then `part 3`, and so on, so each part can
be downloaded and added to a project as context (400,000 characters is about 100,000 tokens). The NW Inbox makes next month's doc
from 36 hours before the month starts, in the folder of this month's doc. It never renames, moves or deletes a doc.

**How any writer finds the current doc** (the app, `Voice.gs`, `BdSend.gs`, `Consolidate.gs`, or a writer outside the repo): list
Google Docs he owns, not trashed, named exactly `Brain Dump <Mon YYYY>` or `Brain Dump <Mon YYYY> part N`, for the current month in
his local time zone (Mon is the three-letter month: Jan, Feb, …, Dec). The one with the highest part number is the current one
(no `part` means part 1). Write there, newest at the top, under today's heading. Never pick a doc named `Brain Dump Pastes …` or
`Brain Dump Confidential …`, and do not make a doc yourself: the NW Inbox makes them. A line for an earlier day goes under that
day's heading when it is in the current part, otherwise under today's heading. A reader looking for older text reads every part.
The full text of long pastes has its own series, `Brain Dump Pastes <Mon YYYY>`, `Brain Dump Pastes <Mon YYYY> part 2`, and so on.
The app or NW Inbox creates the first Doc on demand. NW Inbox starts subsequent parts at the same `BD_PART_CHARS` limit.
Only new deliveries choose the highest part of each series. A receipt pins both `delivery.doc` and `delivery.pasteDoc` for retries
and edits. The reader looks up the capture marker across parts, including the previous month if the pointer was finished later.
A day and minute alone must identify exactly one paste. The consolidator checks every part in the months it already scans,
including previously unread parts older than three days. Its paragraph hashes prevent repeated processing, and incomplete work
resumes on a later run.

### Editing a sent capture (Nov 30, 2026)

Fields added (all optional): `sentParas` (the exact paragraphs the app wrote, set when it is sent, or on the first edit of a
capture sent before this), `sentDoc: { id, title }` (the Doc it went to), `edits: [{ at, from: { text, tag, words, taskSplit?,
happenedAt?, day? } }]` (one per edit, what it said before; Undo is one more edit back) and `docEdit: { from, to, at, dev,
status, why?, doneAt? }`. `status`: `waiting` (to be sent by the device `dev`, at its next online sign-in), `sent` (the Doc
now says `to`, and `sentParas` is `to`), `not-changed` (left alone; `why` says why), `same` (nothing to change).
The paragraphs are found by their exact text, which ends with the app's time stamp. The Doc is changed only when each one
matches exactly one paragraph and they are still next to each other; then the text inside each paragraph is replaced (its
newline kept) and extra lines are added right after the last one.
**An edit with fewer lines** (Dec 12, 2026, feedback 24c1zd) removes the extra paragraphs the app wrote: with the same checks, the
paragraphs after the new last one are deleted (one `deleteContentRange` over exactly those whole paragraphs; when they end the Doc, the
range starts at the newline before the first one so the Doc's last paragraph stays whole). `docEdit.removed` is how many were removed
(the edit's line in the app says so). Undo is the next edit, which adds the lines back after the last one, so the Doc reads as before.
A capture edited to no text at all is `not-changed`. Nothing else in the Doc is touched. **Deleting a whole capture** does not remove its
Doc line (`NW_DOC_LINE_STAYS`). Mark DONE appends
` - DONE` to that line of the text (tasks, worries and their tagged lines in a cascade). In the Doc, a line whose text ends in
` - DONE` gets its stamp before the DONE (`task: buy oat milk (from Nikhil's World, 1:18 PM) - DONE`), so DONE is the
last thing on the line, as he types it and as the NW Inbox Consolidator writes it.

**An edit of a paste** (Dec 25, 2026; his Dec 23 feedback; until then a paste was left alone in both Docs). `docEdit` is `{ at, dev, paste: true, status,
why?, half?, doneAt? }`, without `from` and `to`: what the Docs hold is the capture's finished `delivery` (`sig`, `paras`, `paste`), or, for a paste from
before the receipts, its words before the first edit after `sentAt`. The full text in the Pastes doc is changed first, then its line in the Brain Dump
(new counts, the same link); then `delivery` holds the new version of both. Each is found by its marker (`nw-app-paste:<id>`, `nw-app:<id>`). Without
one, the full text is found by its lines, all of them, one after the other, right under a heading of the app, and the line by its words without the time;
both then get their marker. A time stamp stays as it is written unless the entry's time was changed. If the Pastes doc no longer has those exact words,
neither Doc is touched. If only the line was changed by hand, the full text changes and `half` says why the line did not. Edited down to a short text,
the line becomes the text itself, without a link, and the block in the Pastes doc has the same words. **A short capture that an edit makes long** keeps
all its words in its own Brain Dump paragraph; it does not become a paste. An edit refused before only for being a paste is sent the next time this app
sends (`nwCapPasteRefused`).

### Done marks: how a line is read (Dec 12, 2026)

Reading a done mark is **case-insensitive and needs no dash**; the app still writes ` - DONE`. This is the rule for the app
(`nwIsDoneLine`, `nwDoneSplit`, the stamp placement, Mark DONE, the Ledger match) and for NW Inbox (`Consolidate.gs`, `BdSend.gs`),
which keep their own copy. A line is done when, after any tags at the start (only real tags: `task:`, `worry:`, `note:`, `done:`, `class:`, `stagecraft:`, `geog:`, `work:`, `life:`, `private:`, `wins:`, `confidential:`, and the app's own line tags `joy:`, `waking:`, `predict:`, `wrong:`, `edit:`; any other word and a colon, as in `laundry: Done`, is the task's own text), it has a non-empty head and then one of
these at its very end (a trailing `.` or `!` is allowed after a word mark):

1. a check mark: `✓ ✔ ✅ ☑` (with or without the variation selector), after the head or joined to it;
2. `(done)` or `[done]`;
3. a dash then done: `-`, `–` or `—` with or without spaces (`buy milk - Done`, `buy milk-DONE`);
   in 2 and 3 also `finished`, `completed` and `complete` (since Dec 26, 2026: `buy milk - finished`, `buy milk (completed)`);
4. `:` `,` or `/` then done (`buy milk: done`, `buy milk, done`, `buy milk/done`);
5. a space then done (`buy milk done`, `buy milk DONE.`), **unless** the last clause of the line (split on `, ; : . ! ?` and ` - `) holds one of the
   phrase words `get`, `have`, `be`, `when I'm` (`get it done`, `have it done`, `be done`, `when I'm done` are not marks).

The same positions accept `DONE, sent` and `ALL DONE` (also `all complete`, `all completed` and `all finished`).
An empty task, a question, `not done`, `almost all done` or extra words after the mark leave the line open.
The stamp goes before a closing mark (`<head> (from Nikhil's World, 1:18 PM)<mark as typed>`).

For **All one task**, a completion heading can also go at the top of the same paragraph.
For example, put `ALL DONE` on the first line, the exact Ledger task name on the second and the steps below.
The heading stays in place and the stamp goes at the end. The parser returns `top: true` for a heading.
Separate paragraphs keep their own status. A heading never carries over to the next task.

| Line | Done? |
| --- | --- |
| `task: buy milk done`, `task: buy milk - Done`, `buy milk-DONE`, `buy milk (done)`, `buy milk [done]` | yes |
| `buy milk: done`, `buy milk, done`, `buy milk/done`, `buy milk ✅`, `buy milk✔️`, `buy milk done!` | yes |
| `laundry: Done`, `task: laundry: Done` | yes (`laundry:` is not a tag) |
| `recycled toilet paper roll - done`, `opened new wet wipes - done`, `fixed bathroom trash to accommodate more tp - DONE` | yes |
| `task: get the report done`, `get it done`, `have it done`, `it has to be done`, `call Priya when I'm done` | no |
| `buy milk`, `buy milk undone`, `done`, `task: done`, `buy milk done today`, `buy milk ✅ later` | no |

`window.nwBrainDump.isDoneLine(line)` and `window.nwBrainDump.doneSplit(line)` (`{ head, mark }` or `null`) are exposed for tests;
`scripts/dec12-test.js` (4a to 4c) holds these cases.

### Responses to worries

Dump accepts an optional response with or without a new capture. The full block lives in
`practice:worry-actions:<YYYY_MM>` (month saved), merged by entry id. Each entry keeps
`id, at, happenedAt, month, owner, text, note, rev, pending, confidential` and optional
`capture, plan, provider, changed, skipLocal, edits`. The optional capture id scopes guesses to the entry where the response started. An explicit strong match can reach another entry. Editing the block preserves its earlier wording.
Deletion uses the usual tombstones. Confidential blocks stay in `__nw_dump_actions`
on the originating device and use only a local comparison. Both input drafts stay on the device.

The originating device resumes pending work after a reload or reconnect. `NW_WORRY_PROVIDERS`
in `index.html` lists adapters in preference order. The first uses the browser Prompt API
only when already available and large enough for the request. The fallback uses Haiku 4.5
through the existing proxy after checking the monthly budget. No new credential is needed.
A successful request saves usage without the request or reply in the Claude history.
A saved plan lets a retry finish without running inference again.

Each capture can have `worryReplies[]`. A reply identifies the source block, item index
(`-1` for one grouped item), original line, sentence indexes and exact attached words,
date and guess status. Changing the attachment leaves the original block in place.
A match uses the capture's normal edit and Doc revision guards. Several replies can coexist.
Undo removes only the intended response. The original line, including an earlier closing
mark, returns when its last reply is removed. Reopening a closed item requires an explicit
edit. The Inbox field list recognizes the response records so the same words need only
be read from the addressed line.

### Evidence links

The response matcher searches app entries and text in connected Drive and Calendar sources.
A separate **Look for evidence** action can check a prior capture without a typed response.
The worker ranks relevant text locally. Up to six excerpts of at most 240 characters each
can enter the same structured request. The model supplies indexes. It cannot supply a link
or text to save. The app can display a selected excerpt from a disposable device cache
(`__nw_cache:worry:*`). A public reply has only the existing worry, any independently
typed response, match status and `refs` (source kind and id, plus the storage key for an
app entry). Evidence alone adds no quotation to the capture or the Doc.

The hourly check also uses its existing Gmail read-only grant. When time permits, it
looks up at most three sent-message snippets for open worries alongside its normal
read of sent mail. An external `settled` match has `sourceLink` and `guess`, with
empty `words` and `say`. The private proof and normal reopening rules still apply.
No browser Gmail permission or new OAuth scope is required.

### Tasks and worries in Brain Dump

**Dec 21, 2026:** a worry closes with **Mark as addressed** (` - ADDRESSED`, the same rule as a done mark with the word `addressed`;
after a plain space only in capitals); the Saved bar says **Marked as addressed** and the capture shows **Addressed**. Tasks keep
**Mark DONE** (` - DONE`). A worry closed earlier with a done mark stays closed and shows Addressed; its words are not changed. A capture
tagged `task: worry:` keeps the task controls. A worry the NW Inbox found typed straight into the Doc carries `docPara` (that paragraph as
it is) and `docBody` (his words in it): its edits change only his words inside that paragraph, so Mark as addressed adds just the mark.
Since Dec 25, 2026 that also holds for a worry inside a longer line of an earlier day, which gets no `worry:` line of its own in the Doc. `docKeep: true`: its words
are inside a longer text there (a pasted chat, a piece of a long entry), so an edit in the app leaves the Doc as it is.

The `task:` and `worry:` tags share the same controls in Brain Dump and History. Each nonblank typed line starts as a
separate item. A multiline paste starts as one item. For example, two typed worries show **2 worries** and the choices
**Each line a worry** and **All one worry**. The count and grouping can be changed before sending or when editing.
With both tags selected, the capture keeps `task: worry:` and shows one set of task controls. Sending a parked worry
from What now? uses `worry:`. The tag alone does not add anything directly to the Ledger.

Both tags use `taskSplit: "one"` for a grouped capture. An absent or empty value means one item per line. Separate items
repeat all tags on each paragraph, with one stamp on the last paragraph. Mark DONE applies to the selected line.
A grouped capture stays in one editable paragraph with soft breaks, even beyond the normal paste limit. It has one
stamp and one Mark DONE button. Editing the grouping and Undo use the same Doc updates as text edits. The `done:`
and `wins:` tags alone still split by line.

**Mix (Dec 22, 2026).** One entry in the box can hold several tasks or worries. "New task", "next task", "separate" or a row of dashes
starts the next one: on its own line, at the start of a line ("new task: …") or between two sentences. An empty line does the same once
"Mix" is picked (`nwDumpGroups`). Send saves one capture per group, each with its own ID and `happenedAt` a millisecond apart, and
`taskSplit: "one"` when the group has several lines. The marker words are not kept. Nothing new is stored on a capture.

The app and `tools/inbox/BdSend.gs` both check the grouping in the send signature. The separate NW Inbox Apps Script
needs the updated `nwiBdsSig_` for automatic pickup of grouped worries. Until then, the originating app can send them.

**Paste links (Nov 30, 2026).** A paste sent from now on starts in the Pastes doc with its own heading (`paste (from
Nikhil's World, <time>)`, Heading 3), and its pointer line in the Brain Dump is a link to that heading
(`https://docs.google.com/document/d/<Pastes doc id>/edit#heading=<headingId>`, read back from the Pastes doc after the
write; the Pastes doc itself when the heading cannot be told apart). The capture keeps it as `pasteLink`. Pointer lines
written before stay as they are. In the app, a paste shows its pointer line, with "Show full text" and the link. Joy, prediction, outcome and Went wrong
edits keep adding an `edit:` line, as before.

**Photos and recordings (Dec 31, 2026).** The Brain Dump panel has three buttons: Write, Photo and Record. A photo goes to the Drive folder
"NW Screenshots", and the capture's last line ends with `(photo: <its address in Drive>)`, or `(photo: <file name> in NW Screenshots)` when Drive
did not have it yet. An entry with only a photo is `Photo: <address>`. A recording goes to the folder "Nikhil's World Voice Inbox" and makes no
capture: the NW Inbox writes it down. No new field is saved. File names are `YYYYMMDDTHHMMSSZ_app-xxxx.<jpg|png|webp|heic|heif|m4a|webm>`, in UTC. Until
Drive has a file, it waits on the device (`docs/DEVICE-STORAGE.md`).

## Went wrong (practice:wrong:<YYYY_MM>)

Since build v5 (Nov 15, 2026). `{ "month", "entries": [{ id, at, time, what, did, who[], part, myTry, compare, bd, edits? }] }`,
one doc per month, append-only, merged by `id` (`ENTRIES_KEY`). Only `what` is required; the rest may be empty. `did` may be
`Nothing yet`; `who` may be `["Nobody"]`. `myTry` and `compare` (`{ mine: { matches, problem }, options: [{ approach,
first_step, person }] }`, or with "Ask me first" `{ works, question }`) are filled by Compare: the last try and its answer.
Since Nov 26, 2026 Compare is one conversation and the whole of it is kept as `thread: [{ id, at, kind, mode, text, result }]`,
oldest first: `kind` is `try` (a "Left to myself, I'd" try), `ways` ("Show me ways" after an Ask-me-first answer) or `reply`
(a typed reply, answered as `{ answer, first_step }`). Every call sends the situation, `who` and every earlier turn and answer.
An entry with no `thread` gets its earlier turns from `practice:asks:<day>` (records with `of: "wrong"` and the same `entry`
or `words`, from its day up to 14 days on) when Compare opens. The next answer or edit saves the turns
in `thread`. Correcting the last try updates `myTry` and `compare` together. A conversation edit
leaves the separate saved ask intact. Asks made
in a conversation also carry `entry` (the entry's id) and `turn` (its place, from 1). `bd` is the id of its Brain Dump capture. An edit keeps what it said before in
`edits: [{ at, from }]`. A work entry (work:, VINE, ASMP, STARR, RTI) is
written here like any other since Nov 25, 2026. Before that it stayed in `__nw_wrong_work` (NW-DEVICE-CACHE) on the device that
made it; the next read there moves those entries here and removes the key.

## Brain Dump lines for joys, predictions and Went wrong (build v5)

The app's quick actions for joy, prediction, prediction outcome and Went wrong add one capture each (see Brain Dump captures), written as one
Brain Dump line: `joy: <what> · with <who>`, `predict: <prediction>`, `predict outcome: <outcome> (came true|partly|didn't)`,
`wrong: <what> · did: <did> · with: <who>`, each ending with the stamp. Joys, predictions and Went wrong entries keep the
capture's id as `bd`. Undo before sending marks the capture `status: "removed"` (never sent); an edit before sending changes the
capture's text; an edit after sending adds `edit: <tag> <new text>` under that entry's day (`day` on the capture). Lines
already in the Doc are never rewritten.

### Line shapes since Dec 11, 2026 (ratings, part, notes, waking)

A part he did not fill is left out, with its ` · ` separator. A note on the entry (`myNote`) is added last as ` · note: <note>`
(line breaks in it become ` / `). The shapes, before the tag and the stamp the app adds:

| Tag | Text |
| --- | --- |
| `predict:` | `<prediction> · how sure: <likelihood>/10 · how bad if it happens: <severity>/10 · note: <note>` |
| `predict outcome:` | `<outcome> (<came true\|partly\|didn't>) · after: <after>/10 · because of it: <consequence> (how bad <n>/10) · went better: <wentBetter>` |
| `wrong:` | `<what> · did: <did> · with: <who, who> · which part: <part> · note: <note>` |
| `waking:` | `<what's going on, word for word> · up: <h:mm AM> · eyes open: <h:mm AM> · in the way: <a, b> · Did: <a; b> · Tried: <a; b> · Not done: <a; b> · note: <note>` |

- All ratings are whole numbers 0 to 10. A legacy `before` keeps ` · how sure or bad: <before>/10` before any separate ratings. `because of it:` is `<consequence> (how bad <n>/10)`, either half
  alone when only one was filled. Linked lines omit unconfirmed ratings, consequences and `wentBetter`. Inferred
  wording carries ` (guessed)` and an inferred result carries ` · result guessed` after the parenthesized result.
- `waking:` is written once per waking entry logged from the flow (`practiceId: "waking-ladder"`, `source: "app-waking"`); going
  back to sleep and a quick "Up at" log send no line. `Did`, `Tried` and `Not done` list the `wakeDone` steps with that `how`
  (`unmarked` steps are left out of the line). Times are in his local time.
- **Waking entries since Dec 12, 2026 (feedback 5v9gbh).** (a) "What did you do?" lists the whole routine up front: the run's own steps and
  the playbook's `wake-sequence` steps (the same list History shows), each with Did it / Tried / Not done. (b) A typed "Something else I did" line
  is the entry's `myNote` (joined to the other note with a line break); it is a step (`wakeDone` with `from: "typed"`, `how: "did"`) only when he
  turns on "Count it as a step I did". (c) A History edit of a waking entry rewrites its own `waking:` line in place (same exact-text and
  next-to-each-other checks as any capture edit), never as a paste summary or an `edit:` line; Undo does the same. A `waking:` capture is
  always one paragraph (never a paste summary). (d) Steps are named by their short name in the line (`nwStepShort`: the words before the first
  `, : ; . ! ? — –`, brackets removed, at most 6 words, then `…`); the full instruction stays in the app; steps he typed keep his own words.
  `eyesOpen` (`{ kind, at, minutesAgo? }`) is labeled "Eyes open (the first time your eyes opened)" and the entry's time "Up (when you got up)"
  on screen and in History; both are editable in History (`eyesOpen: { kind: "time", at }`, `minutesEyesToUp` worked out again; eyes open can
  not be after up). In the line: `up: <h:mm AM> · eyes open: <h:mm AM>`.
- Edits that affect the linked line change it while the capture is still `device` (waiting to be sent)
  (same capture id, kept on the entry as `bd` / `outcomeBd`); after it was sent it adds `edit: <tag> <new text>`, as above. Undo and
  Delete take a line that was not sent back (`status: "removed"`). Lines already written before this build are not rewritten, so an old
  line can lack the new parts. Confirming a guess alone does not trigger a Brain Dump edit.

## Entries filed from voice memos (NW Inbox, Nov 27, 2026)

`tools/inbox/Sort.gs` writes joys, predictions (and outcomes on waiting predictions), Went wrong entries and practice reps
from a finished voice memo, in the same shapes as the app, with `source: "voice"`, `device: "NW Inbox (voice memo)"`, `u`,
and `voice: { file (the memo's Drive id), memoAt (ISO), quote (the memo's own words) }` (an outcome adds `outcomeVoice`).
`at`/`time` are when the memo was recorded; a joy also has `approx: true`. Ids are `joy_v…`, `e_v…`, `w_v…` (from the
recording, so a retry never adds a second copy). Their Brain Dump lines are captures with `status: "device"`, no `dev`
(so any device sends them) and `day` set to the memo's day. They follow "Writing from outside the app" below.

**Since Dec 2, 2026 the NW Inbox sends those lines itself** (`tools/inbox/BdSend.gs`, on every voice run and every live
Consolidator run). A capture with `status: "device"` and no `dev` (only outside writers make those; the app always sets `dev`) is
claimed by setting `dev: "NW Inbox"` and `claimedAt`, written into "Brain Dump <Mon yyyy>" exactly as the app would
(`<tag> <text> (from Nikhil's World, <time>)`, under its `day`'s heading, else under today's at the top) with a named range
`nw-cap:<id>` on the paragraph, then marked `status: "sent"` with `sentAt`, `sentParas` and `sentDoc`. A capture claimed by the
NW Inbox but not yet sent is finished by its next run. If the Doc write fails, `dev` and `claimedAt` are removed again. A paste (over
12 lines or 1,500 characters) or a capture of more than one line is left for the app. With no doc of that exact name, nothing is
claimed (the app, which falls back to the newest Brain Dump doc, still sends it). The consolidator skips Inbox deliveries
marked `nw-cap:<id>`. It can scan eligible user entries marked `nw-app:<id>` or matched by their delivery receipts
for additional categories. `BD_SEND_ENABLED = false` turns off Inbox delivery.

Since Nov 29, 2026 `tools/inbox/Backfill.gs` also queues the memos recorded from Nov 16 on that were transcribed before `Sort.gs` was
installed. They go through the same code and give the same shapes; `at`, `time`, `voice.memoAt` and the capture's `day` are the memo's
own day, days before `u` (the day it was filed). The ids come from the recording's key (its Recly base name, or its Drive file id),
so a recording sorted by the live script and again by the backfill would give the same ids; the backfill does not queue a recording
that is already in `SORT_DONE` or `SORT_QUEUE`. Nothing else in Firestore changes: the backfill itself writes only to the Brain Dump
Doc, to the transcript docs (the sorter's line under a memo) and to Script Properties.

Since Nov 29, 2026 a recording in parts (`…_p001_mono.m4a` too) is one entry in the transcript doc: the first part's header ends
`, part 1 of 3, automatic draft, speakers as heard)` and a later part is headed `(continued, part 2 of 3, 11:41 AM, 5 min 0 s)` (its own clock
time). Section lines `[Section n/N · hh:mm:ss–hh:mm:ss]` count from the start of the whole recording. Speaker labels are one numbering for the
whole recording; `Speaker unsure:` is written where a label could not be carried over with confidence. `VOICE_PARTS[<recording>]` also holds `total`
and `durs` (`{ "<part n>": seconds }`); `VOICE_SPK_JSON` holds the speaker state; a `SORT_QUEUE` item has `single` (one file) and `total`.

Since Nov 30, 2026 (review fixes): ids of filed items come from the quoted words and which time those words are quoted for that kind
(`nwiSortSeeds_`), not from the item's place in the answer; the first answer for a recording is kept in `SORT_PLAN_<hash>` until it is
done, and a retry files from it. `SORT_DONE` holds the recording's key and its part file ids. A `SORT_QUEUE` item has `nums`
(`{ "<file id>": part n }`, its `ids` in part order) and `final` (its last part is known to be the last) instead of `total`.
`VOICE_PARTS[<recording>]` also holds `n1` (part 1 is written), `ids` (`{ "<part n>": file id }`) and, for a part whose part 1 never
came, `orphan: true` and `tag: "unknown"` (kept out of the Brain Dump and Firestore). `VOICE_SPK_JSON` holds `known` as labels
(`"Speaker 2"`, `"Nikhil"`) for 20 recordings. Each voice line in the Brain Dump Doc has a named range `nw-voice:<audio file id>` (one
per file it holds), which both writers check before adding a line. Long Script Property texts are stored as `<name>_a_0`, `_a_1`, …
or `<name>_b_…`, with `<name>_GEN` naming the current set (older `<name>_0`, `_1`, … are still read).

The Brain Dump Doc lines for voice memos are not in Firestore. A voice memo over 1,500 characters or 12 lines is one pointer line
there, in the shape of the app's own `paste:` line: `<tag: >voice memo, <N> lines, <C> characters, starts '<first 60
characters>…', full text: <link to the transcript doc> (voice, <h:mm AM/PM>)`.

### Dec 12, 2026: late parts, failed sections, unreadable parts, line shapes, reps

- **When a recording is sorted.** Only once no part has arrived for `SORT_QUIET_MINUTES` (default 60) and no part of it is still being
  transcribed (at most 6 hours). A part that lands after its recording was sorted puts the recording back in `SORT_QUEUE` with all its
  part ids and `late: [file id, …]`; the plan is made again from the whole text and only items whose ids are new are filed (ids come
  from the quoted words, so nothing is filed twice). The line under that part reads
  `(sorted into Nikhil's World: part 3 came after the rest was sorted; from it: Joys 1)` or `…; nothing new from it)`.
  `catchUpVoiceParts()` does this once for the late parts already in the log (`SORT_LATE_REDONE` keeps which). Since Dec 13, 2026 a
  part goes into `SORT_LATE_REDONE` only after its words are stored and its items saved (see "Dec 13, 2026" below).
- **A failed section.** A part whose transcript has a section that failed (the worker's "no complete draft published", or a
  placeholder line under a `[Section i/N …]` header) is not sorted. Its cloud state gets `partial: { sections, tries, keys, next }`
  and is transcribed again after 1 hour, 6 hours and 24 hours (a new job key each time; the old keys are kept). While a try is
  waiting, the recording is not sorted. After 3 more tries, `VOICE_PARTIAL[<recording>] = { why, at }` is saved before the
  recording can finish without sorting. A failed warning save leaves the worker pending. The line under the memo says
  `(not sorted into Nikhil's World: <why>, so the words are incomplete; nothing from this memo was filed)`. The words that did come
  through are still in the transcript doc.
- **A part whose audio file cannot be read** (Drive "No item with the given ID could be found"). Its `NWI_CLOUD_<file id>` state
  keeps everything it had (`was` holds the phase it was in, the held result too) and gets `phase: "source-waiting"` and
  `unreadable: { since, first, checks, next, error }`. It is checked again after 1 hour, 6 hours, then once a day for 14 days, and
  goes on from where it was when the file can be read. After 14 days the log gets one `check:` row naming the recording, the part
  and the date, and it stays waiting. `clearUnreadableParts()` sets `phase: "cleared"` (nothing is deleted). `VOICE_UNREADABLE_NAMES`
  holds file names found in the log with no state left.
- **Brain Dump lines for voice memos** have the app's shapes (`nwPredictLine`, `nwOutcomeLine`, `nwWrongLine`), each part left out
  when he did not give it: `predict: <prediction> · how sure or bad: <n>/10`; `predict outcome: <outcome> (<result>) · after: <n>/10 ·
  because of it: <consequence> (how bad <n>/10)` (the prediction gets `consequence` and `consequenceBad`); `wrong: <what> · did: … ·
  with: … · which part: <part>` (the entry gets `part`). Lines written before Dec 12 are not rewritten.
- **Practice reps** (the voice sorter; the consolidator's own rep rules are not changed by this PR). The model gets, for every practice not marked reference, retired or not-working,
  its id, name, `when` and `now` (or its first step), each cut to 120 characters; in-session practices by id and name only. When that
  passes about 12,000 characters, at most 25 practices that share words with the text go in full and the rest by id and name. A rep
  is filed only for what he says he did, in his own words (a Brain Dump line, his own memo, mail he sent, a file he owns): never a
  plan or a wish, advice he was given or what someone else did (those are `ignored` with the reason; a rep from someone else's mail
  or file is a `check` row). A match below 0.8 is a check row ("check: possible rep of …" in the NW Inbox log). One rep per practice
  within 60 minutes across the app, voice and the Brain Dump, unless he gave a count; never a second `waking-ladder` rep for a day
  that has one. One step of a bigger practice is a rep of it with `note: "step: <the step>"`. The entry keeps today's shape in
  `practice:log:<day>`, with `voice.quote` or `consolidator.quote` and where it was found.

### Dec 13, 2026: review of PR 47 (voice catch-up by Drive id, sizes in bytes, late parts repaired)

**Voice sorter (`Sort.gs`, `Cloud Bridge.gs`, `Code.gs`, `Voice.gs`, `Backfill.gs`).**
- **Every Script Property is sized in UTF-8 bytes, never characters.** A property holds at most 9,216 bytes; a Hindi letter is 3
  bytes and an emoji 4. `nwiBytes_` counts them and `nwiFitBytes_` cuts text so that no piece is over 8,000 bytes and no character is
  split in two. Long text and id lists (`nwiSetText_`, in pieces `<name>_a_0`, `_a_1`, … or `_b_0`, … with `<name>_GEN`), long JSON
  values (`nwiSetBigJson_`) and the sort queue all use it; a save is all or nothing. `nwiSet_` refuses a value over 9,216 bytes with a
  message before it stores anything. (Until Dec 13 the pieces and the queue were counted in characters, so a recording named or
  quoted in Hindi made a value over the limit and the save stopped.)
- **`SORT_QUEUE` never drops a recording.** The newest that fit in 8,000 bytes stay in `SORT_QUEUE`; the rest are in
  `SORT_QUEUE_MORE` (stored in pieces like the other long values). The two are read as one (`nwiSortQueueRead_`, the main queue wins
  when both hold a recording). It is saved in three steps: the whole queue into `SORT_QUEUE_MORE`, then `SORT_QUEUE`, then
  `SORT_QUEUE_MORE` cut down to the rest. A stop at any point loses no recording (one already sorted can come back; the ids keep it
  from being filed twice). The backfill reads and writes the same two (`Backfill.gs`).
- **A recording is marked done only for the parts whose words were stored and sorted.** A part with no stored words stays in the
  queue as a late part (`late: [ids]`) until they are. A sort that fails 3 times is not marked done: it gets `next` (tried again once
  a day) and the line under the memo says `(not sorted into Nikhil's World: <why>; it is tried again each day)`.
- **Part 1 controls privacy.** Backfill groups across docs and orders by verified part number before checking work and private.
  The first header encountered may be an orphan. Conflicting numbers or missing first-part evidence withhold the recording.
  The recent `VOICE_PARTS` cache can expire after three days or 40 recordings. The original Drive id and stored opening
  words can establish part 1 again. Conflicting first-part files or worker ids block filing. The log gives instructions
  for checking names and running `catchUpVoiceParts`. The default 60 minutes is a quiet period, with no completion guarantee.
- **Saving a draft.** Except for the existing short or empty skips, the script reads back the source-linked block before
  marking the audio written or moving it to Done. After three failed attempts `finishTries` stays in the worker record.
  The check message distinguishes a missing transcript from a saved draft with unfinished filing.
- **Large backfills.** The 7,000-byte batch target can be exceeded by a single recording. Backfill verifies the saved ids
  in the combined queue before advancing `BACKFILL_CURSOR`.
- **A waiting late part is repaired when its missing parts become findable** (Dec 13, 2026). The queue item keeps the parts that could
  be found when it was queued. `nwiSortRepairLate_` asks again, by the same rules as when it was queued (`nwiSortPartIds_`): a file name
  leads to an id only through what this project already knows (`VOICE_PARTS`, a saved `NWI_CLOUD_<id>` state, a stored transcript or
  `VOICE_WRITTEN`); two files of one name that nothing tells apart are never guessed; a part number that already has an id never gets a
  second one; a file that is merely the only one with a name (no state, no transcript) is not taken for a part. It runs when
  `catchUpVoiceParts()` meets a part that is already waiting (the Execution log says "the parts it was missing were found"), when
  `sortVoiceNow` looks at the item, and otherwise at most once an hour (`repairAt` on the item) when the voice run looks at it.
- **Files are matched by Drive id.** A name from the log leads to an id only through what this project knows, else the one file of
  that name that has a stored transcript or was written, else (for the catch-up's own part only) the one file of that name. Two files of
  that name that nothing tells apart are a `check:` row; neither is guessed.
- **`VOICE_RECOVER`** = `[{ id, name, at, rewrite?, again?, completed? }]`: files the catch-up found with no transcript and no saved state (or, with
  `rewrite: true`, marked written in `VOICE_WRITTEN` but with no transcript in any transcript doc). Each is sent to be transcribed
  where it is. The completion timestamp keeps finished recoveries inactive after their ids leave the latest 300
  `VOICE_WRITTEN` entries. Manual catch-up also checks stored words for queued ids, including part 1. If a
  verified source needs a new transcript it can reopen the same record. A restored context part stays context.
- **Long JSON values** (`nwiBigJson_` / `nwiSetBigJson_`): up to 8,000 bytes the value is stored as before, in the property itself.
  Bigger, it is stored in pieces under `<name>_BIG` (`<name>_BIG_GEN`, `<name>_BIG_a_0`, …, all or nothing) and the property holds
  `{"__big":1}`. Used for `VOICE_RECOVER`, `VOICE_UNREADABLE_NAMES`, `VOICE_PARTS`, `VOICE_PARTIAL`, `VOICE_FACETS`
  and `RECLY_QUEUE_V2`. The Recly reader also accepts the earlier count and numbered groups, or `RECLY_SCAN_QUEUE`.
  Unresolved partial warnings no longer expire at 50. The shared project storage limit still applies.
- **Transcript list.** `TRANSCRIPTS_DOC_IDS` is comma-separated in oldest-first order. Above 8,000 UTF-8 bytes
  it contains `@pieces` and `TRANSCRIPTS_DOC_IDS_BIG` holds the text in the same alternating sets of pieces.
  `nwiProp_` returns the full list to both the voice and consolidator readers.
- **Voice quotes** use NFC and preserve Unicode letters, numbers and combining marks. English hashes stay the same.
  Earlier mixed-language entries retain their ids. Stored quotes guard against filing those entries a second time.
- **Quotes that span two parts** (the end of one part and the start of the next) are kept when the later part is sorted late.
- **The same story, voice only:** (1) the same words; or (2) the new quote, 3 words or more, appears word for word inside an earlier
  entry's words from the same recording (a shorter quote of the same story); or (3) an earlier quote, 5 words or more, appears word
  for word inside the new quote. Words are matched whole and in order. Two quotes that differ in a name ("…with Sophie", "…with Rob")
  are two entries. The same words in another memo are filed.
- **`catchUpVoiceParts()` reads "NW Inbox log archive" too** (`NW_LOG_ARCHIVE_ID`, or found by name; never created by it).
- **`NWI_PAUSED`** = `{ at, consolidate, resumed? }`: set by `pauseVoiceInbox()` (which also removes the Fireflies timer and sets
  `CONSOLIDATE_ENABLED` to `false`, keeping its value before in `consolidate`). A voice run does nothing while it is set and not
  `resumed`. `resumeVoiceInbox()` restores the timers and sets `CONSOLIDATE_ENABLED` back to exactly what `consolidate` holds (removes
  it if it was not set); with no saved value (a pause by an older copy) it leaves `CONSOLIDATE_ENABLED` as it is and says so in the
  Execution log.
- **Paste order.** `Cloud Bridge.gs` and `Sort.gs` call each other, so the four voice-recovery helpers (`nwiVoiceIdByName_`,
  `nwiVoiceRecovering_`, `nwiVoiceRewrite_`, `nwiVoiceRecover_`) now live in `Code.gs`, which is pasted first. After each of the five
  pastes (`Code.gs`, `Cloud Bridge.gs`, `Sort.gs`, `Voice.gs`, `Backfill.gs`) every function that is called exists
  (`scripts/gs-refs-check.js`). `Consolidate.gs` is not changed by this PR.

### Dec 14, 2026: the consolidator, conservative rules

An item whose Ledger target is not certain is never written, and stays uncertain through every replay, correction, retry and recovery.

**Keys and identity.**
- A Ledger key is `{ task, step, action }`, each a non-empty string. `trello` may still be in an old plan; it is never read. `nwcKeyOk_`.
- `plan.ident = { task, keys, added }`: the first Ledger identity of a plan, saved when a plan names an existing row (`added: false`),
  or when an addition was really made (`added: true`, status `filed`). First write wins; nothing replaces or clears it
  (`nwcSaveWhere_`, `nwcPinIdent_`). `plan.where` is what is filed now (a take-back sets it to null; the identity stays). A planned
  change to a row needs exactly one key (several: `check`).
- A plan is **uncertain** (`nwcUncertain_`) when `plan.uncertain` is true, or `plan.replan` is set, or `where.ledger` names rows but its
  keys are missing, empty, not a list or not all whole (`nwcKeyless_`). It is never replayed and never planned again: its log row
  becomes `check` (Went_To `check: where this item was meant to go in the Ledger is not certain …`) and `plan.uncertain` is set. A
  Correct_To of `task`, `task_update` or `done` on it gives `check: Correct_To "<value>" was not applied …`; other values apply.
- Gone: `plan.replan` is no longer written, `NWC.planOnly`, `nwcReplan_`, `nwcReplanDue_` and `CONSOLIDATE_REPLAN_WAIT_HOURS`. Rows
  already `stale` stay as they are, and a Correct_To typed on one is the item's.

**Rows.** `nwcPickRow_`, `nwcKeyed_`: a planned key finds exactly one row by task, step and action; a row that is done gets an update
or comment only as `check`. Before every write, `Done` and `Completed_At` of each target row are compared with what was read, with
the cells being written (`nwcRowsMoved_`).

**Correct_To.** One item = every log row with its Item_Id. `nwcGroupCorrect_` reads Correct_To fresh from each; one value is the item's,
two are a `check` (Went_To `check: the log rows of this item hold different Correct_To values (…)`). `nwcPrimary_` (the first row that is
not `stale`) carries it out; the others get Status `corrected` and Went_To `… (this item was handled on log row N)`. A decision of
`check` stays `check` (the correction is tried again next run).

**Journal.** `NWC_JOURNAL` entries are written first (`nwcSetCells_`, `nwcTask_`): `{ id, row, mode, value, kind, at, where: { ledger:
{ task, rows, keys, added, comment, done? } }, it?, u?, lines? }`. For an addition, `comment` is the first row's comment line. Recovery
(`nwcWriteState_`): `yes` = the comment line is on the row (for several keys, each key is exactly one row); `no` = no row for any key
(or, for a change, no comment line): the entry is dropped; `unproven` = anything else (rows with the same words but not the comment
line, a key that is not exactly one row, a done mark with no comment line): a `check` row, `plan.uncertain`, nothing recorded as filed.
An entry that cannot be settled stays and puts the item in `NWC.blocked` for the run (corrections wait, replay skips, a fresh item is a
`check` row).

**Near matches.** `nwcDupKind_` returns `exact` for equal normalized words and `fuzzy` for sufficiently similar wording.
For a joy, win or challenge the Inbox looks for a unique app entry or linked capture first, then an exact quote
when eligible. It can add a missing label to a unique match. Multiple matches, a missing original entry or a fuzzy
match alone go to `check`. The Inbox skips an already filed label.

## Entries filed by the consolidator (NW Inbox `Consolidate.gs`, Nov 29, 2026)

`tools/inbox/Consolidate.gs` reads the Brain Dump (including attributed chat turns), Gmail, Drive and eligible app
entries. The additional sources below use the same private `Log` and `State` sheets. The consolidator follows
"Writing from outside the app" below. A dry run records plans and progress in the private log without filing them.

### Source evidence and replay

| Source | Eligibility and private state |
| --- | --- |
| `app` | Since Dec 24, 2026 every key and field the app saves, by the list `NWA_FIELDS` in `Consolidate.gs` (what each word in it means: `docs/INBOX-SETUP.md`, "everything saved in Nikhil's World"). `State` keys: `app:docs` (when each document last changed), `app:all-from` (entries saved since then are read), `app:doc:<id>` (what was read of it). One entry is one unit; a morning's wake-up screens are one unit. The plan's `u.appOrigin` has `v: 2`, the key and the entry id, and the replay reads the entry again before it files. Moving an older entry to a later day does not make it new. Since Dec 25, 2026 what he changes on an entry or a note later is read with the time of the change, and what it had become changes with it (`Edits.gs`; `docs/INBOX-SETUP.md`, "what he changes later"): an entry the consolidator made, or one of his whose line he changed in the Doc, then has `{ at, field: "what" or "prediction", from, by: "NW Consolidator" }` in `edits`. |
| `voice` | The existing sorter handles joys, predictions, outcomes, Went wrong and reps. For newer memos it can also queue verified transcripts for wins, challenges, worries, Ledger actions, notes, events and reminders. Script Property `VOICE_FACETS` holds recording references and hashes. The private `voice:<hash>` State row tracks the transcript version, next piece or `done`, and parts covered. The reader rechecks the complete recording, routes and speakers before using the quoted words. It separates the owner’s turns from other speakers. With suggestions enabled it can also check remarks addressed to the owner. |
| `fireflies` | Optional. `CONSOLIDATE_FIREFLIES_SPEAKER` selects an exact speaker in newly saved transcripts in the configured folder. `ff:start` records the configuration and start time. `ff:doc:<id>` records the meeting time, hashes and next group. `ff:done:<id>` marks completion. The reader verifies ownership, folder, transcript content and attribution. It skips older meetings and changed transcripts. |
| `sheet` | Optional. `CONSOLIDATE_SHEET_INPUTS` selects up to five `{id, tab, column}` inputs in private, solely owned spreadsheets. Each column starts with a silent baseline of its last 250 rows. `sheet:<column hash>:<tab ID>` tracks the scan window, unfinished work and text hashes. Only literal text in the selected column qualifies. Formulas and neighboring cells are excluded. Identical text already seen in the column is skipped. |

**Whose words (Dec 24, 2026).** When he quotes someone, an entry made of that person's words has `consolidator.saidBy` (the name as he says it), and
the person is in `who`; his own comment is its own entry. A Brain Dump note line then reads `Pat's words: "…"`.

Private plans may carry `u.appOrigin`, `u.voiceOrigin`, `u.ffOrigin` or `u.sheetOrigin` to recheck the source on replay.
Fireflies transcript and personal spreadsheet URLs stay out of app entries. A qualifying quote can appear in the
app. Keep work, private and confidential material out of personal inputs.

### Attribution, follow-ups and corrections

With `CONSOLIDATE_SUGGESTIONS=true`, ownership and speaker are separate. The private plan can store
`it.about` (me, shared, other, uncertain) and `it.attribution` (mine, to_me, other, uncertain).
App entries can carry `suggested: true` and `consolidator.attribution`. Since Dec 22, 2026 an entry made from his reply to a quoted
line also carries `consolidator.replyTo` (the quoted words, 300 characters at most), and the `what` of a joy, win, challenge or Went
wrong entry ends ` — re: "<quoted words>"`. Words of the quoted line alone are never filed (the log says "not his words"). A Ledger suggestion adds a separate
row marked in Comments. Changing attribution uses the existing item ID and keeps the previous value in edits.
A prediction marked **Someone else** supplies only a fixed source and attribution hint. Those predictions and
unconfirmed suggestions stay out of personal score estimates. Ownership corrections never create sender exclusions.

The private plan for `follow_up` keeps `where.followup` with the evidence ID, source timestamp, due time,
local date, optional name and thread identifiers, condition, time estimate and draft eligibility. The next
eligible hourly run checks the source, corrections and replies before preparing the reminder or unsent draft.
Only a simple unconditional reminder is placed in advance. A date-only request defaults to 9 AM local time.
The private State tab keeps `followup:reply:`, `followup:time:` and `followup:draft:` receipts. A draft with
an uncertain write stays pending for review. Never re-create a missing or edited draft or send mail.

### App records and corrections

- New entries carry `device: "NW Consolidator"`, a `source` key (`email`, `drive`, `braindump` or one above) and
  `consolidator: { source, link, quote }`. Here the nested `source` is a display label. An outcome adds
  `outcomeConsolidator` to the existing prediction. The Inbox uses the source timestamp for `at` and `time`
  when known. A sheet cell has no source date, so the plan carries `undated: true` and uses the scan time.
- IDs start with `joy_c…` (joy, win or challenge), `e_c…` (prediction or rep), `w_c…` (Went wrong) or `d_c…` (capture).
  They derive from stable source and item identifiers. For a win the seed uses the normalized quote, allowing
  matching words from two sources to identify the same win in that month.
- When the Inbox adds a new label to an existing entry it keeps the ID and appends
  `{ at, field: "facets", from: previousLabels, inboxFacet: label }` to `edits`. A new Win label can also set
  `win: true`. The Inbox leaves manual choices alone, including a user edit of `kind`, `win` or `facets`. Since Dec 25, 2026 a joy counts
  as a win without that label, so an entry he saved as a joy is not asked for a win again; on a joy with `win: false` (Win turned off) the Inbox
  never puts one, and taking back the win of an entry that stays a joy (`Correct_To`) writes `win: false`.
  The private plan records `where.fs.facet` and whether the Inbox created the entry (`added`).
- A prediction may carry `note: "His label: fantasy"` when he calls it that. A prediction is not filed again when the same words are
  already in `practice:log` for that day or the days next to it (from the app, a voice memo or an earlier run).
- An outcome requires one matching open personal prediction that predates the evidence. Existing outcomes and
  ratings are preserved. A reply can be evidence of what happened. Its words stay attributed to the speaker.
  An outcome read from a mail, a chat file or a recording gets its own linked `outcomeBd` capture. One read from the Brain Dump gets none: its
  words stand there already (Dec 26, 2026).
- The voice sorter and consolidator consider the source day and preceding 13 days plus up to 24 older indexed
  prediction days for matching and score estimates. Script Property `CONSOLIDATE_PREDICTION_DATES` stores only
  dates (`first` and up to 60 `days`). The consolidator checks up to three more older dates per run back to the
  configured start. Routine filling of missing fields is limited to the recent 14 days and any one day explicitly
  selected with `CONSOLIDATE_PREDICTION_DAY` (`YYYY_MM_DD`). It keeps the original entry ID and guided notes.
  The private log uses a stable `prediction-fill:` key. A dry run previews the changes there.
- New joys, wins, predictions and Went wrong entries from external sources can get their own Brain Dump capture.
  The Inbox avoids copying app and Brain Dump originals back into the same document. A challenge on its own creates
  no positive capture. A separately verified worry gets an editable `worry:` capture unless already present.
- Nothing from work (VINE, ASMP, STARR, RTI, students, teachers, mentors, study data, participants, the union) is ever written here.
- For a filed label, a private `Correct_To` retraction such as `ignore` or `not mine` targets that label only.
  Other categories and manual choices survive. An Inbox-created entry can be marked `deleted: true` when the
  retraction leaves no Joy, Win or Challenge. Its words remain in the document. Corrections to a matched outcome
  restore only unchanged fields that the Inbox added. The entry records `consolidatorCorrection: { value, at }`.
  Correct worries in the Brain Dump and scheduled items in Calendar. A log correction leaves those items in place.
- Since Nov 30, 2026 a rep's id comes from the source (doc, file or mail id), the practice and a hash of the quote, and a rep is not filed
  when that day's `practice:log` has one for the practice with the same or nearly the same words.

**Brain Dump lines it writes** (the Doc, not Firestore): a note, `<source>: <one-line summary> — <link> (consolidator, 1:30 PM)`, under
today's heading, newest first; and, for a `task:` line that a paste or a later line finishes, ` - DONE` appended to the end of that one
line. Its own lines end `(consolidator, h:mm AM/PM)` and are skipped when the Brain Dump is read again.

**Ledger rows** use column headers. New task rows set only `Parent_Task, Step_Num, Step_Action,
First_Physical_Step` (step 1), `Hands_On_Mins, Waiting_Time, Deadline` (only if the source states one), `Domain, Priority_Labels, Bucket,
Comments` (step 1). `Step_Num`, `Hands_On_Mins`, `Priority_Labels` and `Domain` follow the last 30 rows; `Bucket` is the value in the Bucket
column's list that contains "Inbox" (else "Backlog"; else blank). `Comments` is `From <source label>, <Nov 29, 1:20 PM>:
"<quote, 20 words at most>" (consolidator)`. A done item sets `Done` TRUE and `Completed_At` (`YYYY-MM-DD HH:mm`, local time) and adds that
comment (since Nov 30, 2026 only with one open row for the task; a finished `task:` line with no Ledger row waits in the check list).
His own actions and verified confirmations about him can mark a task done. An answer Doc can only add a linked comment. A column that holds formulas (in
any row, the heading row too), `My_*`, `Pin`, `AI_Queue` (except as below),
`Flow_Order`, `Actual_Mins`, the Trello columns and any column not named here are never written; nothing is deleted or cleared.
Since Dec 22, 2026 (his decision) a request he makes to an AI ("Gemini, find …", "Claude, write …") is added as steps for that AI:
under the open task it serves (its next `Step_Num`, with that task's `Domain`, `Priority_Labels` and `Bucket`), else as a new task. Only
those added rows get `AI_Queue`. The usual spelling in existing rows wins, including Human for Me. The defaults are `🤖Claude`,
`✨Gemini`, `Both`, `ChatGPT`, `Tomo` and `Me`. A request in his own lines from a chat is filed only when he asks for it later or asks another AI
(the assistant he was talking to saw it). A reply to a quoted line (`Re the quote "<Claude's words>": <his reply>`) is filed on what the
quoted words name, and its comment ends `(re: "<quoted words, 140 characters at most>")` unless the quoted words are already in it.

**The log sheet "NW Consolidator log"** (private, in the root of My Drive since Nov 30, 2026; not the Ledger spreadsheet):
- `Log`: `Time, Source, Source_Link, Kind, Quote, Went_To, Confidence, Status, Correct_To, Note, Item_Id, Plan`. `Status` is `filed`, `check`
  (the check list), `ignored`, `dry-run` (what would have happened), `pending` (a correction made in the dry run, or one whose write
  failed: filed later), `corrected`, or (kept from Dec 13, 2026) `stale` (an old dry-run plan; a Correct_To typed on it is the item's). `Went_To` says where it went or why it waits. `Note` is
  his (the script never writes it). Each item uses `<source identifier>:<kind>:<quote hash>` for `Item_Id` so the same
  evidence can support independent decisions. Suffixes `…:ignored` and `…:none` identify set-aside and empty items.
  `Plan` holds JSON `{ it, u, where, lines? }` with the item, source evidence and destination for replay or correction.
  `where.ledger` can contain `task`, `rows`, `added`, `comment` and `done: { stamp, prev }`. `where.fs` has `key`, `id`,
  `kind` and, where applicable, `added`, `ids`, `facet`, `values` (an outcome) or `win` (older plans). `where.bd` holds
  `{docId, day, text}`, `where.worry` holds the capture's `{key, id}`, and `where.agenda` holds the private Calendar plan.
  A plan over 45,000 characters is `state:plan:<item id>:<n>` in the cell and its text in
  n State rows `plan:<item id>#<k>`. A run reads `Log!A2:K` and a row's Plan only when it needs it. Since Dec 14, 2026 a plan can also hold
  `ident`, `uncertain` and `corr` (see "Dec 14, 2026: the consolidator, conservative rules"); `where.ledger.keys` are `{ task, step, action }` and a
  new task's `where.ledger` has `comment`.
- `Learned_Rules`: `Date, Rule, Why`. A rule is `ignore sender: <address>`, `ignore domain: <domain>`, `ignore folder: <name>`, `ignore topic: <word>`;
  any other text is given to the model as a hint. Only the first two are ever made by the script, from three corrections about three different mails.
- `Wins`: `Time, Source, Quote, Link` (work wins). `State`: `Key, Name, Updated, Count, Hashes` (the paragraph hashes seen per doc or file; a PDF
  holds `pdf:<size>:<modified ms>`, or `pdf-partial` while it is read part way; these two kinds of file rows are from before Dec 24, 2026). Since Nov 30, 2026 also `prop:<name>` rows (in the dry run:
  the values below, instead of Script Properties), `run:last` (the dry run's run line, instead of "NW Inbox log") and `plan:…` rows.
- **Google Drive (`Drive.gs`, Dec 24, 2026).** `State` rows: `drive:own` (ids of this project's own files, `f/<id>` for a folder), `drive:names` (JSON: private
  names, the recap folder, the moves), `drive:queue` (files that wait: `<id>|<since, minutes, base 36>|<tries>|<! when it is read whatever its dates say>`),
  `drive:f:<file id>` (a short name for each line or cell that was read, 8 characters, 5 with the mark `~h5`; marks `~t` the change that was read, `~v` the content,
  `~w` whose words, `~c` comments read up to, `~p` the next page of a PDF), `wa:<chat>` (the messages of a WhatsApp chat that were read, `~t` the newest),
  `drive:recaps` (Siri recaps that were read, by their words), `drive:yes:<file id>` (he said it is no union document).
  `Files`: `Read_At, File, Kind, Folder, Changed, How, What, Whose_Words, Items, Link, File_Id`, one line a file, changed in place; this project's own files are one
  line (`own`). `Moves`: `Time, File, From, To, Status, Put_Back, File_Id, From_Id, To_Id`.
  `Item_Id` begins with `drive:<file id>`, `drive:<file id>:c:<comment id>`, `wa:<chat>:<message>` or `siri:<recap>`; `drive:ask:<file id>` is the question whether it
  is a union document, `drive:moves:<day> <AM or PM>:<mode>` a turn of moving recaps. A ` (consolidator)` comment from a recap says "Siri recap, not your exact words".
- **Brain Dump note lines** carry a named range `nw-cons:<hash of the item id>`, so a note is never written twice.

**Script Properties it keeps:** `CONSOLIDATE_CUR_GMAIL` (ms of the last message handled) and `CONSOLIDATE_GMAIL_TAIL` (ids handled at exactly that ms),
`CONSOLIDATE_DRIVE_POS` (`{ since, day, drives, at }`: the place in Drive's list of changes, for My Drive and each shared drive), `CONSOLIDATE_RECAP_SLOT` (the last turn
of moving recaps), `CONSOLIDATE_RECAP_FAILS` (`{ n, why, at }`), `CONSOLIDATE_USED` (`{ day, seconds }`),
`CONSOLIDATE_CALLS` (`{ day, n, hand }`: the day's model calls of the timed runs, and of runs by hand), `CONSOLIDATE_CORRECTIONS_LIST` (since Nov 30, 2026, in pieces: the last 50, `{ at, kind, to, was (100
characters at most), quote, from, domain, folder, source }`; the older single `CONSOLIDATE_CORRECTIONS` is still read). In the dry run these are
in the State tab (`prop:<name>`); when it goes live a value only there is carried over.
Read the Drive position with `nwiBigJson_` in live mode. A value larger than 8,000 bytes has `{"__big":1}` in
`CONSOLIDATE_DRIVE_POS`, with `CONSOLIDATE_DRIVE_POS_BIG_GEN` selecting the complete set of pieces written by `nwiSetBigJson_` (a or b).

## "Left to myself, I'd ___" (asks)

An answer to his own try is saved in `practice:asks:<day>` like any answer, with `kind: "compare"`, `of` (the screen: `stuck`,
`stuck-else`, `outside`, `coach-me`, `what-now`, `wrong`, `joy-more`), `mode` and `myTry`. "Ask me first" (beside the box,
on by default) first saves `mode: "ask"` (one line on what works, one question); "Show me ways" then saves `mode: "ways"`
(the approaches). With it off, only `mode: "ways"`. When the box is empty nothing is added and the request is the same as
before. Work text in the try is sent to Claude and, since Nov 25, kept in the saved ask like any other text.

## Work rows (Nov 15)

Ledger work rows (Bucket, Domain or Trello_Board naming VINE, ASMP, STARR, RTI or Work, and every row of such a task) are
sent to What now? with the other open rows, kept in this device's Ledger copy (`workRows`), and can be marked done from What
now?. They are not listed on the strip and not offered for Today's three. Since Nov 25 the saved What now? record
(`practice:ramp`) keeps a work step's text and `ledger` ref, marked `work: true`; until then it said
`(work, kept on this device)`. Past Brain Dump lines are no longer filtered for work.

## The return card (nw:return)

Since build v5. `{ "on": true|false, "card": { id, text, at, from, target } | null, "at" }`, stored whole through
`window.storage`, so the card shows on every device. `on` is the System tab switch (off by default; off, nothing is shown
and nothing is written here by the app). `from`: `flow`, `what-now`, `ledger`, `dump` or `wrong`. `target`:
`{ type: "flow", practiceId }` (Open returns to the guided flow; its draft resumes at the step), `{ type: "practice" }`
(Practice, Today) or `{ type: "quick", id }` (opens that quick panel). One card only; Hide and Done set `card` to null. How
often Open was tapped is counted on the device only (`__nw_return_opens`) and shown on the System tab.
Edit card changes `text` while keeping the destination and original time. Undo after editing, keeping, hiding, finishing
or switching the card restores the previous card and switch setting, provided a newer card has not replaced it.

## Private proposal review

The only pointer in `brief:today.review` is `{ row, version }`. The connected app looks up the owner's unshared Inbox log, checks that State row and version and reads the private queue. A stale pointer cannot select a different proposal. Neither the app's public answer list nor its monthly talk documents contain proposal text, edits or responses.

- State key `gemini:review` holds the last file change stamps and the immutable proposals. Each has a random ID, a digest of the action (excluding batch, source, confidence and reason), its update day, and any target proof. A practice uses its normalized name. Repetition reuses the earlier decision, even after an edit or Undo. Keep this row and the event rows when moving the log.
- `review:tap:` rows hold a decision for Inbox. `review:local:` records a practice decision and `review:talk:` records a conversation change. Each event has its own ID, proposal ID, time, answer, optional edited fields and optional brief message. A message keeps its ID across edits. An Undo references a decision and leaves its thread intact. Column E contains raw JSON, continued over `review:part:` rows in the same append for long responses.
- The same brief conversation UI reads those private events on both screens. Only an explicit **Ask Claude** requests a reply. The private monthly conversations Doc merges the two sources after reading its destination revision. A user's response goes to Brain Dump with its topic and a stable `nw-app:review_` named range. Retries and edits verify that range and its text. No reply or proposed action gets a Brain Dump entry of its own.
- Device-only draft keys use `__nw_dev_draft:`. The retry queue is `__nw_review_pending` and the last verified read is `__nw_cache:gemini-review`. Only an approved practice enters `practice:playbook` via `pUpdate`. It receives a new ID, `status: new` and `stage: any`.
- The independent System switch uses the existing `brief:answers` entry `inbox:history`. Only `answer: skip` enables it. The default and `read` run the usual backlog passes. Waiting mail ranges and older line hashes remain available.

## The brief (brief:today, brief:answers, brief:talk, brief:days)

Since Dec 24, 2026. The consolidator writes `brief:today` (one small doc, made again from the Ledger on every run, so no backup is kept of it);
the app only reads it. The app writes `brief:answers`; the consolidator carries the answers out on its next run.

`brief:today` = `{ day, tz, at, u, device, lines, marked, maybe, asks?, first?, how?, partial?, review? }`

- `partial` (since Dec 30, 2026) = `{ full, why, read: { ledger, calendar? } }`, only on a short brief (`Fallback.gs`): there was no full run, so only the lines from the Ledger (and the next
  thing with a time in his calendar, `cal:today:<day>`, the time only) are new. `full` is the time of the last full brief (`""` when there was none), which everything else in it is from; `why` is
  `budget` (the day's run time is used up) or `late` (the run before never got to its brief); `read` holds when each was read, without `calendar` when it could not be read. The app says all of that
  above the lines. Line ids are the same as in a full brief, so edits and answers keep their lines. The next full brief has no `partial`.
- `how` (since Dec 26, 2026): at most 8 lines on how he likes messages and answers, learned by `Learn.gs`, no names; `pHow()` adds them to every Claude call.
- `lines` (at most 12, the most urgent first): `{ k, id, t, s?, when?, first?, up?, mins?, tip?, helped?, see?, old?, url?, row?, work?, taps?, n? }`. `k` is `Do`,
  `Most in the way` (since Dec 25, 2026: the one open thing that takes the most room in his mind; `first` its smallest step, `helped` what worked before, both from
  his records), `Answer`, `Read`, `Ready to send`, `New rule` or `Marked done since yesterday` (`id` `marked`). `id` is
  `row:<tag>` for a Ledger row, `drafts:…`, `way:<hash>` for what is most in the way, `provider:<day of the session>:<version>` for the draft update for the people who treat him (with `:<number>` after it when the session is not with the first person), `talk:<hash>` for a recorded talk (`k` "Heard" with `not`), `cal:new:<day>` (`k` "In your calendar": only how many), `watch:<what>:<day>` (`k` "Not coming in"; Dec 26, 2026), `cal:leave:<hash>` (`k` "Leave by": only the times), `cal:next:<day>` (`k` "Tomorrow", from 6 PM: when it begins), `learned:<day>` (`k` "Learned": only how many), `week:<day>` (`k` "Your week": counts), `idea:<hash>` (`k` "An idea of yours", at the weekend, in his words), or the log's `Item_Id`. `when` is in words ("3:00 PM", "today", "was for Mon, Dec 21"). `s` is
  the step itself, when the name and the first step don't say it already. `up` is the newest thing the consolidator put on the task since
  yesterday (`Gmail, Dec 24, 9:10 AM: …`). `first` is the
  first physical step, `tip` the suggested answer, `more` the whole words behind a line that is cut off (shown on tap), `see: 1` says the link or number is only in the Ledger (row `row`), `old` is the days it has
  been there with nothing changed (from 3).
- `marked`: what was marked done since the start of yesterday, `{ id, t, at: "YYYY-MM-DD HH:mm", n, s?, q?, never?, work?, tag? }`. `n` steps, `s` the
  step, `q` his words, `never: 1` it was no task before.
- `asks` holds all current questions separately from `lines`. Each has `{ k, id, t, until, need?, taps?, q?, more?, tip?, work?, tag?, url? }`. The app and handoff
  show every `need: 1` question in the brief. The others wait under Catch up. `until` is the expiry time in milliseconds, no more than 14 days from the question,
  earlier for an event that ends or an uncertain hard moment. The app hides expired and answered questions even offline. The next run checks proof and need again.
  A log `Item_Id` identifies "Probably done?" or "New rule for your AIs?". `check:<hash>` points to the row number and day in the private log. Seen changes no log cell.
  `gone:<hash>` asks about words he took out. `cal:off:<hash>` gives the day and time of a cancellation. `talk:<hash>` asks "Who was it?" with `it was` and `it was not`.
  For `settled:`, `went:`, `mine:` and `rec:`, see the sections on what closes and recordings below.
- `maybe` is empty in a new brief. Earlier copies used it for "Probably done?", `{ id, t, q }`.
- `first`: `[{ at, id }]`, only when he said something about wanting to die or hurting himself: the time and nothing else. The app shows the card
  with people to call. The words are in no doc here.
- **Work has no names here** (anyone can read this database): `{ t: "a work task (Ledger row N)", work: 1 }`. The app shows the name from its own
  device copy of the Ledger, found by the row's tag (`nwbTag` in the app = `nwcKeyTag_` in the script: a hash of task, step and action).

`brief:answers` = `{ entries: [{ id, at, item, answer, value?, u, device, deleted?, applied?, result?, batch? }] }`, merged by `id` like the practice
entries. `item` is a line's `id`, an `asks`, `marked` or `maybe` id, `first:<id>` (seen) or `run` ("Check everything now"). `answer`: `yes`, `no`, `undo`,
`drop`, `time` (with `value` `YYYY-MM-DD HH:mm`), `seen`, `now`, `not` (this is not what is in the way), `put` (copy the provider update into the handoff he shares) or
`again` (write it again), `take it off` or `keep it` (`gone:<hash>`: he took the words out that something came from). The consolidator sets `applied` and `result` (in words). Undo before that sets
`deleted: true`; after that it is a new answer `undo` for `tap:<answer id>`. Answers carried out more than two weeks ago are taken off
when there are more than 100.

`brief:talk:<YYYY_MM>` = `{ month, entries: [...] }`, merged by `id`: what he writes on a line of the brief, at any time (before or after it is done,
moved or dropped, on today's brief or an earlier one), and Claude's answers.
“Copy conversation” reads the loaded comments on one item, including replies linked by `to`. On a Brief refresh or edit with Google connected the app also updates **NW Brief conversations YYYY-MM**, an owner-only, generated Google Doc in the existing private live mirror (excluded from Inbox). The current and previous month retry on refresh. Source is the server-confirmed month, grouped by item with title, row, step when known and IST timestamps. Both views omit work, quiet, deleted or moved messages, answers linked to missing or excluded parents, edit history and message drafts. Changes are labelled separately. They are never sent back as commands. This adds no appdata fields or model calls. No shared or ambiguous destination is used. A version footer protects edits to the generated text and a required revision protects writes. Edit the original in NW. Drive version history can retain earlier text.

Since Dec 26, 2026 a comment with `quiet: true` (he can't say more about it, or it starts with private: or confidential:) stays on the device (`__nw_brief_talk`). When an edit makes one quiet, its copy here is
emptied: `{ id, text: '', quiet: true, moved: true, deleted: true }`. An entry stays in the month it was saved in, also after a change of time zone. A comment on a work line that waits for the Ledger
(`__nw_ledger_pending`) carries the comment's id (`mid`), so an edit changes it and Undo takes it out.

- His: `{ id, at, happenedAt, day, item, row?, group?, t, who: "me", text, edits?, quiet?, led?, u, device, deleted?, deletedAt?, restoredAt? }`. `day` is the day of
  the brief he wrote on, `item` the line's `id` (for something marked done from a tap: the line it was), `t` the task's name then. An edit keeps the old
  words in `edits: [{ at, text, happenedAt }]`. `quiet: true`: he wrote that he can't say or talk about it, so it is not sent to Claude and not copied.
- Claude's: `{ id, at, day, item, who: "claude", to, text, changes?, msg?, u, device }`. `msg` (since Dec 26, 2026) = `{ to, subject, text, sent?, via?, at? }`: a message it wrote for him to
  send ("Write it"); `sent` is the text as he had changed it when he tapped `via` (`WhatsApp`, `Messages`, `Mail` or `Copy`). The app sends nothing: it opens there and he sends it. `Learn.gs`
  learns from the difference. `to` is empty when he had only tapped "Write it". `changes: [{ do, value, asked, ans?, go?, done? }]`: `do` is `done`, `not_done`,
  `time`, `drop`, `step`, `reword`, `first` or `task`. `asked: true` was what he told it, and is carried out at once; the rest waits for "Do it". `ans` is the
  id of the tap it became in `brief:answers` (`done`, `not_done`, `time`, `drop`); `go` (a time) says the consolidator should make it.
- His comment stands in the row's `Comments` once (`Dec 24, 9:40 PM: <his words>`), and that line follows an edit or a delete. Since Dec 25, 2026 the app writes it
  itself the moment he sends it, when Google is signed in on that device (`nwbLedgerNow`, then `led: "app"`); else the consolidator does with its next run
  (`nwcTalk_`), and it also makes the changes with `go`. `led` (`app`, a hash of the line, `answered` for a recording reply, `kept`, `gone` or `none`) says who put it there; `done` (in words) is the
  consolidator's note. A line he took out in the sheet himself is not put back.
- **Work stays on the device**: a comment on a work line is in `__nw_brief_talk` there, and goes into the Ledger row's `Comments` straight from the app.
- The facts Claude gets are put together on the device (the Ledger rows of the task, lines he wrote in the last weeks with the same words). The saved
  `practice:asks` record (`kind: "brief"`) has only what the call cost.

`brief:days:<YYYY_MM>` = `{ month, entries: [{ id, day, at, tz, lines, marked, maybe, u, device }] }`, written by the consolidator: everything that was in a
day's brief, also what left it, and what was marked done on that day. The app shows it under "Earlier days" with where each line stands now, and the
same buttons. Lines of the last 60 days can be answered. A device keeps its own copy of the briefs it showed (`__nw_cache:brief-days`, a cache).

On this device only: `__nw_brief_talk`, `__nw_brief_hidden` (the day he hid it for), `__nw_care` (times he typed such words here, never the words),
`__nw_care_seen`, `__nw_care_small`, `__nw_care_person` (`{ name, phone }`).

### The words behind "Check row N of the private log" (Jan 1, 2027)

Such a question holds no words. With Google signed in the app reads `Log!A<row>:L<row>` of the private "NW Consolidator log" (owned by him, not shared) and shows the row only when
`check:` + the first 12 hex digits of the SHA-256 of its Item_Id is the question's id. The words, and the name, steps and last day in its Plan, stay in memory. Every such line, whatever it looked like:

- **Edit** keeps his words on this device (`__nw_brief_edits:<YYYY_MM>`, under the day of the log row, so they are there tomorrow too). The log keeps the original and the line shows it.
- **Make it a task** opens a small form (task, steps, last day, list; a device draft `check-task:<id>`) and writes the rows into the Ledger at once. Comments of the first row end with the Inbox's own
  mark for a quote (`From <source>, <when>: "<first 20 words>" (consolidator) <link>`), so it can tell that the words are filed already. The log row is left as it is and the question is answered `seen`. Undo
  takes the rows out while they are unchanged, then brings the question back. It doesn't write Correct_To `task`: `nwcCorrectItem_` refuses a Ledger kind on a row whose plan is `uncertain`, and
  `ignore` would teach the Inbox to leave such words out.
- **Not mine** writes that row's Correct_To (`not mine`), only while
  its Status is still `check` and Correct_To is empty; Undo empties it again under the same condition.

"Mark all as seen" saves one `seen` answer for each line with a shared `batch`, already `applied`,
so the Inbox has nothing to carry out (`nwcSeenChecks_` reads `seen` either way). Its Undo marks the whole batch deleted.

## The daily schedule (a private sheet, not in appdata)

The Ledger row whose Comments hold `NW daily source: <sheet link>` names the sheet. The app reads it only when his Google account owns it and it isn't shared.

- `Daily!A:H`: Day (`YYYY-MM-DD`, or `*` for every day), Time (`HH:mm`), Action, Ledger tag (`nwbTag` of the step, or empty), ID (unique, never reused), Link (https), Kind, and since
  Jan 1, 2027 Details: what the block is about, in plain words, with what he needs to do it right there. Whoever writes the plan gives every block a Ledger tag, a link or Details.
  Blocks with the same link or the same Ledger step are one thread.
- `DayLog!A:E`, append-only: Change (a unique id), Block, Action, After (the id of the change before it on that Block, or `-`), Time. A change whose After is not the latest one is kept but does
  not count, so a second device or a late Undo never erases a newer one.
  - Block `<day>/<ID>`: Action `done`, `skip` or `open`.
  - Since Jan 1, 2027 Action can be one JSON cell. Block `edit/<ID>`: `{ set, was }`, his values over the sheet's for label, time, day, url and details; a field counts only while the sheet still
    holds the value in `was`. Block `note/<ID>/<nid>`: a comment `{ nid, who: "me" | "ai", text, at, happenedAt, tags?, gone? }`. Block `work/<ID>` (`work/<ID>/<day>` for an every-day block):
    what he wrote there, `{ text, label, start }`. Every version stays.
- In the Brain Dump a comment has the heading line "About my schedule: …" and his words; what he wrote in a block carries `words: his draft`, so nothing in a scene or a list is taken for his
  life. The named range is `nw-app:day_…`. Words he changed in the Doc himself are left alone.
- On the device: `__nw_cache:day-plan:<sheet>` (the last read), `__nw_day_changes:<sheet>` and `__nw_day_dump:<sheet>` (waiting to be sent) and drafts.

## Feedback for the app (feedback:app)

`{ "entries": [{ id, at, date, screen, text, status: new|planned|done }] }`, append-only, merged by `id`.
Build sessions read this first.

Since Nov 30, 2026 (Phase 0) the System tab sets an entry's status (New, Done, Won't do) by appending one revision
`{ status: "new" | "done" | "wontdo", at }` to that entry's `revisions` (the same path as an edit, below); `status` on the
entry itself stays as it was written. **The status now is the last revision that has a `status`, else the entry's own
`status`** (`nwFeedbackLatest`: apply every revision's fields in order). `wontdo` is new; `planned` may still appear on old
entries. Undo from the Saved bar appends another revision with the previous status.

A build session closes an entry with a revision `{ status, answer, at }` (Dec 22, 2026). `answer` is one short, plain sentence: where the
change is, the answer to a question, or why it was skipped. The System tab shows it under the entry. He can edit that
answer, including an older answer stored as `resolution`. A later empty `answer` clears it. Undo appends another revision.
Undo immediately after adding feedback appends `{ status: "wontdo", withdrawn: true, at }` to each new entry in the batch.
The System tab and Inbox skip withdrawn entries. If an entry has since acquired a revision, Undo leaves the batch alone.

## One-time seeds (practice:seeds)

`{ counts_v1: <ISO>, joys_v1: <ISO> }`: which one-time seeds from Nikhil's notes are already written. A seed
is written once, by fixed entry ids (`seed_counts_*`, `seed_joy_*`), and only after its dates have happened
on the device's clock.

## Playbook resources (practice:playbook)

A practice may have `resources: [{ title, url, kind }]` (`kind` is free text such as `video`, `article`, `audio`).
The Library detail lists them under the steps as links that open in a new tab (`target="_blank"`,
`rel="noopener noreferrer"`); only `http(s)` URLs are shown. Nothing is fetched or embedded.

## Play: reps (creative-reps)

A plain integer string: the number of reps in Play, never lowered (the app uses the larger of this and the number of
entries in the log; clearing the log leaves it alone). It replaces `creative-streak`, which the app no longer writes
(an old doc may still exist). Idea-dump lines are `creative-catch` entries with `kind: "dump"`; one session is one
`creative-log-v2` entry with `type: "dump"` (from Play) or one `idea-dump` practice rep (from the waking screen).

## Kaizen tasks

A task or subtask marked done in the app gets `doneAt` (ISO time); reopening it (or Undo) removes it. Tasks
finished before this have no `doneAt`. Undo of a project change also restores its tasks. It won't overwrite
a list edited since that change. In `kaizen4:logs` Undo of day removal restores the current copy, removing the deleted
marker if an older copy is sealed. A typing burst in a day field takes one Undo.

### Corrections in Arc, Fuel and Vitals

- In Arc, a session’s `notable_quotes` in `session-summaries` are edited one per line. The generated `trajectory-foci`
  record can be corrected in place, including the list of foci, assignments, cross-session pattern, nervous system
  note, next edge and update date. Undo restores the previous record, including after generation.
- In Fuel, Undo on a day label or health value changes that field. Undo after removing a meal restores its position
  and details. Adding or removing a day can be undone too.
- In Vitals, `apple-health-import` keeps daily measurements under `daily[YYYY-MM-DD]` and workouts in `workouts`.
  Each can be corrected after import. A day can be moved only to an unused date. Undo restores the previous import
  or entry. Undo after unchecking a medication restores the original timing.

## Claude answers (practice:asks:<YYYY_MM_DD>)

Every Claude call saves `{ time, kind, words, prompt, text, tools, sources, model, usage }`; `usage` has
`input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`. Kinds: `stuck`,
`stuck-else`, `coach-me`, `outside`, `draft-shobha` (Practice) and `kaizen-foci` (Kaizen's session-pattern
analysis). The System tab's cost tracker reads this month's docs.

## On the device (IndexedDB)

The device store is IndexedDB (database `nw-device`, object store `kv`, key → string) behind an in-memory copy that is
loaded before the first screen; localStorage holds app data only when IndexedDB can't be used (private browsing,
blocked), and never holds `gdrive_token*` or `firebase*` keys. Keys that older versions kept in localStorage are
moved once (copy, read back, compare, then remove). How it works, what is a cache and what is waiting to upload:
**`docs/DEVICE-STORAGE.md`**. Below, "on the device" is what used to be "in localStorage".

- Each key's latest value is kept under the key itself: what this device saved, refreshed from the cloud on
  every read (for a key outside `SEALED_LOG_KEYS` with old parts, the whole value). That is what the app
  shows offline. If a refreshed copy doesn't fit, the old one is removed rather than kept stale. Sealed
  parts and old archives are never copied to the device; offline, the app shows one plain line, "Older
  history loads when you're online".
- `__nw_upload_queue` — saves that only this device has, oldest first:
  `[{ key, id, at, firstAt, base, reason, what, whole? }]` (one per key; the value is the key's device
  copy). `base` is the cloud `updatedAt` (ms; 0 = none) this device's copy was based on, or `null` if it
  never had one. Uploaded when the device comes back online and at app start.
- `__nw_cloud_seen` — `{ docId: { at, parts } }`: the cloud `updatedAt` each device copy matches, and how
  many parts the doc had.
- `__nw_deleted` — `{ key: [markers] }`: this device's copy of each sealed log's `deleted` list.
- `__nw_review:<source>:<id>` holds a correction to Voice recovery text on this device, `{ text, title? }` or `null`
  for the original. Sources are `archive` (audio ID), `recly` (recording folder ID), `job` (job ID and part number)
  and `comparison` (job ID). The draft is also local. Neither changes Drive files, queues, billing or Inbox processing.
- `__nw_last_cloud_save`, `__nw_conflicts`, `__nw_dismissed_sizes` — for the status line and banners.
- `__nw_open_times` — `[{ at (ISO), ms }]`, oldest first, the last 20 opens of the app on this device (Phase 0, Nov 30, 2026):
  `ms` is measured from the start of loading (`performance.timeOrigin`) to the first screen drawn. An open that was hidden at
  any time before the first screen is not counted. The System tab shows "Opened in N.N s" and the list. Never in Firestore.
- `__nw_room_notes` — conflict copies made when the old `kaizen3:logs` device copy was tidied (one banner each).
- `__nw_dump_hist`, `__nw_ledger_cache`, `__nw_cache:*` — caches: can be thrown away and read again ("Clear caches").
  `__nw_dev_migrated` — when the move from localStorage ran; `__nw_room_dismiss` — when the "device full" message
  was hidden; `__nw_dev_fallback` (localStorage only) — this device ran without IndexedDB.
- **Room on this device:** `kaizen3:logs` (the old Kaizen log, only used offline for pre-July history) is
  removed from the device once the device's saved data passes 60% of the 5 MB estimate (bytes kept by the app, not the browser's quota) and the device is
  online: if every day in it matches the cloud's whole Kaizen history, it is removed; if any day is missing
  or different, the whole copy is first written as `kaizen3_logs__conflict_<time>` (fields: `key`, `value`,
  `conflictOf: "kaizen3_logs"`, `deviceCopy: true`, `days`: the days that differed, `savedAt`), read back to
  confirm, and only then removed. Never while something for it (or for `kaizen4:logs`) waits to upload.

## Other docs

- `device-timezone` — `{ "zone": "America/Anchorage", "label": "AKDT", "offset": "-08:00", "at": "…" }`:
  the time zone of the device Nikhil last opened the app on, written when it opens and the zone (or its
  daylight-saving label) changed. Backup file names use it.

## Sizes

Bytes are counted the way Firestore counts them: doc name (`appdata` + the doc ID, +1 each, +16), plus
each field name (UTF-8 bytes + 1) and value (strings: UTF-8 bytes + 1; numbers and timestamps 8; true,
false and null 1; maps and arrays: the sum of what they hold), plus 32.

| Constant | Bytes |
|---|---|
| Firestore limit | 1,048,576 |
| SAFE — nothing is written above this | 900,000 |
| a banner names a doc that is written again, at or above (85% of SAFE) | 765,000 |
| a banner names a key outside `SEALED_LOG_KEYS` whose whole value is at or above (closed, it returns after another 1 MB) | 5,242,880 (5 MB) |
| keys in `SEALED_LOG_KEYS` seal above | 800,000 |
| …until the active doc is under | 400,000 |
| each new part holds at most about | 600,000 |
| each split piece | 700,000 |

Docs that are never written again (sealed parts, old archives, pieces, conflict copies) get no banner; the
System tab's size table lists every doc. The System tab also shows the room used on this device from
`navigator.storage.estimate()` (real used and quota). The 5 MB estimate (5,242,880 bytes, 2 bytes per character) is used
only with the localStorage fallback and to decide when the old Kaizen device copy is tidied. A banner shows at 85%
of what the browser allows, or when a save did not fit; OK hides it for 24 hours or until it rises 5 points
(`__nw_room_dismiss`: `{ at, pct }`). The meter also splits what the app keeps into the offline copy of your data,
caches (can be read again) and what is waiting to upload.

## Backup files (format 3)

"Sync to Drive", "Download backup", the silent sync and `tools/drive-backup.gs` all write the same file,
pretty-printed with 2 spaces:

```json
{
  "format": 3,
  "timestamp": "2026-10-05T05:26:00.000Z",
  "source": "firestore",
  "zone": "America/Anchorage",
  "label": "AKDT",
  "offset": "-08:00",
  "count": 31,
  "entries": [
    { "key": "kaizen4:logs", "value": { "2026-07-10": { "highlight": "…" } }, "updatedAt": "2026-10-04T20:00:00.000Z" },
    { "key": "gatekeeper-name", "value": "Gus", "text": true, "updatedAt": null }
  ],
  "conflictCopies": [ { "id": "…__conflict_…", "key": "…", "conflictOf": "…", "value": "…", "savedAt": "…" } ]
}
```

- One entry per key, sorted by key; `value` is exactly what `getAll` returns (parts merged, pieces
  joined, deleted items left out), parsed from JSON. A value that isn't JSON is kept as text with
  `"text": true`. A doc whose `key` field doesn't match its doc ID is kept under its doc ID.
- Old Kaizen archives, sealed parts and pieces are not entries of their own: their items are in the
  entries. Conflict copies are in `conflictCopies`. A key that can't be put together (a missing piece) is
  in `unreadable`, with its raw docs, so nothing is left out.
- `source` is `firestore`, `this-device` (the database couldn't be read; only this device's copy) or
  `apps-script`.
- File name: `nikhil-world-backup-<YYYY-MM-DD>-<label>.json` (plus `-this-device` for a device-only
  copy), the date and label in the device's time zone (`device-timezone` for the Apps Script). The label
  is the common short name (AKDT, AKST, IST, from a built-in list), else the browser's short name if it is
  letters, else the UTC offset (`UTC+5:45`). In Drive, a new file is uploaded and confirmed (md5 or size)
  before older files with exactly the same name are moved to the trash; nothing else is ever deleted.

Restore accepts format 3 (each key through `window.storage.set`; for a sealed log, `setExact` also sets
markers so the history reads back exactly; each key is read back and must match), format 2 (raw docs by
ID) and the older `{ data: { key: value } }` files.

## Today's three (practice:three:<YYYY_MM>, practice:three-start)

From Dr. Shobha's 21 days: one Academic, one Other and one Self-nourishment step a day. Calendar items are givens and are
never part of the three.

`practice:three:<YYYY_MM>` is `{ "month", "entries": [{ id, at (ISO), date (local YYYY-MM-DD), kind, slot?, text, ledger? }] }`.
One doc per month, append-only, merged by `id` like `practice:joy` (in `ENTRIES_KEY` since build v5), so two devices that
save at the same moment both keep their entries. Undo from the Saved bar removes exactly that entry (it stays as
`{ id, deleted: true, u }` so another device cannot bring it back). Docs written before v5 may have conflict copies; the
Mirror reads with `listPrefix('practice:three:')` and should skip them.

- `kind`: `checkin` (the optional two-minute check-in), `pick` (a slot was filled or changed; the last pick for a slot on a day
  is the current one), `done` (the slot's step was marked done), `undone` (reopened), `appreciate` ("I appreciate that I…", same `slot`), `park`
  (a parked thought), `ack` (the Acknowledge box).
- `slot`: `academic`, `other` or `nourishment` (shown as "Self-nourishment"). Absent for `checkin`, `park` and `ack`.
- `text`: what he typed, or the step's text. For a `pick` from the Ledger it is the row's First_Physical_Step (else Step_Action).
- `ledger`: `{ row, task, stepNum, stepAction }`, present when the step came from the Ledger or from a What now? step that had a
  Ledger row. **Ledger text may be saved here only from rows the work filter allows** (the same exception as `practice:ramp`;
  work rows are never read into the app, so they cannot get here). It is never put into the one-line context that is saved with
  Claude's answers; What now? is told the full text and does not save it.

**Fill from the latest session** (Nov 25, needs the Drive sign-in): the newest Doc named `… Session with … Transcript`
modified in the last 3 days (the NW Inbox's Fireflies transcripts) is read through the Docs API and sent to Claude with a
fixed JSON shape `{ academic, other, nourishment }` (each a string or null). The answer is shown first; "Use these" saves one
`pick` per filled slot. The transcript is never saved: its `practice:asks` record is redacted (kind `three-session`, usage only).

`practice:three-start` is `{ "start": "YYYY-MM-DD", "at" }`: the date Day 1 of the 21 days was. The card asks once. Day N is
the number of local calendar days since `start`, plus 1; after Day 21 the card says "Day 21 done."

## Calendar

### What has a day goes into his calendar by itself (NW Inbox, since Dec 26, 2026)

`Calendar.gs` writes private entries on his primary calendar, never with guests and never with a mail to anyone. Nothing of it is in Firestore. The brief says only how many there are.

- **Entry:** `id` `ng` + 32 letters and digits (a hash of the title's words, the day and the hour, so the same thing never gets a second one), `summary` "<title> (from consolidator, 85% sure)" or
  "… 85% sure it happened)" or "(moved? from consolidator, …)", `visibility: "private"`, `extendedProperties.private = { nwCal: "1", nwWhat, nwSig, nwLen, nwLoc }`. `nwWhat` is `plan`, `happened`,
  `last_day`, `arrives`, `birthday` or `reminder`. `nwSig` (a hash of title, start and end), `nwLen` (the length of the description) and `nwLoc` (the location hash) tell whether he has changed it since: then it is his.
- **Log → Plan:** `u.around` (the words around the quote) and `u.subject`; once it is in the calendar, `where.cal = { ids: [...] }`.
- **Log → Went_To:** "goes to this run's calendar step" (waits), "Calendar: Wed, Dec 2, 4:00 PM, 95% sure", "Calendar: moved to …", "Calendar: taken out, it is off (…)", "already in his calendar: …",
  "not for the calendar: <why>".
- **Script Properties:** `CALENDAR_POS` (the last log row it read), `CALENDAR_BACK` and `CALENDAR_BACK_TO` (the rows from before; `CALENDAR_BACK_V` `2`: gone through a second time), `CALENDAR_LOOKED` (the day it last looked for deleted ones), `NWG_NOT`
  (names of entries he deleted), `NWG_TOOK` (ids it took out itself), `NWG_TELL` (entries of his that a message calls off).
- `NWC_HEALTH` (Watch.gs) = `{ "<step>": { since, last, why } }`: only the steps of a run that fail.
- **When to leave:** an entry of five minutes, `nwWhat` `leave`. `NWG_LEAVE` = `{ "<entry id>": { at, loc, id, by, min } }`, where `loc` is the destination hash used to refresh the route after a move. `CALENDAR_NEXT` = `{ day, at, n }`, the first thing with a time tomorrow. Where he
  stays is in the private log only: State row `place:home` = `[{ from: "yyyy-MM-dd", at: "address" }]`, the newest `from` that has begun counts.

### What is learned from him, and what is true now (NW Inbox, since Dec 26, 2026)

In the private log (sheet `State`, the text in column Hashes) and in two Docs of his; nothing of it is in Firestore except the counts in the brief.

- `learn` = `{ at, num, n, lines: [{ i, t, a, n, first, last, st, w }], struck: [{ t, at }], obs: [{ k, at, x }], seen, nums: { fears, helps, hours, up, sent }, sent, week, made, off }`. `st` is `on`, `his` (he changed
  the line on the page) or `off`; `w` is the line as it stands on the page; `struck` are the ones he deleted; `obs` waits for the next look; `nums.<id>` = `{ t, w, st }`.
- `learn:drafts` = `{ "<draft id>": { th, at, s, t, who } | { skip, at } }`: the first version of his unsent drafts, until they are sent or gone.
- `now:facts` = `{ at, to, n, list: [{ i, k, t, since, by }], ended: [{ t, at, why }], ideas: [{ t, at, on }], seen }`.
- Script Properties `LEARN_NEW` = `{ day, n }` and `LEARN_WEEK` = `{ day, good, done, fears, came, partly }`, for the brief.
- On his rules page: the sections "Learned from what I do" and "What the numbers say", above "Rules for one AI only". In the daily handoff: "True now", before his rules.

- `now:heard` keeps `[{ a, s, t, turn?, by?, w?, ask?, before? }]` in the private log for two days. Each entry gives the time, source and words. A single turn may name another speaker in `by`.
  `w` marks work, `ask` is the assistant's prompt for his direct answer, and `before` is his message before someone else's reply. Only the check for open things uses this extra material.
  Private lines stay out. `now:facts` and `close:look` keep separate lists of what they have read (`seen`).

### My history, in my own words (NW Inbox)

Only in the private consolidator sheet and the owner's Doc. The script property `HISTORY_DOC_ID` identifies that Doc. The State row `history` holds the Doc id, last processed log row, last check time, active bank and chunk count. `history:<bank>:<number>` holds consecutive pieces of one JSON array. Each story records its section, a Docs named range, its original tellings (log id, row, words, event time when known, source and telling or log time), the previous rendered line and whether he edited or removed it. Keep removed stories for comparison with later tellings.

A replacement set of chunks is written before publishing a manifest with a pending log position. Before sending the Docs batch, the manifest records the required revision in `attempt`. If Docs rejects it, the next run reads the page again before retrying. If the answer is lost, the same revision permits a retry. A changed revision leaves the page as he last had it, even if he cleared the entire page and its receipt. The saved log position advances after the write or that reconciliation. `provider:set.historyFor` remembers which people have already had their first draft. No history field is added to app data or to the daily brief.

### What closed by itself (`settled`, NW Inbox, since Dec 26, 2026)

`Close.gs` checks who owns the open thing and who spoke. A note from someone else can show that his payment arrived. A worry kept in another person's words needs news about that person.
For work or a worry in someone else's words, the app gets the day and a plain “settled” without a quote. His original entry stays in place.

- On a capture (`dump:captures:<month>`) `settled` is a list, one for each line that closed: `[{ l, at, day, how, say, words, sure, by, off? }]`. `l` is the hash of that line without its tags, in small letters and
  with single spaces (FNV-1a, `nwSettledHash` in the app, `nwzHash_` in the script: change both). A line that is edited afterwards has another hash, so it is open again.
- On an entry of `practice:joy:<month>` (a challenge) and `practice:wrong:<month>` it is one such object without `l`. On an item of `practice:shobha-queue` too, next to `status: "covered"` and `coveredOn`.
- `how`: `worked on it` (shown as "Addressed"), `settled` or `talked about`. `at` when it closed, `day` the day of the proof, `say` one plain line about it, `words` his own words (missing when the proof is
  somebody else's), `sure` 0 to 1, `by` `consolidator`. `off` is when he opened it again ("Open again" in the app, "undo" in the brief): the entry counts as open from then on, and older proof never closes it again.
- Edit result under a worry, a challenge or Went wrong can correct `day`, `say` and `words`. For a worry it can also
  change `how` between addressed and settled. The original `at` and line identifier do not move. Undo restores
  the previous mark only if it still matches the one just saved.
- An outcome of a prediction that was found this way is a normal outcome (`outcome`, `result`, `outcomeAt`).
- The mark he sets himself (` - ADDRESSED`) stays what it was and wins.
- In `brief:today`: a closed thing is in `marked` as `{ id: "close:<hash>", t, s, q, at, n, closed: 1 }` (answer `undo`). `asks` is the list of questions that wait (see "The brief"). These include
  `settled:<hash>` (`Is this settled?`, `more` the words it is about, shown on tap; answers `yes`, `not yet`), `went:<prediction id>` (`How did it go?`; answers `it didn't happen`, `partly`, `it did`,
  `don't know yet`) and `mine:<hash of an Item_Id>` (`Is this yours?`; answers `yes`, `no`). "Don't know yet" delays the question without changing its original expiry.
- In the private log, State row `close:look` = `{ at, to, seen, no: { "<open thing>": ms }, ask, made, hints, refused, pending?, days: { "p:<id>": "yyyy-MM-dd" | "" }, went: { "p:<id>": { n, from } }, undone: [{ k, at }] }`.
  `went` keeps the count `n` of "don't know yet" answers and the original due day `from`. Older counts alone are also read.
  `hints` holds the supporting note for each open thing, with its words, time, source, speaker, context and confidence. A separate source can corroborate it. The same message and a task ticked from it count once.
  `made` holds the undo information, including proof hashes. After an undo, `refused` keeps those hashes against that open thing.
  Before an app write, `pending` holds the intended mark and log row with its reason, evidence and prior state. On restart the script verifies the exact mark or outcome id before finishing the log.
  The cursor and proof are saved together. If the JSON outgrows cell E, E holds `{ parts, size }` and the pieces start at F in the same row.

### His recordings (NW Inbox, since Dec 26, 2026)

- `settings:recordings` = `{ by: "elevenlabs" | "gemini", at }` in the app: who writes his recordings down (the switch on the System tab). Missing: `elevenlabs`. The script reads it before each voice run; Script Property
  `VOICE_TEXT_BY` holds the last value for when the app's data can't be read.
- In the transcript Doc a memo that the recorder wrote down has "Automatic draft — written down by the recorder (ElevenLabs), …" as its second line. Everything else about its shape is the same as the worker's.
- In the private log, sheet `State`: `voice:<hash>` with Hashes `here,done,<n>` is a recording that Recorder.gs has read; `rec:open` = `{ from, bad: { "<recording>": { n, why, at, end, waiting?, looked?, tried?, names?, group?, firstNamed? } }, k, hint, other?, tap? }`: up to when everything is
  settled, what did not work and how often, how far a long memo has been read, and his answers to "Who spoke first?" (`first`, `other`).
  `looked` and `tried` record the last check and last attempt in milliseconds. `names` and `group` are hashes. A group needs one unnamed voice and a stable set of names.
  `firstNamed` records whether the first voice had a name. `other[group]` holds `{ b, at, answer, named, tap? }` for another try when he answers for a different recording.
  Neither speaker numbers nor the order of speakers identify him across recordings.
  `waiting` is the last check for missing text in epoch milliseconds. Only a second field of `done` in a voice receipt signals completion. A numeric position is progress.
- An applied answer about who was in a talk or whose voice came first has a private `brief:undo:<hash>` receipt.
  The tap hash in `talk:log` or `rec:open.tap[recording]` distinguishes a new decision from a retry. Undo restores the
  previous people or pending question if unchanged. Once a recording has been read, only a remaining voice hint can
  be withdrawn. Already filed entries and generated drafts stay in place.
- Skip writes `here,done,0,skip:<tap hash>` only when there is no existing receipt for that recording. Undo moves
  that exact row to `rec:undone:<tap hash>` and reopens its question. A later receipt always wins.
- In `brief:today` the line "Not read yet" has the item `rec:<hash>`; its answers are `I did`, `somebody else`, `skip it`, `try again`.

### Private Calendar actions from NW Inbox (the older rules, `CONSOLIDATE_CALENDAR_ALL=false`)

Only the Apps Script consolidator can insert a private event or reminder on the primary calendar. This feature
defaults to off (`CONSOLIDATE_CALENDAR`). A disabled feature or unclear evidence produces a `check` row. A dry run
can check for duplicates and record a plan without inserting anything.

The private consolidator sheet keeps the insert ID in **Log → Plan → `where.agenda`** alongside the source hash,
kind, start and end timestamps and alert lead time in minutes. Its shape is
`{ id, source, kind, start, end, remind_minutes, tentative? }`. The ID uses `ag` followed by a hash of the normalized title
and start. Calendar's `extendedProperties.private.nwAgenda` holds a separate hash of the source and quote.
The Inbox checks for existing entries before inserting and reads the same ID back to verify the result.
Retries reuse that ID. Reminders are transparent events with a popup at the start. No guests are added.
An uncertain plan uses tentative status and free time. The private State tab tracks verified inserts and
removals by event and source hashes. A missing entry suppresses recreation without inferring who cancelled.
Only a specific owner correction can retract an unchanged private entry created by Inbox. The script checks
the original receipt, backs up the event, uses its ETag to prevent a stale delete and verifies the result.
Edit or cancel any scheduled entry directly in Calendar.

Calendar insert IDs, private metadata and search results stay out of Firestore `appdata`. An entry in the app
can still show an Event or Reminder label based on the original words. Check the private log for the actual decision.

### Calendar givens (on the device only)

"Connect Calendar" asks Google for `https://www.googleapis.com/auth/calendar.readonly`, only when tapped, through the same
token client as the Drive sign-in. Nothing from the calendar goes to Firestore.

- `__nw_cal_token`: `{ token, expiresAt }`, its own short-lived token (the Drive token is not changed).
- `__nw_cal_cache`: `{ at, events: [{ title, start (ISO), end (ISO), allDay, calendar, work }] }`: the last read (today and
  tomorrow until noon, selected calendars, cancelled and declined events left out, same title + same start merged). An event
  whose title or calendar name has VINE, ASMP, STARR, RTI or Work is stored as `title: "Work event"`, `calendar: ""`,
  `work: true`, with times only, so a work title is never on this phone's copy, on screen, or sent to Claude.

## The Ledger link and how it was found (on the device only)

- `__nw_ledger_link` (unchanged): the sheet's link. Never in the repo or the database.
- `__nw_ledger_how`: `{ how: "name" | "contains" | "picked" | "pasted", name, at }`: how this device got its link. "name" is a
  Drive search for a spreadsheet he owns, not in the trash, named exactly `⚡ Universal Spark Ledger — Work, Academic &
  Personal`; "contains" is the fallback search for a name containing "Universal Spark Ledger"; "picked" is a tap in the list
  shown when there are several; "pasted" is the paste box ("Use a different sheet"). Shown on the System tab.
- `Completed_At` is written the Ledger's own way, `YYYY-MM-DD HH:mm` in local time; the reader accepts that and ISO times.

## Recipe: reading over the Firestore REST API

The REST API returns typed fields: a string is `{ "stringValue": "…" }`, an array is
`{ "arrayValue": { "values": [...] } }`, a map is `{ "mapValue": { "fields": {…} } }`. Requests need
the same sign-in and Firestore rules as any other client (or, like `tools/drive-backup.gs`, a Google
account with access to the project).

```js
const BASE = 'https://firestore.googleapis.com/v1/projects/nikhils-world/databases/(default)/documents/appdata/';
const plain = (v) => v == null ? null
  : 'stringValue' in v ? v.stringValue
  : 'integerValue' in v ? Number(v.integerValue)
  : 'doubleValue' in v ? v.doubleValue
  : 'booleanValue' in v ? v.booleanValue
  : 'nullValue' in v ? null
  : 'timestampValue' in v ? v.timestampValue
  : 'arrayValue' in v ? (v.arrayValue.values || []).map(plain)
  : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, plain(x)]))
  : null;
const getDoc = async (id, auth) => {
  const r = await fetch(BASE + encodeURIComponent(id), { headers: auth });
  if (r.status === 404) return null;
  const d = await r.json();
  return Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, plain(v)]));
};
const idOf = (key) => key.replace(/[:/.#$[\]]/g, '_');

// One doc's value, with split pieces joined back together.
async function readValue(id, auth) {
  const f = await getDoc(id, auth);
  if (!f) return null;
  if (!f.split) return f.value;
  const pieces = await Promise.all(f.split.pieces.map(p => getDoc(p, auth)));
  pieces.forEach((p, i) => { if (!p || p.splitOf !== id || p.gen !== f.split.gen || p.index !== i) throw new Error(`piece ${i} of ${id} missing`); });
  return pieces.map(p => p.value).join('');
}

// A key's whole history (see "Reading the whole history"). For kaizen4:logs, also read kaizen3_logs and the
// *_logs_archive_* docs first (list them with documents:runQuery on __name__, or by ID if you know them).
// tools/drive-backup.gs (nwValueOfKey) is a complete version that works from a list of every doc.
async function readAll(key, auth) {
  const id = idOf(key);
  const active = await getDoc(id, auth);
  const value = await readValue(id, auth);
  if (!active || active.folding || !active.parts || !active.parts.length) return value == null ? null : JSON.parse(value);
  const parts = [];
  for (const p of [...active.parts].sort((a, b) => a.n - b.n)) parts.push({ id: p.id, v: JSON.parse(await readValue(p.id, auth)) });
  const marks = active.deleted || [];
  const hiddenDate = new Set(marks.filter(m => m.date).map(m => m.date));
  const hiddenId = new Set(marks.filter(m => m.id != null).map(m => String(m.id)));
  const now = JSON.parse(value);
  if (active.shape === 'dated') {
    const all = Object.assign({}, ...parts.map(p => Object.fromEntries(Object.entries(p.v).filter(([d]) => !hiddenDate.has(d)))), now);
    return Object.fromEntries(Object.keys(all).sort().map(k => [k, all[k]]));
  }
  const items = (v) => active.shape === 'array' ? v : v.entries;
  // { part, index, hash } markers: compare cyrb53(JSON.stringify(item)) with the hash (see hashOf in index.html).
  const visible = (p) => items(p.v).filter((it, i) => !(it && it.id != null && hiddenId.has(String(it.id))) && !marks.some(m => m.part === p.id && m.index === i));
  const inTime = (list) => active.order === 'newest-first' ? [...list].reverse() : list;
  const out = [], seen = new Map();
  for (const it of [...parts.flatMap(p => inTime(visible(p))), ...inTime(items(now))]) {
    const k = it && (typeof it.id === 'string' || typeof it.id === 'number') ? String(it.id) : undefined;
    if (k !== undefined && seen.has(k)) { out[seen.get(k)] = it; continue; }
    if (k !== undefined) seen.set(k, out.length);
    out.push(it);
  }
  if (active.order === 'newest-first') out.reverse();
  return active.shape === 'array' ? out : { ...now, entries: out };
}
```

(The recipe's `{ part, index }` check skips the hash comparison; `tools/drive-backup.gs` does the full one.)

Skip docs whose ID contains `__part_`, `__split_` or `__conflict_` when listing keys: they belong to
another doc.

## Deleting an entry (Dec 2, 2026)

Delete (History, Predictions, the Brain Dump list) keeps the entry in its doc with every word and adds `deleted: true` and
`deletedAt` (ISO); the save gives it a newer `u`, so the merge by id takes the delete on every device. Every reader leaves it out
(`pLive`, and `!e.deleted` elsewhere); a backup keeps it. Restore (History, "Deleted from this day") and Undo remove `deleted` and
`deletedAt` and add `restoredAt` with a newer `u`. Keys: `practice:log|asks|ramp:<day>`, `practice:joy|three|wrong:<month>`,
`dump:captures:<month>` (and the device-only confidential: captures) — the `entries` docs — and `notes:<day>` (`notes`).

Prediction cards offer **Delete** with a second tap to confirm. **Someone else** also sets `deletedReason: "other"`.
Both hide the whole prediction, retaining its outcome, guesses, edits and source IDs. Undo or History → **Deleted
from this day** restores it and clears the deletion reason. Neither action changes any linked Brain Dump capture
(`bd` or `outcomeBd`), even if delivery is pending. The original source and any other entries remain intact.

Deleting a joy or Went wrong entry also withdraws its unsent Brain Dump capture. Lines already delivered to
the Doc stay there. See "Editing a sent capture" for how edits can shorten a line. Feedback is never deleted.
(Older removals, Undo of a new entry and the Note panel's remove, still leave only `{ id, deleted: true, u }`.)

**From outside the app** (anything with access to Firestore, when he asks): the same, by the rules below: set `deleted: true`,
`deletedAt`, `deletedBy` (who did it) and a newer `u` on the entry, keep every other field, never remove the entry. The NW Inbox
has this as `deleteNwEntry(key, id)` and `restoreNwEntry(key, id)` (`tools/inbox/Delete.gs`; run from the Apps Script editor).

**Writing from outside the app:** write only plain docs (`key`, `value`, `updatedAt`) under 900,000
bytes. Never write a part, piece or conflict doc, and never remove `parts`, `split` or `deleted` from a doc
that has them; if a value you need to write is bigger, write it through the app instead.
`tools/drive-backup.gs` never writes to Firestore.

## Entry dates and edits

Editable entries can carry an optional `happenedAt` ISO timestamp. Keep the original document and
entry ID when editing across days or months. History uses the device-local day and time from
`happenedAt`. Older entries continue to use their recorded day and time or their existing `at`
value. New entries that have both timestamps use `at` for when they were saved. The merge-by-ID
paths still stamp `u` when a changed entry is written.

- Practice reps and their count attempts can each have `happenedAt`. Prediction outcomes use
  `outcomeAt` on the prediction entry. `outcomeBd` links a new outcome to its Brain Dump capture.
- Since Nov 30, 2026, a prediction whose `result` is `came true` or `partly` can also carry `consequence` (what happened
  because of it, text) and `consequenceBad` (how bad it was, 0 to 10, or null), both optional and written by the outcome
  form. Nothing else about outcomes changed. The Predictions screen counts them by the month of the prediction's day.
- `practice:joy:<YYYY_MM>`, `practice:wrong:<YYYY_MM>`, `practice:three:<YYYY_MM>`,
  `practice:asks:<day>`, `practice:ramp:<day>` and `notes:<day>` keep their existing shapes.
  Since Nov 30, 2026 an entry in `practice:joy`, `practice:wrong`, `practice:three`, `practice:asks` and `practice:ramp`
  can also carry `myNote` (his note, added or changed from its edit form; a joy or Went wrong edit keeps the old value in
  `edits`). `pause-contain-return` reps can carry `stepNotes` (1 Pause, 2 Contain, 3 the gesture, 4 Return).
- `dump:captures:<YYYY_MM>` and the device-only capture queue use `happenedAt` for display and
  the Brain Dump time stamp. A capture with `cascade: true` keeps mixed notes, tasks and worries together
  in the app and supplies each `task:` or `worry:` line as a separate paragraph when sent. Since Nov 30, 2026 an edit
  of an already-sent capture (Edit, or Mark DONE on a task or worry line) also changes its paragraphs in the Google
  Doc; see "Editing a sent capture" under Brain Dump captures. (Before that, the Doc copy stayed as written.)
- `creative-log-v2`, `creative-log` and `creative-catch` keep `date` as the stored entry stamp.
  `transition-log`, Kaizen Ta-da items and Fuel meals can carry `happenedAt` on the entry.
  Ta-da items and meals keep their original day for existing totals. Arc session notes in
  `session-summaries` use `happenedAt` for sorting and keep their original `date`.
- `med-log-daily` keeps the original day and medication booleans. The optional `__timing` map
  on that day stores `at`, `happenedAt` and `u` by medication. The check-in list uses the
  occurrence time and existing adherence uses the original day.

An edit form starts from the entry's own time, else the day it is stored under (shown at 12:00 PM),
never the current time. `happenedAt` (and `time` on Practice entries) is written only when the date
in the form was changed, so an entry with no stored time keeps none.

Feedback keeps its original text and status. Saving an edit appends a revision with `at`, `text`
and the changed `answer` or `happenedAt`, if any, to the same entry's `revisions` array. Readers
show the entry with every revision's fields applied in order. Undo appends a revision with the
previous values.

### Moved entries (practice:moved:<YYYY_MM>)

An entry stays in the doc it was saved in. When its `happenedAt` (or a prediction's `outcomeAt`)
falls on another day than its daily doc (`practice:log|asks|ramp:<day>`, `notes:<day>`), or in
another month than its month doc (`practice:joy|three|wrong:<month>`, `dump:captures:<month>`),
the app keeps one pointer in the doc for the month of that day:

```json
{ "month": "2026_11", "entries": [
  { "id": "practice:log:2026_11_10#e_abc#happenedAt", "key": "practice:log:2026_11_10",
    "entryId": "e_abc", "field": "happenedAt", "day": "2026-11-20", "u": 1795932014444 } ] }
```

The app compares the document before and after each save to update pointers. It keeps the pointers
of a restorable deleted prediction so History can still find it on its edited date. Live lists continue
to omit the deleted entry. A pointer no longer needed stays as `{ id, deleted: true, u }`. The doc is merged by `id`
across devices like the other entry docs. History reads a day's own docs, its month docs and this
one doc, then only the docs its pointers name (8 reads for one day, where #36's first version
listed every doc of each kind). An outside writer that puts each entry in the doc of its own day
(NW Inbox does) needs no pointer.

Before marking a Ledger step done, the app saves and checks the previous raw cell values under
`__nw_ledger_undo` on the device. These include `Actual_Mins` when supplied and all affected
`Bucket` cells when moving the last step to Done Log. Undo checks the sheet, step identity and
current values before restoring the cells. A queued completion can be cancelled in
`__nw_ledger_pending`. Undo of Undone restores the original completion timestamp and values.

In a Ledger comment, `DONE, sent` marks the selected step. `ALL DONE` marks its open steps together.
The preview shows the affected steps. The pending operation keeps their identities in `group` on the device.
The app checks that the same steps are open before writing the original comment and the completion cells in one batch.
A What now? step note of `ALL DONE` also changes the Done button to name the entire task. Undo reopens the corresponding plan steps together.

For a linked step, Saved bar Undo reverses the Ledger change and the same action's app entries.
In What now? it reopens the plan step too. A retry after a failed Practice log write keeps
the same Ledger change. Today's three appends an `undone` event and retains the original
`done` event when you tap Undone. A `done` event may carry `ledgerChangeId`, an opaque reference
to the change on the device, or `ledgerAlreadyDone: true` if the Ledger was already done or
queued. In that case Undo changes only the app entry. The before and after cells stay on the device.

### Brief replies and source checks (Job 12 A)

`DONE, sent` on a brief line confirms just that step. `ALL DONE`, `all finished`, `all complete`, `complete` and `completed`
confirm the open steps under the same parent. When the app has a Ledger copy, `group` stores their sorted row tags joined with commas.
The next check compares those tags before changing the Ledger. A work comment keeps the tap id in `workTap` on the device.
Only the anonymous `yes` tap goes to `brief:answers`, with `value` of `all:<row tags>` for a whole task (`all` when the device has no Ledger copy).

When an edit changes a completion from one step to the whole task or back, Inbox checks the previous mark and the affected rows before replacing it.
It keeps the original receipt in the private log. Each replacement gets a new receipt (`reply:<comment id>:1`, then `:2` and so on).
Undo and deletion act on the latest mark. For work, Inbox processes the anonymous Undo before the replacement tap, even if they arrive together.

A `brief:talk` thread keeps the original line id in `item` and its Ledger row in `row`. The reader keeps both on the plan. A short, explicit completion gets a `reply:` receipt in the log with the comment id, exact words, row key and previous values. A longer completion must pass a second check against that same step. No other step is a fallback. Existing Undo and rejection records apply. A linked Claude reply uses `to` to identify the question.

`drive:ai` in the private State tab holds pending answer Doc ids. It uses the same split-cell format as the dry Drive position. It does not copy Doc text to the app. The treatment draft is checked before saving its comparison in `provider:last`. Excluded comments about providers are absent from both the new comparison and the prior comparison kept alongside it.


### Owners and answers (Job 12 B)

The State row `owners:open` maps a stable Ledger step, question or worry id to a signature, owner, reason and prior owner. It also holds his overrides, Doc links and pending writes. The normal assignment step never rewrites an existing `AI_Queue` cell. A formula or a missing column does not prevent an assignment. A task that already says Both gets one active owner for the handoff. A safety rule takes precedence over an override.

`drive:answers` keeps the folder scan, sanitized Doc metadata, revision and the final handoff line. `drive:ai` holds ids still to read. The larger fields use the same atomic split-cell format as the dry Drive cursor. On an exact match the script adds an answer receipt to the matching step’s Comments or records it with the named item in State. It contains the answering tool, the local modification date and the Doc link. A lost write response is recovered by the exact receipt. Removing the line by hand suppresses further copies. A later change never replaces his own comment. The answer and any personal turns in the same file are processed separately. Only an attributed personal passage can supply personal evidence. On replay, a mixed source must still contain that passage in his voice.

An `ai_context` Log row records a restatement in Quote, its source link and the AI attribution in Went_To. The id depends on the file id and normalized restatement. Status is `ignored` and Plan is empty. A later filing from his own words can point back to the row when enough terms match. Correct_To suppresses the reference until cleared. The report never counts as proof or as an existing personal filing.

### Look back (Job 12 C)

The private State entry `look:batch` holds the Sheet id, fingerprint, cursor, counts and reasons per kind, row numbers found or filed and at most one pending verified find. Large values use the existing split-cell State format. An interrupted append is recognized by its marker, calendar id or app id before another write is attempted. Log Plan includes the checked quote, source, reason, date and destination receipt. Only new entries are created. A missing or changed destination cannot authorize deleting another one.

`NVB_BATCH` is a temporary Script Property for active filing or undo. `NVB_TOTALS` holds the completion time and one brief line of counts without quotes, names or file ids. Undo leaves a corrected log row and a tombstone for a removed app record. Earlier tellings and edited history paragraphs survive.

### Brief edits and action receipts

- `brief:edits:<YYYY_MM>` has a month and entries keyed by id. Each entry records the brief day, item, changed fields, at and u. A later version includes only overrides. Undo tombstones the latest version. A new daily brief can still refresh the other fields. The original line and supporting evidence do not change. Ledger lines, whole lines, work and private edits stay in `__nw_brief_edits:<YYYY_MM>` on the device.
- The app checks a message version before saving a thread edit. A change to a suggestion that has already run cannot change what ran. A corrected draft keeps the record of any earlier send. Withdrawing an explicit completion or voice reply is matched by reply id or voiceTap to the original action.
- `brief:answers` carries the tap id and later result. Undo points to that answer. A `canRestore` flag on a decision about a deleted passage says a guarded inverse is available. An unchanged private log Plan may hold a dismissed question id, a removal receipt or a mineTap. The original cells or entries stay in the private log. An old request cannot authorize undoing a later one.
- `brief:undo:<hash>` in private State keys the item and the tap. The record includes the previous values, an identity and the expected result. A used record has an undone timestamp. For a provider rewrite the private receipt can include the preceding reviewed comparison, the earlier most-in-the-way list, fingerprints and named marks. NWP_ASKED holds a pending item and tap, or the original manual flag. A newer draft, copy or edit wins.
- **Actions** keeps the last 30 reversible saves in order in memory while the page stays open. No old values or callbacks are serialized for this menu. Reload clears it. The brief uses the separate answer history for up to 14 days. Undo of a backup import can restore known replaced values for supported keys. It leaves new keys and raw archive files alone.

### Open loops

The restricted list contributes only a nonnegative integer, workCount, to brief:today. The private log State row work:status holds its link target, count, held Ledger row numbers and any warning category. Open loops reads that cell on demand with the existing Google connection. No work responses are fetched or stored.

The optional `brief:today.loops` array contains only a derived opaque ID, enumerated status and millisecond time per update or alert. No source words, AI content, replies or Doc links go there. The queue and rolling thread are separate private Google Docs. See [Open loops](OPEN-LOOPS.md). The private owners state adds ai, me, at, changed and loopLinks for assignments and one-time step receipts. A voice facet can have a boolean loop flag for a verified reread.

Device storage keeps parsed thread updates, watches and immediate answers in __nw_cache:loops. The pending __nw_loops_pending array holds revision-checked sends or removals. Reply drafts use the device draft prefix with loop and the update key. These never sync to appdata. Clearing caches keeps pending edits and drafts.

### Private log and group review

The current brief keeps quiet check pointers in logRows. Each has only id, row and until. A short brief rechecks expiry and acknowledgements. Existing questions with specific controls keep their answer format and remain available in the collapsed log. Only questions flagged as time-sensitive appear without opening it. Older saved briefs with row labels still work.

Opening log groups reads eligible rows in batches through the existing Google connection. The app checks item IDs, status and corrections again before marking the selected rows seen. It keeps the text in memory. Batch receipts in brief answers retain the existing Seen and Undo format. They never teach a correction.

Ledger review uses the existing private Sheet connection. Only the displayed steps move to an existing Dropped or Stale bucket. The app records the original bucket, row identity, destination, Sheet identity and time in __nw_tidy_undo on that device before sending the change. This is device state outside the cache. Undo checks the current rows before restoring any original bucket. No Ledger or private log words are copied to public storage.
