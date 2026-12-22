// The full harness. Run before every PR:  NODE_PATH=$(npm root -g) node scripts/harness.js
// 1. storage-layer-check.js — no Firestore / localStorage writes outside the storage layer and token cache
// 2. p1-check.js            — the page loads with no console errors
// 3. p1-test.js all         — every screen's scenarios (Practice tab, backups)
// 4. storage-test.js all    — honest saves, upload queue, opt-in sealing, deletes, fold-back, split values,
//                             sizes and banners, the device meter, offline reads
// 5. backup-test.js all     — backup format 3, safe Drive sync, local-time file names, the Apps Script
// 5a. gs-refs-check.js     — tools/inbox/*.gs as one project: no function called but missing, none defined twice, after each of the six paste steps
// 5b. inbox-test.js        — tools/inbox/*.gs (voice memos through the Cloud Run worker, Fireflies to Drive), every Google service mocked
// 5d. bd-send-test.js     — tools/inbox/BdSend.gs (the NW Inbox writes its own Brain Dump lines, and since Dec 18 the app's after 5
//                            minutes, and makes each month's doc and its parts) and Delete.gs (delete by instruction)
// 5c. consolidate-test.js  — tools/inbox/Consolidate.gs (Brain Dump, Gmail and Drive into the Ledger, Nikhil's World and a private log), every Google service mocked
// 6. sw-test.js             — opens offline at / and /nikhils-world/ (service worker, manifest, new deploys)
// 7. notes-test.js all      — drafts in every tab, notes, the Saved / Add note / Undo bar, log tidy, Kaizen
//                             doneAt, two-device merges, the Claude cost tracker, room on this device, offline
// 8. v3-test.js all          — build v3 (Nov 2026): waking step record, count attempts, Joy, Lights out, Day history,
//                             the Ledger and Brain Dump (Google requests faked), What now?, predictions, small fixes
// 9. v4a-test.js all         — build v4-A (Nov 2026): What now? structured output, Ledger found by name, calendar givens, Today's three
// 10. v5-test.js all         — build v5 (Nov 15 2026): captures on every device, the Dump's shape and who said it, Went wrong,
//                             his own answer first, Wake up, the return card
// 11. v6-test.js all         — build v6 (Nov 25 2026): Today's three from the latest session, the confidential: tag
// 13. review-fixes-test.js all — fixes from the reviews of PR #36: Ledger Done/Undone, What now? partial saves, dates,
//                             Brain Dump Undo, Google sign-in expiry, History reads, Arc sessions
// 14. phase0-test.js all  — FABLE 04 Phase 0: feedback statuses on the System tab, the opening time
// 17. wake-log-test.js all — Waking up: "I'm up and moving" early → What did you do? (Did it / Tried, note, date and time)
// 16. delete-test.js all  — Delete on History, Predictions and the Brain Dump list; Undo; Deleted from this day with Restore
// 15. part2-test.js all  — FABLE 04 Part 2: sent Brain Dump captures edited in the Doc, Mark DONE, prediction consequences,
//                             paste links, Rejuvenate and Pause Contain Return step notes, notes on Joy, Went wrong and Today's three
// 21. dec12-test.js all   — Dec 12 build: a shorter edit also shortens the Doc, a pasted task block is one task, the Wins tab,
//                             done marks in any case with or without a dash, waking entries (whole routine, notes, in-place edits)
// 23. dec21-test.js all, dec21-inbox-test.js — Dec 21 build: worries are marked addressed (tasks stay done), predictions keep later
//     updates (fear now, consequences with how bad, corrections), spoken and typed worries, the replay preview and batches
// 24. dec22-inbox-test.js — Dec 22 build (NW Inbox): Script Properties read once a run, paragraph text in one read, a share of the run
//     for each source step and the replay with the time left given back, older Brain Dump lines held by CONSOLIDATE_BD_WAIT_BEFORE
// 25. dec22-mail-ledger-test.js — Dec 22 build (NW Inbox): new Ledger rows after the last row and with a bucket, mail from his other
//     address is his, digests and Calendar mail skip the model, a stranger's words are not his, a question asked in a chat is not a task
// 26. dec22-new-first-test.js — Dec 22 build (NW Inbox): today's Brain Dump lines and new mail are read before the older ones, run time is
//     kept for every later run of the day, a request in old mail whose date has passed is not a task
// 27. dec22-repeats-test.js — Dec 22 build (NW Inbox): one recording is filed once (Recly's own transcripts, a copy by hand or in another
//     format), an answer that is cut off does not stop a run, the zone of the day read, the walk through old folders once an hour
// 28. dec22-split-test.js — Dec 22 build (NW Inbox): a month's capture list over 900,000 bytes is kept in pieces, the way the app keeps it.
// 29. dec22-tags-test.js — Dec 22 build (NW Inbox): humor and improvement tags; fewer rows held for him.
// 30. dec22-app-test.js — Dec 22 build (app): humor and improvement labels, wins: lines on the Wins tab, waiting predictions first with one tap
//     for the result, several tasks in one Brain Dump entry, answers on feedback.
// 31. dec22-screens-test.js — Dec 22 build (NW Inbox): screenshots in his folder "NW Screenshots", each read once, so many a day.
// 32. dec22-handoff-test.js — Dec 22 build (NW Inbox): the daily handoff Doc for any AI he uses, from the Ledger and his calendar, no AI call.
// 22. dec18-test.js all   — Dec 18 build: each waiting capture carries what it would write (for the NW Inbox), a capture's lines already
//                             in the Brain Dump are not written twice, the app writes to the newest part ("… part 2"), the waiting words
// 20. babel-split-test.js — no Babel script past 500,000 characters; the second Practice part has no object-rest pattern
// 19. pred-dump-test.js — went better, editable before/after ratings, Brain Dump lines for ratings, part and notes
// 18. voice-rule-test.js — the strip-the-weight rule is in P_VOICE and in the system text of every Claude call
// 12. v7-test.js all         — build v7 (Nov 25 2026, session with Dr. Shobha): Rejuvenate, Pause Contain Return, the up cheer
// Plus: index.html must not call api.anthropic.com directly (everything goes through the AI proxy), and must never
// send tool_choice of type 'tool' or 'any'.
// The live Firestore is never touched: every run uses an in-memory mock or fake Firestore.
// PR 51 review regressions also run without a browser: conditional capture storage and delivery/marker races.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const dir = __dirname;
const steps = [
  ['storage-layer check', ['storage-layer-check.js']],
  ['capture storage: conditional claims, split lists and stale edits', ['capture-storage-test.js']],
  ['capture delivery: identities, edits and interrupted retries', ['capture-delivery-test.js']],
  ['page load', ['p1-check.js']],
  ['screen scenarios', ['p1-test.js', 'all']],
  ['storage layer', ['storage-test.js', 'all']],
  ['backups and Drive', ['backup-test.js', 'all']],
  ['NW Inbox project: no function missing or defined twice, after each paste step', ['gs-refs-check.js']],
  ['NW Inbox scripts (voice memos, Fireflies)', ['inbox-test.js', 'all']],
  ['NW Inbox consolidator (Brain Dump, Gmail, Drive to the Ledger and Nikhil\'s World)', ['consolidate-test.js', 'all']],
  ['NW Inbox: Brain Dump lines sent by itself, app entries after 5 minutes, monthly docs and parts, delete by instruction', ['bd-send-test.js', 'all']],
  ['offline (service worker)', ['sw-test.js']],
  ['drafts, notes, saved bar, cost, device room', ['notes-test.js', 'all']],
  ['build v3: waking record, counts, joy, Ledger, Brain Dump, What now, predictions', ['v3-test.js', 'all']],
  ['build v4-A: What now fix, Ledger on any device, calendar givens, Today\'s three', ['v4a-test.js', 'all']],
  ['build v5: captures on every device, Dump shape, who said it, Went wrong, your answer first', ['v5-test.js', 'all']],
  ['build v6: Today\'s three from the latest session, confidential: tag', ['v6-test.js', 'all']],
  ['build v7: Rejuvenate, Pause Contain Return, the up cheer', ['v7-test.js', 'all']],
  ['editable entries and feedback', ['edit-entries-test.js']],
  ['review fixes for editable entries (Ledger Undone, What now?, dates, History reads)', ['review-fixes-test.js', 'all']],
  ['Phase 0: feedback statuses, opening time', ['phase0-test.js', 'all']],
  ['Part 2: Doc edits, Mark DONE, consequences, paste links, step notes', ['part2-test.js', 'all']],
  ['Delete any entry (feedback 38)', ['delete-test.js', 'all']],
  ['Waking up: what did you do, logged later', ['wake-log-test.js', 'all']],
  ['Strip the weight: P_VOICE rule in every Claude call', ['voice-rule-test.js']],
  ['Babel scripts: size and the split Practice script', ['babel-split-test.js']],
  ['Predictions: went better, editable ratings, Brain Dump lines', ['pred-dump-test.js']],
  ['Dec 12 build: shorter edits, one task per paste, Wins tab, done marks, waking entries', ['dec12-test.js', 'all']],
  ['Dec 18 build: app entries sent by the NW Inbox, no line twice, the newest Brain Dump part', ['dec18-test.js', 'all']],
  ['overlapping categories and linked actions', ['facets-test.js']],
  ['Dec 21 build: Mark as addressed for worries, later updates on predictions (app)', ['dec21-test.js', 'all']],
  ['Dec 21 build: evolving predictions, spoken and typed worries, replay preview and batches (NW Inbox)', ['dec21-inbox-test.js']],
  ['Dec 22 build: run time for new lines, mail and files (NW Inbox)', ['dec22-inbox-test.js']],
  ['Dec 22 build: new Ledger rows at the end, his own mail, digests, questions to an AI (NW Inbox)', ['dec22-mail-ledger-test.js']],
  ['Dec 22 build: what is new comes first (NW Inbox)', ['dec22-new-first-test.js']],
  ['Dec 22 build: no repeats, answers cut off, time zone by date (NW Inbox)', ['dec22-repeats-test.js']],
  ['Dec 22 build: long capture lists in pieces (NW Inbox)', ['dec22-split-test.js']],
  ['Dec 22 build: humor and improvement tags, fewer rows held (NW Inbox)', ['dec22-tags-test.js']],
  ['Dec 22 build: screenshots from the phone (NW Inbox)', ['dec22-screens-test.js']],
  ['Dec 22 build: daily handoff for any AI (NW Inbox)', ['dec22-handoff-test.js']],
  ['Dec 22 build: labels, wins: lines, one-tap results, several tasks in one entry, feedback answers', ['dec22-app-test.js']],
  ['additional voice categories', ['voice-facets-test.js']],
  ['optional personal inputs', ['personal-inputs-test.js']],
  ['speaker attribution and actions', ['attribution-test.js']],
  ['provisional tasks in the Ledger', ['provisional-task-test.js']],
  ['possible entries and received chat turns', ['suggestions-test.js']],
  ['conditional follow-ups and unsent drafts', ['followup-test.js']],
  ['private Calendar events and reminders', ['agenda-test.js']],
  ['prediction guesses, evidence and calibration', ['pred-logic-test.js']],
  ['predictions and outcomes in Brain Dump and chats', ['pred-detection-test.js']],
  ['predictions in app entries', ['pred-app-source-test.js']],
  ['prediction backups and conditional saves', ['pred-storage-test.js']],
  ['prediction replay, existing entries and voice', ['pred-integration-test.js']],
  ['prediction audit and corrections', ['pred-audit-test.js']],
];
const results = [];
const html = fs.readFileSync(path.join(dir, '..', 'index.html'), 'utf8');
const direct = (html.match(/api\.anthropic\.com/g) || []).length;
results.push(['no direct api.anthropic.com calls', direct === 0, `${direct} found`]);
// The current models answer 400 to a forced tool choice ({ type: 'tool' } or { type: 'any' }); use output_config.format instead.
const forced = (html.match(/(tool_choice|toolChoice)\s*:\s*\{\s*type\s*:\s*['"](tool|any)['"]/g) || []).length;
results.push(['no forced tool_choice (type tool or any)', forced === 0, `${forced} found`]);
for (const [label, args] of steps) {
  console.log(`\n══ ${label}: node scripts/${args.join(' ')}`);
  const r = spawnSync(process.execPath, args.map((a, i) => (i === 0 ? path.join(dir, a) : a)), { stdio: ['ignore', 'pipe', 'inherit'], env: process.env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(r.stdout || '');
  const summary = ((r.stdout || '').match(/\d+ passed, \d+ failed/g) || []).pop() || (r.status === 0 ? 'ok' : 'failed');
  results.push([label, r.status === 0, summary]);
}
console.log('\n══ Summary');
results.forEach(([label, pass, note]) => console.log(`  ${pass ? '✓' : '✗'} ${label} — ${note}`));
process.exit(results.every(r => r[1]) ? 0 : 1);
