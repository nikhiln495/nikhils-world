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
// 33. dec24-runtime-test.js — Dec 24 build (NW Inbox): whole days on a clock that moves by what each Google call took in the live script:
//     every hourly run goes ahead within the day's 80 minutes, also with a long recording; the voice check opens only what it needs;
//     Drive costs a quiet hour two short calls; unseen Brain Dump lines are kept between runs; fewer sheet reads; the seconds of every step in the log.
// 34. dec24-done-test.js — Dec 24 build (NW Inbox): "cleaned the shed" closes the whole task, a named step only that step, important things need
//     plain words, proof or a yes; finished things that were never a task; taking it back; private things; his rules; the brief and the handoff.
// 35. dec24-app-test.js — Dec 24 build (app): the brief on the first screen, its taps with undo, work names from this device only, a run asked
//     for, offline, and the card with people to call (never his words).
// 36. dec24-reads-app-test.js — Dec 24 build, part 2 (NW Inbox): everything he saves in the app is read; exchanges with Claude with both sides, a
//     morning as one wake-up, edited entries again, nothing lost at a limit, private things left where they are.
// 38. dec24-brief-talk-test.js — Dec 24 build (app): Home is the first screen; a line of the brief says its step; any line can be written about at any time,
//     Claude answers there from the Ledger, and what he asks for is a tap or a change; earlier days with the same buttons; work and private words
//     stay on the device.
// 39. dec24-brief-script-test.js — Dec 24 build (NW Inbox): his comments in the row's Comments once, following his edits; the changes he said yes to;
//     each day's brief kept; his comments read like his other words.
// 40. dec24-drive-test.js — Dec 24 build, part 2 (NW Inbox): what lands in his Google Drive is read (scripts/drive-fake.js is the pretend Drive): changes only,
//     whose words a file holds, private, work and union parts left where they are, WhatsApp exports, PDFs, pictures, Siri recaps and moving them.
// 41. dec25-old-words-test.js — Dec 25 build (NW Inbox): words of weeks ago make no new task and close only what was there then; an alert is no worry of his, a
//     formal line in his mail no fear; a rule keeps the day he gave it; questions to an assistant; reference numbers stay out of the brief.
// 42. dec25-app-test.js — Dec 25 build (app), his feedback: Home lists the days without a wake-up, and a tap opens one to enter; an edit of a paste changes
//     its full text in the Pastes doc and its line in the Brain Dump
// 43. dec25-many-inbox-test.js — Dec 25 build (NW Inbox half of "several at once"): a joy counts as a win too, unless Win is turned off for it; "All one win"
//     is one win; a step whose share of the time is over ends by itself and the steps after it still run; older things leave model calls for what is new.
// 44. dec25-provider-test.js — Dec 25 build (NW Inbox): what changed since something, with its parts in his words; the private draft for the people who treat him:
//     every line checked against his notes, everything hard listed, his own version kept, in the handoff only on his tap; what is most in the way.
// 45. dec25-many-test.js — Dec 25 build (app): several joys, wins, things that went wrong, predictions and pieces of feedback in one box, each its own
//     entry and line with one Undo; a joy counts as a win unless he turns that off.
// 46. dec25-changed-test.js — Dec 25 build (app): the "What changed" form and its parts later, "Is it still like that?" on Home, the brief's new lines, and
//     entries that keep the day and clock of where he was, also the wake-up of an earlier day.
// 47. dec25-edits-test.js — Dec 25 build (NW Inbox): what he changes later, in the app or in the Doc: only the changed sentences are new, with the time of the
//     edit; the task, win or joy they had become follows, unless he changed it himself; what he takes out is asked about once.
// 48. dec25-talks-test.js — Dec 25 build (NW Inbox): the recorder's own transcript says who was in a talk minutes after it ends; his words in it are read as his,
//     once; a talk or messages with somebody who treats him is when they last spoke.
// 49. dec26-his-own-test.js — Dec 26 build (NW Inbox): what somebody else tells about their own life stays in the log; a question to an assistant is no struggle and
//     no expectation; how something is right now is no prediction; a long quote with its middle left out counts when every part stands in the text.
// 50. dec26-lists-test.js — Dec 26 build (NW Inbox): the part of the messages that is the same for a run (rules, lists) is sent once and kept for the run; what changes
//     meanwhile is told; when it can't be kept, or is gone, messages go whole and nothing is lost.
// 51. dec26-calendar-test.js — Dec 26 build (NW Inbox): what has a day goes into his calendar by itself, from every source: private, no guests, nothing twice, how sure it is in the
//     title; moved or called off only while he has not touched it; what he deletes stays out; what was held back before.
// 52. dec26-watch-test.js — Dec 26 build (NW Inbox): the brief says it when a source stopped coming in, and only then.
// 53. dec26-learn-test.js — Dec 26 build (NW Inbox): his AIs learn from what he changes, corrects, taps and says about an answer, on the page they all read; a line he deletes
//     never comes back; one list says what is true now; an entry says when to be out of the door.
// 54. dec26-write-test.js — Dec 26 build (app): "Write it" on a line about a message, one tap to WhatsApp, Messages or Mail, what he changed kept next to it; "Call" and
//     "Open the link"; every Claude call knows how he likes it.
// 55. dec26-recorder-test.js — Dec 26 build (NW Inbox): the recorder's own text is used, with the worker as the fallback; every recording is read once, also one that got stuck;
//     whose words are whose; what he pasted of somebody else is not his.
// 56. dec26-switch-app-test.js — Dec 26 build (app): the switch for who writes his recordings down.
// 57. new-year-test.js — Dec 26 build (NW Inbox): the hourly run from Dec 31 into January, in India time.
// 58. dec26-close-test.js — Dec 26 build (NW Inbox): worries, predictions, challenges and items for the session close when it is clear that he worked on them or how it turned out; with the
//     proof, undone for good in one tap; the questions that wait ("Is this settled?", "How did it go?", "Is this yours?").
// 59. dec26-close-app-test.js — Dec 26 build (app): what closed by itself under its entry ("Open again"), behind one quiet line in the brief, and the questions.
// 60. dec30-fallback-test.js — Dec 30 build (NW Inbox): the short brief from the Ledger and the calendar when there is no full run: once an hour, one writer, his corrections stay, and it ends by itself.
// 61. dec31-capture-test.js — Dec 31 build (app): Write, Photo and Record under the Brain Dump box: where each file goes, that it waits on this device until Drive
//     has it and is not sent twice, Cancel and Undo, private words, a blocked microphone, a large photo.
// 63. jan1-checks-test.js — Jan 1, 2027 build (app): "Check row N of the private log" shows the words, is corrected there, and all of them are marked as seen with one Undo.
// 62. jan1-day-open-test.js — Jan 1, 2027 build (app): every block of the daily schedule opens in place: what it is about, its link and timer, a place to write with versions,
//     comments with answers, Edit, each with Undo and offline; Ledger steps, the Brain Dump, and nothing of it in appdata.
// 37. dec24-coverage-test.js — runs last: every key and field the browser tests saved (scripts/p1-check.js writes them down) is in the
//     consolidator's list, and every field that is read reaches the text the model gets.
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
//
// Dec 24, 2026: several files run at once (they ran one after another, 81 to 87 of the 90 minutes CI allows). HARNESS_JOBS sets how
// many; without it, one for each processor, 2 at least and 4 at most. The slow files start first. A file's output is kept and printed
// together when it ends, with its time. One file that fails, or that can't be started, fails the harness. Nothing is tried again.
// The files share only the folder of outside scripts (scripts/p1-check.js, written whole or not at all) and use a free port each.
//   node scripts/harness.js sw-test storage-test   runs only the files whose name holds one of the words
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = __dirname;
const steps = [
  ['Harness partitions and coverage transfer', ['harness-shards-test.js']],
  ['storage-layer check', ['storage-layer-check.js']],
  ['capture storage: conditional claims, split lists and stale edits', ['capture-storage-test.js']],
  ['capture delivery: identities, edits and interrupted retries', ['capture-delivery-test.js']],
  ['page load', ['p1-check.js']],
  ['screen scenarios', ['p1-test.js', 'all']],
  ['storage layer', ['storage-test.js', 'all']],
  ['backups and Drive', ['backup-test.js', 'all']],
  ['NW Inbox project: no function missing or defined twice, after each paste step', ['gs-refs-check.js']],
  ['NW Inbox scripts (voice memos, Fireflies)', ['inbox-test.js', 'all']],
  ['Task matching on the device and in the Inbox', ['task-match-test.js']],
  ['NW Inbox consolidator (Brain Dump, Gmail, Drive to the Ledger and Nikhil\'s World)', ['consolidate-test.js', 'all']],
  ['NW Inbox: Brain Dump lines sent by itself, app entries after 5 minutes, monthly docs and parts, delete by instruction', ['bd-send-test.js', 'all']],
  ['Home search', ['find-test.js']],
  ['Dump worry responses', ['worry-actions-test.js']],
  ['Worry evidence links and privacy', ['worry-evidence-test.js']],
  ['Reviewed groups and private log pointers', ['group-review-test.js']],
  ['Restricted work list', ['work-loops-test.js']],
  ['Routing and private loop protocol', ['open-loops-test.js']],
  ['Home loop actions and urgent sends', ['open-loops-app-test.js']],
  ['Daily message archives', ['drive-archive-test.js']],
  ['Compiled page recovery and clearing', ['jsx-cache-test.js']],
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
  ['proposal documents and private receipts', ['gemini-inbox-test.js']],
  ['proposal conversations and review', ['gemini-review-test.js']],
  ['conditional follow-ups and unsent drafts', ['followup-test.js']],
  ['private Calendar events and reminders', ['agenda-test.js']],
  ['prediction guesses, evidence and calibration', ['pred-logic-test.js']],
  ['predictions and outcomes in Brain Dump and chats', ['pred-detection-test.js']],
  ['predictions in app entries', ['pred-app-source-test.js']],
  ['prediction backups and conditional saves', ['pred-storage-test.js']],
  ['prediction replay, existing entries and voice', ['pred-integration-test.js']],
  ['Missing prediction scores and offline review', ['pred-score-gaps-test.js']],
  ['prediction audit and corrections', ['pred-audit-test.js']],
  ['Hourly Inbox turns and guarded handoff edits', ['hourly-turns-test.js']],
  ['Dec 24 build: whole days on a realistic clock, the day\'s run time shared by the hour (NW Inbox)', ['dec24-runtime-test.js']],
  ['Dec 24 build: finished things marked done from his words, taking it back, private things, the brief (NW Inbox)', ['dec24-done-test.js']],
  ['Dec 24 build: the brief in the app, its taps, people to call', ['dec24-app-test.js']],
  ['Dec 24 build: everything saved in the app is read (NW Inbox)', ['dec24-reads-app-test.js']],
  ['Dec 24 build: Home, comments on a line of the brief with answers, earlier days', ['dec24-brief-talk-test.js']],
  ['Brief conversation archive and copy', ['brief-transcript-test.js']],
  ['Dec 24 build: his comments and changes go into the Ledger, each day\'s brief is kept (NW Inbox)', ['dec24-brief-script-test.js']],
  ['Dec 24 build: what lands in his Google Drive is read (NW Inbox)', ['dec24-drive-test.js']],
  ['Dec 25 build: old words make no new task (NW Inbox)', ['dec25-old-words-test.js']],
  ['Dec 25 build: the days without a wake-up, and an edit of a paste that changes the Docs', ['dec25-app-test.js']],
  ['Dec 25 build: a joy is a win too, all one win, a step\'s share of the time (NW Inbox)', ['dec25-many-inbox-test.js']],
  ['Dec 25 build: what changed since something, and the draft for the people who treat him (NW Inbox)', ['dec25-provider-test.js']],
  ['Dec 25 build: several at once in the other boxes too, and a joy counts as a win (app)', ['dec25-many-test.js']],
  ['Dec 25 build: what changed, "Is it still like that?", and the clock of where he was (app)', ['dec25-changed-test.js']],
  ['Dec 25 build: what he changes later is read, and what it became follows (NW Inbox)', ['dec25-edits-test.js']],
  ['Dec 25 build: who was in a recording, and when they last spoke (NW Inbox)', ['dec25-talks-test.js']],
  ['Dec 26 build: only what is his own is filed as his (NW Inbox)', ['dec26-his-own-test.js']],
  ['Dec 26 build: his lists are sent once a run (NW Inbox)', ['dec26-lists-test.js']],
  ['Dec 26 build: what has a day goes into his calendar by itself (NW Inbox)', ['dec26-calendar-test.js']],
  ['Dec 26 build: what stopped coming in is said in the brief (NW Inbox)', ['dec26-watch-test.js']],
  ['Dec 26 build: what he does is learned from, what is true now, when to leave (NW Inbox)', ['dec26-learn-test.js']],
  ['Dec 26 build: messages written and opened in one tap, and how he likes it (app)', ['dec26-write-test.js']],
  ['Dec 26 build: every recording is read, and who writes them down (NW Inbox)', ['dec26-recorder-test.js']],
  ['Dec 26 build: the switch for who writes his recordings down (app)', ['dec26-switch-app-test.js']],
  ['Dec 26 build: from December into the new year (NW Inbox)', ['new-year-test.js']],
  ['Dec 26 build: open things close by themselves (NW Inbox)', ['dec26-close-test.js']],
  ['Dec 26 build: what closed by itself, and one question at a time (app)', ['dec26-close-app-test.js']],
  ['Dec 30 build: the brief does not stand still when a full run was stopped or has no time left (NW Inbox)', ['dec30-fallback-test.js']],
  ['Dec 31 build: write, photo or record in the Brain Dump panel (app)', ['dec31-capture-test.js']],
  ['Jan 1 build: the words behind a check of the private log, and all of them seen at once (app)', ['jan1-checks-test.js']],
  ['Jan 1 build: every block of the daily schedule opens, and can be worked on, commented and edited (app)', ['jan1-day-open-test.js']],
];
// After all the others: it looks at what the pages saved while they ran.
const LAST = ['Dec 24 build: every key and field the app saves is in the consolidator\'s list', ['dec24-coverage-test.js']];
const html = fs.readFileSync(path.join(dir, '..', 'index.html'), 'utf8');
const direct = (html.match(/api\.anthropic\.com/g) || []).length;
// The current models answer 400 to a forced tool choice ({ type: 'tool' } or { type: 'any' }); use output_config.format instead.
const forced = (html.match(/(tool_choice|toolChoice)\s*:\s*\{\s*type\s*:\s*['"](tool|any)['"]/g) || []).length;

// The files that take a minute or more, slowest first (seconds in CI). They start first, so none of them is left running alone at the end.
const SLOW = {
  'v3-test.js': 1034, 'dec12-test.js': 694, 'storage-test.js': 590, 'p1-test.js': 581, 'v5-test.js': 576,
  'notes-test.js': 426, 'v4a-test.js': 414, 'dec24-brief-talk-test.js': 365, 'edit-entries-test.js': 331,
  'review-fixes-test.js': 303, 'dec24-app-test.js': 267, 'wake-log-test.js': 215, 'dec25-changed-test.js': 212,
  'dec25-app-test.js': 190, 'part2-test.js': 184, 'backup-test.js': 167, 'dec26-write-test.js': 153,
  'sw-test.js': 150, 'dec25-many-test.js': 149, 'v6-test.js': 125, 'dec31-capture-test.js': 119,
  'pred-dump-test.js': 115, 'dec22-app-test.js': 110, 'dec18-test.js': 96, 'delete-test.js': 88, 'phase0-test.js': 68,
  'v7-test.js': 66, 'dec21-test.js': 59, 'dec26-close-app-test.js': 57,
};
const shards = require('./harness-shards');
const batches = process.env.HARNESS_COUNT && shards.distribute(steps, Number(process.env.HARNESS_COUNT), SLOW);
const join = process.argv[2] === '--gather';
if (batches && !join && (!batches[process.env.HARNESS_INDEX] || process.argv.length !== 2)) throw Error('Invalid harness partition');
if (join && !batches) throw Error('Missing harness count');
const only = process.argv.slice(2);
const picked = join ? [] : batches ? batches[process.env.HARNESS_INDEX] : steps.filter(([, args]) => !only.length || only.some(w => args[0].includes(w)));
const last = join || !batches && (!only.length || only.some(w => LAST[1][0].includes(w)) || picked.some(([, args]) => !/^(?:storage-layer|capture|gs-refs|inbox|consolidate|bd-send)/.test(args[0])));
const jobs = Math.max(1, Number(process.env.HARNESS_JOBS) || Math.min(4, Math.max(2, os.cpus().length)));

// A name on the command line that fits no file is a mistake, never "everything passed".
if (!picked.length && !last) { console.error('No test file fits: ' + only.join(' ')); process.exit(1); }

function run([label, args]) {
  return new Promise((resolve) => {
    const t0 = Date.now(), chunks = [];
    let settled = false;
    const done = (code, why) => {
      if (settled) return;
      settled = true;
      const out = Buffer.concat(chunks).toString('utf8') + (why ? `\n${why}\n` : '');
      const secs = (Date.now() - t0) / 1000, pass = code === 0;
      const counts = (out.match(/\d+ passed, \d+ failed/g) || []).pop();
      const said = counts || (pass ? 'ok' : 'failed');
      process.stdout.write(`\n══ ${label}: node scripts/${args.join(' ')}\n${out}${out.endsWith('\n') ? '' : '\n'}   ${pass ? 'ok' : 'FAILED (' + (why || 'exit code ' + code) + ')'} in ${secs.toFixed(1)} s\n`);
      resolve({ label, file: args[0], pass, note: pass || !counts ? said : said + (/ 0 failed$/.test(counts) ? ', but it ended with ' + (why || 'exit code ' + code) : ''), secs });
    };
    const child = spawn(process.execPath, args.map((a, i) => (i === 0 ? path.join(dir, a) : a)), { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    child.stdout.on('data', c => chunks.push(c));
    child.stderr.on('data', c => chunks.push(c));
    child.on('error', e => done(1, 'could not start: ' + e.message));
    child.on('close', (code, signal) => done(code === null ? 1 : code, signal ? 'stopped by ' + signal : ''));
  });
}

(async () => {
  const t0 = Date.now();
  // Every page that is opened writes down the keys and fields it saves (scripts/p1-check.js).
  const saved = process.env.NW_FIELDS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'nw-fields-'));
  process.env.NW_FIELDS_DIR = saved;
  if (join) shards.gather(process.argv[3],batches,process.env.GITHUB_SHA,saved);
  const results = [
    { label: 'no direct api.anthropic.com calls', pass: direct === 0, note: `${direct} found` },
    { label: 'no forced tool_choice (type tool or any)', pass: forced === 0, note: `${forced} found` },
  ];
  const queue = picked.map((s, i) => ({ s, i }));
  if (!batches) queue.sort((a, b) => (SLOW[b.s[1][0]] || 0) - (SLOW[a.s[1][0]] || 0) || a.i - b.i);
  const byIndex = [];
  console.log(`${picked.length} test files, ${Math.min(jobs, picked.length)} at once`);
  await Promise.all(Array.from({ length: Math.min(jobs, picked.length) }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) byIndex[next.i] = await run(next.s);
  }));
  if (last) byIndex.push(await run(LAST));
  results.push(...byIndex);
  const mins = (s) => (s / 60).toFixed(1) + ' min', total = byIndex.reduce((n, r) => n + r.secs, 0);
  console.log('\n══ Slowest');
  byIndex.slice().sort((a, b) => b.secs - a.secs).slice(0, 12).forEach(r => console.log(`  ${r.secs.toFixed(0).padStart(5)} s  ${r.file}`));
  console.log('\n══ Summary');
  results.forEach(r => console.log(`  ${r.pass ? '✓' : '✗'} ${r.label} — ${r.note}${r.secs ? ` (${r.secs.toFixed(0)} s)` : ''}`));
  const bad = results.filter(r => !r.pass);
  console.log(`\n${results.length - bad.length} of ${results.length} passed in ${mins((Date.now() - t0) / 1000)} (${mins(total)} one after another)`);
  if (bad.length) console.log('Failed:\n' + bad.map(r => '  - ' + r.label).join('\n'));
  // Not process.exit(): that dropped whatever the log had not taken yet (in CI everything after the first 64 KB a slow reader left).
  if (batches && !join && !bad.length) shards.finish(saved,picked,process.env.GITHUB_SHA);
  process.exitCode = bad.length ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
