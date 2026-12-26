# Job 10: my history as background, better proof, fewer questions

For Codex, highest level.

**Before you start.** Pull request 88 has to be merged. If it isn't, stop and say so. Then read `CLAUDE.md`, the last three sections of `docs/INBOX-SETUP.md`, and "Close", "The brief" and "Learned" in `docs/DATA-FORMAT.md`.

**What it is for.** Nikhil wants to live his life and spend as little time as possible managing, reviewing, confirming, correcting or tending this system. For every change ask: will this make him spend less time managing his life while the system gets more trustworthy? A fix that prevents mistakes by switching off something useful is not done.

**How you work.** On a branch `codex/<short name>`, one pull request for each part (A to D), in this order. Leave each one open when its checks have passed: Nikhil decides about merging, as `CLAUDE.md` says. Build the next part on top of the one before. Leave every other pull request alone; if another one touches the same files, say so.

**What you leave alone.** Nothing of his outside this repo: no Apps Script project, Google file, calendar, mail, app data, sheet or account. The `.gs` files are put into his script by Claude afterwards. The repo is public: invented entries only, no names, no lines of his, no ids or links of his files.

## Rules for the code

- Tests on both sides of every check: the wrong thing is refused **and** the right thing still happens by itself. Put them next to the file's other tests (`scripts/dec26-close-test.js` and the like). `NODE_PATH=$(npm root -g) node scripts/harness.js` before every pull request.
- All `.gs` files share one name space. A new file gets its own prefix, no function name twice (`scripts/dec25-old-words-test.js` checks it). `scripts/inbox-test.js` V15 forbids the word "closing" in `tools/inbox`.
- Hourly runs have 80 minutes and 300 model calls a day together, and most of it is used. New work goes into calls that exist already, or into one small call for many things. A run can be stopped by Google at any moment: write what was found before the place in the list moves on, and make every step safe to do twice.
- Every automatic change keeps its proof, its source, the reason and what was there before, and can be undone. An undo lasts, and is learned from (`nwzBar_`, `nwcCorrections_`).
- Kept as they are: "The whole line" (`more`) may hold work words. What he can't talk about, `private:` and `confidential:` lines, words about dying or hurting himself and the union stay where they are and go to no model, list or Doc. What goes into the app's data can be opened by anyone: work names and other people's private lives stay out (`nwcOpenLine_`, `nwzSafe_`). Never invite anyone, never send anything.

## A. His history, as background

In a first talk with somebody new he tells his past. It isn't a thing of that day, and it shouldn't be lost. Since pull request 88 such lines stay in the private log with "kept for the history page" in `Went_To` (`nwkWhen_`, `NWK_FOR_HISTORY` in `Talks.gs`).

New file `tools/inbox/History.gs`:

1. Reads the log rows whose `Went_To` has `kept for the history page`, or starts with `something from years ago`, `taken out by hand: years ago` or `taken out by hand: about himself in general`. Once back to the first row, then only new ones.
2. Writes them into one Google Doc, "My history, in my own words". It is made at the top of his Drive (never in a folder: folders can be shared with a link), its id is kept in `HISTORY_DOC_ID`. Before every write it checks that nobody else can open it; if somebody can, it writes nothing and says so in the log.
3. Parts, each only when it has lines: Childhood and school. College. Work. Health. People and home. Places and moves. What I'm like. Inside a part by the time it happened when that is known, else by the day he said it.
4. A line is his sentence word for word, then in grey: when it was, if he said it, and where and when he told it ("told Dec 23, 2026, in a phone call"). The same story told again is one line with the fuller words, and "also told on …".
5. He can change or delete lines there. A changed line stays as he wrote it. A deleted one never comes back, also not in other words. `nwlHis_` and `nwlPage_` in `Learn.gs` do this for another page: same way.
6. Who gets it: the daily handoff gets one line with the link. The update for the people who treat him (`Provider.gs`) gets a part "From earlier" with at most three lines that were told since the last session, and for somebody new, in the first update, the parts Health and What I'm like. Nothing of it goes into the app or into a brief, and none of it is ever a win, a challenge or a worry of a day.
7. The model only sorts lines into parts and says which ones are the same story: many in one call, at most one call a run.

## B. What closes by itself, with better proof (`Close.gs`, `Now.gs`, `Consolidate.gs`)

The rule: **who said something is one question, what it proves about his life is another.** Somebody confirming that his payment arrived shows that he paid. Somebody saying that they paid their own rent shows nothing about his. An assistant suggesting a step shows nothing; his "done" right after it shows that he did that step.

1. **More proof is looked at.** `nwyNotes_` leaves out finished work tasks, log rows with work words, other people's lines in talks (`nwyLinesOf_`), and what an assistant asked right before his short "done" or "yes". For what closes (not for the list of what is true now) they come in, each with whose words they are. A short answer goes in together with the question before it.
2. **More is looked at.** `nwzOpen_` skips every open thing with a work word in it. It shouldn't. What is saved in the app then has no work words (`nwzSafe_`), a plain "settled" with the day is enough.
3. **Whose thing it is.** A capture can be marked as somebody else's or an AI's words (`words` on it). An open thing carries that, and proof has to be about the same person. Say it in `NWZ_RULES` and `NWZ_CHECK`, with invented examples for both sides, and check in code what can be checked: a note of somebody else counts when it names him ("you", "your", his name) or the thing itself.
4. **Mail and other people can close it.** The line that caps such proof at 0.7 (`not his words`) goes; the careful second look stays.
5. **Half sure stays open quietly.** Its hint is kept with it (words, day, source) and shown to the next look. A second note from another source that fits closes it. Nothing closes because time went by.
6. **Tasks the same way.** `nwcDecide_` holds every "done" from somebody else's words outside of proven mail ("a change to a Ledger task waits for him"). A clear confirmation of his thing in a chat or talk with him marks it done, with undo. Suggestions, questions, plans and other people's own things don't.

Tests at least: rent (his, somebody else's, "not successful"), an appointment confirmed by the office, a friend who says "got it, thanks", an assistant's list of steps with and without his "done", a work mail that settles a work worry, two half hints that close together, one half hint that stays quiet, undo and the same proof again.

## C. Fewer questions

Go through everything that can ask him something: "Probably done?", "Is this yours?", "New rule for your AIs?", "Is this settled?", "How did it go?", "Not read yet", rows with status `check`, a calendar entry that a text says is off. For each one, in this order: can proof that is there answer it? Can it wait quietly and be looked at again when something new comes in? Only what is left, and only when waiting costs him something (health, money, a date in the next three days, somebody who waits for him), may stand in the brief, two a day at most. Everything else waits behind "Catch up" and leaves it by itself when it is settled or two weeks old. Put a table in `docs/INBOX-SETUP.md`: the question, when it is asked now, before and after.

A recording with an unclear voice is tried again by itself when the recorder names a voice in it later, or when he has answered for another one with the same voices.

## D. The rest of the review

- 24: in a dry run the handoff Doc is not written.
- 42: the place in Drive (`CONSOLIDATE_DRIVE_POS`) goes through `nwiSetBigJson_`, safe to stop in between.
- 46: a full Pastes Doc gets a "part 2", as the Brain Dump does; a delivery that was begun is finished where it began.
- 19, second part: a note he deleted before its plan was carried out makes no calendar entry.

## When you are done

For each part, in the pull request: what changed in plain words, the `.gs` files Claude has to put in, new Script Properties, how to undo it. At the very end one message to Nikhil, five lines at most, plain words: what works by itself that didn't before, and what is waiting for him or for Claude.
