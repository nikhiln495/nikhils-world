# Two weeks of Inbox triggers

Run from the repository root with Node 22 or newer. There is no install or build.
The scripts use the repository's in-memory services. No network, account,
credentials, browser, persisted test data or third-party packages are needed.

```sh
node design/sim/run.js
node design/sim/run.js --strict
node design/sim/run.js --json
```

The default is a diagnostic report. A completed run exits 0 even if it found
a difference. Use `--strict` for exit 1 on differences. A broken fixture or runner
exits 2. The JSON report includes each hour's assertions, the first and last
observations of each failure, separate focused checks and the interrupt points.
It can be piped directly into another program. The full replay can take several
minutes, especially the final timeout tests.

## What runs

* `days.js` uses the Apps Script VM in `scripts/inbox-test.js` through
  `scripts/consolidate-test.js` and `scripts/dec24-drive-test.js`. It runs the
  actual hourly entry point 336 times from Dec 26, 2026 through Jan 8, 2027,
  with no resets of the service state. It starts over for the fault pass.
  A correction on the first day must hold through the last hour. App inputs
  use the stored entry shapes. Four taps are four saved entries.
* The fault pass returns 429 for three hours, substitutes a quote absent from
  the source, returns no candidate, delays a reply another 155 seconds, cuts
  JSON off, repeats an item and returns an object missing its required array.
  The runner checks that each fault actually fired. Expected wording comes
  from the inputs, independently of the script's log. A detected duplicate or
  disappearance fails immediately. New items have a short delivery allowance
  (two to four hours, or 24 for bulk mail). Reported mail holds preserve the
  exact text in a check row. They are distinct from live entries.
* `recordings.js` runs a separate clock from hour 100. Four voice triggers
  and one consolidator run per hour share one fake worker and both Drive
  adapters. The missing transcript lasts 144 hours. A 36-part recording
  and a 12-part recording each have a unique final sentence. A completion
  receipt requires every part and exactly one filed win, even before the
  36-hour wait expires. Bytes and durations are metadata, not encoded audio.
* `calendar.js` runs the real capture writer across midnight and checks both
  monthly documents. Focused cases start after initial extraction and drive
  the calendar planner and writer with a second model reply. Expected UTC
  instants are fixed independently of the date parser. The time-zone windows
  are optional inputs for checking support for multiple stops in one day.
  A missing local hour depends on the local parser used in the service fake.
* `devices.js` runs the actual storage layer using the fake Firestore from
  `scripts/p1-check.js` and two independent localStorage fallback stores.
  It checks both reconnect orders, queued saves, restarts, recoverable wording
  and a later edit. This does not exercise IndexedDB or browser rendering.
* `stops.js` first discovers the named steps executed by each trigger.
  For each step a fresh VM reruns that scenario, advances to second 360 and
  expires inside the timed callback without letting cleanup code run. It
  prefers an observable service call. A step without an observed operation
  is cut as the callback returns. Only enabled steps are tested. This samples
  one boundary per step, not every branch or order of writes. Four subsequent
  triggers check for missing or doubled deliveries. Numbers in each recovery
  trace are the capture line, then the note and mail wins or the voice block.
  The day counter is measured before any recovery runs.

## Reading the numbers

The main table reports the hourly consolidator's longest run, total seconds,
number of model requests, largest current brief and pending mail holds per
day. Failure IDs include the independent recording checks. Its timing is in
`voice-budget` in JSON. Those runs have their own daily budgets. Do not sum
them as measurements of a single deployment. A failure shown on successive
days may be the same unresolved item. Calendar and device checks count
separately, as does undercounting interrupted runs.

Times are synthetic. A Sheets request costs 400 ms, Gmail 300, Firestore 430
and other requests 200, based on `scripts/dec24-runtime-test.js`. Model
replies add six seconds in the main replay and one in the recording replay.
The scripts' sleeps advance the clock. Some in-process operations cost
nothing. The limits used here are 360 seconds per invocation, 80 minutes
and 300 model calls per day, 120 worker minutes, and at most 12 brief lines.
This checks logic at those settings. It cannot predict live latency or how
often a model will make a particular mistake.
