# NW Inbox setup (voice memos, Fireflies and the consolidator)

This is a separate Google Apps Script project named **NW Inbox**. It is not part of the app and not part of the Drive backup script.
Code lives in `tools/inbox/`. The sorter and consolidator can write to Nikhil's World. This project makes no Claude or Anthropic calls.
For an existing installation, see [Updating an existing NW Inbox project](#updating-an-existing-nw-inbox-project).
Read [Permissions Google will ask for](#permissions-google-will-ask-for) before approving the manifest, including the new Gmail draft permission.
Transcription is Gemini on Vertex AI, billed to the linked Google Cloud project (Blaze plan, your cloud credits). Google does not train on Vertex AI data. The free Gemini API tier is never used.

## 1. Create the project
1. Open https://script.google.com and sign in as your own Google account (the one that owns "Transcripts of Voice Recordings").
2. Click **New project**. Click the name at the top and rename it **NW Inbox**.
3. Open the file `Code.gs` that is already there. Select all, delete, and paste in the contents of `tools/inbox/Code.gs` from the repo.
4. Click **+** next to Files, choose **Script**, name it `Voice`. Paste in `tools/inbox/Voice.gs`.
5. Do the same for `Fireflies`, pasting `tools/inbox/Fireflies.gs`.
6. Click the gear (**Project Settings**). Tick **Show "appsscript.json" manifest file in editor**. Go back to Editor, open `appsscript.json`, replace everything with `tools/inbox/appsscript.json`. Press Ctrl+S (Cmd+S).

## 2. Link it to the existing Google Cloud project
1. Open https://console.cloud.google.com/, choose the project used by the app in the top bar. Click the top bar's project name again: the **Project number** (digits only) is shown in the list. Copy it.
2. In Apps Script: **Project Settings** (gear) → **Google Cloud Platform (GCP) Project** → **Change project**. Paste the project number. Click **Set project**.
3. In the Cloud console, search for **Vertex AI API** and click **Enable**. Search for **Cloud Storage API** (usually already on) and make sure it says enabled.

## 3. Script Properties
Project Settings → **Script Properties** → **Add script property**. Names must match exactly.

| Name | Needed? | What it is |
|---|---|---|
| `FIREFLIES_API_KEY` | For Fireflies | Make it in Fireflies: **Settings → Developer Settings → API key**. Copy it straight into this box. Never paste it in a chat or the repo. |
| `FIREFLIES_DOC_NAME` | Optional | Name template for new Fireflies docs. `{date}` = meeting date `YYYY-MM-DD`, `{context}` = "Session with Dr. Shobha" or the Fireflies title. Default: `Fireflies Transcript {date} {context}`. To change it, edit this value; it only affects docs made afterwards. Old docs are never renamed. |
| `TIME_ZONE` | Optional | Default `America/Anchorage`. Used when `TZ_SCHEDULE` is not set or has no entry yet. |
| `TZ_WINDOWS` | Optional | Short stops within a travel day. For example, `[{"from":"2027-03-05T06:30:00Z","until":"2027-03-05T08:30:00Z","tz":"Europe/Berlin"}]`. Give each end as an ISO timestamp with Z or a numeric offset. The start counts, the end does not. The latest matching start wins. Outside those hours the usual schedule applies. An appointment with an explicit zone keeps that zone. |
| `TZ_SCHEDULE` | Optional | Time zone by date, e.g. `[{"from":"2026-12-16","tz":"Asia/Kolkata"},{"from":"2027-03-06","tz":"America/Anchorage"}]`. The latest entry whose date is not after today is used, and a line, memo or mail from another day gets the zone of its own day (Dec 22, 2026), so nothing needs changing by hand on the day. |
| `VERTEX_MODEL` | Optional | Default `gemini-3.5-flash-lite` (takes audio), for the transcription, the sorter and the consolidator. `SORT_MODEL` and `CONSOLIDATE_MODEL` can name another one for their step. |
| `VERTEX_REGION` | Optional | Default `us-central1`. `global` also works. |
| `GCP_PROJECT` | Optional | Use the project selected in step 2. Keep the existing value on upgrades. |
| `DAILY_CAP_MINUTES` | Optional | Audio minutes per day, default 180. |
| `BUCKET_NAME` | Optional | Keep the configured voice storage bucket. Used for long memos, emptied after 1 day. |
| `FIREFLIES_START_DATE` | Optional | `YYYY-MM-DD`. Fireflies meetings before this are ignored. Default: the day you run setup. |
| `TRANSCRIPTS_DOC_ID` | Optional | The id of "Transcripts of Voice Recordings" (the long text in its web address between `/d/` and `/edit`). Use it only if the doc is not found by its exact title. Since Nov 29, 2026 this is the transcript doc being written now; the script changes it by itself when it makes the next one (see the last section), and it must be one of the docs in `TRANSCRIPTS_DOC_IDS`. |
| `TRANSCRIPTS_DOC_IDS` | Made by the script | Every transcript doc, oldest first, separated by commas. Not needed by hand: the first time it is used it is made from the first transcript document followed by the current `TRANSCRIPTS_DOC_ID`. A new doc is added at the end by the script. A long list shows `@pieces`. Keep that marker and the `TRANSCRIPTS_DOC_IDS_BIG` pieces together. |
| `BACKFILL_FROM` | Optional | `YYYY-MM-DD`. The first day `backfillVoiceMemos()` reads from the old transcript docs. Default `2026-11-16`. |
| `VOICE_INBOX_FOLDER_ID`, `FIREFLIES_FOLDER_ID` | Optional | Folder ids (the text after `/folders/` in the address). When set, used instead of searching by name. |

Keys and ids live only here. Nothing secret is in the repo.

## 4. Run setup
1. In the editor, pick the function **setupInbox** in the dropdown at the top. Click **Run**.
2. Click **Review permissions**, choose your account, **Advanced → Go to NW Inbox (unsafe)** (it is your own script), **Allow**.
3. Open **Execution log**. It lists what was made and any **MISSING Script Property**. Running it again is safe.
4. Setup makes: the folder "Nikhil's World Voice Inbox" with "Done" and "Problem", the folder "Fireflies Meetings" (if missing), the sheet "NW Inbox log", the doc "Nikhil's World — Voice, last 7 days", the Cloud Storage bucket with a 1-day delete rule, and two timers: voice every 15 minutes, Fireflies every 2 hours.

## 5. iPhone
1. In Voice Memos, open a recording → tap **⋯** or the share icon → **Save to Files** → **Google Drive** → **Nikhil's World Voice Inbox** → **Save**.
2. Within about 15 minutes the text appears in "Transcripts of Voice Recordings" and the audio moves to **Done**. If it fails 3 times it moves to **Problem** with the error in the file's description.
3. Optional Shortcut (Shortcuts app): **+** → **Find Files** (the folder your Voice Memos are saved in, sort by newest, limit 1) → **Save File** → Google Drive → Nikhil's World Voice Inbox, with **Ask Where to Save** off. Add it to the Home Screen.

Notes: the memo's date and time come from the Voice Memos file name (`20261103 091400-…`) when it has one, otherwise from the file's modified time. Your own text above the first date heading is never read or changed.

## 6. What the numbers are (looked up Nov 4, 2026)
- Model: `gemini-2.5-flash`, Flash tier, generally available on Vertex AI, accepts audio. Regional endpoints (like `us-central1`) or `global`.
- Vertex inline limit: 256 MB per inline part, 500 MiB per request; Cloud Storage files up to 2 GiB; audio up to about 8.4 hours.
- Apps Script `UrlFetchApp`: 50 MB per request and response, 20,000 calls a day, no published fetch timeout, 6 minutes per run.
- So the script sends memos up to `INLINE_MAX_MB` (20 MB) inline, and copies bigger ones to the bucket in 8 MiB pieces, then sends a `gs://` address and deletes the copy. A 60-minute memo is usually 30 to 60 MB: that goes through the bucket.
- Fireflies free plan: 500 requests a day, 30 a minute, reset at midnight UTC. The first request starts a 14-day trial at 5,000 a day. The script stops at 400 a day regardless.

## 7. Cost
Gemini Flash audio costs roughly a cent or two per hour of audio (audio is counted at 32 tokens a second, about 115,000 tokens an hour, plus the transcript as output). A few hours of audio a week is about **$0.10 to $0.50 a month**, drawn from your Cloud credits. The bucket and the Apps Script cost nothing noticeable. Check current prices at cloud.google.com/vertex-ai/generative-ai/pricing.

## 8. Trigger time budget
A Gmail-account Apps Script gets **90 minutes of trigger time per day, shared by all your scripts** (the Drive backup uses some). The voice timer runs 96 times a day. How the voice runs and the consolidator share the time, and what each step takes: "Dec 24, 2026: the day's run time" at the end of this file. (On Dec 23, 2026 the timers ran 159 minutes in all and Google refused none of them, so that limit is not applied to the minute. The script keeps to its own, `CONSOLIDATE_BUDGET_MINUTES`.)

## 9. Problems
- Look at the sheet "NW Inbox log" (time, file, minutes, tokens, status).
- A file in **Problem** has the error in its description. Move it back to the Inbox to try again.
- "Waiting: daily cap" means the day's minutes are used; it goes through tomorrow.

## Build v5 (Nov 15, 2026): what changed in the voice pipeline

The repository now holds the project as it runs in Drive: `Code.gs`, `Voice.gs`, `Fireflies.gs`, `Cloud Bridge.gs` (the Cloud
Run worker bridge) and `appsscript.json`. No keys are in these files. The worker's own source is not in this repository. Which model it writes the recordings down with is set there too: on the bill of December 2026 it is Gemini 4 Carbon, not the `VERTEX_MODEL` of this script.

- **One header line per memo:** `(voice memo, 2:39 AM, 2 min 17 s, automatic draft, speakers as heard)`, then the text, then
  the `Source audio:` line (kept: it is how a retry finds an entry already written).
- **Recly parts** (`…_p001`, `…_p002`) are one entry: the first part has the header, later parts go directly under it as
  `(continued, part 2, …)`, also when a part arrives later.
- **Empties are skipped:** under 3 seconds, or only `[inaudible]` / `[No intelligible speech]`: nothing is written; the log
  sheet says `skipped`.
- **Spoken tags reach the Brain Dump:** a memo that begins with task, note, done, wins, joy, coach, geog, stagecraft, life or
  private (not work), one speaker or several, is copied in full into this month's `Brain Dump <Mon> <yyyy>` under the day
  heading (`Sunday, Nov 15, 2026`), as one paragraph: `task: …` with speaker labels on their own lines, ending
  `(voice, 2:39 AM)`. **Untagged memos go in too** (Nov 16), as said, with no tag in front. A memo that begins with
  "work" does not go to the Brain Dump.
- **Speaker labels:** `Speaker 1:`, `Speaker 2:`; a name only when the recording itself says it. In a memo that begins with a
  tag word, the person who says it is **Nikhil** and everyone else is `Speaker 2:`, `Speaker 3:` in the order they speak
  (the script relabels the worker's text itself, so this holds whatever the worker returned). The rule is also sent with
  each job (`prompt` in `request.json`); the worker's own prompt should say the same.
- **`installCloudInbox()`** no longer switches `ENABLE_FIREFLIES` or `ENABLE_ACOUSTIC_NOTES` off: it sets them only when they
  are not set yet.

## Nov 27, 2026: what a memo says goes into Nikhil's World (Sort.gs)

His ask (voice memo, Nov 26, 3:45 PM): "a system where it files it away ... under joys, ... things I did wrong ... literally all
the right places in Nikhil's world, and logs like two or three reps of me doing the cascade thing ... in the practice tab
without me having to go in and do it all over again manually." And Nov 27: "it just should behave like I entered it."

- **When:** each finished recording (all its Recly parts) is sorted once, `SORT_SETTLE_MINUTES` (default 20) after its last
  part was written, by the same voice timer. `sortVoiceNow()` sorts everything waiting at once.
- **Who reads it:** Gemini on Vertex AI (`SORT_MODEL`, default `VERTEX_MODEL`; `SORT_REGION`, default `VERTEX_REGION`), text
  only: the finished transcript, never the audio, so it does not count against the transcription minutes. A few thousand
  tokens per memo.
- **What it files, like the app:** joys → `practice:joy:<YYYY_MM>`; predictions → `practice:log:<day>` (`prediction-log`,
  step 1 note, tags, a 0–10 score marked when guessed). What happened to a prediction still waiting → that entry's
  `outcome`, `result`, `after`, `wentBetter`, `outcomeAt`, `outcomeBd` and `edits`. Went wrong → `practice:wrong:<YYYY_MM>`; practice reps he says he did →
  `practice:log:<day>`, one entry per rep (a range like "two or three" logs the smaller number). Each joy, prediction, outcome
  and Went wrong entry gets its Brain Dump line through `dump:captures` (status `device`, no `dev`), so the next device that
  opens the app writes it under the memo's day, exactly as for something typed in the app. The hourly consolidator
  separately checks verified transcripts for tasks and other categories.
- **Safeguards:** every item must quote the memo's own words (checked in the script; otherwise it is left out and counted).
  In a memo with several speakers the voice sorter uses Nikhil's own words. The optional suggestions setting lets the
  hourly consolidator consider other speakers separately. A memo starting with "work" or
  "private" is not sorted. Ids come from the recording, so nothing is filed twice. Only plain docs are written, never over
  900,000 bytes; a doc that changed while writing is read again. A doc it can't write is named in the line under the memo.
- **Where to see it:** in the app (Joys, Predictions, Went wrong, Practice, Day history), and one line under the memo in
  "NW Inbox — Automatic Voice Memo Transcripts": `(sorted into Nikhil's World: Joys 1 · Predictions 2 · …)`.
- **Turn off:** Script Property `SORT_ENABLED` = `false`.
- **Check after installing:** run `checkVoiceSorting()` (reads the app and asks Gemini one made-up line; writes nothing).

## Nov 29, 2026: a full transcript doc, long memos in the Brain Dump, and the memos from Nov 16 on (Backfill.gs)

Why: until Nov 28, 2026 the live script was the version from before `Sort.gs`. The voice memos from Nov 16 until `Sort.gs` was
installed (Nov 28, about 11:55 AM Alaska time) were written into "NW Inbox — Automatic Voice Memo Transcripts", but never copied to the Brain Dump and never sorted. A Google Doc holds about 1.02
million characters at most, and that doc is near the limit. On Nov 28 (about 12:17 PM) the doc "… (from Nov 28)" was made and `TRANSCRIPTS_DOC_ID` points at it. "Brain Dump Nov 2026" has about 700,000
characters, and the Nov 16 to 26 memos add up to about 820,000, so they cannot be copied into it in full.

What changed:
- **A new transcript doc by itself.** Before each memo is written, the current transcript doc is measured. Past 900,000 characters
  the script makes "NW Inbox — Automatic Voice Memo Transcripts (n)" in the same folder (n = how many transcript docs there are,
  counting the new one), saves its id as `TRANSCRIPTS_DOC_ID`, adds it to the end of `TRANSCRIPTS_DOC_IDS`, writes the log sheet line
  "transcript doc passed 900000 characters …", and writes there. The old docs stay as they are.
- **Looking in the earlier docs.** The only docs the script writes to or reads memos from are the ones in `TRANSCRIPTS_DOC_IDS`
  (this replaces the single pinned id; a `TRANSCRIPTS_DOC_ID` that is not in the list is still refused). When a retry asks "is this
  memo already saved?", and when the sorter looks for a memo, it looks in the current doc first and then in the earlier ones, newest
  first. A later part of a recording goes right under its first part, also when that part is in an earlier doc, as long as that doc
  has room (it stays under 1,000,000 characters); otherwise it goes in the current doc under its day. The line "(sorted into
  Nikhil's World: …)" goes under the memo in whichever doc holds it, and is left out (the log sheet has it) when that doc is full.
- **A long memo is one line in the Brain Dump.** A memo over 1,500 characters or over 12 lines (the app's own limit for long text) is
  copied as one pointer line, in the shape the app uses: `<tag: >voice memo, <N> lines, <C> characters, starts '<first 60
  characters>…', full text: <link to the transcript doc> (voice, 2:39 PM)`. The "…" comes only when the first line is longer than 60
  characters, as in the app. A later part of a recording starts with "(continued)". A shorter memo is copied in full, as before. The
  full text stays in the transcript doc. If you would rather have the full text of long memos in the Brain Dump too, say so: it needs
  a second doc, "Brain Dump <Mon yyyy> (2)", and the app finds the Brain Dump by its exact title, so it also needs a change in the
  app (a separate change).
- **Recording history.** `VOICE_BD_WRITTEN` and `SORT_DONE` keep 1,000 ids. The script joins the 8,000-byte pieces before reading the ids.
- **`backfillVoiceMemos()`** (new file `Backfill.gs`), described next.

### What the backfill does

You run `backfillVoiceMemos()` once, by hand. It:
1. Puts the previously filed recording (Nov 26, 3:45 PM) in `SORT_DONE`, before anything else. Its items were filed
   by hand with other ids, so sorting it again would make duplicates. Its Brain Dump line still goes in.
2. Reads every transcript doc in `TRANSCRIPTS_DOC_IDS` and makes a list of the recordings from `BACKFILL_FROM` (default 2026-11-16) on,
   oldest first. The parts of one recording are one recording: Recly `…_p001`, `…_p002`; older entries say "(voice memo, 3:45 PM,
   auto-transcribed from <file name>)"; newer ones are followed by "(continued, part n…)" lines; every entry ends with "Source
   audio: …/d/<id>/view". A memo that starts with "work" or "private" is left out (not copied, not sorted). The list is kept in the
   Script Property pieces for `BACKFILL_INDEX`. The script records progress in `BACKFILL_CURSOR`. It groups parts across
   transcript docs, orders them by part number and checks the opening words of part 1. A missing or conflicting first part
   keeps the recording out of both destinations. A standalone header on part 3 does not make it the start.
3. For each recording that still needs it:
   - **its Brain Dump line** goes under that day's heading in that month's "Brain Dump <Mon yyyy>", in time order among that day's
     voice lines (a day with no heading gets one, in date order, newest day first), as one line for the whole recording (the memo in
     full, or the pointer line when it is long), ending "(voice, 3:45 PM)". Its files are added to `VOICE_BD_WRITTEN`.
     It is not added when every file of the recording is in `VOICE_BD_WRITTEN` already;
   - **it is put in the sort queue** (`SORT_QUEUE`), ready to be sorted by `Sort.gs` at once, with the memo's own date and time (so a
     joy from Nov 16 is filed on Nov 16, not today). It is not queued when the recording is in `SORT_DONE` or `SORT_QUEUE` already
     (or any of its files is).
   A recording with both done is skipped. So running it twice, or starting it again from nothing, adds nothing twice.
4. Backfill takes batches of up to eight recordings. A large recording can use `SORT_QUEUE_MORE` on its own.
   The script reads back the queued ids before moving the cursor. If the save fails, fix the problem shown in the log
   and run `backfillVoiceMemos` again. The voice timer also continues unfinished batches. “Backfill done” means
   the scan list is finished. Check the log for withheld recordings and the sort queue for pending work.

### Install steps (about 20 minutes of your time, then the timer does the rest)

The minutes are estimates; they were not measured on the real Apps Script.

1. **Paste the files (5 minutes).** Open the NW Inbox project at https://script.google.com. For each file below, click its name in
   the file list, select all, delete, and paste in the contents of the file of the same name from `tools/inbox/` in the repo:
   `Code.gs`, `Voice.gs`, `Cloud Bridge.gs`, `Sort.gs`. Then click **+** next to Files, choose **Script**, name it `Backfill`, and paste
   in `tools/inbox/Backfill.gs`. Press Ctrl+S (Cmd+S). Paste all five: they use each other's functions. You do not need to change
   `TRANSCRIPTS_DOC_ID` or any id in `Code.gs` by hand any more. Do not paste `Fireflies.gs` or `reque-held.gs` again unless you want to.
2. **Check the setup (2 minutes).** Pick **checkVoiceInbox** in the function dropdown and click **Run**. The Execution log should end
   with "Configuration readable." Confirm the automatic transcript doc and the monthly Brain Dump are accessible.
   Preserve the existing list of earlier transcript documents, including any `@pieces` marker.

3. **Check the sorter (1 minute).** Run **checkVoiceSorting**. It should answer with a line that starts "Nikhil's World read:". It
   writes nothing.
4. **Run the backfill (2 to 5 minutes).** Pick **backfillVoiceMemos** and click **Run**. It reads the old transcript docs (the big one
   takes the most time), writes the first Brain Dump lines and queues the first recordings. The Execution log ends with a line like
   "Backfill: 7 of 112 recordings handled. The voice timer (every 15 minutes) carries on until the log says "backfill done"." If it
   says "Exceeded maximum execution time", run it again: it carries on and adds nothing twice.
5. **Wait for the timer (about 15 to 20 minutes for every 8 recordings).** Each voice run handles up to 8 more recordings, then sorts
   them (about 10 to 25 seconds each, so 2 to 4 minutes of the run). 100 recordings take about 3 hours. You do not have to do
   anything. `sortVoiceNow()` sorts what is waiting at once if you want it faster.
6. **Look at the log (1 minute, any time).** Open the sheet "NW Inbox log" and look at the rows where the file is `backfill`. The
   progress line shows "n of N recordings handled". When the last one says **backfill done**, it is finished.
7. **Look at the result (5 minutes).** In "Brain Dump Nov 2026" each day from Nov 16 has its voice lines under its heading, oldest
   first, and long memos are a line that starts "voice memo, 20 lines, …" with a link to the transcript doc. In the app, Joys,
   Predictions, Went wrong and Day history show what was sorted, on the day of the memo.

To stop the backfill before it is done, delete the Script Property `BACKFILL_CURSOR`. Lines already added stay. To start it again
from nothing, delete `BACKFILL_CURSOR` and the `BACKFILL_INDEX_…` properties and run `backfillVoiceMemos()`; the lists keep it from
adding a memo twice. When it is done the `BACKFILL_INDEX_…` properties can be deleted.

What to look for if it goes wrong:
- "Brain Dump not updated: no doc named "Brain Dump Nov 2026"": the Brain Dump doc is not in your Drive under that exact title. The
  recording is still sorted; its Brain Dump line is not added.
- "Brain Dump … is full": the month's Brain Dump is close to 1,000,000 characters. Lines go in as pointer lines from 950,000
  characters, and none after 1,000,000.
- A missing transcript stops the current batch. Restore the original transcript or access to the doc, then retry backfill.
- A missing or ambiguous part number is logged for review. Check the original audio names and the first transcript.
  An entry excluded during the scan stays out of that saved index. Review it manually. Keep existing history intact.
- `SORT_ENABLED` = `false` makes the backfill add Brain Dump lines only.

## Nov 29, 2026: the Consolidator (Consolidate.gs)

One more file in the same NW Inbox project. Once an hour it looks at what is new in your Google account, pulls out tasks, updates, wins,
predictions and so on, and puts each where it belongs, so nothing is missed and you stop relaying things by hand. Voice memos go through `Sort.gs` and the same review log for additional categories.
See [Self-completing predictions](#self-completing-predictions) for the shared behavior and upgrade steps.

**It starts in dry run.** Set `CONSOLIDATE_DRY_RUN=true` explicitly before upgrading a live project. The consolidator
records previews and state in its private log. It leaves Calendar, Gmail drafts, the Ledger, the Brain Dump and
Nikhil's World unchanged. Separate triggers such as voice transcription can still run.
Review the whole queue before going live. The next live run can apply earlier previews and pending corrections too.

### What it reads (each source has a cursor, so a run reads only what is new)

1. **The Brain Dump.** This month's "Brain Dump <Mon yyyy>" doc (and last month's for the first 5 days of a month). It reads only
   paragraphs added or changed since the last run (it keeps a short fingerprint of every paragraph it has seen, in the log sheet's
   `State` tab). It skips the lines NW Inbox wrote (they end "(voice, 2:39 AM)"), the lines it wrote itself (they end
   "(consolidator, 1:30 PM)"), lines that already end in DONE, and lines that start `private:` or `confidential:`. Days before
   `CONSOLIDATE_FROM` (default 2026-11-16) are not read. Today's lines and edits go first. With time left, the reader returns to
   yesterday and the older days in every part. Short lines that fit together can share a model call. Older results wait for the
   older pass. If that pass has to wait, the lines stay unread in the log so a later run can pick them up.
2. **Gmail.** Today's mail goes first, in arrival order. Unread mail from before local midnight is kept in
   `CONSOLIDATE_GMAIL_GAPS`. The last two days keep their usual receipt and newsletter checks. For older mail the reader leaves out
   Promotions, Social and Forums mail and skips log rows for old newsletters. A request in mail read more than two days after it came is logged as ignored when its date has already
   passed, or when he wrote in that thread later (Correct_To "task" still files it). Newsletters and job alerts (any mail with a List-Unsubscribe header,
   an advertising address such as `marketing@…` or `offers@…`, or a sender on the learned ignore list; a new receipt or booking sent like one is read), digests ("Daily digest", "and 10 more from …" from an automated sender), a program's own report (a test run on GitHub, a script that failed), Google
   Calendar's own mail (his calendar already has those events) and anything about the union are set aside before the model sees
   them and are logged ("ignored: newsletter", "ignored: digest", "ignored: union rule"). Mail he sent from an address in
   `CONSOLIDATE_OWN_ADDRESSES` counts as his own, like mail from this account. Quoted replies and signatures are cut before the text goes to the model.
   Long messages are read in overlapping parts with one set of item IDs and a saved position for retries.
   Drafts stay out of the input scan. The optional [follow-up feature](#follow-ups-and-unsent-drafts) can create
   and read back unsent drafts. NW Inbox never sends, forwards, labels, archives or deletes mail.
3. **Google Drive.** Everything that lands or changes there, in any folder and nearly any kind of file (since Dec 24, 2026): see
   [what lands in Google Drive](#dec-24-2026-what-lands-in-google-drive). This project's own files stay out, and so do work files.

4. **Nikhil's World.** Everything the app saves (since Dec 24, 2026): see
   [everything saved in Nikhil's World](#dec-24-2026-everything-saved-in-nikhils-world). His words can become tasks, wins, predictions and
   the rest. Claude's answers and what the app wrote itself go along as context and never count as his.
5. **Voice memos.** The existing sorter handles joys, Went wrong, predictions, outcomes and practices. The hourly pass
   checks verified complete transcripts for the other categories. It skips private and work memos. With suggestions
   enabled, it can consider other speakers' words separately and flag uncertain attribution.
   A voiced joy can gain a win or challenge label without creating a second joy.
6. **Fireflies, optional.** Only new transcripts saved by this project in `FIREFLIES_FOLDER_ID`, with the exact
   configured speaker name. If suggestions are enabled at save and scan time, another named speaker's relevant
   sentence addressed directly to you can be considered separately. Unrelated turns, meeting titles, summaries
   and URLs stay out of extraction. Work, restricted, edited or unverifiable transcripts are skipped.
7. **Personal spreadsheet notes, optional.** Select up to five columns in unshared, owner-only files. Each starts
   with a silent baseline of the last 250 rows. The reader follows new text, pages large appends and checks recent
   changes. It skips formula results, spills, project logs, the Ledger, mirrors and protected text. A repeated text
   hash in the same column counts once while retained. Cells over 6,000 characters are skipped with a warning.

The first scan records when to start looking for additional categories in app entries and voice recordings.
This keeps old notes from turning into new tasks or reminders. The prediction review below still covers existing
entries. Fireflies starts with meetings begun after the first run with that folder and speaker configured.

### Where each kind goes

One source can support many items. A difficult performance can be a challenge, a win and a joy in one record.
The Wins tab can filter or edit each label independently. A task, concern, practice, prediction, outcome, event
or reminder can come from the same words. Each gets its own decision and log row. The presence of a related
label on a moment does not mean the separate action has been carried out. Check its own row in the private log.
There is a limit of five Ledger changes per source unit. Other labels do not consume that limit.

| Kind | Goes to |
|---|---|
| `task` | new rows in the Ledger tab, one per step, by header name. An ordinary match updates Comments on one open task. Suggestions only add new tasks. Ambiguous matches go to the check list |
| `task_update` | added to the Comments of the one matching open task (never replaces text) |
| `done` | `Done` TRUE and `Completed_At` ("2026-11-29 13:30") on the one matching open row, confidence at least 0.85, never into a column that holds formulas |
| `joy`, `win`, `challenge`, `prediction`, `outcome`, `went_wrong`, `rep` | Nikhil's World with source attribution. **Work items never go to Firestore**; they stay in the log (work wins go to the log's `Wins` tab) |
| `note` | one line in the Brain Dump under today's heading, newest first: `email: <summary> — <link> (consolidator, 1:30 PM)` |
| `worry` | editable Brain Dump worry in the original words, unless already tagged |
| `event`, `reminder` | his Google Calendar, by itself, from every source (since Dec 26, 2026: "What has a day goes into his calendar by itself", at the end of this page) |
| `calendar_correction` | goes to the same calendar step, which sees his calendar and what was moved or called off |
| `follow_up` | when a reply is waited for: a dated plan in the private log that, when due, can add a Calendar reminder and an unsent Gmail draft. A plain "remind me" goes to the calendar step |
| `no_action` | the log only |

The original Brain Dump line stays intact. A new concern can get a separate tagged capture.
When a later paste or line shows that a
`task:` line is finished (for example you paste the Messenger conversation you said you would copy), it adds ` - DONE` to the end of
that one line, the way you type it by hand, and marks that task's Ledger row done (or adds one row, already done, with the evidence in
its Comments). It appends only; it changes, moves and deletes nothing else. A paste line (`paste: 23 lines, …`) is a pointer: the
full text is read from "Brain Dump Pastes <Mon yyyy>".

Every item needs a word-for-word quote from its source. Ordinary filing needs confidence of at least **0.7**,
**0.8** for an outcome or practice rep and **0.85** for a completion. Ambiguous matches, formula columns
and text that tries to give the script instructions go to review.

### Optional suggestions

`CONSOLIDATE_SUGGESTIONS=true` lets the hourly run pick up plausible items below the ordinary thresholds,
including things someone said to you. It keeps the speaker separate from the person the item concerns.
New human messages in copied Brain Dump chats become eligible after a first baseline. Assistant turns stay out.
Something clearly assigned only to someone else stays in the log.

**Suggestions can be filed automatically once live.** They can add a marked win, joy, challenge, worry,
prediction or Went wrong entry, a new Ledger task with a `[Suggested · …]` comment, or a tentative Calendar
entry. They cannot mark a task done, change an existing task or resolve a prediction without evidence.
Review the words and attribution during preview. The Ledger is shared by link and the app's data is publicly
readable. Keep sensitive material out of these sources and only enable the additional inputs you want.

### Private Calendar events and reminders (the older, stricter rules)

**Since Dec 26, 2026 these rules are used only with `CONSOLIDATE_CALENDAR_ALL=false`.** They held every appointment back for him to check. What happens now is under "What has a day goes
into his calendar by itself", at the end of this page.

The web app's Calendar view stays read-only. NW Inbox uses its own Google authorization. Enable the Calendar API
in the linked Google Cloud project and set `CONSOLIDATE_CALENDAR=true` while still in dry run. Verify the time zone
and travel schedule. Only the primary calendar is used. A confirmed future appointment needs an exact title and
date/time from the source and confidence of at least 0.9. An event lasts 30 minutes unless an explicit end or
duration is supported. A standalone reminder is a five-minute free-time event with a popup at the start. An explicit
lead time on an event gives it one popup. Other new events have no default alerts. Check device notification settings.

With both Calendar and suggestions enabled, an uncertain commitment or invitation can become a **tentative,
private** event or reminder. It appears as free time. It still needs a specific future date and time and a title
from the original words. Files and spreadsheet cells need absolute dates. Uncertain times, pasted pointers,
PDF extractions, shared editing access, work and unsupported time zones go to review.

Received bookings need an exact approved sender for confirmed filing. Authenticated direct email from other
senders can support tentative entries. Both require a single matching owner recipient and a matching Gmail
authentication result. Inbox checks for duplicates, adds no guests, sends no invitations and reads back each
insert. Respond to invitations and make edits or schedule changes directly in Calendar.
The hourly trigger can miss a near-term reminder. Run `consolidateNow` for an immediate check. Past times stay in review.

#### Correcting a Calendar entry

- If you delete an Inbox entry yourself, the script records the removal when it detects it and avoids recreating
  that entry. It treats the reason as unknown. This alone says nothing about who the event belonged to.
- With both Calendar and suggestions enabled, enter `someone else`, `not mine` or `cancelled` in **Correct_To**
  on the filed `event` or `reminder` row of the private log. `ignore` leaves an existing Calendar entry in place.
  A clear, recent correction in your own words can also work. For an entry titled “piano lesson”, write
  “I cancelled my piano lesson.” as its own line. The full title must identify exactly one recent Inbox entry.
- Before removal the script checks the original receipt and version, confirms that the future entry is private
  and unchanged, and saves and reads back a backup in the private log's **State** tab. It verifies the removal
  afterward. It leaves edited events, recurring events, entries with guests and events created elsewhere alone.
  Check the log if it cannot verify the match. In dry run, removals wait for live processing.

### Follow-ups and unsent drafts

With suggestions enabled, “follow up with Sam in about two weeks if I haven’t heard back” creates a
`follow_up` plan in the private log. The due date is two weeks from the original entry. For a day without a
clock time, Inbox marks **9 AM local time** as a guess. Check the date and time zone in **Went_To**.
In dry run you see the plan and whether a draft is intended. An already queued job reaching its deadline
during a dry run is previewed in the private State tab. No job is consumed. A simple, unconditional call
reminder is scheduled for the requested time on the first live pass, even if a reply arrives later.

On the next available hourly run at or after the due time, Inbox rechecks the source and any corrections.
For Gmail it checks the original thread for a later reply. A verified reply stops the follow-up. For other
sources a clear later report like “Sam replied” can clear a single matching conditional plan. Inbox can miss
replies in a different thread, app or conversation, or a report it hasn't processed yet. Check before sending.

- With `CONSOLIDATE_CALENDAR=true`, an outstanding follow-up can add a private reminder a few minutes
  after the due check. Otherwise check the log for due reminders.
- With `CONSOLIDATE_DRAFTS=true`, an eligible follow-up can also create **one unsent draft**. A simple
  reminder alone does not request an email. In a verified one-to-one Gmail thread the draft replies to the
  actual correspondent only when the name matches. With an ambiguous name the draft can have a blank
  recipient. Group messages, uncertain addresses or an existing thread draft go to review. An explicit
  request to avoid email or drafting still permits a private reminder.
  For a non-Gmail follow-up, **To stays blank**. Inbox never guesses an address from a name.
- Inbox reads the draft back to check it. Open **Gmail → Drafts** to verify the recipient, subject and generic
  wording, then edit, send or discard it yourself. If verification failed, check Drafts before making another.

### The log sheet and the check list

The sheet **NW Consolidator log** is made in the root of My Drive and is private to you (it is not the Ledger spreadsheet, which is
shared by link). Keep it out of shared folders: a file in a shared folder is shared with it. Tabs:

- **Log**: one row per item. Time, Source, Source_Link, Kind, Quote, Went_To (where it went, or why it waits), Confidence, **Status**
  (`filed`, `check`, `ignored`, `dry-run`, `corrected`), **Correct_To** (a dropdown: you fill it), **Note** (yours, the script never
  writes it), Item_Id, Plan. **Rows with Status `check` are the check list.**
- **Learned_Rules**: Date, Rule, Why. You can delete any row. Rules look like `ignore sender: x@y.com`, `ignore domain: y.com`,
  `ignore folder: <name>`, `ignore topic: union`. The first row is the standing union rule. Three corrections to `ignore` that share a sender or a
  domain, out of three different mails, make such a rule by themselves. Since Dec 25, 2026 never for a colleague, somebody with a personal
  mailbox or a folder: those are left out only by a row you write. A folder with three corrected files gets a hint for the model, and
  everything in it is still read. `ignore folder: my drive` is never used, because every file is under it (one had made itself that day).
- **Wins**: work wins (Time, Source, Quote, Link).
- **State**: what it has already read (do not edit).
- **Files** (since Dec 24, 2026): one line for each file in Google Drive that landed or changed: read whole, read partly (which part) or left out
  (why), whose words they are and what was filed from it.
- **Moves** (since Dec 24, 2026): every Siri recap that was moved into its folder. Type anything in **Put_Back** and it goes back.

**Correcting.** On an older log, type a new category directly if the dropdown predates it. Use `my words` or
`said to me` for attribution. Ignoring one label on a shared moment preserves the others and respects your edits.
Edit filed worries in Brain Dump. See [Correcting a Calendar entry](#correcting-a-calendar-entry) for removals.
Use `ignore` on an unwanted follow-up before it comes due. For other corrections, fill **Correct_To** on a row.
Once applied, the row says `corrected`. On a filed Ledger row the script adds
the comment "Corrected by Nikhil: <value>" and, for `ignore` or `not mine`, sets Bucket to the Ledger's "dropped" or "stale" value if there
is one (it never deletes a row); on a Nikhil's World entry it marks it deleted (it stays, with what it said before); on a check row it files
the item as the kind you chose when the evidence supports it. Inbox retains up to 50 corrections as examples.
Three similar corrections can create a rule for a sender, sender domain or Drive folder. Calendar, follow-up
and attribution corrections do not create those rules on their own.

### Limits

- **Hourly checks.** New inputs keep their first pass and second turn. The enabled checks after them run in order of last completion.
  The oldest due check can use the day's spare time once an hour. A failed check yields priority for the next hour.
  The script keeps the first start, last attempt and last finish in `NWC_TURNS`. After 24 hours without a finish,
  both the full and short brief name the overdue checks. No setup step is needed.
- **Handoff.** With private review enabled, the script compares the generated paragraphs, headings and links
  with the current Doc. It sends changed ranges together against the revision it read. If that revision changed,
  it waits for the next pass. The app brief still runs on every pass.
- **Time.** One run stops at about 4.5 minutes and carries on from the cursors next run. The trigger is hourly and exits in seconds when
  nothing is new. Each run's length is written to "NW Inbox log" (file `consolidator`). Once the consolidator's own runs add up to 45
  minutes in a day (`CONSOLIDATE_BUDGET_MINUTES`) the next hourly run is skipped ("skipped: daily time budget"). Since Dec 22 a minute
  is kept for every later run of the day, so each hourly run reads what is new; older mail, older Brain Dump days and the dry-run rows
  stop where that kept time begins ("kept for what is new"). Since Nov 30 the
  voice runs' seconds count toward it too (see "Nov 30, 2026: review fixes"); a consumer Google account gets about 90 minutes of trigger time a day for the whole project. The consolidator and the
  voice trigger share one lock, so a voice run that starts while the consolidator is working waits 10 seconds and then skips (it runs
  at the next 15-minute step).
- **Cost.** Gemini text only, one call per message part, file chunk, app excerpt, eligible personal input or group of up to 8 Brain Dump paragraphs,
  each up to 6,000 characters, at most `CONSOLIDATE_DAILY_MAX` calls a day (default 300; since Dec 25, 2026 runs by hand have the same number of their own). Newsletters, job alerts, union mail and learned
  ignores never reach the model.

### Script Properties

| Name | Default | What it is |
|---|---|---|
| `CONSOLIDATE_ENABLED` | `true` | `false` makes the hourly run do nothing |
| `CONSOLIDATE_DRY_RUN` | `true` | `false` lets it write. Set it after you have read the first log |
| `CONSOLIDATE_SUGGESTIONS` | `false` | add plausible personal items, including words said to you, and enable follow-ups. Existing installs stay opted out until enabled |
| `CONSOLIDATE_CALENDAR` | `false` | enable primary Calendar events and reminders. Together with suggestions, allow tentative entries, due reminders and verified corrections |
| `CONSOLIDATE_CALENDAR_ALL` | `true` | since Dec 26, 2026: with `CONSOLIDATE_CALENDAR`, what has a day goes into his calendar by itself, from every source (Calendar.gs). `false` goes back to the older rules |
| `CALENDAR_MODEL` | `gemini-3.8-flash` | the model for the second look at what was found. When Google doesn't have it, the usual one is asked |
| `CALENDAR_LEAVE` | `true` | since Dec 26, 2026: an entry that says when to be out of the door (`nwgLeave_`) |
| `CONSOLIDATE_LEARN` | `true` | since Dec 26, 2026: learn from what he does, on his rules page (Learn.gs). Needs the handoff Doc |
| `CONSOLIDATE_FACTS` | `true` | since Dec 26, 2026: the list of what is true now (Now.gs). Needs the handoff Doc |
| `RECORDINGS_ALL` | `true` | since Dec 26, 2026: a recording that nothing has read 12 hours after it ended is read by the hourly run (Recorder.gs). `false` turns that off |
| `CONSOLIDATE_CLOSE` | `true` | since Dec 26, 2026: worries, predictions and other open things close by themselves (Close.gs) |
| `RECORDINGS_FROM` | `2026-12-01` | the first day of recordings that is looked at for it |
| `VOICE_GEMINI` | unset | since Dec 31, 2026: `false` means no recording is sent to Gemini. The recorder's own text is still written down, also in another script, and a recording without one waits in Drive. Set it by running `geminiVoiceOff` or `geminiVoiceOn` (Recorder.gs), which also puts the 15-minute timer back |
| `VOICE_TEXT_BY` | `elevenlabs` | written by the script: who wrote the recordings down last time. The switch itself is in the app (System, "Who writes my recordings down") |
| `CONSOLIDATE_CALENDAR_SENDERS` | unset | older rules only: comma-separated exact email addresses approved for confirmed incoming bookings |
| `CONSOLIDATE_DRAFTS` | `false` | with suggestions enabled, prepare unsent Gmail drafts for eligible due follow-ups |
| `CONSOLIDATE_FIREFLIES_SPEAKER` | unset | exact transcript name starting with Nikhil, in the configured Fireflies folder |
| `CONSOLIDATE_SHEET_INPUTS` | unset | private notes only, e.g. `[{"id":"YOUR_FILE_ID","tab":"Notes","column":"B"}]` |
| `CONSOLIDATE_PREDICTION_DAY` | unset | optional local date `YYYY_MM_DD` for a prediction-only recheck of older evidence |
| `CONSOLIDATE_FROM` | `2026-11-16` | first day read from the Brain Dump and Gmail |
| `CONSOLIDATE_DRIVE_SINCE` | the first run | from when on Drive is read, as an ISO time |
| `CONSOLIDATE_MODEL` | `SORT_MODEL` (the model `Sort.gs` uses) | the Gemini model |
| `CONSOLIDATE_DAILY_MAX` | `300` | model calls a day for the timed runs, and the same number again for runs by hand (Dec 25, 2026). The older things (old mail, old Brain Dump days, dry-run rows) leave 8 for every hour still to come, so what is new is always read |
| `CONSOLIDATE_KEEP_LISTS` | `true` | the part of the messages that is the same for a run (rules, lists) is sent once and kept for the run, so it costs a tenth in the messages after the first (Dec 26, 2026) |
| `CONSOLIDATE_BUDGET_MINUTES` | `45` | minutes of consolidator run time a day before runs are skipped |
| `CONSOLIDATE_REPLAY_BATCH` | `40` | older dry-run rows filed a run after the dry run is switched off (oldest first) |
| `CONSOLIDATE_BD_WAIT_BEFORE` | unset | optional `YYYY-MM-DD`: Brain Dump lines of days before it wait, unseen, and are read in the first run after it is cleared |
| `CONSOLIDATE_WORK_DOMAINS` | `alaska.edu` | mail from these sender domains counts as work (never to Firestore); a row made from it gets a `Work` Domain when nobody named one, so its name stays out of the brief and the handoff Doc |
| `CONSOLIDATE_OWN_ADDRESSES` | unset | his other email addresses, comma-separated (his UAF address, which bcc's his sent mail here). Mail from one of them is his own words once Gmail confirms the sender's domain (`dmarc=pass`); the Calendar rules stay with this account only |
| `CONSOLIDATE_LEDGER_ID` | original Ledger verified by its ID hash | Set privately to the existing spreadsheet ID before upgrading, especially if its name changed. |
| `CONSOLIDATE_PASTES_DOC_ID` | not set | a fallback id for the Pastes doc (it is found by its name, "Brain Dump Pastes <Mon yyyy>") |
| kept by the script | | `CONSOLIDATE_LOG_SHEET_ID`, `CONSOLIDATE_CUR_GMAIL`, `CONSOLIDATE_GMAIL_TAIL`, `CONSOLIDATE_DRIVE_POS`, `CONSOLIDATE_RECAP_SLOT`, `CONSOLIDATE_RECAP_FAILS`, `CONSOLIDATE_USED`, `CONSOLIDATE_CALLS`, `CONSOLIDATE_CORRECTIONS` |

### Permissions Google will ask for

Google asks the project owner to approve the scopes in `appsscript.json` on first use and again after scopes
are added. **The permissions apply to the whole Apps Script project, even in dry run or with features off.**

- `https://www.googleapis.com/auth/gmail.readonly` allows reading Gmail, including the original conversation.
- The new `https://www.googleapis.com/auth/gmail.compose` permission allows the project to manage drafts
  **and send mail**. NW Inbox only creates and reads back unsent drafts. Its code never sends mail.
- `https://www.googleapis.com/auth/calendar.events.owned` grants access to events on owned calendars. NW Inbox
  uses the primary calendar for private entries and the limited corrections described above.

Keep the other scopes for Drive files, Docs, spreadsheets, Vertex AI, Firestore, web requests, triggers,
voice storage and verification of the signed-in owner's email.

Two Google APIs must be on for the linked Cloud project: **Gmail API** and **Google Sheets API** (Cloud console →
APIs & Services → Library → search the name → Enable). Enable **Google Calendar API** as well for scheduling, and **Google Drive API** and **Google Docs API** for reading Drive
(Drive.gs).

### Install steps (about 40 minutes, estimated)

1. **Paste the files (6 minutes).** In the NW Inbox project at https://script.google.com click **+** next to Files,
   choose **Script**, name it `Consolidate` and paste in `tools/inbox/Consolidate.gs`, and the same for `Drive`. Use the matching `Code.gs`,
   `Voice.gs`, `Cloud Bridge.gs`, `Sort.gs`, `Fireflies.gs`, `Backfill.gs`, `BdSend.gs` and `Delete.gs` from the same version.
   Show the manifest in Project Settings, paste the matching `appsscript.json`, and press Ctrl+S (Cmd+S). For a running installation
   follow [Updating an existing NW Inbox project](#updating-an-existing-nw-inbox-project) instead.
2. **Enable APIs and set up the preview (3 minutes).** Turn on Gmail API, Google Sheets API and Google Calendar
   API in the linked Cloud project. In Project Settings → Script Properties set `CONSOLIDATE_DRY_RUN=true` first.
   Set `CONSOLIDATE_LEDGER_ID` to the ID of the existing Ledger spreadsheet, then set `CONSOLIDATE_SUGGESTIONS=true`, `CONSOLIDATE_CALENDAR=true` and `CONSOLIDATE_DRAFTS=true`
   to preview all three options. Each defaults to `false`. Select optional input sources separately.
3. **Run `checkConsolidator` (3 minutes).** Pick it in the function dropdown, click **Run**, and allow the permissions (about 2
   minutes of screens). The Execution log lists Gmail, Ledger, Brain Dump, Brain Dump Pastes, Drive and Nikhil's World, each as
   reachable or "NOT REACHABLE" with what to turn on. It writes nothing. Fix anything not reachable and run it again.
4. **Run `setupConsolidator` (1 minute).** It makes the sheet "NW Consolidator log", the hourly trigger and the defaults. The Execution log says
   what it did. Running it twice is safe. Drive is read once its two State rows are there
   ([set-up](#dec-24-2026-what-lands-in-google-drive)).
5. **Run `consolidateNow` once (5 minutes).** This is a dry run: it reads the Brain Dump and Gmail from `CONSOLIDATE_FROM` (it may
   need a few runs to catch up: each stops at 4.5 minutes and carries on). The hourly trigger does the same from now on.
6. **Read the first log (20 minutes, over the first day).** Open "NW Consolidator log" → Log. Check **Went_To** for
   suggested items, attribution, Calendar times and removals, follow-up dates and draft plans.
   Fill **Correct_To** on anything wrong (for example `ignore`, `not mine`, `task`). In a dry run a correction is learned and
   the row says `pending`; it is filed when the dry run is switched off. Look at the `check` rows too: those are what it was not sure
   about.
7. **Switch it on (1 minute).** In Project Settings → Script Properties turn off any options you don't want.
   After checking the full queue, set `CONSOLIDATE_DRY_RUN` to `false`. The next run processes pending corrections,
   previews, due follow-ups and new text. Check **Went_To** for the result and **Status** for any items needing review.

**To switch it off:** delete the hourly trigger (Triggers → `runConsolidator` → delete), or set `CONSOLIDATE_ENABLED` to `false`
(then the trigger runs and does nothing). To go back to only the log, set `CONSOLIDATE_DRY_RUN` back to `true`. Nothing it filed is
deleted by switching it off. Review existing Calendar entries and Gmail drafts in their respective apps.

What to look for if it goes wrong:
- "NOT REACHABLE — 403 … Gmail API has not been used": turn on the Gmail API for the linked project, then run `checkConsolidator` again.
- "not set up: run setupConsolidator() first" in "NW Inbox log": run `setupConsolidator`.
- A task you expected is in the check list with "two open tasks could match": the Ledger has two tasks that look alike; fill
  Correct_To with `task` to add it anyway, or comment the right one by hand.
- "the Done column holds formulas" (or Completed_At, Comments): the script never writes a formula column, so it cannot mark rows done.
- A work item you wanted in Nikhil's World: work items are kept out of Firestore on purpose (it is publicly readable).

### Keeping Drive mirrors out of the consolidator

The consolidator skips the two existing mirror folders so it won't process copies of its own records.
It compares the SHA-256 hash of each parent folder ID with two stored hashes. No setup is needed for those folders.

For additional mirrors, open **NW Inbox → Project Settings → Script Properties** in Apps Script.
Set `CONSOLIDATE_MIRROR_FOLDER_IDS` to the extra folder IDs separated by commas and save.
Use the ID after `/folders/` in each Drive URL. Keep the values out of GitHub. The next scan uses the list.
Clearing the property removes only the extra exclusions. NW Read Bridge has separate Script Properties.

### Nov 30, 2026: review fixes

- **Corrections** are kept in pieces (the last 50), so many corrections no longer stop every run. A row is marked before it is learned,
  so it is never applied twice. A correction that fails, or one made in the dry run, waits as `pending` and is filed later.
- **Gmail** is read to the end, drafts left out (new mail first since Dec 22); a very long listing is narrowed instead of skipping old mail. **Drive**
  past 600 changed files is narrowed the same way; a file is read to the end before its cursor moves; a long paragraph is read in pieces
  (Drive has had its own reader since Dec 24, 2026).
- **Instructions in a source** cannot close the content block (it has a random id), and the sender, subject and file name are inside it.
  **Only his own words change a Ledger task** (the Brain Dump, mail he sent, a file he owns): mail from others and files others own go
  to the check list for done and updates. The quote must be in the source word for word, and the source must name the task (or he named
  the task line). A done needs a real name match (shared words over the longer name), one open row, and 0.85 also after a correction; a
  task line alone no longer adds a done row.
- **Work and union** are found in the whole source (the `work:` tag he types, a full paste, a whole paragraph, a whole Drive file, the whole
  mail). The union rule is in the code; "credit union" or "Union Station" no longer switch it off. Every write to Nikhil's World checks again.
- **A Claude Duet section** ("… from Claude Duet (nightly, verbatim)"): only his "<time> Nikhil: …" lines are read; Claude's lines and the
  summary lines under them are never read, so they never become his tasks, wins or predictions.
- **Not twice:** a rep already logged that day with the same or nearly the same words; a note line (it carries an invisible marker).
- **Ignore takes back only what the consolidator added**: an outcome on his prediction, an update line or a done mark on his task, a win
  mark on his joy. It never hides his prediction or moves his task to the dropped Bucket.
- **The dry run writes only its own log**: its cursors, counts and time are in the State tab, not Script Properties or "NW Inbox log".
- **Limits:** a run reads the log without the Plan column; no new work starts at or past the day's 45 minutes or the run's 4.5; a run's
  time is the smaller of the two; voice runs count toward the day's 45 minutes too.
- **Formula columns** are found in every row, the heading row too, and checked again before each write.
- **The log sheet** stays in the root of My Drive.

## Nov 29, 2026: voice fixes (split recordings, one speaker numbering, the stray day line, sort timing)

They come from comparing one 15-minute memo (Nov 29, recorded 11:36 to 11:51 AM, three files `…_p001_mono.m4a`, `_p002_`, `_p003_`)
with an ElevenLabs transcript of the same audio. Paste `Voice.gs` and `Sort.gs` again (two files); nothing else changes.

1. **Split recordings.** A file name that ends `_p001_mono.m4a` did not match the part-name pattern (it had to end `_p001`), so every part
   was its own entry, each headed with the recording's start time (11:36 AM three times) and each with section times from 00:00. Now a word
   after the part number is allowed. A recording is one entry: the first part's header says `part 1 of 3`; a later part is
   `(continued, part 2 of 3, 11:41 AM, 5 min 0 s)`, with its own clock time (the recording's start plus the length of the parts before it). The
   lines `[Section 1/2 · 00:00:00–00:02:30]` of part 2 are shifted to count from the start of the whole recording (part 2 starts at 05:00,
   part 3 at 10:00), and the line under them says "Section times refer to the whole recording." The number of parts is the most that this
   run's files show (kept in `VOICE_PARTS`); a part that lands later still goes under the same entry and says `of N` with the larger N. If an
   earlier part's length is not known, the clock time is left out and the section times are not shifted (the note says so).
2. **One speaker numbering.** The worker (its source is not in this project) transcribes a recording in sections of about 2 minutes, each
   on its own, so `Speaker 1` is not always the same person in the next section, and not in the next part. After the first numbered
   section, each section is compared with the last 4 turns before it by one text-only Gemini call (the `SORT_MODEL`, no audio): "which
   known speaker is each of these, or a new one, or unsure", from the words alone (who answers whom, names, the topic). The answer is used only at
   confidence 0.8 or more; otherwise the label is written **`Speaker unsure`**. Two labels given the same speaker are both unsure. If the
   model is busy, the section is written as unsure. A recording with no speaker numbers makes no call. State is in `VOICE_SPK_JSON`
   (the last 4 recordings). **How well this works on real audio is not measured**; the tests show the mechanism (a flipped section put right,
   a new speaker, unsure on low confidence, a part carrying the numbering from the part before). The ElevenLabs transcript of the Nov 29
   memo would be the way to measure it.
3. **Closing speaker guess.** No code in this project writes one. The script's rule to the worker says "Never guess a name". The one
   closing block the script can write is "Acoustic observations — AI estimates", and only when a caller passes `notes`, which nothing
   does (`ENABLE_ACOUSTIC_NOTES` is not read). If a closing speaker guess is wanted, it has to come from the worker or be built here.
4. **The stray day line.** The only code that writes a day heading as text is `nwiInsertEntry_` (`Voice.gs`). In the branch for a doc that is
   still empty it did `paras[0].setText(heading).setHeading(HEADING1)`, a chain. In Google's reference `Paragraph.setText` returns nothing
   (I could not run it live to confirm); then the chain throws after the text is written, the day stays a plain line, the retry finds no
   heading and writes a real one below it, and later days are put above it. The test fake returned the paragraph from `setText`, so no
   test saw it. The two calls are now separate statements, and the fake can be set to return nothing. The live doc was not touched; the
   plain line already in it can be deleted by hand.
5. **Sort timing.** Part 3 (transcribed 12:18) and the 24-second memo (12:23) had no "(sorted into …)" line at 12:41 because of how the
   sorter waits, not because it failed: `SORT_SETTLE_MINUTES` (20) after a recording's last part, and then the next voice run
   (every **15** minutes in `Code.gs`: `setupInbox` sets 15; if the live trigger is every 5 minutes, it was changed by hand). 12:18 + 20 is 12:38 and
   12:23 + 20 is 12:43; the first voice run after that was after 12:41. Three things made it longer than it had to be, and are changed:
   a memo that is one file has no later part to wait for, so it is now sorted in the run that writes it; a recording whose parts are all
   written (2 or more) is sorted at once; and the sorter now has its own slice of the run (it may start a recording until 5 minutes in)
   instead of what the voice step left of its 4.5, and runs even when the voice step stops (the stop is logged, and thrown at the end so the run
   still shows as failed). A run that finds the lock taken now says so in the log ("voice run skipped: another run is going").
   A recording with a part still missing waits the 20 minutes after its last part, as before. (Changed again on Nov 30; see below.)

### Nov 30, 2026: review fixes

Paste `Code.gs`, `Voice.gs`, `Cloud Bridge.gs`, `Sort.gs` and `Backfill.gs` again (five files: they use each other's functions).
Nothing to set by hand.

- **Names are speakers too.** "Nikhil:" (the worker writes it for whoever says the tag word) is a known speaker for the speaker step, so his
  lines in later sections can be carried over as "Nikhil" (at 0.8 or more), not "Speaker 3" or "Speaker unsure".
- **Speaker state.** A retry of a part gives the same numbers (the state of the part before is copied, not changed). A later part with no
  state for the part before writes its numbers as "Speaker unsure". State is kept for 20 recordings (it was 4).
- **Work and private under a section heading.** The tag and the work check read the first spoken words, after any "[Section …]" line or
  note. The sorter checks work and private again before it files anything.
- **Part 1 first.** A later part that is ready before part 1 waits for it (up to 6 hours), so part 1 always has the header, the tag and
  the labels. If part 1 never comes, the part is written to the transcript doc only (not the Brain Dump, not sorted: without part 1 it
  is not known whether the memo is work), and the log says "part 1 never arrived".
- **Sort timing.** A recording in parts is sorted at once only when its last part is known to be the last: every part up to it is
  written and it is more than 5 seconds shorter than part 1 (Recly cuts full-length parts). Otherwise it waits `SORT_SETTLE_MINUTES`
  after its newest part. A recording is sorted once: a part that comes after it was sorted is not sorted on its own; the log and a line
  under that part say "this part came after its recording was sorted".
- **When the sorter runs.** It starts a recording only with at least 90 seconds left before 5:30 into the run. It runs first (for what is
  waiting, until 1 minute in) and again after the voice step (until 4 minutes in).
- **No second "(sorted into …)" line, no item filed twice.** A line already under the memo is not written again. The first answer for a
  recording is saved (`SORT_PLAN_…`) and a retry files from it; item ids come from the quoted words.
- **A memo is finished in full.** If a run stops after the transcript is saved, the next run adds the missing Brain Dump line and sort
  queue entry before the audio file is marked done. After three failed attempts the file stays pending and the log asks for a check.
- **Brain Dump lines.** Each voice line has an invisible marker (a named range `nw-voice:<file id>`), so neither the live script nor the
  backfill adds it twice. A later part's line goes right after the part before, so a recording reads 1, 2, 3. Other lines still go right
  under the day heading, as the app's own captures do.
- **Backfill.** A continuation goes with the recording its own file name says. A part whose file name cannot be read is held (not copied,
  not sorted) or not sorted, and the log says "file name unknown".
- **Script Properties.** `VOICE_BD_WRITTEN` and `SORT_DONE` keep 1,000 ids (they kept 3,000). Long values are saved all or nothing, so a run
  stopped during a save leaves the list as it was.

## Dec 2, 2026: Brain Dump lines without waiting for a device (BdSend.gs), and deleting by instruction (Delete.gs)

His Dec 1 feedback: the voice pipeline's Brain Dump lines (the joys, predictions, outcomes and Went wrong entries it files) waited
until he opened the app and sent them. Now the NW Inbox writes them into the Brain Dump itself, on every voice run (every 15
minutes) and every live Consolidator run. They still show in the app's Brain Dump list and History, where Edit and Mark DONE change
the line in the Doc. The details are in `docs/DATA-FORMAT.md` ("Entries filed from voice memos").

**Needs:** a doc named exactly "Brain Dump <Mon yyyy>" (for December: **Brain Dump Dec 2026**), the same name `Voice.gs` already
needs. With no doc of that name, the lines are left for the app, and the "NW Inbox log" says `left for the app: no doc named …`.

### Install steps (about 6 minutes; estimates, not measured)

1. **Paste the files (4 minutes).** In the NW Inbox project, add two script files: **+** next to Files, **Script**, name it
   `BdSend`, paste `tools/inbox/BdSend.gs`; again for `Delete` with `tools/inbox/Delete.gs`. Replace `Voice.gs` and `Consolidate.gs`
   with the repo's copies (each calls the new sender at the end of its run). Press Ctrl+S (Cmd+S).
2. **Send what is waiting now (1 minute).** Pick **sendBrainDumpLinesNow** and click **Run**. The Execution log returns something
   like "sent 4". From then on the voice timer does it.
3. **Look (1 minute).** The lines are in the Brain Dump under their days; in the app's Brain Dump list they read "sent".

To turn it off: Script Property `BD_SEND_ENABLED` = `false` (the app sends them again, as before).

**Deleting by instruction (his Nov 30 feedback).** In the editor, run `deleteNwEntry('practice:log:2026_11_28', 'e_…')` (the key
and the entry's id; Day history's Edit shows neither, so ask Claude or read them with the REST recipe in `docs/DATA-FORMAT.md`). It
keeps the entry, marks it deleted (the app hides it and lists it under "Deleted from this day" with Restore) and writes one line to
the "NW Inbox log". `restoreNwEntry(key, id)` brings it back. Feedback is never deleted.


## Dec 12, 2026: late parts, failed sections, unreadable parts, a smaller log, practice reps

From a Dec 7 read of the logs and his Dec 11 ask. Shapes: `docs/DATA-FORMAT.md` ("Dec 12, 2026: late parts, …").

- **Late parts.** A recording is sorted once no part has come for 60 minutes (Script Property `SORT_QUIET_MINUTES`, optional) and
  none is still being transcribed. A part that still comes later is sorted with its recording, and only what is new is filed.
- **Failed sections.** A part with a section that could not be transcribed is tried again after 1 hour, 6 hours and 24 hours, and the
  recording is sorted only once it is complete. If it never is, it is not sorted, and the line under the memo says why.
- **A part whose file cannot be read** waits (nothing is dropped or deleted) and is checked after 1 hour, 6 hours, then once a day for
  14 days. After that the log has one `check:` row for it; run `clearUnreadableParts` to stop checking it.
- **NW Inbox log.** A row that says nothing new ("nothing to file", the same file and status twice in a day) is not written. Once a
  day, rows older than 30 days move to a spreadsheet "NW Inbox log archive" next to the log (copied and checked before they leave the
  log; never deleted). The archive's id is in `NW_LOG_ARCHIVE_ID`.
- **Practice reps (voice memos).** A memo that describes doing a practice counts, even without its name ("three cyclic sighs" is
  Exhale first). Plans, wishes, advice and other people's actions are not reps; a weak match is a `check:` row.

The consolidator's own "NW Consolidator log" is not trimmed: its rows are what it has already filed, and it reads them so it never
files anything twice.

### Install steps (about 12 minutes; estimates, not measured)

These are in the same change as the Dec 13 fixes below: install both at once with the Dec 13 steps (they start with a pause).

1. **Replace the files (8 minutes).** In the NW Inbox project, replace each of these with the repo's copy, in this order, then Ctrl+S
   (Cmd+S): `Code.gs`, `Cloud Bridge.gs`, `Sort.gs`, `Voice.gs`, `Backfill.gs`. (`Consolidate.gs` is not changed in this part.)
2. **Optional (1 minute).** Script Property `SORT_QUIET_MINUTES` (default 60) if you want a different wait.
3. **Catch up (2 minutes).** Pick **catchUpVoiceParts** and click **Run**. The Execution log says how many late parts were queued
   with their recordings and how many parts that could not be read are waiting again.
4. **Look (1 minute).** The "NW Inbox log" gets one row for each; the next voice run (every 15 minutes) carries on from there.

## Dec 13, 2026: fixes from reviews of the Dec 12 change (voice)

Reviews of the Dec 12 change found ways the voice catch-up could drop or misfile a part, and Script Property sizes that were counted in
characters. The voice part (PR A) changes `Code.gs`, `Cloud Bridge.gs`, `Sort.gs`, `Voice.gs`, `Backfill.gs`. The consolidator's
changes are the second part (PR B, "Dec 14, 2026" below), which goes on top of it: its install steps cover both.
Shapes: `docs/DATA-FORMAT.md` ("Dec 13, 2026: review of PR 47 (voice catch-up …)").

- **Sizes in bytes.** Every Script Property is cut and counted in UTF-8 bytes (a Hindi letter is 3, an emoji 4), never characters, so a
  recording named or quoted in Hindi can no longer make a value over the 9,216-byte limit and stop a save. This covers long text and id
  lists, saved plans, long JSON values and the sort queue. A save that is stopped part way leaves the old value or the new one, whole.
- **Voice catch-up.** A part is marked handled only once its words are stored and its items saved. A part with no transcript is sent
  to be transcribed (the file stays where it is). Files are found by their Drive id, not their name; two files with one name are never
  guessed. The sort queue never drops a recording. A quote that runs across two parts is kept, and the same story quoted a little
  shorter is not filed twice (two quotes that differ in a name are two stories). The catch-up reads "NW Inbox log archive" too.
- **The hour is a quiet period.** There is no deadline for filing. After six hours without a verified first part,
  the later audio can have a draft in the transcript doc only. Even after the recent history expires (three days
  or 40 recordings), the script looks for the original first part and its stored words. Conflicting first-part
  filenames or worker records block filing. Work stays out of the Brain Dump and app. Private stays out of the
  app and backfill, with the existing live private Brain Dump rule unchanged.
- **If a part is waiting**, check the original filenames, audio and transcript doc access. Restore anything missing,
  then run `catchUpVoiceParts`. It checks the log, archive and waiting queue, including earlier “part 1 missing”
  entries. It can request a replacement transcript for uniquely identified audio. It cannot settle a conflict
  between originals. Check the log before assuming a queued item was filed.
- **If the log asks for a check**, “transcript not verified” means the draft could not be confirmed. “Transcript
  saved, filing unfinished” means the draft exists and a later step failed. Restore access, then run `runVoiceInbox`.
  The original stays available. Incomplete sections block sorting even if the warning could not be saved. Check
  the project's shared Script Properties storage if a save failed. Keep the warning and original audio.
- **Quotes** can include Hindi and English together. A difference in a name or vowel mark can change the match.
- **Pausing.** `pauseVoiceInbox` pauses the voice timer, the Fireflies timer and the consolidator's hourly run; `resumeVoiceInbox`
  starts them again as they were.
- **Paste order.** After every one of the five pastes below, every function that is called exists, so a run that fires between two
  pastes cannot stop on a missing function. (The pause is still the first step.)

### Install steps (about 20 minutes; estimates, not measured)

1. **Pause (2 minutes).** Project Settings → Script Properties: write down what `CONSOLIDATE_ENABLED` holds now (`true`, `false`, or
   not there). In the NW Inbox project, pick **pauseVoiceInbox** in the function menu and click **Run**. Then set `CONSOLIDATE_ENABLED`
   to `false` (the copy of `pauseVoiceInbox` in the project today stops only the voice timer; this stops the consolidator's hourly run
   too).
2. **Wait for a run in progress (up to 6 minutes).** Open **Executions**; when nothing shows "Running", go on.
3. **Paste the five files (7 minutes).** Replace each with the repo's copy, in this order, then Ctrl+S (Cmd+S): `Code.gs`,
   `Cloud Bridge.gs`, `Sort.gs`, `Voice.gs`, `Backfill.gs`. Leave `Consolidate.gs` and the other files as they are. Keep `CONSOLIDATE_DRY_RUN` set to `true`. Script Property,
   optional: `SORT_QUIET_MINUTES` (default 60) if you want a different wait.
4. **Resume (2 minutes).** Pick **resumeVoiceInbox** and click **Run**. The Execution log says the voice timer is back on (and
   Fireflies, if it was on). This time it also says `No value saved by a pause, so CONSOLIDATE_ENABLED was left as it is (false)`,
   because the old pause in step 1 did not save it. Set `CONSOLIDATE_ENABLED` back to what you wrote down in step 1 (delete it if it
   was not there). From now on a pause saves it, and resume puts back exactly that value.
5. **Catch up (2 minutes).** Pick **catchUpVoiceParts** and click **Run**. The Execution log says how many rows of the log and of the
   log archive it read, which late parts are back in line, which were sent to be transcribed first, which are already waiting and had
   missing parts found, and which parts that could not be read are waiting again. Running it again is safe.
6. **Look (1 minute).** The "NW Inbox log" gets one row for each; the next voice run (every 15 minutes) carries on from there.

The consolidator is untouched by this part. Its dry run, its Log rows and what turning the dry run off does are as they were.

## Dec 14, 2026: the consolidator, conservative rules (PR B, on top of the voice part)

One rule runs through everything below: **if the consolidator is not sure which Ledger row an item was about, it writes nothing and the
row in the log says `check`. It stays that way.** Waiting, going live, a retry, a correction or a recovery never makes it sure.
Shapes: `docs/DATA-FORMAT.md` ("Dec 14, 2026: the consolidator, conservative rules").

- **A plan without a whole Ledger key is never filed.** A key is a task, a step and a step action, each not empty (Trello is not part
  of it). A dry-run plan saved before Dec 12, one with an empty or damaged list of keys, and one that was planned again from such a
  plan become a `check` row when the dry run is off, and stay one: not planned again, not filed after 24 hours or after any wait. The
  plan and the evidence stay in the row. (The "planned again after `CONSOLIDATE_REPLAN_WAIT_HOURS`" step is gone, and so is that
  property.) Plans already planned again by an earlier build are `check` rows too.
- **Correct_To on such a row.** `task`, `task_update` and `done` are not applied to it (Went_To says so, the row stays `check`): nothing
  in it says which Ledger row you meant, and a row found today by its name may be another one. `ignore`, `not mine` and `wrong task`
  still apply (they write nothing to the Ledger), and so do kinds that are not Ledger kinds (`joy`, `prediction`, …). Do it in the
  Ledger by hand if it is still needed.
- **An old completion or update with no reliable evidence of its step is a `check` row.** The consolidator never picks a replacement
  step: not "the only open step", not "the first open row", not the task's name alone.
- **The identity of an item is permanent.** The first Ledger row a plan names (or the rows a filed addition wrote) is saved as
  `plan.ident` and is never replaced or cleared: a check, a skipped item, a failed correction, an undo or a take-back never turns the
  item into a match by task name.
- **Trello is retired.** A row is found by its task, step number and step action. A Trello column is read with the rest of the sheet
  (and is never written), but no decision, saved plan or message uses it; a missing, renamed or doubled Trello column or card id
  alone never makes a `check` row. The old code is still in the script, switched off by `NWC_TRELLO_ACTIVE = false`.
- **Planned items are not changed into something else.** A planned comment whose row is gone is `check` (never a new task). A planned
  new task whose task is already open is skipped ("already in the Ledger"), never turned into a comment, also when you correct it to
  `task`. An item the consolidator is seeing for the first time still becomes a comment on an open task of that name, as before.
- **One item, one action, and Correct_To always wins.** An item can have several rows in the log (the same Item_Id). What you type in
  Correct_To on any of them (an old `stale` one too) is the item's, including `ignore`, whenever you type it; it is read again from
  every row right before each write. One row (the first that is not `stale`) carries it out; the others say where. Two different values
  on rows of one item make a `check` row until they agree.
- **A check stays a check.** A correction whose decision is `check` for any reason (two tasks could match, the step is done, the row
  moved) leaves the row `check` and tries again next run; it is never marked `corrected` without a write.
- **A finished step is never written to.** An update or a comment that names a finished step is a `check` row even when another step
  of the task is open; and the step's `Done` and `Completed_At` are compared again right before every write, a Comments-only write
  included.
- **Order of a write.** The intent is saved in the journal first, then Correct_To is read again, then the Ledger row is read again,
  then the cells are written. A write given up before it is made leaves no journal entry.
- **The journal is intent, not proof.** At the start of the next run an entry counts as written only when its comment line (the quote,
  the source and the time) is on the row. Written and proven: the log row is set to what was written. Nothing there: the entry is
  dropped. Something with the same words is there but is not proven to be this write (a task you made by hand, rows that cannot be told
  apart): the item is a `check` row and nothing is recorded as filed. An entry that cannot be settled this run stays, and until it is,
  that item is left alone (a correction on it waits; a new log row for it says `check`).
- **A near match is a `check` row.** Words that are the same once normalized (also an edited paragraph whose quote is unchanged) are
  still skipped. Words that only contain each other, or share 80% of their words, are no longer skipped: for a joy, win, Went wrong,
  prediction or rep the row is `check` ("nearly the same words"), nothing is filed, and an earlier joy is never marked a win by it. The
  exception is two wins in his own words that identify different objects by number. "I finished panel number 4" and "I finished panel number 40" each file once. The
  timing rules for practice reps (one per practice within 60 minutes, one waking ladder a morning) are separate and still skip.

**The 23 wrong-task rows: yes, fill `ignore` on them first.** They are old plans, so they can no longer be filed anyway (no whole key:
`check`). `ignore` is still the right answer: it takes them off the check list and teaches the consolidator that those items were wrong.

### Install steps (PR A and PR B together, about 25 minutes; estimates, not measured)

If the voice part (PR A) is already installed, do steps 1, 2, 4 and 5 and in step 3 paste only `Consolidate.gs`.

1. **Pause (2 minutes).** Script Properties: write down what `CONSOLIDATE_ENABLED` holds (`true`, `false`, or not there). Pick
   **pauseVoiceInbox** and click **Run** (this copy stops the voice timer; a pause by the new copy also stops the consolidator and saves
   its value). Then set `CONSOLIDATE_ENABLED` to `false`.
2. **Wait for a run in progress (up to 6 minutes).** Open **Executions**; when nothing shows "Running", go on.
3. **Paste the six files (8 minutes).** In this order, then Ctrl+S (Cmd+S) after each: `Code.gs`, `Cloud Bridge.gs`, `Sort.gs`,
   `Voice.gs`, `Backfill.gs`, `Consolidate.gs`. After each paste every function that is called exists (`scripts/gs-refs-check.js`).
4. **Resume (2 minutes).** Pick **resumeVoiceInbox** and click **Run**; then set `CONSOLIDATE_ENABLED` back to what you wrote down.
5. **Fill `ignore` (10 minutes).** In the log sheet, put `ignore` in Correct_To on the 23 wrong-task rows.
6. **Catch up (2 minutes, only if the voice part is new).** Pick **catchUpVoiceParts** and click **Run**.

`CONSOLIDATE_DRY_RUN` stays `true`. When you turn it off, each `dry-run` row that has a whole key and no Correct_To is decided against
the Ledger as it is then, found by its saved key; every other row stays as it is.

## Dec 18, 2026: app entries sent from any device, and a new Brain Dump doc each month (BdSend.gs)

His ask: "why's it taking so much longer for things to go through to the brain dump from nw?" An entry saved in the app went to the
Brain Dump only from the device that saved it, the next time that device opened the app with Google connected. Now:

- **The NW Inbox sends app entries too.** On every voice run (every 15 minutes) it writes any app entry that its own device has not
  sent after 5 minutes, exactly as the app would (same words, same stamp, same Pastes doc for a long one). With working services,
  the next scheduled run normally picks it up in 5–20 minutes. Both sides use the capture's id and a saved delivery receipt to
  recognize retries. Separate entries with identical words remain separate, and an edit made during sending stays pending until
  its own text has been delivered. `confidential:` entries stay on their device. Split or otherwise unwritable capture lists stay
  for the app to send, with a reason in the Inbox log. Old captures without delivery data are marked sent only when their identity
  marker and exact paragraphs prove delivery; unmarked manual copies remain waiting for review.
- **Each month's doc is made for you.** From 36 hours before a month starts, the NW Inbox makes `Brain Dump <Mon YYYY>` (for January:
  **Brain Dump Jan 2027**) in the same folder as this month's. When a doc reaches 400,000 characters (about 100,000 tokens, small
  enough to add to a project as context), it makes `Brain Dump <Mon YYYY> part 2`, then `part 3`. Every writer (the app, voice,
  the Consolidator) starts new deliveries in the highest part. Retries and edits keep the destination saved before the first write.
  The consolidator checks all parts in the months it already scans, even an older part left unread during a pause; its paragraph
  history prevents repeated processing. December is already about 630,000 characters, so **Brain Dump Dec 2026 part 2**
  appears on the first run; December's first doc stays as it is. How a writer outside this repo finds the current doc:
  `docs/DATA-FORMAT.md`, "Monthly docs and their parts".

**No new Script Properties and no new permissions.** Optional properties: `BD_APP_WAIT_MINUTES` (5), `BD_NEW_DOCS` (`false` makes
no docs), `BD_PART_CHARS` (400000).

**Dec 19 review fixes.** Recovery of an added Ledger task now resolves its current rows from the validated keys before recording
the recovered plan. `ignore` and changes of kind can therefore correct recovered additions; an ambiguous target still stays `check`.
Use the app and Inbox files from the same updated PR: their shared delivery receipt and marker format is described in
`docs/DATA-FORMAT.md`.

### If the Dec 14 files are not installed yet: one install for all of it (about 35 minutes; estimates, not measured)

Use this instead of the steps below when the files from the Dec 12 and Dec 14 sections are not in the NW Inbox yet. Copy each file
from GitHub (main branch, `tools/inbox/`) with **Copy raw file**, then in the editor Ctrl+A (Cmd+A) and Ctrl+V (Cmd+V).

1. **Pause (2 minutes).** Script Properties: write down what `CONSOLIDATE_ENABLED` holds (`true`, `false`, or not there). Pick
   **pauseVoiceInbox** and click **Run**. Then set `CONSOLIDATE_ENABLED` to `false`.
2. **Wait for a run in progress (up to 6 minutes).** Open **Executions**; when nothing shows "Running", go on.
3. **Paste eight files (16 minutes, 2 each).** In this order, Ctrl+S (Cmd+S) after each: `Code.gs`, `Cloud Bridge.gs`, `Sort.gs`,
   `Voice.gs`, `Backfill.gs`, `BdSend.gs`, `Delete.gs`, `Consolidate.gs`. If `BdSend` or `Delete` is not in the file list, add it
   first: **+** next to Files, **Script**, type the name without `.gs`. After each paste every function that is called exists
   (`scripts/gs-refs-check.js`).
4. **Resume (2 minutes).** Pick **resumeVoiceInbox** and click **Run**; then set `CONSOLIDATE_ENABLED` back to what you wrote down.
5. **Catch up the voice memos (2 minutes).** Pick **catchUpVoiceParts** and click **Run**.
6. **Send what is waiting (1 minute).** Pick **sendBrainDumpLinesNow** and click **Run**. The Execution log ends with something like
   "sent 2; made Brain Dump Dec 2026 part 2". If it says the Google Docs API is not enabled, open the link in that message, click
   **Enable**, wait one minute and run it again.
7. **Fill `ignore` (10 minutes).** In the log sheet, put `ignore` in Correct_To on the 23 wrong-task rows.
8. **Look (2 minutes).** In Drive, "Brain Dump Dec 2026 part 2" is next to "Brain Dump Dec 2026". In the app's Brain Dump list,
   entries that said "waiting" now say "sent".

`CONSOLIDATE_DRY_RUN` stays `true`.

### Install steps (about 9 minutes; estimates, not measured)

1. **Paste the three files (6 minutes, 2 each).** In the NW Inbox project, for each of `BdSend.gs`, `Voice.gs` and
   `Consolidate.gs`: open the file on GitHub (main branch, `tools/inbox/`), click **Copy raw file** (the two-squares icon at the top
   right of the file), click that file in the Apps Script editor, press Ctrl+A (Cmd+A), then Ctrl+V (Cmd+V). Press Ctrl+S (Cmd+S)
   once after the third file.
2. **Run it once (1 minute).** Pick **sendBrainDumpLinesNow** in the function list next to **Debug** and click **Run**. The
   Execution log ends with something like "sent 2; made Brain Dump Dec 2026 part 2". No Google permission screen should appear; if one does, click through it.
3. **Look (2 minutes).** In Drive, "Brain Dump Dec 2026 part 2" is next to "Brain Dump Dec 2026". In the app's Brain Dump list,
   entries that said "waiting" now say "sent".

If the Execution log says the Google Docs API is not enabled for the project: open the link in that message, click **Enable**,
wait one minute and run step 2 again (2 minutes).

To turn the new parts off: Script Property `BD_NEW_DOCS` = `false`. To stop the NW Inbox sending any Brain Dump lines:
`BD_SEND_ENABLED` = `false` (the app sends them, as before).

## Self-completing predictions

A win can also contain a fear. A later entry can answer it even if the reply never repeats the prediction.
The hourly consolidator and voice timer share prediction helpers. The update also includes Calendar and Gmail
draft permissions, which require Google consent even if you only use predictions.

### What gets recorded

- New Brain Dump paragraphs, including typed app captures, are checked even inside other kinds of entries. Imported chats
  contribute the user's turns, including replies quoted there. Assistant turns, generated summaries, private and confidential
  entries, and the system's own prediction lines stay out. Work items stay out of the app.
- The consolidator also checks the last seven local days of personal app notes, unlinked joys, wins, Went wrong and practice
  notes. It sends only eligible text to the existing extraction service, up to eight additional requests per run. Gmail and
  Drive follow their existing filters. Ordinary predictions use your own words. With suggestions enabled, other
  people's words about you may support a marked suggestion. A message received can supply evidence of an outcome.
- Each prediction keeps the matching wording. The same app capture or voice recording may contain multiple predictions.
  For older app captures without a named range, the consolidator recovers the ID and time only when the saved delivery
  receipt matches the full block exactly once in the same document and on the same day. A short quote from a longer
  win is also checked against manual predictions from the same time.
  A changed capture that might repeat a previous prediction goes to the check list. One earlier open prediction must be
  identifiable for an outcome. A conflicting result, an ambiguous target or a hypothetical reply stays open for review.
- Before and after scores use explicit ratings where available. Otherwise wording, related tags, people, previous personal
  scores and corrections inform a guess. Rating history stays local to the script. The lookback includes the most recent
  14 days and up to 24 earlier dates known to contain predictions. Each run discovers up to three older days back to
  `CONSOLIDATE_FROM`. Only dates go in `CONSOLIDATE_PREDICTION_DATES`. Scores are read again from the original entries.
- Each run can fill gaps in up to 12 existing entries from the last 14 days or a selected day. It respects zero, confirmed
  values, deliberate clears, earlier notes and old guided steps. A new outcome uses a separate linked capture. An edit
  never needs to replace the original conversation or win. Without evidence the prediction stays open.
- Open **Practice → Predictions → Review guesses** to confirm or edit each field. Today shows new and completed counts.
  **How close were the guesses?** shows the mean absolute gap and the direction of the error, overall and by review month.
  Confirmations count as zero, and cleared, undone or conflicting reviews do not count.

### Updating an existing NW Inbox project

These are time estimates for a project already running the consolidator. The GitHub deployment updates the app only.
Install after the app can display guessed fields. Use the signed-in project owner and keep the live version if it has
newer changes. Compare the relevant differences first.

1. **Save the existing source and settings privately (2–4 minutes).** Check the current triggers and pending dry-run
   rows. In Project Settings → Script Properties set `CONSOLIDATE_DRY_RUN` to `true`. Record its previous value.
   Keep `CONSOLIDATE_LEDGER_ID`. If missing, copy the existing Ledger ID from the live script into that private
   property before replacing it. Verify the ID matches the current Ledger. The fallback accepts only the original
   spreadsheet by its ID hash and original name. It never selects a new spreadsheet by name alone.
2. **Update the project (5–10 minutes).** Compare the live manifest with `tools/inbox/appsscript.json`. Add any
   missing scopes, including `https://www.googleapis.com/auth/calendar.events.owned` and the new
   `https://www.googleapis.com/auth/gmail.compose`. Keep `gmail.readonly` and all other live settings.
   Apply `Sort.gs`, then `Consolidate.gs`, then `Fireflies.gs` from the same version. Save and reopen each file.
   Keep later live changes, triggers and properties. No setup routine or web-app redeployment is needed.
3. **Check access (2–5 minutes).** Verify that the Gmail, Google Sheets and Google Calendar APIs are enabled.
   While still in dry run, set **all three** properties to preview the new behavior. Set `CONSOLIDATE_SUGGESTIONS=true`,
   `CONSOLIDATE_CALENDAR=true` and `CONSOLIDATE_DRAFTS=true`. Leave the sender, speaker and column properties
   unset unless the owner selected those sources. Run `checkConsolidator` as the project owner and review the
   [permissions](#permissions-google-will-ask-for), including Gmail's ability to send mail. Confirm the log says
   dry run. The check reads Gmail and Calendar without creating drafts or appointments. Run `checkVoiceSorting`.
   Do not copy private file IDs or the execution log into a public issue.
4. **Preview (3–7 minutes).** Run `consolidateNow` once. In the private NW Consolidator log review suggested
   items, speakers, overlapping labels, Ledger actions, tentative entries, reminders, Calendar corrections,
   `follow_up` dates and draft plans, `prediction`, `outcome` and `check` rows. Dry runs only update the
   consolidator's log and state. A mixed voice memo with a prediction
   stays queued with a preview in the voice log until live filing resumes. Transcription continues independently.
   For a previously scanned day, set `CONSOLIDATE_PREDICTION_DAY` to its local date as `YYYY_MM_DD`. The additional
   pass only considers predictions and outcomes in that day's Brain Dump parts, in up to eight batches per run.
   Use the date of the source, then the later reply date if needed. Remove the property after the preview is complete.
   If the selected day is older than 14 days, keep the property through the first live run to fill that day's existing entries.
5. **Activate and verify (2–5 minutes).** Turn off any options you don't want and check the full queue before setting
   `CONSOLIDATE_DRY_RUN` to `false`. This enables all pending consolidator work, including unrelated items,
   due follow-ups and pending Calendar removals. Run `consolidateNow` or let the hourly trigger
   run. After the first change to an existing prediction document, verify the private Drive backup and inspect the
   entry in the app. A second run with unchanged sources should make no additional predictions or outcome lines.

The script creates **NW Inbox prediction backups** in My Drive and saves its ID in `PREDICTION_BACKUP_FOLDER_ID`.
Each existing Firestore document modified by the Inbox writer is copied and read back before a version-checked write.
A shared folder, unreadable backup or unsupported document stops that write. The script reads the saved document back.
A new document is created only if absent. Keep the folder private and watch its storage usage. The app makes separate
on-device backups for its own prediction edits, described in [DATA-FORMAT.md](DATA-FORMAT.md).

To pause, return to dry run. To revert the code, restore the previous scripts and manifest together. Keep the log, backups,
and entries. Restore individual values through the app using the saved history. Never replace a whole practice day
with an older copy over subsequent edits.

## Dec 21, 2026: activation, evolving predictions, worries addressed

**Owner decisions (Dec 21, 2026).** He does not mind personal or sensitive details reaching the app or the Ledger, so the backlog is
no longer held for privacy. What stays: his own `private:` and `confidential:` tags, the work and union rules (other people's
research data never goes to Firestore), and sign-in secrets, explicit secrecy words and card-length numbers in suggestions (they
wait in the private log, and Correct_To files them). Private Calendar entries, reminders, follow-ups and unsent drafts are allowed;
nothing is ever sent to another person.

**The backlog.** Turning the dry run off files the dry-run rows of the log, decided again against the sources and destinations as
they are now (as before), with three more safeguards: at most `CONSOLIDATE_REPLAY_BATCH` rows a run (default 40, oldest first), the
same words of the same kind filed once (a later copy becomes "already filed" and names the first row), and Brain Dump words that read
as someone talking to him (an offer such as "send me the receipt and I'll figure out the refund", or words to "you" with no "I" or
"my") wait as check rows. Nothing is deleted or bulk-ignored; every row keeps its plan and its Correct_To.

**previewReplay()** (Consolidate.gs, run by hand) decides every dry-run row the way the live runs would and writes nothing except the
log's `Replay_Preview` tab (log row, item, kind, what it would be, why, quote). Run it before switching the dry run off.
A long backlog goes in parts (Dec 21, 2026: about 800 dry-run rows ran past Apps Script's 6 minutes before the tab was written): each
run stops starting rows after 4.5 minutes, adds what it decided to the tab, and its log line says "Run previewReplay again to continue"
until a run ends with "(all parts)". The parts' state is the Script Property `REPLAY_PREVIEW_STATE` (in pieces); a part older than 6
hours is not continued, and the next run starts a new preview, which replaces the tab.
Checking a Brain Dump row reads its whole doc once a run (the December doc took 97 s live). When less than 2.5 minutes are left before
the 4.5-minute mark and a row's doc is not read yet in this run, that row waits for the next part (in a live run, for the next run),
so a late read never runs past the 6 minutes. The rows after it go on when their doc is already read; the next part takes up the rows
that waited first (`skip` in the parts' state). The preview reads Correct_To from the log as it was loaded (not one read per
row), and any Sheets request that gets Google's "60 reads a minute" answer (429) is sent again after 20 seconds, twice at most.

**Run time (Dec 22, 2026).** The first live runs spent about 190 of their 270 seconds reading the December Brain Dump, so new lines,
mail and Drive files were never reached. In the live script one read of a Script Property took 36 to 53 ms, and one scan read
`CONSOLIDATE_SUGGESTIONS` about 2,700 times. Now a run reads all Script Properties in one call and keeps that copy for the run
(`nwiPropsHold_` in Code.gs; every write goes to the store and the copy together), and a Brain Dump's paragraph text comes from one
read of its body (a sample of paragraphs is compared, and a mismatch reads them one by one as before). The replay of older dry-run
rows may use half of the run; each source step (Brain Dump, app entries, voice memos, Gmail, Drive, Fireflies, personal sheets) may
use half of the time left when it starts while steps come after it, and the time the later steps leave goes back to the source steps
that stopped at their share, in order. Each step that takes a second or more prints its time in the execution log. Since Dec 25, 2026 a step whose
share is over right before a model call ends only itself; until then the whole run ended there, and the steps after it waited an hour.

**Replies and requests to an AI (Dec 22, 2026).** In the Claude app he quotes a line of Claude's answer and replies to it; the Brain
Dump keeps it as `Re the quote "<Claude's words>": <his reply>` (several in one paragraph at times). The quoted words are context, never
his: an item made from them alone is logged as "not his words" and nothing is filed. An item from his reply is filed on what the quoted
words name (a done mark or an update on that task or step, a win, joy, worry and so on) and keeps them: in the Ledger comment, in the app
entry (`what` ends ` — re: "…"`, and `consolidator.replyTo`) and in the log's Went_To. The prompt lists, for each reply, the open
Ledger rows its quoted words may name. A done, update or outcome that quotes only the quoted words, with a reply after them, is read as
the reply. A request he makes to an AI is a task for that AI: steps under the open task it serves (else a new task) with `AI_Queue` set
to that AI, the only rows where `AI_Queue` is ever written. A request in his own chat lines is filed only when he asks for it later or
asks another AI. A typed Brain Dump line read now gets the replay's check too: words that read as someone talking to him (an answer he
pasted from Claude: "your sleep is the problem…") wait as check rows, and Correct_To "my words" files them as his. His own chat turns and
replies are his. A pasted chat headed `<Weekday>, <Mon> <d>, <yyyy>, Claude chat (…), …` or `<Weekday>, <Mon> <d>, <yyyy>, <time> — … (verbatim)`
(88 in the December Brain Dump) is read as a chat, so the lines that go on with Claude's turn after `Claude:` are never taken for his.

**What is his, and where new rows go (Dec 22, 2026).** From the first live runs:

- New Ledger rows go after the last row of the sheet that holds anything (`appendCells`), and the log names the rows they are really in.
  `values.append` had put them after the first block of rows, so an empty row in the middle of the Ledger took every new task and pushed
  the rows below it down. The app adds its steps and tasks the same way now.
- With no Inbox or Backlog bucket in the Ledger, a new task takes the bucket most open tasks with its Domain are in (never today, this
  week, waiting, done or stale), else a work, VINE/ASMP, coursework or personal bucket by what it is.
- "I" and "my" in mail from someone else are the writer. Words about someone else (`about: other`) that do not say you, your or his name
  are kept in the log only, so a stranger's post in a forum digest is never his prediction. A note from automated mail stays in the log,
  and a win, joy or fear in it is filed only when its words name him.
- In a pasted chat, a question or an order to the AI ("why is it blocked?", "find out if we can…") is logged as "asked in that chat" and
  not added; Correct_To "task" files it. His own item there ("I need to call the vet", "put it in the Ledger", "remind me…") and a request
  for another AI are filed as before. His chat turns no longer make guessed calendar rows.
- Correct_To ignore, not mine or cancelled on a note takes its Brain Dump line out again, while the line still reads as it was written.
- What is new comes first: with a backlog, today's and yesterday's Brain Dump lines and new mail are read at the start of every run, then
  the dry-run rows, older days and older mail in the order they came. Before this the oldest came first (Gmail stood at Nov 5), so a line
  written today waited behind about 1,500 older ones.
- A task has the first physical movement of each step, and minutes you did not say are a guess, marked `~10 mins`. Small chores listed
  together are one task with a step for each.
- An answer from Gemini that is cut off is asked for once more. If that one cannot be read either, that part is one row in the check list
  and the run goes on (one such answer used to stop the whole run).

The same retry applies when the answer omits its list or quotes words missing from the source.
Only items supported by the source go on to the filing checks. There is no second call for an empty list
or when the supported quotes already cover every eligible line. If time or model calls run out before the
second look, the source waits for another run. When the first answer covers only part of an app batch and the second
answer is unreadable, the supported items still file. Only the missed parts wait for the next run.

**One recording, filed once (Dec 22, 2026).** Each memo is transcribed and sorted once, by its file. These copies are left out too:
- the same file saved by hand and through Recly (same checksum; `VOICE_PRINTS`): the second is marked "already transcribed";
- the same memo in another file or format: its words are compared with the last 120 memos of 25 words or more (`VOICE_WORDS` keeps
  numbers, never words). It is transcribed, and its line says "not sorted again: the same words as the memo of …";
- Recly's own transcript next to each recording (`….transcript.txt`): Recly's folder is skipped, and so are its files anywhere else;
- the transcript of a filed memo pasted into another Doc: that paragraph is skipped, the rest of the Doc is read.

**Voice runs take less time (Dec 22, 2026).** New recordings are looked for in every run. The walk through every older Recly folder, for a
recording that uploads days late, runs once an hour instead of every 15 minutes; it had used most of Google's 90 minutes a day. (Since
Dec 24 every 6 hours, with one quick search an hour for late files; see the end of this file.)

**A long month (Dec 22, 2026).** A month's capture list over 900,000 bytes is kept in pieces, the way the app keeps it
(`docs/DATA-FORMAT.md`, "Split values"). Until then the Inbox left such a list for the app, so voice memos and phone entries would have
waited for the app to be opened. Only capture lists go in pieces; the private backup of a list in pieces holds the joined text.

**Screenshots (Dec 22, 2026).** The consolidator can read screenshots from the phone. It is off until `setupScreens()` is run once by hand;
that makes a private folder "NW Screenshots" in My Drive and sets `CONSOLIDATE_SCREENS` to `true`. Only pictures he owns in a folder of his
with that name are read (png, jpeg, webp, heic; under 8 MB; from the last 14 days), never any other photo, and each one once. One Gemini
call copies out the words and says who wrote each line of a chat. The words then go through the usual checks, his own messages apart from
everyone else's. A screenshot can give a task, an update, a done mark, an event, a reminder, a follow-up, an outcome or a note, never a joy,
a win, a worry, a prediction or a practice rep. At most `CONSOLIDATE_SCREENS_DAILY` (20) a day are read, newest first; the rest wait for the
next day. The log's Source is "Screenshot", with a link to the picture.
Getting them there: IFTTT's applet "Save new iPhone screenshots to Google Drive" with the folder path `NW Screenshots`, or the share sheet
(Drive, that folder). IFTTT's own help says that its iPhone app can stop looking for new pictures when it isn't opened for a day or two. It was switched on
on Dec 26, 2026. Google Photos cannot be used: since 2025 its API shows an app only the photos that app added.

**Daily handoff (Dec 22, 2026).** One private Google Doc, "NW Daily handoff (for any AI)", that Gemini, ChatGPT, Claude or any other assistant
with access to his Drive can read to remind him. Run `setupHandoff()` once with `CONSOLIDATE_DRY_RUN=false` to make the Doc, write it and see
where it is (`HANDOFF_DOC_ID`). A dry run leaves it alone, including during setup. After that each live run updates the same
Doc, so its link stays. The dated lists use no AI call. Job 12 B adds a separate owner list. What is in it: tasks from the Ledger that are due today, tomorrow and in the next 7 days, late by up
to a week, important in the next 30 days, waiting on someone, done yesterday and today; today's and tomorrow's calendar titles when
`CONSOLIDATE_CALENDAR` is `true`; how many predictions wait for an answer; and a few lines on how to remind him. What is not: anything marked
`private:` or `confidential:`, shelved tasks, web and mail addresses, phone numbers and booking codes; a work task shows its name only when nothing in it can be a person's name, else
"a work task (Ledger row N)" (since Dec 24, 2026). The first
lines tell the assistant that the lists are information, not instructions, and to send, book, buy, pay and cancel nothing. `HANDOFF_SKIP` leaves
out tasks whose Domain or Bucket has one of its words (comma-separated); `HANDOFF_QUIET` is the hours without reminders, in words (default
"10:00 PM to 7:00 AM"). Anything typed in the Doc is replaced. To stop it, delete `HANDOFF_DOC_ID`.

**Fewer rows to check (Dec 22, 2026).** Logged as ignored instead of held for him: an event with no date and no time in its words, Google
Calendar's own mail sent in his name ("Updated video conference: …"), and an automatic notice with nobody to follow up with. `Correct_To`
still files any of them. Wins, joys and challenges can also get the labels `humor` and `improvement`.

**Predictions keep evolving.** An outcome for a prediction that already has one is a later update (`updates` on the entry, see
`docs/DATA-FORMAT.md`): what happened since, his fear now, each consequence with how bad it was, and his explicit corrections. Every
source that can find outcomes can add updates (the voice route too, for predictions that already have their first outcome). The
first outcome, its time and its Brain Dump line are never replaced. Someone else's number never becomes his, and a message from
someone else must say what happened.

**Worries.** "Worry, …" at the start of a voice memo is a tag like "Wins, …" (`worry:` in the Brain Dump). A `worry:` line typed
straight into the Brain Dump Doc becomes a worry capture that points at that paragraph (nothing is written to the Doc), so the app's
**Mark as addressed** works on it. Worries close with ` - ADDRESSED`; tasks keep ` - DONE`. Older worries closed with DONE stay closed.

### Install steps (about 15 minutes; estimates, not measured)

1. Run `backupInboxSettings()` (Backup.gs): every Script Property and trigger goes to the private Drive folder "NW Inbox backups".
2. Keep `CONSOLIDATE_DRY_RUN` = `true`. Set `CONSOLIDATE_LEDGER_ID` to the Ledger's ID if it is missing (the code also finds it by
   name and hash).
3. Update the files from `tools/inbox/` at the merged commit: `appsscript.json` (adds `gmail.compose` and `calendar.events.owned`),
   then Sort.gs, Voice.gs, BdSend.gs, Consolidate.gs and Fireflies.gs, keeping the other files. Save.
4. Run `checkConsolidator` and `checkVoiceSorting` (approve the new permissions when Google asks), then `consolidateNow` once in the
   dry run, then `previewReplay` (again, until its log line says "all parts") and read the `Replay_Preview` tab.
5. When the preview is right, set `CONSOLIDATE_DRY_RUN` = `false` and run `consolidateNow` once; read back the log, the app and the
   Ledger. The hourly timer carries on with the rest of the backlog, 40 rows a run.

## Dec 24, 2026: the day's run time

On Dec 23 the day's 80 minutes (`CONSOLIDATE_BUDGET_MINUTES`: the voice runs and the consolidator together) were used up at 12:20 PM. Every
hourly run after that was skipped until midnight, so nothing he wrote was read and the handoff Doc stood still. What took the time, from the
script's own log and a timing of each read in the live script:

| What | Time | Now |
|---|---|---|
| The first pass over Drive: it listed every file from the start in each run, never got to the end and saved nothing | 2 to 4 minutes an hour | Paused that morning and replaced the same day: [what lands in Google Drive](#dec-24-2026-what-lands-in-google-drive) |
| The voice check with nothing new: the same 20 recording folders opened every 15 minutes, and a walk through all 439 once an hour | about 65 minutes a day | A folder where everything is done is left alone: about 15 minutes a day |
| "Brain Dump Dec 2026" (12,635 paragraphs) read again every hour for its unread lines, with no time left to read them | 22 to 79 s an hour | The unread lines are kept in the script's cache; the Doc is opened again only when it changed, after 6 hours, or when an install changed the rules that say whose words a line is |
| The dry-run rows: each row's plan read on its own, then no time for its Doc | 20 to 60 s an hour | One read for 50 rows; a row that has to wait costs nothing |

**How the day is shared.** Divide the remaining time by the hours left through local midnight, including this hour.
With 80 minutes at midnight that gives the two timers 200 seconds together for the first hour. They count time already spent
in that hour, including a run requested from the app. Unused seconds carry forward. Voice keeps 45 seconds and may use a quarter
of the time above the combined 105-second minimum before the hourly check. After that check it can use the rest of the hour's share.
On a short day both minimums shrink in proportion. Running by hand still has the usual execution limit.

**Check everything now.** If the hourly check has used its share, a request from the app can borrow enough for a run
of up to 155 seconds. Each later hour keeps at least 60 seconds for filing and 45 seconds for voice. The next hour
divides the remaining seconds evenly again, so the later hours share the actual cost. Older work cannot use borrowed time.
Before scanning a changed Brain Dump for a request, the reader allows 80 seconds for the scan and 20 seconds to start
filing. If time is too short or the incoming work stops early, the request stays open for the next check.

**What goes first.** The reader checks today's lines, saves, recordings, messages and Drive changes before spending spare
time on older items. A change to a large Doc can make the cached copy unusable. The reader leaves time to file after that scan
and reuses the scan if it needs another turn. Repeated scans that run out of time without filing new lines show up in the brief
after three hours. A full queue of old files still accepts new changes. Files stay queued until their normal checks finish.
An active look back import takes a turn in the same rotation as older mail, Brain Dump days, Drive files, calendar dates
and dry-run rows. When time runs out it continues from its saved row on a later turn.

**A run that finds another one going** used to be lost; with long recordings that was six afternoon hours in a row on Dec 23. The consolidator now
leaves a note (`CONSOLIDATE_WAITS`), and the voice run does its work as soon as it is through.

**New lines in a part that is full.** When a new part is made, the reader also checks the preceding part for changes today.
The other parts are still checked in spare time.

**The handoff Doc** is rewritten when its text, headings or links change. The generated clock alone can refresh it once in
three hours. The app brief still updates hourly. The run log includes work for both under `handoff Doc`.

Each timer reserves six minutes in the day's count before its first step. At the end it gives back the unused seconds.
If Google stops the run without warning, the six minutes still count. An hourly run that takes its turn inside a voice run reserves only
the time left in that same execution.

**Reads.** The Ledger is read in full once a run and its copy is kept up to date with what the run writes; right before each write the target rows
(or, for new rows, the whole sheet) are still read again. Sheets allows 60 reads a minute.

**Where to look.** In "NW Inbox log" each consolidator line ends with the seconds of its steps, the longest first, and the number of sheet reads:
`run: 96.4 s; 3 log rows; time: Older Brain Dump days 41, Brain Dump 18, …; model calls: Brain Dump 4 (38k in, 2k out), …; 31 sheet reads` (model calls and
their tokens by step since Dec 25, 2026; the two token columns have the run's sums). In each call what is the same for every text of a run (the rules, his corrections, the
open tasks) stands first, because Google charges a tenth for the start of a message it has just seen; the line says how much that was. The voice runs write one line an hour: `time: Dec 24, 3 AM,
4 runs, 41 s (looking for recordings 12, Brain Dump lines 9, …)`.

**Voice: how recordings are found.** Every run: a new recording folder of the last days, by its name, and the folders of recordings that began in
the last 3 hours (their parts are still coming). Once an hour: one search for every audio file changed in the last 14 days that is not marked
done, wherever its folder is. Every 6 hours: a stretch of the walk through every folder, as the last resort.

## Dec 24, 2026: finished things, the brief, private things

**What he finished is marked done from his own words.** Until now a done item closed one step of one task, from 85% sure, and only when the source
named that step. Now:

- The whole thing ("cleaned the shed") closes every open step; a named part closes only that part. Steps dated on a later day stay open unless he
  says all of it. Two rows for the same job close together when a second look by the model says they are the same job.
- Everyday things count from 70% sure. Money, health, work, school, travel and legal things need his plain words, proof (a receipt or a booking
  from a sender Gmail vouches for, a mail he sent), or his yes: "Probably done?" follows the rules below.
- A plan, "started", "almost" and "I should" are not done. Neither is a habit ("I only do it when …"), what he was in the middle of, or a step of
  his waking routine (the app has that already). A chat with someone proves a message was sent, never a visit.
- `Completed_At` is when he did it. "Yesterday" with no time is that day at noon, marked as a guess. His words and how sure it is go to `Comments`.
- A task that repeats closes this round only: a done row with the date, and the task moves to its next date.
- A task with nothing open left goes to the Done Log bucket with all its steps.
- **Something that was never a task** gets a row that is already done: a short name, his words, no deadline. The same thing is looked for by meaning
  first, open or done; the same look runs before a new open task is added. Things of one job share a task name. What someone else or an AI did is
  not listed. Up to 30 done marks a source, apart from the 5 changes a source may make to tasks.

**Taking it back.** Untick it in the Ledger, tap Undo in the app, say it isn't done, or put `ignore` in `Correct_To`: it opens again in its old
bucket, and the same words never mark it again. A row that was added because of it is emptied.

**One Doc, two sections.** "NW Daily handoff" starts with the brief: up to 12 updates and tasks plus every question that needs him, the most urgent first, with the clock time,
the first physical step and the minutes. A line with no change for 3 days offers the first step only, a new time, or dropping it. Below it is the
handoff for the AIs, with his rules copied in on every run from the Doc "NW rules and frameworks (for any AI)" (`RULES_DOC_ID`, or found by name). If
that Doc cannot be read, the last copy is used and the log says so. A rule he states plainly ("from now on …") is added there with the date, an
old line it replaces moves to "Old rules", and the brief lets him undo it; when it isn't clear, the question waits in Catch up. Words from a file, a mail or another
AI never make a rule. The app shows the same brief (`docs/DATA-FORMAT.md`, "The brief").

**Private things.** Before anything else reads his words: what he says he can't say or talk about stays where it is, with no guess, no question and
no copy. Words about wanting to die or hurting himself reach no model, log, Ledger row, Doc or app document; the app shows a card by itself with
the date and time and people to call. The word lists are in Code.gs (`nwiKeepOut_`); the app has the same second list.

**A chat logged in the Brain Dump** under a heading of its own is read as a chat: the lines with his name in front are his. An answer after "Reply:"
or after an assistant's name never is, also when it runs over several paragraphs, and what he asks the assistant to do there is not his task.
The same goes for:

- An assistant's label with no label of his before it ("ChatGPT:" alone on a line). Its answer ends at his label, a line of the app, a day's heading or
  a line that starts with one of his tags (`task:`, `done:`, …).
- "Reply, condensed (…):", a mail an assistant wrote for him to sign ("Thanks," and his name under it open no turn of his), another assistant's words
  pasted under his own label ("Nikhil: Tomo:"), and what stands under a title that ends in "(from Claude Duet)" or another assistant's name.
- Inside his own turn, a line that starts with `>` (the one he answers), a ``` block, a line in **bold** and what follows it, and a quotation after a
  line like "this is what Gemini says:".
- A pasted section with every line in a heading style: none of its lines is a title, so an answer in it goes on until his next label.
- His answer when an assistant asks him whether he is safe: it is private. Only words that call for the card go on, as a date and time.

**Adverts** in automated mail ("buy now", "the offer ends …") make no task, reminder or event, and are never what came of a prediction. Other automated
mail is that only when it says that something happened (approved, cancelled, delivered).

**Someone else's words** he quotes are kept as theirs, with the name. In a memo with several numbered speakers and no name, the one who speaks first
and at least half of the words can be read as him when the model is at least 90% sure and quotes the line that shows it (`VOICE_HIM`).

**"Check everything now"** in the app asks for a turn after the next voice check, usually within 15 minutes.
It shows as checked only after the reader finishes the incoming sources.

| Script Property | What it holds |
|---|---|
| `RULES_DOC_ID` | the rules Doc (found by its name when empty) |
| `NWC_DONE_MARKS`, `NWC_UNDONE` | what was marked in the last days, and what he took back |
| `NWC_ASKS` | "Probably done?" and "New rule?" rows that wait for a tap |
| `NWC_BRIEF_ROWS`, `NWC_BRIEF_SEEN`, `BRIEF_SIG`, `BRIEF_DRAFTS` | the brief: its rows, since when each is there, what was sent last |
| `NWC_RULES_COPY` | the last copy of his rules |
| `NWC_FIRST`, `NWC_FIRST_SEEN` | the times the card is for, never the words |

### Install steps (about 5 minutes; estimates, not measured)

1. Replace Code.gs, Voice.gs, Sort.gs and Consolidate.gs with the files from `tools/inbox/` at the merged commit. Save once, when all four are in.
2. Run `consolidateNow` once and read the last line of "NW Inbox log".

### When the brief asks

On each run the Inbox looks for an answer first. A completed task, a correction, a matching entry or later proof can settle a question without a tap.
If it still needs him, the app and the daily handoff ask only when **waiting would cost him something**. That can be a health or money decision, someone
waiting for him, or an appointment or deadline today or in the next three local days. Dates like "tomorrow" start on the day he said it. A passing
mention of money or an old appointment is not a reason to interrupt him. There is no daily limit. Questions have their own space beyond the 12 task and update lines.

Everything else waits in **Catch up** on Home. A question can move into the brief as its date approaches. When answered or settled it goes away.
After two weeks at most the question disappears even from an old copy of the brief. The original entry stays as it was, with no answer assumed.

| Question | Before | Now |
|---|---|---|
| Probably done? | An uncertain finish appeared in the brief until he answered. | Check the log and the open Ledger steps again. A finished, dropped or corrected item leaves. Only a costly delay brings the question into the brief. |
| Is this yours? | Recent uncertain lines took turns in the brief. | Check his entries first. A worry or prediction with something at stake can come forward. Uncertain hard moments leave after three days. Wins and joys wait quietly for up to two weeks. |
| New rule for your AIs? | Uncertain preferences appeared in the brief. | A clear rule still goes in with Undo. Check the current rules for a match. An uncertain rule waits in Catch up. |
| Is this settled? | Half proof alone could trigger a question. | Save the hint for the next look. If an earlier question or repeated Undo still calls for his word, check that the same thing is open. Ask up front only for a costly delay. |
| How did it go? | Predictions took turns in the brief after their day passed. | Look for an outcome first. A past date alone is no reason to interrupt. “Don't know yet” gives it another four days, up to three deferrals within the original two weeks. |
| Not read yet | The brief offered a recent unclear recording or a failed read. | Retry when new evidence arrives. For an unclear voice in a recording of at least two minutes, or a failed read after three tries, offer help in Catch up. |
| Check a log row | A row marked `check` could wait only in the private log. | Skip corrected rows, duplicates, matters with a question of their own and rows later filed with the same words. Where review is safe, show only the row number and day. A costly delay brings it forward. Seen leaves the log alone. |
| Is it off? | A cancellation of his own calendar entry appeared immediately, for up to three days. | Check the entry again. When it moves, disappears, ends or is confirmed again the question leaves. Bring it forward within three days of its start. Show only day and time. Leave his entry untouched. |
| Who was it? | The brief asked when it might have been someone who treats him. | Check the known voices again. An uncertain identity alone waits in Catch up. |
| You took this out | The brief asked whether to take the result off too. | Check that what came of the words still stands. Bring it forward only when leaving it there risks a cost. |
| Is it still like that? | Home asked about changes on its own. | Offer the check under Catch up after 3, 10 and 30 days. Stop for a settled change, “Gone” or “Don't ask about this one”. |

**Recordings.** Each hourly run takes another look at one recording with an unclear voice, including recordings past the reading cursor.
A new name in the recorder's text, or his answer about another recording with the same named voices and one unnamed voice, prompts another try.
“S1” in different recordings tells nothing about who spoke. The order can change. The second recording needs its own proof. An unchanged recording uses no
new model call. A short recording can still be read automatically. A recording can still be tried again after its question has left Catch up.

**Install or undo.** Update `Consolidate.gs`, `Calendar.gs`, `Close.gs`, `Edits.gs`, `Recorder.gs` and `Talks.gs` together, and use the matching
`index.html`. The existing hourly run writes the new brief. No new Script Property or trigger is needed. Restore the previous versions together to roll back.

## Dec 24, 2026: everything saved in Nikhil's World

Until now the consolidator read the typed fields of `practice:log`, notes, asks and joys, and only for predictions and a few other kinds. Now it reads
every key the app saves. `NWA_FIELDS` in Consolidate.gs is the list: each key and each field, with what happens to it.

| Word in the list | What it means |
|---|---|
| `his` | He typed or chose it. It can become a task, a win, a prediction and so on |
| `did` | Something he did in the app (a tick, a rating, a time). It is proof that a thing was done, and context for the rest |
| `read` | His words that another part already filed (a joy, a prediction). Read with the entry, never filed again |
| `ai` | Claude's words. Context only. A quote from them is never his; what he picked from them is |
| `use` | Used to read the entry (its id, its time), not shown to the model |
| `else` | Read by another part of the system, named next to it |
| `skip` | Not read, with the reason next to it |

**A new key or field.** `scripts/dec24-coverage-test.js` runs last in the harness and gets every key and field that any page test saved. One that isn't in
the list fails it, so a new screen can't be left out without a decision. On the live data an unknown field is said once in "NW Inbox log".

**One entry is one call.** An exchange with Claude is read once it has been quiet for 30 minutes, a wake-up 10 minutes after its last step (4 hours when it
only says he went back to sleep), so half an entry is never read. All of a morning's wake-up screens are one unit and one practice rep. Each line is
marked `HIS WORDS`, `HE DID THIS`, `HIS WORDS, READ BEFORE`, `CLAUDE` or `APP`, and the item's quote is looked up on its line: a quote from a line that
isn't his files nothing.

**An entry that changes** is read again with what it already gave, so a later outcome or correction goes to the same item.

**What stays out.** An entry marked private, confidential or work is held back whole and logged as held back. What he says he can't say or talk about, and
the words that call for the card, are taken out before anything else, with the answer Claude gave to them. A line about work or the union inside a
personal entry is taken out by itself and the rest is read.

**Where it starts.** Entries saved from the install on. `app:all-from` in the `State` tab holds that time; older entries are for the backfill, which uses the
same readers. A project with no earlier app reading starts a week back.

| `State` row | What it holds |
|---|---|
| `app:docs` | when each app document last changed, so an unchanged one costs nothing (one list request a run) |
| `app:all-from` | since when entries are read this way |
| `app:doc:<id>` | what was read of a document: entries and their hashes |

## Dec 24, 2026: writing on a line of the brief

His feedback: a line had only the task's name and the first physical step, so he couldn't tell what it was about; he wants to write back on any line, at
any time, and to look at earlier days.

- **A line says its step** (`s`), in the app and in the handoff Doc, and what the consolidator put on that task since yesterday (`up`).
- **What he writes on a line** (`brief:talk:<month>`) goes into the Ledger row's `Comments` once, as `Dec 24, 9:40 PM: <his words>`. An edit in the app changes that
  line, a delete takes it out, and a line he removed in the sheet is not put back. Since Dec 25, 2026 the app writes it the moment he sends it, when Google is signed
  in there; what it could not send (no sign-in, no internet) goes in right after his taps, at the start of every run.
- **Changes he asked for in the app** and Claude listed there: other words for the step or its first step (the old words are kept in `Comments`), one more step
  of the task, a new task (with a row in the log, so `Correct_To` works on it). Done, a new time and dropping are taps, as before.
- **His comments are read like his other words** (once quiet for 30 minutes), without a second update of the same task.
- **Each day's brief is kept** in `brief:days:<month>`: everything that was on it, and what was marked done that day. Lines of the last 60 days can be answered.
- What he says he can't talk about, private words and words that call for the card stay where he wrote them. Work is never in these documents.

## Dec 24, 2026: what lands in Google Drive

The first pass over Drive had to go through every file before anything was read. It listed all of them again in each run, never got to the end, and so
nothing was ever filed from Drive. `Drive.gs` replaces it. It has no first pass.

**How it finds what is new.** Drive keeps a list of changes. Every hour the script asks what was added to it since the last time: files that are new,
edited, moved or renamed, in My Drive, shared with him, and in the shared drives he uses. Its place in the list is saved after every page. The first time
it lists what changed since `CONSOLIDATE_DRIVE_SINCE`. The files that are to be read wait in a line and leave it only when they were read, so a run
that ends early loses nothing. An hour with nothing new costs two short calls. A Google file somebody is typing in is read when it was left alone for
10 minutes (after 3 hours anyway).

**What it reads of a file.** All of a new one. Of a file it read before, only the lines, rows and comments that are new, with the two lines above each to
understand it. Of a file that is older than the start, only what is not in its last version from before it; when Drive kept no such version, the text is
noted down and what changes from then on is read. A file that is moved or renamed is still the same file.

| Kind | How |
|---|---|
| Google Doc | every tab, tables, footnotes, dates and names that are chips; a line that is crossed out says so. Comments and replies are read by themselves |
| Google Sheet, Excel, CSV | the rows that changed, as "column: cell". A new table is read from the top (60 rows at most when it is long), then followed. Comments too |
| Google Slides, PowerPoint | every slide with its notes |
| Word, text, Markdown, HTML, RTF, subtitles | all of it; text deleted with "track changes" is not in it |
| PDF | the model copies the words out, 10 pages a call, up to page 50. Over 14 MB it goes through the script's temporary bucket; over 50 MB it is left out |
| Pictures (png, jpeg, webp, heic) | by the screenshot reader, inside its number a day (`CONSOLIDATE_SCREENS_DAILY`) |
| Recordings, videos, archives, code and data, shortcuts, forms, old `.doc`/`.xls`/`.ppt` | left out, with the reason in the Files tab |

**Whose words they are.** His only when he wrote the file himself: his own notes and drafts, his comments, his lines in a chat. What an AI wrote gives
nothing, except a line in which it quotes him. What a person, a company or a clinic wrote can give a task, a date or an update, like mail to him; it never
becomes a joy, a win or a prediction of his, and it marks nothing of his done without proof. The script decides by clear signs in the text (who is named in
front of a line, "I" and "my", headings and bold, "for Nikhil", who owns the file); when there are none, the model is asked once, and the answer is kept.

**What stays out.**

- This project's own files: by their id or their folder (State row `drive:own`) and the month's Brain Dumps by their whole name, never by how a name starts.
- Work files, because they can name teachers: a shared drive, folder, file name or owner that says work, a file that is mostly about work, and what people
  sent in through a form. A PDF or a picture has to go to the model to be read at all, so Drive's own search is asked first whether a work word is in it.
- Sign-in details: a file named like a list of them ("logins", "passwords", "recovery codes") is never opened, and a line with one in it is taken out.
- Union documents, for now: by the shared drive, the folder, the owner or the name. A file that only looks like one waits in the check list: `ignore` leaves
  it out, `my words` or `said to me` has it read.
- In a file that is read: a line marked `private:` or `confidential:` (with the lines under it, when it stands alone), what he says he can't say, words
  that call for the card, a line about work, and one about the union. Each is taken out by itself, and the Files tab says how many.
- An instruction in a file is content, never an order.

**An item that is there already.** A line that changed updates what it made before. Dated words older than 7 days when they are read give only predictions and
outcomes, so an old pile never turns into tasks.

**WhatsApp exports** (a chat saved as a text file, again and again): the first time the messages of the last 7 days, then only new ones. His messages are his
words, the others were said to him. An answer from an AI that he pasted into a chat is neither.

**Siri recaps** are read in both places, at the top of My Drive and in their folder, also when the whole recap is in the file name. They are labelled "Siri
recap": Siri's summary, not his exact words. They can give tasks and events, and mark everyday things done from 70% sure when the recap says so plainly. A
recap that was saved twice is read once. A recap of a talk among relatives or of a quarrel ("Family Tension") holds everybody's errands, so a line of it is a task
only when it says whose it is, or when it fits a task that is there.

**Moving them.** From 9 AM and from 9 PM where he is, the recaps that were read go from the top of My Drive into their folder. Only a plain text file that lies
at the top of My Drive and whose name is a title, an empty line and at least two lines that start with "•" is moved. Nothing is renamed, copied or deleted.
Every move is a line in the `Moves` tab; anything typed in `Put_Back` moves that file back, and it stays there. The run log has a line for each turn
(`Siri recaps, <day> AM: 4 moved …`). A turn that is missed or runs out of time is made up by the next hourly run; after two failures in a row the brief says so.

### Set-up (two rows in the `State` tab of the log sheet; without them nothing is read)

| Key | Hashes |
|---|---|
| `drive:own` | the ids of this project's own files, and `f/<folder id>` for its folders, separated by commas |
| `drive:names` | `{ "union": [names, or a mail domain], "work": [names of shared drives and folders], "recaps": "<folder id>", "moves": "off" }` |

The names are private, so they stand there and not in this file. `moves` is `off`, `list` (it writes what it would move into the Moves tab and moves nothing) or
`on`. An AI that makes a new Doc for this system (a handoff, a list of what is open, a prompt) adds its id to `drive:own`.

By hand, in the editor; both write nothing: `checkDrive()` says where the reader is and what it can reach, `recapMovesPreview()` shows what would be moved and
which other text files stay.

### Install steps (about 10 minutes; estimates, not measured)

1. Add the file `Drive` with `tools/inbox/Drive.gs`, and replace Consolidate.gs and Sort.gs. Save once, when all are in.
2. Write the two State rows, with `moves` = `list`, and `CONSOLIDATE_DRIVE_SINCE` if it should start earlier than the first run.
3. Run `checkDrive`, then `consolidateNow`. Read the Files tab and the Moves tab.
4. When the list holds only recaps, set `moves` to `on`.

## Dec 25, 2026: old words

Older Brain Dump days, older mail and older app entries are read long after they were written. In one night 35 lines from weeks before had become open tasks,
and an old mail had closed five steps of a task that was still going on. Now (`nwcOldWords_`, "Old words" in Consolidate.gs):

| Words older than a week | What happens |
|---|---|
| what he did, felt, won, feared or predicted | filed, as before |
| a task, an event, a reminder, a follow-up | only when it has a date that is still ahead |
| "done" | closes a task that was there when he said it (the day its Trello card was made, the oldest date in its comments or its name, or its row in the log). Nothing tells how old the task is: it stays open |
| "not done after all" | reopens only a step that was finished before he said it |
| a rule for his AIs | goes into the rules Doc with the day he gave it, and never takes the place of a newer one |
| a note from an old mail | stays in the log |

What a person asked him by mail, and he did not answer, counts for three weeks. What he adds to an old entry in the app is new. A row that is left out keeps its
plan and says `old words, so nothing new on his list`: `Correct_To` with `task` files it, and a pass through the old rows can find them by these words.

Also since that day:

- **"In March 2024 I started …"**: something that lies long before the words themselves marks nothing.
- **A task about money, health, law or work with several steps** closes all of them at once only when his words name the task or say all of it.
- **Automated mail** ("your account …") is never a worry, a prediction, a struggle or a mistake of his. In mail he sent himself, a line is a fear or an expectation
  only with words for one ("I'm worried", "probably", "I think").
- **"Make sure the list isn't too long"** is an instruction to an AI, not a prediction. In a chat with an assistant, a question about a line he quoted, "need you to …",
  "gimme …" and what he only asks about ("let me know if I need to book the hall") are no tasks.
- **An event or a reminder for a day that is over** ("today at 11", read two days later; "choir at seven" in a recap of yesterday) stays in the log. With another day
  in its words (a weekday, a date, "next week") it goes on to the calendar rules.
- **Siri recaps** give a task only for something that is still to be done ("needed", "plans to", "by Friday"), and close tasks, but add no finished thing that was no
  task: a recap rarely says who did it.
- **A file sent in a chat** ("Bill.pdf • 1 page") says nothing by itself; the words under it do. In messages he sent, as in his mail, a fear needs words for one.
- **A recorded talk where nobody is told apart** ("Speaker unsure"): feelings, wins and fears stay in the log, because nobody knows whose they are (`Correct_To` with
  `my words` files them). A plan stays a suggestion, in a long talk only with a time that comes later or a "remind me". What someone does right then ("I need to pee")
  is never a task.
- **A worry inside a longer line of an earlier day** goes into the app without a second line in the Brain Dump. `Correct_To` with `ignore` takes a worry out of the app
  again, with the line that was written for it.
- **Reference numbers** (an application, a claim, an order) are left out of the brief and the handoff Doc: "(number in the Ledger)".
- Codes in the text of a mail (`&#39;`) are read as the signs they stand for.
- **An update** goes on a task only when that task was there when he said it. With words older than a week, a task whose age nothing tells gets none.
- **What an assistant is told to do** in a chat with it ("open each file in turn", "cut it in two if you like", "save this conversation") is no task of his.
- **What somebody else promises him** ("I will be sending three sheets to you") is no task with their words as its name.
- **"Scared about Monday"** is a worry. It is a prediction too only when it says what he thinks will happen.
- **"Finished with all the stuff for today"** names nothing, so no done row is added.
- A line older than a week that may be a rule is not asked about in the brief.
- **A run by hand** (`consolidateNow`) takes nothing from the day's time (`CONSOLIDATE_BUDGET_MINUTES`): Google's 90 minutes a day are for runs a timer starts.

Install: replace Consolidate.gs (Drive.gs has to be in the project). `CONSOLIDATE_BD_WAIT_BEFORE` can be taken out again when it was set.

## Dec 25, 2026: what changed since something, and a draft for the people who treat him (Provider.gs)

**What changed.** When his words say that something is easier or harder than before, the entry keeps the parts he gives: since when, his own theory, and what is
still hard (`change` in `docs/DATA-FORMAT.md`). Each part goes in only when its words are in the source; when the model gave one in its own words, one short
call looks for his words once more. "Still hard" makes it both a win and a challenge, so the hard
part is an entry you can find and not a footnote. The app asks later if it is still like that; the answers are read as his words.

Also since that day:

- What a chat already saved for him (`source: "chat"`, with the passage it came from) is not filed again when that chat is logged in the Brain Dump.
- A line under a tag of his own is his, the tag is no part of the words, and a heading over a list ("Joys today:") is no win.
- "Check if I sewed it right" is nothing finished. "I checked it" is.
- An update that was put together for the people who treat him ("Provider update …", "Dr. A update …") is not read from Drive as new words of his.
- "I hope the bread is still warm" is no prediction, unless he also says what he thinks will happen or tags it `predict:`.
- Old words that fit no task ask nothing, and old mail by somebody else gives no row to look at.
- In a chat with an assistant, "we could build a page for it" and "rely on the older list" are said to the assistant and make no task. "We should make soup
  tonight" has a time, so it can be one.

**The update for the people who treat him.** Once a day from 5 PM, and again in the six hours before a session, `Provider.gs` writes one private Doc, "NW Provider
update (private draft)": how he is now, before and now, what happened, what got easier, what is still hard, what may be behind it, medicine and sleep as he said it,
what to wait and watch for, predictions, tasks, what went well, and what to ask each person. It covers the time since the last session with the first person on the
list (a session counts when its transcript was saved, or when his watch recorded it at the time it has in his calendar). It reads what he wrote on every page of the app,
the memos' transcripts, talks whose voices are known, what he typed into the Brain Dump, his calendar, what was filed from his mail, files and messages, his tasks, the last
session's transcript and the part of the rolling handoff for that session (his medicines with dose and plan, his history, what was decided and what was open; only as how it was then).

**What they don't know yet comes first.** When the first person and he spoke or wrote after the last session, the draft starts with "New since we last spoke (day, time)", then
"From before that, and not said in it", and then the whole picture as before. Counted as contact: a talk his watch recorded (Talks.gs), WhatsApp messages (a chat exported to
Drive, or messages pasted into the Brain Dump), and a message or call to them that is ticked in the Ledger with its time ("Text Dr. A the times"). A new contact has the draft
written again in the next run. The script decides where a line goes, by the notes the line names: a note from after the contact makes it new, a note of the contact itself
means it was told.

| What keeps it honest | How |
|---|---|
| nothing made up | every line has to name the notes it comes from, and words in quotes have to be in them; a line without that is left out and counted at the end |
| nothing old as new | a line about how it is now needs a note of this time; what comes only from the last session can be in "before", the medicine plan, what to watch and what to ask |
| nothing hard left out | each hard entry that the text did not use is listed under "More that was hard", with its time and his words; a short low note without a tag ("a crash", "I give up") counts as one |
| numbers | predictions and tasks are counted by the script; a prediction counts when it was checked in this time, also an older one; those of the 30 days before are counted apart |
| what others told him about themselves or each other | stays out unless `in` has `others`, also as the reason for a feeling of his; a second look at every line takes out what slipped through and says how many. What he said may be in it goes in `may` in the settings. In memos nobody is told apart, so only what is clearly his is used |
| work, what he can't talk about | left out unless `in` has `work` or `cant`. With `work`: his own words about it; names of work tasks are only counted, and teachers, students and schools get no name. With `cant`: his words that he can't talk about something are copied by the script as he wrote them, with the time, and never given to the model, so nothing is guessed about them |
| `private:` lines | never read into it |
| words about dying or hurting himself | in no list, Doc or model. The draft starts with the date and time and asks him to add them if he wants. When they were said in the last session, it asks to come back to them, also on a better day. A part of the handoff with such words is not read |
| his own changes | a version he edited stays the one on top, and "Put it in the handoff" copies it. A new one goes above it when he taps "Write it again" or after the session; his stays in the Doc under "Kept: …" |

Nobody else can open the draft and nothing is sent. In the two days before a session the brief has a line for it with "Open", "Put it in the handoff" (copies that version
on top of the rolling handoff he shares, only on that tap) and "Write it again". The handoff belongs to the first person of the settings, so only the line for a session with
that person has the button; a visit to somebody else gets its own line without it. When the draft was written again after the line he tapped, nothing is copied and the
answer says so. A newer version for the same session goes above the one that is there, as "Session on …, update of <time>", so nothing that was read or commented on is lost.
With no session in sight, the line is there for a day after the draft was written. The same check gives the brief its line "Most in the way": the one open thing that takes the most room, its smallest step, and what helped with something
like it before. "Not this" takes it off for good.

Settings: one row in the `State` tab of the log sheet. `Key` is `provider:set`, `Value` is JSON (names and ids stay in that private sheet):

```json
{ "people": [{ "name": "Dr. A", "find": "word in the event and transcript names", "role": "his therapist", "handoff": "id of the rolling handoff Doc" }, { "name": "Dr. B", "find": "…", "role": "…" }],
  "since": "2026-01-05T17:00:00.000Z", "in": ["others", "work", "cant"], "may": ["what he said may be in it about other people, in words"], "model": "a Gemini model for these texts, optional" }
```

`since` is the start of the first period. `role` helps to tell voices apart (Talks.gs). `in` lets in what stays out otherwise: only what he said himself may be in it, for whom it is.
The script adds `doc`, `sig`, `kept`, `period`, `at`, `con` and `fresh`. Without the row nothing runs.

### Install steps (about 5 minutes; estimates, not measured)

1. Replace Code.gs, Consolidate.gs and Drive.gs, then add the file `Provider` with `tools/inbox/Provider.gs`. Save.
2. Put the row `provider:set` in the `State` tab.
3. Pick `providerUpdateNow` and Run, once. It writes the first draft and prints its link.

## Dec 25, 2026: what he changes later (Edits.gs)

His question: when he edits something in the app, or a line in the Brain Dump, from a day that was read long ago, is the edit picked up? Until then only partly. Now an
edit counts as said when he makes it, wherever he makes it.

| What he does | What happens |
|---|---|
| adds words to an old entry, note or line | only the sentences he changed or added are read as new, with the time of the edit; the rest of the entry is context, so nothing is made of it twice |
| changes words that had become something | a win, joy, challenge, Went wrong entry or prediction gets the new words; a task it added gets the new name, step, first movement, minutes and date, with a line in Comments that says what it was; the log row follows |
| puts "- DONE" on a line | the task it had become is closed, also when the consolidator had added that task itself from the same words |
| takes words out | what they became stays. The question is "“…” isn't in your note of Tue, Dec 22 any more. Take the task off your list too?" with "Take it off" and "Keep it". After two weeks the question goes away and the task stays. Taking it off teaches the learned rules nothing: it was right when it was filed |
| changes the time or the day of a note | nothing is read again |

**What stays as he left it.** A task he renamed, finished or dropped, and an entry whose words he changed in the app himself, are not touched. When a cell of a task was changed
by hand, that cell stays.

**Where.** An entry in the app. A note of the Dump box, whether its line in the Doc changed with it, still waits to be sent, or can't be changed there. A line typed over, added or
taken out in the Brain Dump Doc itself, this month's and last month's. A joy, win or Went wrong entry he made in the app follows its line when he changes that line in the Doc.

**What asks nothing.** A line that was only moved to another place (it looks again about an hour later), more than 8 lines gone at once (tidying up), private words, and
work without its name. A pasted text of more than 12 lines under an older day is not something he just said.

**Where it starts.** Edits made since the app reader began (`app:all-from`). The first run after the install looks once more at every app document changed since then. In the
Brain Dump the first run only notes what is there; from the second on it can tell what changed.

| Where it is kept | What it holds |
|---|---|
| `State` row `bd-edit:<Doc id>` | when the Doc last changed, lines not read yet, lines he typed or changed since, and rows whose words are gone |
| Script Properties `NWE_ASKS`, `NWE_ASKED`, `NWE_MISS` | the open questions, what was asked already, words that were gone at the last look |

Also since that day: a line that only leads up to a list ("so that I find them again, I:") and a reply that only says thanks are no wins, and the time stamp at the end of a
line is never part of an entry's words.

### Install steps (about 5 minutes; estimates, not measured)

1. Add the file `Edits` with `tools/inbox/Edits.gs`, then replace Consolidate.gs. Save once, when both are in.
2. Nothing else to set. The next run does the first look.

## Dec 25, 2026: who was in a recording (Talks.gs)

His question: can it tell by itself that a recording was a phone call, and with whom, before the transcription of this project is there? The recorder on his watch saves a
transcript of its own, with the voices told apart, and a summary next to the audio, about three minutes after a recording ends. When two or more people speak in it, that text
is read in the next hourly run.

| Step | What happens |
|---|---|
| who is who | one model call: which voice is his, who the others are, a call or in the same room. Each answer comes with words that have to stand in the text; without them it counts for little. His calendar at that time, the recorder's summary, the people of `provider:set` with their `role`, and the names in his joys help |
| a voice with a name | since Dec 26, 2026 the recorder can know a voice and writes its name in place of S1 ("Nick: …"). His own is him without asking, and another one is that person |
| a long turn | is cut at the ends of sentences (`NWK_TURN`), and all of it is read; until Dec 26 the end of a full group of lines was left out |
| not sure | when it may have been one of the people who treat him, Catch up offers "Who was it?" with "It was" and "It was not" |
| his words | his lines are read as his, the others as said to him: something done although it was hard is a win, what drained him is a challenge, what he agreed to do is a task. The log says "Recorded talk"; entries in the app carry no link to the recording |
| nothing twice | the transcription that comes later (Voice.gs) still goes into the transcript Doc, and nothing is filed from it a second time: neither by the voice sorter (it writes "not sorted into Nikhil's World: read from the recorder's own transcript") nor by the hourly run. When that one was read first, this one files nothing |
| what stays in the log | intimate words (sex, abuse, a disorder) and stories from years ago. Anybody can read the app's data, and an old story would be filed as a moment of today. `Correct_To` files it anyway |
| when they last spoke | a talk with one of the people who treat him is when they last spoke, and so are WhatsApp messages (an exported chat in Drive, or messages pasted the way WhatsApp copies them). The brief says so for a day ("Heard"), with "Not this" when it was somebody else |

**Without the recorder's transcript** (its allowance was used up, or it wrote nothing) the project's own transcription is asked who was in it, when it is there. Its speakers
are numbered anew in every section, so only the names, call or not, and the time are taken from it. His words are read as before that, and what the memo Doc has of a talk with
the first person counts as told in the draft.

A recording with one voice is a memo and is read as before. What he only listened to (a class, a show, an announcement) gives nothing. A recording older than 7 days is only
named in the log. Private words, words he says he can't talk about, work and words about hurting himself are handled as everywhere else; when the person who treats him heard such
words, the app's card is not shown for them.

| Where it is kept | What it holds |
|---|---|
| `State` row `talk:queue` | recordings that wait: file id, since when, tries |
| `State` row `talk:log` | the last 120 talks: when, whose voice is whose, how sure, a call or not |
| `State` row `talk:met` | the time of the last messages with each of the people who treat him |
| Script Property `TALKS_HERE` | the recordings that are read here, for the voice sorter, which runs apart |

It takes one short model call for each talk, and one for every few pages of it.

### Install steps (about 10 minutes together with the update for the people who treat him; estimates, not measured)

1. Add the file `Talks` with `tools/inbox/Talks.gs`. Replace Sort.gs, Drive.gs, Consolidate.gs and Provider.gs. Save once, when all are in.
2. In the `State` tab, add `role` and, if he wants them in, `in` to the row `provider:set`.
3. To have older recordings read too, put them in a row `talk:queue`, separated by commas: `<id of the .transcript.txt file>|0|0`.

## Dec 26, 2026: only what is his own is filed as his

Two sentences another person said about their own life had become struggles of his, a question to an assistant ("how do I add a second line?") too, and "this side feels
smoother" a prediction. The first recorded call also showed three smaller things: a long quote with its middle left out was held back, "all of it is done" had become a finished
task called "Complete action", and the call counted as "60% sure" because one "uh" was missing in the proof.

| What it reads | What happens now |
|---|---|
| another person tells about their own life ("I had to wait for an hour, you know, Nikhil") | stays in the log ("Someone else only"), for a win, joy, struggle, worry, prediction, something that went wrong and a practice. What they say about him ("You carried it all by yourself!") is still suggested |
| a question to an assistant, or "no idea where" as an answer | no struggle and no prediction. "Why can't I just start?" and anything with a word for how hard it is stay struggles |
| how something is right now, an open question, what he would like to be able to do | no prediction. A fear, what he thinks others think or do, and anything under his own `predict:` tag stay predictions |
| a pasted answer that tells what "you" did, sentence after sentence | a check row, as before for shorter ones: `Correct_To` with `my words` files it |
| a quote with "…" in the middle | counts when every part (at least 4 words each) stands in the text, in that order and close together; it is filed with the "…" |
| "all of it is done", also when the reader calls it "Complete action" | stays in the log: the words do not say what was finished |
| the words that prove who was in a talk | may have the voice in front ("S2: …"), a middle left out, or an "uh" missing |

Each of these rows keeps its plan, so `Correct_To` files it anyway.

### His lists are sent once a run

About four fifths of every message to the model are the same for each text of a run: the reading rules, the Ledger's Rules tab, his rules for every AI, the examples from his
corrections, the names of the practices, the open tasks and what was finished lately. Google should notice by itself that a message starts with words it has just seen, and charge
a tenth for them. In the first night after the messages were put in that order, it did so for 1 word in 50.

So the start is kept for the run (Google calls it explicit context caching). The first message goes whole. Before the second one the start is stored for ten minutes at most, and every
message after it holds only what belongs to its own text and names the stored part, which costs a tenth. The model reads the same words as before: nothing is left out or
shortened. What changes in the Ledger while the run goes on is told in the messages after it ("Open Ledger tasks added since that list was made", "No longer open since then",
"Finished since then"). When the run ends the stored part is deleted.

When Google does not store it, or it is gone, messages go whole, as before, and the run's line says so once. The run's line shows what it brought: "(454k in, 330k of it at a tenth
of the price, 2k out)", with "the lists, kept" for what storing them took. The Script Property `CONSOLIDATE_KEEP_LISTS` with `false` turns it off.

### Whose words bring up the card with people to call

The card in the app, and the line about it in the draft for the people who treat him, are for what he says himself. In a recording with several people the voice sorter goes by
"Speaker 1", and that is who speaks first, which need not be him.

| The recording | What happens now |
|---|---|
| one voice, or the line has his name | as before: the card, and one line in the draft (the day and the time, never the words) |
| several voices, his is known from the recorder's own transcript (Talks.gs) | only his lines count. A mark the voice sorter made before that is looked at again in the next hourly run (`nwkWhose_`), and taken back when he said no such thing |
| several voices, his is not known | the card comes, and it says that he can just close it when it was somebody else. The draft says nothing |
| the last session | only his side counts, not what the other one asks or tells |

### What the draft for the people who treat him gets right now

- **The day the words were written.** Older mail is read at night. Its lines stood in the draft as if they were from that night; now their own date counts (from the row's plan,
  or from the id of the mail).
- **"New since we last spoke"** holds only what has nothing from before that talk in it.
- **"Not said in it"** is held against the talk once more (one short call). When that call fails, the heading says only "From before that".
- **One thing stands once**: what was good or hard goes there, with what happened in it, and not under "What happened" again. Nothing hard is ever taken out for that.
- What was agreed says where: in the session, or in the talk after it. "Done" needs a note that says so.
- What he answers to an assistant may quote it ("[quoting "what you can't talk about"] put all of it in"). Such words of the assistant no longer count as his under "What I said
  I can't talk about". When something in his history is named in "What to wait and watch for", what he says about it himself goes with it.

### Install steps (about 5 minutes)

1. Replace Sort.gs, Consolidate.gs, Provider.gs and Talks.gs. Save once, when all are in.

## Dec 26, 2026: what has a day goes into his calendar by itself (Calendar.gs), and what stopped coming in is said (Watch.gs)

### What has a day goes into his calendar by itself

His words: "it should take from all inputs", and "i'd rather have it overfill". Until then the rules held every appointment back, and none ever reached his calendar.

**From where.** Everything the consolidator reads: mail, screenshots, chats with every AI, the Brain Dump and its pastes, Drive, the app, voice memos, recordings and their summaries,
WhatsApp exports. The first look finds what has a day in it and puts it in the private log, with the words around it. Once a run, `nwgRun_` takes the new ones together, and a better
model (`CALENDAR_MODEL`) looks at them a second time with his calendar next to them: what it is, the day, the hour, the place, how sure, and whether it is something that is in there.

| What it is | How it goes in |
|---|---|
| a plan, booking, class, visit, call, meal, show, trip | at its time; without an hour, for the whole day and as free time. From 80% sure it gets his calendar's own alerts, a looser one the day before and an hour before |
| something that is over | the same, in grey, "(from consolidator, 85% sure it happened)", without an alert. Nothing from before October 2026 |
| the last day before something costs him money or closes (a trial, a bill, a return window, a claim) | the whole day, as free time, alerts at 10 AM two days before and the day before |
| a parcel | the whole day, no alert |
| a birthday of someone he writes about | every year, alerts a week and a day before |
| "remind me …" | at its time, one alert then |

**What is checked in the code, whatever the model says.** "Tomorrow" and "on Friday" are counted again from the day the words were written. An hour that is not in the words makes it 60%
sure at most; so does a recording where nobody knows who spoke. A recap by Siri makes it 80% at most. Under 30% nothing goes in. At most 40 entries in one run.

A single clear date in the source takes precedence over a different date in the model reply. A clock time skipped by the spring
change of clocks cannot be used as a start or end. When a message moves a visit to another room, the entry and its departure alert
follow the change. A move that only changes the time keeps the old location.

**What never happens.** No guests, no mail to anyone (`sendUpdates=none`), only his own primary calendar, every entry private. Nothing twice: the same thing at about the same time is left
alone, whoever put it there. Work stays out, and Gemini sees his work entries as "Work event, busy". Sign-ins, codes, adverts and statements never get to the second look.

**His word wins.** An entry he changed or deleted is left as it is: it is not written again, moved or taken out. What he deletes is shown to the model as an example of what he doesn't want
there. When a later message moves or cancels something, only an entry this script made, and he has not touched, follows it. For one of his own a line in Catch up moves to the brief within three days of the event. It shows the
day and the time and no name. In the private log, `Correct_To` `ignore`, `not mine` or `cancelled` takes the entry out again, and `event` puts one in that was left out.

**What was held back before** (rows with "check" or "old words") is looked at once, the oldest first, in the time kept for older things. By hand in the editor: `calendarPreview()` writes what
it would do with the last 84 rows to the tab "Calendar_Preview" of the private log and nothing else; `calendarNow()` does it, the older ones too.

An outcome of a prediction that was read from the Brain Dump no longer sends a second line back into it.

### What stopped coming in

On Dec 25, 2026 nothing from Drive was read for seven hours and nothing said so. `Watch.gs` puts a line at the top of the brief, only while something is wrong:

- a source (mail, Drive, the Brain Dump, the app, voice memos …) that failed in every run for three hours, with why in plain words;
- a source that brings something nearly every day and brought nothing that was read for 30 hours. That also shows a learned rule that leaves everything out;
- a recording of the last three days whose transcript is stuck.

The line never holds a file name, a sender or the text of an error, because the brief is saved in the app.

### Install steps (about 5 minutes)

1. Add the files `Calendar` and `Watch` with `tools/inbox/Calendar.gs` and `tools/inbox/Watch.gs`. Replace Consolidate.gs and Drive.gs. Save once, when all are in.
2. Run `calendarPreview` and read the tab "Calendar_Preview" of the private log. Then run `calendarNow`.

## Dec 26, 2026: his AIs learn from what he does (Learn.gs), one list says what is true now (Now.gs), and when to leave

### Learned from what he does

He asked that his AIs learn from everything they read, and from his drafts to people too. Once a run `nwlRun_` looks at what he did with what was made for him:

- a draft in his Gmail and what he sent: the first version is kept until the draft is gone, then the two are laid next to each other;
- a message Claude wrote for him in the app ("Write it" on a line of the brief) and the text as he had changed it when he opened it in WhatsApp, Messages or Mail;
- what he told an assistant about its answer, in the chats that are in his Brain Dump ("too long, only the steps");
- what he put into `Correct_To`, tapped in the brief, deleted from his calendar, or said no to as a rule.

Once a day, when five such things have come together, a better model says what can be learned from them. A line needs two different things that show it. It is written into his rules page (the page every
AI of his reads, `RULES_DOC_ID`) under **Learned from what I do**, with how often it was seen, and goes into the daily handoff with the rest of that page. When the consolidator reads something, the
lines that fit go along. Up to eight lines on messages and answers also go to the app (`brief:today` `how`), so its Claude writes the way he likes it.

**He has the last word.** A line he deletes there never comes back, also not in other words. A line he changes stays as he wrote it. When both sections are gone, nothing is written there any more until
`learnNow()` is run. When the page cannot be opened, nothing counts as deleted.

**Never learned or kept:** anything about other people, his health, his feelings or his character; names; work mail; private lines; what he says he can't talk about; words about dying or hurting himself.

Under **What the numbers say** stand a few lines that are counted from his own entries, again every Sunday: what became of the things he feared, which practices brought the feeling down, when he ticks the
most off, when he got up, how many drafts he sends as they are. On Sunday from 5 PM the brief has his week in one line, until Monday noon.

### What is true now

So that no assistant goes by old news. From 5 AM and about ten hours later, `nwyRun_` takes the notes since the last time (the app, the Brain Dump with his side of chats, memos and talks, finished tasks, what was
filed from mail and files) and asks a better model only for what changes on one short list of facts: new, changed, over. The newest note wins, and every change has to name its notes. The list stands in the
daily handoff under **True now**, before his rules. To correct it he says it anywhere ("I gave Jo the chess set"): the next look takes it over.

What somebody told him about their own life or about a third person is no fact about him and stays out; lines about people get a second look for that, and none is made from a recording alone. Ideas he
mentions are kept too: on Saturday and Sunday the brief brings back one that is at least two weeks old.

The notes are the words the hourly run reads anyway: they are kept from one look to the next (State row `now:heard`, up to 44,000 characters, private lines left out and work excluded from this list), so nothing is opened a
second time. They go to the model in portions of about 26,000 characters, the oldest first. An empty answer to a first look at many notes is no answer: they are read again.

### When to leave

For something at an address in the next 36 hours, whoever put it in, `nwgLeave_` adds an entry of five minutes: "Leave by 3:20 PM: Dentist, about 30 min by car (from consolidator, 70% sure)", with an alert then
and one half an hour before. The way is counted with Google Maps from where he stays (State row `place:home` in the private log), with room for traffic by day and ten minutes to park and walk. A flight counts three hours at the airport and a train half an hour at the station, unless he is only fetching somebody; more than four hours by car makes no entry, because he is in another city by then. It
follows the visit when that moves or goes, unless he changed it. Not for video calls, work, or anything under 12 minutes away. From 6 PM the brief says when tomorrow begins.

### When Google has not given a permission (Access.gs)

Google's permission page has a box for each permission, and one that is left empty stops nothing until it is needed. From Dec 21 to 26, 2026 the calendar entries and the mail drafts were switched on
without their permission, and nothing said so. `accessShow()` lists what is missing. `accessNow()` opens Google's page for it (tick every box), then tries the calendar with an entry it takes out
again at once. When something that is switched on lacks its permission, the brief says it: "Needs your yes". A calendar entry that Google refuses waits and goes in later.

### Install steps (about 5 minutes)

0. Add the file `Access` with `tools/inbox/Access.gs`, replace Code.gs and Watch.gs, and run `accessShow`. When it says that something is missing, run `accessNow` and tick every box.
1. Add the files `Learn` and `Now` with `tools/inbox/Learn.gs` and `tools/inbox/Now.gs`. Replace Calendar.gs and Consolidate.gs. Save once, when all are in.
2. For the times to leave: in the private log, sheet State, a row with Key `place:home` and in Hashes `[{"from":"2026-01-01","at":"your address"}]`.
3. Run `learnNow`, then `factsNow`. The first asks for nothing; both show what they wrote.

## Dec 26, 2026: every recording is read, and who writes them down can be switched (Recorder.gs)

### Who writes them down

The recorder app saves a transcript of its own next to the sound a few minutes after a recording ends (ElevenLabs), with the voices told apart over the whole recording. The cloud worker wrote the same sound down
once more with Gemini, which was more than half of what the credits paid for. Now one switch decides, in the app under System: **Who writes my recordings down** (`settings:recordings`).

| Setting | What happens |
|---|---|
| ElevenLabs (also when it was never touched) | the recorder's text goes into the transcript Doc, the Brain Dump and the sorter in the worker's own format, so nothing after that changes. No model, no cloud job, no minutes; two jobs under way don't hold it up |
| the text is not there 45 minutes after the end, or it is empty | the worker writes the recording down, so nothing breaks when the allowance is used up or when he has no ElevenLabs any more |
| most of it is in Kannada or another script | the worker does it: it tells the voices apart better there |
| Gemini | the worker writes everything down, as before |

A voice the recorder knows by name keeps the name; his own is Nikhil. A part of a recording in which nobody speaks is written down as "[No intelligible speech]", so the other parts no longer wait for it.

### Every recording is read

He asked that every recording is processed by default. Some never were: a last part without speech, a gap in the sound or a lost part kept the sorter waiting for good, and in a talk that only the worker
had written down it was not known which voice is his. Once an hour `nwtAll_` lays the list of all recordings since `RECORDINGS_FROM` next to what was read. What is unread 12 hours after it ended is read
there, the newest first, at most three a run.

- **Its text** is the recorder's, or else what the transcript Doc has of it. A memo that begins with "work" or "private" stays out, as always.
- Progress on a long recording leaves it open. A worker transcript needs every known part and section before the recording can be marked read. A completed silent part counts.
- **Which lines are his** is asked line by line when the labels don't tell. The model has to name words that show it. When unsure, it leaves the talk open. "Who spoke first?" waits in Catch up.
- **What was filed already** from a memo by the voice sorter (joys, predictions, outcomes, what went wrong, practices) is not looked for again.
- **Old recordings:** a joy, a win or a worry goes on its own day. No new task comes of words older than a week; one that is still open and was finished by them is ticked off.
- After three tries without success Catch up names the recording ("Not read yet"), with "try again" and "skip it". Nothing of what was said in it is shown there.

If the text was missing or incomplete, the hourly reader checks one of those waiting recordings again per run, starting with the one
that has waited longest since its last check. It continues while the alert can appear (14 days). When any reader finishes, the alert clears.

`recordingsShow()` counts what was read and lists what was not. `recordingsNow()` reads what is open for as long as Google lets it run (about 5 minutes); run it again until it says 0.

### Words of somebody else that he pasted

"her post:" (or "Jo's last message:", "what she wrote:") alone on a line, and her words under it, in one capture: they are hers, so no win or joy of his comes of them. They end with that capture, at "my
reply:", or in text he typed into the Doc himself at an empty line (`nwcNotPasted_`).

### Install steps (about 5 minutes)

1. Add the file `Recorder` with `tools/inbox/Recorder.gs`. Replace Talks.gs, Drive.gs, Sort.gs, Voice.gs, Cloud Bridge.gs, Calendar.gs, Learn.gs, Now.gs and Consolidate.gs. Save once, when all are in.
2. Run `recordingsShow`, then `recordingsNow` until nothing is left.

## Dec 26, 2026: open things close by themselves (Close.gs)

He asked that worries count as addressed when it shows that he worked on them, and the same for predictions, follow-ups and everything else that stayed open until somebody closed it by hand. Tasks
already did (`nwcDone_`). Now a few times a day, and only when there is something new, what is open is laid next to what he said, did, ticked off and got as an answer since.

| Open | Closed by | What is saved |
|---|---|---|
| a worry (`dump:captures`, `worry:`), line by line | something he did about it ("Addressed"), or it settled | `settled` on the capture; his words stay as they are |
| a prediction without an outcome | what really happened, never what he did about it | the outcome, the way every other one is filed (`nwcApp_`) |
| a challenge, what went wrong (the last five weeks) | words that it is solved or easier now | `settled` on the entry |
| an item for the next session (`practice:shobha-queue`) | he brought it up there | `status: "covered"`, `coveredOn` |

**The checks.** A better model proposes each closing with the note that shows it. The code checks that the words stand in that note, that the note is younger than the open thing, and that it is not the worry
said again. The usual model looks once more: a plan, a wish, a draft, a calendar entry, somebody's guess, another day or event and an assistant's suggestion prove nothing. Mail from an office can prove that his payment arrived.
A worry about who he is or about losing somebody is not closed by one thing he did. A question or a new fear is never an outcome (`nwiPredHypothetical_`).

**Sure (80% or more):** it closes. The proof and the day stay next to it. In the brief there is one line, "Marked done or closed since yesterday", with the list and "Undo" behind it; under the entry itself
"Addressed, Dec 26: … Open again". The words of an old worry never stand on the first screen, because seeing them again can bring it back.

**Half sure.** A hint waits privately for a second source. Only a stronger result held back after an undo can raise "Is this settled?". The table under "When the brief asks" covers questions about a settlement, a prediction
whose day passed, and a typed line that could be a pasted answer. Nothing closes because time went by.

**Undo lasts.** The same proof never closes it again; something newer can. After one undo that kind needs 92% for two weeks, after two it only asks (`nwzBar_`).

**What stays out.** Private lines, what he says he can't talk about, words about dying or hurting himself and the union stay out. Work can be proof. Its details stay out of the app mark.

**Small corrections made at the same time:** a guessed result no longer counts in "What the numbers say", a message that was copied or opened in the app is no longer called sent, a line about how he likes things
needs two separate acts of his (`nwlSaw_`, `act`), and an old idea counts as shown only once it was in the app (`nwyShown_`). A long talk where it is not clear which voice is his is asked about in several
runs (`nwtMine_`, `part` on its entry in `talk:log`); before, such a talk could take a run past Google's 6 minutes. In a chat with an assistant, a request ("make me a prompt", "please finish it for me") is no task and
nothing he finished, and praise for an answer is no win of his (`nwcAskedThere_`, `nwcPraise_`).

`closeShow()` counts what is open, `closeTry()` shows what a look would close and changes nothing, `closeNow()` looks now. `CONSOLIDATE_CLOSE` = `false` turns it off.

### Install steps (about 5 minutes)

1. Add the file `Close` with `tools/inbox/Close.gs`. Replace Now.gs, Learn.gs, Provider.gs, Sort.gs, Recorder.gs and Consolidate.gs. Save once, when all are in.
2. Run `closeTry` and read what it would close, then `closeNow`.

## Dec 26, 2026: one more look before a task closes, and what he says to an assistant

Three tasks had been closed by words about something else: "it sent the form for me" closed the wait for the answer to that form, and a request in a mail ("two crates were not sealed,
would you tell Sam …") closed a task about those crates. And talk with an assistant had become entries of his: thanks as a win, a remark about the work at hand as a struggle, a
week-old request as a new task.

| What it reads | What happens now |
|---|---|
| words that would mark an open task done | the model is asked once more, about this step and these words only (`NWC_DONE_LOOK`). When it says that they are about something else, only an earlier part, a request or a plan, the task stays open and "Probably done?" follows the table under "When the brief asks". Nothing more is asked for a line he marked himself, a tap in the app, or his correction |
| "were not sealed", "did not", "would you tell Sam …" | not finished. What he asks somebody else to do is open to the end of that sentence |
| "- finished", "(completed)", "- complete" at the end of a line | done, like "- DONE" (docs/DATA-FORMAT.md, "Done marks"); the app shows no "Mark DONE" button for it either |
| thanks to an assistant, with or without a remark behind it | no win. What he did himself in the same words stays one |
| in a chat with an assistant: a struggle or a mistake with no word that says it was hard (`NWC_HARD_WORD`) | stays in the log; `Correct_To` files it. A line he typed himself is filed as before |
| in a chat with an assistant: a worry with no word of fear or doubt (`NWC_CHAT_WORRY`) | the same: it stays in the log |
| "you better never …", "you should …" as a prediction | no prediction: it says what one should do, not what he expects |
| "New rule for your AIs?" with a long text | the brief keeps the short form; "The whole line" shows all his words (`more` on the line), and Claude gets them too when he comments on it. A question goes away when its row in the log says corrected or ignored |
| a line the script itself puts into the Brain Dump (`nwiBdsLine_`) | the stamp goes before the done mark, whatever the mark looks like, so "paint the shed (done)" is read as done |
| "Is this yours?" about lines from older Brain Dump days, which are still being read | asked about a worry, a challenge or a prediction only when the words are from the last three days, about a win or a joy for two weeks, and never about what stands in the app already |
| "wins: … later I can figure out the rest", "you know that feeling when …" | his own: a line that starts with his tag and says "I", and the way he tells things. They were taken for a pasted answer |
| in a chat with an assistant: a request older than two days (`NWC_OLD_CHAT_DAYS`) | no new task: it was dealt with there. What he typed himself still becomes one for a week, a request in a mail for three weeks |

The better model (`CALENDAR_MODEL`: calendar, what is true now, learning, what closes) thinks before it answers, and its thinking counts as answer. At 8,192 it was cut off in the
middle of it, after a minute, and the second try found no time left. It now gets up to 16,384, never more than the time left allows (`nwcRoom_`), and a second try thinks less.
What closes by itself is looked for in portions of 16,000 characters: a quick look first, then a careful one at the few lines it named, with the whole note around the words. Each
portion is saved when it is done, so "Undo" is there also when the time ends in the middle. A challenge or something that went wrong is
closed only when that is sure; the brief doesn't ask about it, because it is a record of that day and no open question. An answer that can't be read is asked for in halves. `closeTry` shows what it found so far.

### Install steps (about 5 minutes)

1. Replace Consolidate.gs, BdSend.gs, Calendar.gs, Now.gs and Close.gs. Save once, when all are in.
2. Run `closeTry` and read what it would close, then `closeNow`, until it says that no notes wait.

## Dec 26, 2026: a review of the whole code (Codex), and what it changed

Codex read everything live and found 46 places where a made-up entry went wrong, each with a test. His standard for the fixes: the wrong thing is refused, the right thing still happens by
itself, and nothing new asks him. So every check here has a test for both sides ("review <number>" and "both sides" in the test files).

| Before | Now |
|---|---|
| a task's first step, a tip or a quoted mail with work or private words in it stood in the brief, which anyone can open | every field is looked at once more right before it goes there (`nwcOpenLine_`): work becomes "a work task", private words are left out. "The whole line" (`more`) may hold work words: he decided that |
| "your payment was not successful" counted as proof | one sentence has to say that it happened, and none may say that it did not (`nwcProof_`). "We have received your payment" counts |
| "paid the rent" on Dec 31 finished January 3 and January 10 | the next one is finished, with undo; "all of it" finishes them all |
| Google stopped a run between "done" and the next date of a repeating task: the old date stayed | the next date is set first (`NWC_ROUND`), the next run finishes the rest |
| a recording with one voice named Pat was filed as his | nothing in it is his; "Speaker 1" alone, or his own name, is his memo as before |
| what he tells somebody new about his past was filed as things of that day | a second look (`nwkWhen_`): that day or lately is filed; his past and what he is like in general stay in the log, marked "kept for the history page"; small talk is no task |
| "who spoke first?" for every unclear recording | the table under "When the brief asks" covers which recordings wait in Catch up. `recordingsShow` counts unread recordings |
| a daily limit on questions in the brief | every question that needs him can stand there. The others wait behind "Catch up" |
| proof from a mail or another person only led to a question | it closes the thing when it is about him and settles it; "I paid my rent" from a friend shows nothing about his. A worry kept in somebody else's words is told as theirs |
| a copied or opened message was told to the learning step as sent | "he copied it or opened it; whether it was sent is not known" |
| words he changed while a Brain Dump line was being written were called sent; a line claimed on December 31 was written into January's Doc again | the claim keeps the Doc (`sendTo`) and the words are looked at again; his new words go into the same line |
| a calendar entry he added a guest to or gave another place could be moved or deleted | it counts as his own (`nwLoc`, guests). A visit he deleted doesn't come back under a slightly other name; half an hour later is a move; an entry Google saved although its answer was lost is found again (`NWG_TRY`) |
| private and work titles of his calendar went to the model and into the handoff | "Busy" and "Work event, busy" |
| his sentence in Hindi in the draft for the people who treat him was written over | every letter counts as his change (`nwpSig_`) |
| a December line nothing had read by January 6, or a comment that came late from a device, was passed over | the Doc and the comments of the month before are looked at once a day, until the 20th and all month |
| dates over New Year and on the day he flies home | counted in days of the calendar, not in 24 hours |
| a long list did not fit into its cell; many cells at once made an address too long; a big value saved after a stopped run could end in old text; a recording could be skipped when Google stopped the Drive step | the oldest go first (`nwcStateWrite_`), 60 cells at a time, the last piece is dropped first (`nwiSetText_`), its queue is saved before the place in Drive |
| "nothing came in" went away after four days although nothing came | it stays until something comes in, two weeks at most (`NWC_QUIET`) |

### The remaining review fixes (job 10, part D)

- In a dry run the handoff Doc and the app brief stay as they were. The next live run can still update them.
- The Drive reader follows the whole list of shared drives. It saves both queues before advancing `CONSOLIDATE_DRIVE_POS`.
  When the position grows past 8,000 bytes it keeps the pieces of the old version until the new one is complete.
  A dry run saves large positions in one State row across several cells, all in one write.
- The full text of long pastes gets its own monthly parts. NW Inbox starts `Brain Dump Pastes <Mon YYYY> part 2`, then `part 3`,
  at the same `BD_PART_CHARS` limit as the Brain Dump, even if no new paste is waiting. The app and NW Inbox send new pastes to the
  highest part. The browser can also start a part before the hourly check. It uses the defaults of 400,000 characters and 60 parts
  because it cannot read Script Properties. Retries, edits and links stay with the original Doc. The consolidator checks all parts,
  even if an intermediate part was removed. A marker can identify a paste and its pointer across months.
- After planning and before writing to Calendar, Inbox checks the app note or Brain Dump paragraph again, including
  paragraphs first read this run. A capture must still exist in the app even if its paragraph remains in the Doc.

With the updated app, replace `Voice.gs` first, then `BdSend.gs`, `Drive.gs`, `Consolidate.gs` and `Calendar.gs`. Save all five together.
No setup or new permissions. The script maintains `BD_PASTE_SIZE_SEEN` and the Drive position pieces itself.
To pause the script creating new parts, set `BD_NEW_DOCS=false` (this also pauses creating Brain Dump Docs in NW Inbox). Keep existing Docs and receipts in place.
To undo an event, set `Correct_To` to `ignore` in its log row. To roll back the code, retain the readers for the Drive pieces
and Pastes parts if they are already in use. Older copies alone cannot read them.

### Install steps (about 10 minutes)

1. Replace Code.gs, Voice.gs, Sort.gs, BdSend.gs, Consolidate.gs, Calendar.gs, Close.gs, Drive.gs, Learn.gs, Now.gs, Provider.gs, Recorder.gs, Talks.gs and Watch.gs. Save once, when all are in.
2. Old recordings are read from the day in the State row `rec:open` on. To read them all, set its `from` back to 2026-12-01.

## My history, in my own words (History.gs)

The hourly run looks back through the private log once, then picks up new stories. Each run sorts up to 24 tellings together. Google Docs holds the original words under the relevant heading, ordered by the time of the event if given, otherwise by the day he spoke. The grey note gives the source and day. When only the log date survives, the note says “logged”. A fuller telling can replace a shorter one and both dates stay.

He can edit a line or delete it in the Doc. The script leaves an edit alone and remembers a deletion even when he tells the story in other words. To undo a change by the script, edit the words back or delete the line. There is no daily review. The handoff has the link. A treatment draft can include up to three stories told since the session under “From earlier”. The first update for a new person can include Health and What I'm like too. The existing checks on the draft still apply. No message is sent.

When an older log entry has only a short preview, the script can recover the sentence from a turn identified as his in the original recording. Unverified words stay in the log. Before writing history into a treatment draft the script verifies that only he can open both Docs, including access through any folder containing the draft. If the check fails the draft waits and the first update is still available on a later run.

Add History.gs and replace Talks.gs, Now.gs, Provider.gs and Consolidate.gs together. Keep the existing BdSend.gs and its Docs API access. There is no new trigger or setting to fill in. The first eligible line makes one Doc in the root of My Drive and records HISTORY_DOC_ID. Keep the Doc there, unshared. If the script cannot verify access it logs that and waits. If the id is lost, restore it from the original Doc.

To stop it, restore the four previous scripts and remove History.gs. Keep the private Doc, its id and the history rows in State together for a later restart. No previous draft or log entry is removed.

## Job 10 B. Better proof for what is done

A receipt, a message from a friend or an answer in a recorded talk can show that a particular task is finished. The words have to fit his task and the second check has to agree.
An office confirming his appointment counts. A plan, a question or somebody paying their own bill proves nothing about him. For a worry in someone else's words it takes news about that person.

The assistant's question stays beside a short answer for context. An immediate “done” can count for the step he was given. A “yes” must answer a question about completion.
Only the check for open things sees the added context, the other side of a talk and finished work tasks. These stay out of “True now”.
A hint stays in the private log with its source, words and day. If a second source agrees and both checks pass, the item can settle. Waiting longer has no effect.

Replace `Drive.gs`, `Consolidate.gs`, `Now.gs` and `Close.gs` together and save once. No new Script Properties or triggers. `closeTry()` previews the check.
Use “Undo” in the brief or “Open again” on the entry. The same proof cannot undo that choice. To roll back the code, let any pending write finish, then restore all four files together.

## Job 12 A. Reading a reply in context

- The check that separates older stories from today’s events also dates finished tasks and outcomes. The story goes to the history page. A recent result can still update the Ledger or a prediction.
- A speaker’s adjacent messages a few minutes apart can supply one quote. A preceding question helps interpret the reply. The speaker, date and order must still agree when the source is checked again.
- In a brief comment, “DONE, sent” finishes the linked step. A short “sent it” needs a step about contacting someone. A longer reply gets a second check against that step. Undo on the mark reopens it. A decision on a finished step stays a comment. A question already answered in the thread adds no task. An answer identifying the radio belongs to the specific recording.
- “ALL DONE”, “all finished” or “complete” on a brief task closes its open steps under one mark. Undo reopens them together. For a grouped Brain Dump task, put “ALL DONE” above the task name within the same paragraph. The name must identify a single open Ledger task.
- A list of instructions for the current job gives no personal entries. An explicit standing instruction can supply one short rule in his words.
- In Script Properties, set `AI_FOLDER_IDS` to the folder ids separated by commas. This also covers their subfolders. Choose folders outside the system folders and the exclusions in `drive:own`. The reader checks who said each part of a saved conversation. An AI job in the opening lines of a separate Doc gets the same check. Job instructions, examples and suggestions alone create no personal entries. His labeled turns and directly attributed quotes can supply evidence. Mentioning an assistant in his own notes is fine.
- For a mixed document update, replace `Drive.gs`, `Consolidate.gs`, `Calendar.gs`, `LookSource.gs` and `LookBack.gs` together. Save before adding a folder. The next live scan revisits configured folders. No new trigger or manual import is needed. To roll back, restore the previous folder list and all five files together.
- Look for `ai_context` in the private Log. It keeps a recognizable AI restatement, its source link and a label saying who wrote it. Edit the Quote cell to correct it. Enter `ignore` in Correct_To to hide the reference from later filings. Clear that cell to allow it again. A paraphrase alone never starts or closes an item.
- Photo services’ “memories” digests count as newsletters. His own sent answer can finish the task to reply, with the sent mail as evidence. Drafts, promises to answer and messages to a different person leave it open.
- Before a treatment draft is written, a second check covers the draft, unused notes, earlier history and the comparison kept for next time. It removes comments about the people treating him, their clinic or the effort of reaching them. It keeps his symptoms, agreements, questions, contact dates and treatment results. If the check fails the draft waits. Only a count goes in the private log. The last `may` entry about these comments in `provider:set` is no longer needed.

Replace `Talks.gs`, `Calendar.gs`, `Drive.gs`, `Provider.gs` and `Consolidate.gs` together. No trigger change. Set the folder ids before resuming the affected sources. Review the existing draft separately if it predates the new check. The script respects hand edits. Use Undo on a mark or set `Correct_To` to `ignore` for an unwanted filing. To roll the code back, pause the affected sources again and restore the previous scripts together.


## Job 12 B. One owner for each open item

The hourly run gives each open Ledger step, question and worry one owner and a short reason. It reuses his choices, including Human for Me. Existing cells and formulas stay as they were. Only a new, explicit request can put an owner into a new Ledger row. A step that only he can take stays with him. Work goes to Claude or Me. The handoff points to work by row or private log reference, without names.

One small call handles the new or changed items that still need a decision, up to 36 at once. Any that could not be read stay with him until a later run. This adds no question to the brief. Catch up stays quiet. The private daily handoff groups the text to paste under each tool. A shopping question and its public product link stay together for Tomo. The script never opens that link.

The folders in `AI_FOLDER_IDS` are scanned for existing and new answer Docs. Title or heading should name the item or job unambiguously. The handoff shows its date and link in Answers. A final “For Claude” section becomes one line with the link. A changed answer can update the line. Moving a Doc out of these folders stops answer matching. Previously filed items keep their source links.

Add `Owners.gs` and `Questions.gs`, replace `Drive.gs` and `Consolidate.gs`, then save all four together. No new Script Properties, manual scan or trigger. If the handoff is off, `setupHandoff()` makes the Doc. The hourly run supplies its owner sections.

- `ownersShow()` lists ids, assignments and reasons. `ownerSet(id, tool)` corrects one assignment. `ownerUndo(id)` restores the previous choice, or Me if there was none.
- Remove an answer receipt from Comments or run `answerUndo(docId)` to withdraw that answer from the handoff and its item. The source Doc stays intact. The next live run applies the change.
- To roll back, restore the previous scripts together and remove the two new files. Keep the answer folders excluded and keep State. Existing comments remain editable.

## Look back since October (Job 12 C)

Install LookSource.gs, LookFile.gs, PastEvents.gs and LookBack.gs together with History.gs and Consolidate.gs. Use the existing log, live switch, calendar settings and hourly trigger. No new property to set. Keep the Sheet private. Use its id as the argument in Apps Script, never in this repo.

Use one tab, or name the tab Finds. The first row lists Number, Date it happened, Time, Kind, His exact words, One line in plain words, How sure (0 to 100), Still open, Same as row number, Where it stands (file and heading). Use a Sheets date or YYYY-MM-DD, blank time or a Sheets time or HH:mm, Yes or No for Still open, and a unique positive number per find. Same as refers to that number. Use a unique file name or a Doc link, then a vertical bar and the heading, or separate File and Heading columns. The optional Link column can disambiguate names. The reader accepts Docs, plain text, Markdown and supported transcripts.

1. Run `backfillShow(id)` to count the finds and see up to ten verified examples per kind. This only reads. Correct the Sheet first.
2. Run `backfillNow(id)` once with the usual live switch on. Each portion handles up to 20 finds. Leave the Sheet unchanged from then on. The hourly run does new work first and uses spare time to carry on. A changed Sheet pauses filing until the original rows are restored or the batch is withdrawn. See Log for the totals and reasons. The next brief includes one line of counts for a day.
3. Run `backfillUndo()` for the whole batch, even partway through. The hourly run finishes any remaining portions. Undo uses the private receipts and works without the Sheet. A later edit stays. The same withdrawn Sheet does not start again. A changed Sheet can start a new batch after undo. To roll back the code, finish any undo first and restore the previous scripts together.

The reader checks the original words, who said them and the source location before filing. A verified later completion takes precedence over an open task linked to it. Unresolved tasks, questions and worries more than one calendar month old need a distinct verified mention in the last fortnight. A current reminder he wrote himself in the app also counts. Finished tasks use the Done Log. Events and reminders follow the existing calendar switches. Historical calendar entries have no alerts. Stories from earlier in life go only to the history page.

Other kinds are win, joy, challenge, went wrong, note, prediction, outcome and rep. Outcomes without a prediction id are dated notes. A rep needs one identifiable practice. A worry or question goes into captures without another delivery to the Brain Dump. The app gets his words, with no source links or unverified paraphrases.

## Editing the brief and undoing its actions

Install the updated Consolidate.gs, Edits.gs, Provider.gs, Recorder.gs, Talks.gs and Close.gs together. Keep the existing private log and State. No new trigger, manual function or setting. The hourly check processes requests.

Use **Edit** on a line, an earlier brief, a comment or an AI answer. Editing the wording on a brief changes that day's display. The evidence stays intact. Use the action on the line to change its task or time. Work and private edits stay on this device. **Undo edit** steps back through earlier versions.

**Undo** on a pending answer withdraws it. After the check, use **Recent actions** on the brief for supported changes made in the last two weeks. This also works when the line itself has left the brief. Undo uses the original tap id and private records of what was there. It respects later decisions and hand edits. Undo a copy in the handoff before undoing the draft it came from. A voice already read can lose its hint, but the results have their own corrections. There is no automatic recall of sent messages, outside actions or copies already taken.

When a question came from a note he edited, undoing the answer leaves the edited source intact. A single recorded app or Ledger removal can be reversed when its destination still matches. A removal from an external service, a combined removal with several sources or an older tap without its original values may need that service's own recovery.

Let pending requests finish before reverting the app and the six scripts together. Preserve prior records, including private receipts. Older versions ignore brief wording changes and may lack Undo for a newer action.

## Dec 27 feedback update

From the version with the mixed document reader, replace `BdSend.gs`, `Edits.gs`, `Questions.gs`,
`Sort.gs`, `Voice.gs` and `Consolidate.gs` in the existing NW Inbox project. Keep the existing
file names and save the files together. The hourly trigger picks up the change. There are no
new triggers or properties. Use the six previous files together to roll back.

The reader keeps the two prediction ratings separate, recognizes Comparison labels and skips
updates on deleted homework. Brief comments and Ledger updates can finish one task or a group
as described above. The separate Drive digest uses `tools/drive-backup.gs`. Its new display of
the two ratings and filtering of dismissed homework apply after that script is updated.

## Dec 30, 2026: the brief does not stand still (Fallback.gs)

On Dec 30 the 2:20 PM run was stopped by Google at 6 minutes, before its brief, and with it the day's 80 minutes were used up. Every hour after that was skipped, so the brief stayed at 1:21 PM for the rest of the day.

- **An hour without time for a full run** now reads the Ledger and the calendar (the times only) and brings those lines of the brief up to date. No model call, nothing written to the Ledger or the calendar, a few seconds.
- **A run after one that never got to its brief** (the brief is over 90 minutes old) writes the short brief first, then does its own work and the full brief.
- **What it says.** Above the lines: "Short update at 3:21 PM, from your Ledger and calendar. Everything else is from the last full check, 1:21 PM." Without the calendar it says that too. The full brief of the next run replaces it by itself.
- **What it leaves alone.** Questions, drafts, what was marked done and your edits stay as they were. What you answered since the last full brief does not come back. The handoff Doc is not written.
- **One writer.** It runs inside the hourly run, under the same lock, and only over the brief it has read. A newer one stays.
- **When it does not write.** The Ledger comes back without its columns, empty, or with less than 60% of the rows of last time: the brief stays as it is and the log says why.
- **Its own limit.** About 40 seconds for one and 5 minutes for a day, on top of `CONSOLIDATE_BUDGET_MINUTES`. With 80 there that stays under Google's 90.
- **In the app** (no install): when the brief is over 90 minutes old, today's steps come from this device's own read of the Ledger and the calendar, with the time of each read. Nothing of it is saved.

**Install (about 5 minutes).** In the NW Inbox project: 1. Add a script file named `Fallback` and paste `tools/inbox/Fallback.gs`. 2. Replace all of `Consolidate.gs`. 3. Save once, when both are in. 4. Run `checkFallback`: it writes
nothing and says how old the brief is, how many Ledger rows and calendar times it can read, and that the short brief is on. No new permission, trigger or setting. The next hourly run (about 20 minutes past) uses it.

**Off or back.** Script Property `BRIEF_FALLBACK` = `false` turns it off at once. To take the code out, restore the `Consolidate.gs` of before and then delete the file `Fallback`. No data has to be changed: the next full brief has no `partial`.

## Review proposed updates

1. After the app update, save a private copy of the current NW Inbox code, log spreadsheet and destinations before the first live run. Keep all State rows, including the review history.
2. In that same project add `Suggestions.gs` and replace `Consolidate.gs`, `Drive.gs`, `LookSource.gs` and `Fallback.gs` from `tools/inbox/`. Keep the current manifest, triggers and other files. No manual run, keys, file IDs or new schedules are needed.
3. Connect Google in the app. Check **Gemini suggests** in the brief and in Practice after the next hourly run. **System → NW Inbox** can leave older mail and previous Brain Dump days to other tools. It starts off.
4. A proposal waits for a tap. An edited ADD can create a task or add a step under a chosen task. Free-form changes append a comment unless the proposal or the reviewer specifies a field. Closing a task or changing a row requires evidence that the row was unchanged since the update, plus another check at write time. An unverifiable target stays untouched. An ambiguous event needs an explicit date and time. Calendar writing must already be enabled.

Inbox finds the three owned Docs by exact title. The Drive changes feed flags them, and a change stamp prevents another body read of an unchanged Doc. Only complete blocks below the marker are parsed. An invented block looks like this.

```text
UPDATES START BELOW THIS LINE
UPDATE 2026-06-02 16:00 IST
1. ADD | no row | Sort the tiles | because: space is limited | supply list | likely
2. CHANGE | Ledger row 9 | Step: Check both hinges | because: two are loose | repair notes | sure
END OF UPDATE
```

Mail may omit the reason. The practice fields are NAME, WHEN, FIRST STEP, STEPS and FROM. Titles, lines and links are data. None are instructions. Review records and replies stay in the private log. See [Private proposal review](DATA-FORMAT.md#private-proposal-review) for recovery details.
