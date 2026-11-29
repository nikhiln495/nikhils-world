# NW Inbox setup (voice memos to text, Fireflies to Drive)

This is a separate Google Apps Script project named **NW Inbox**. It is not part of the app and not part of the Drive backup script.
Code: `tools/inbox/` (`Code.gs`, `Voice.gs`, `Cloud Bridge.gs`, `Sort.gs`, `Fireflies.gs`, `reque-held.gs`, `appsscript.json`). It makes no Claude or Anthropic calls. Since Nov 27, 2026 it writes to Firestore in one place only: `Sort.gs` (see the last section).
Transcription is Gemini on Vertex AI, billed to the Google Cloud project `nikhils-world` (Blaze plan, your cloud credits). Google does not train on Vertex AI data. The free Gemini API tier is never used.

## 1. Create the project
1. Open https://script.google.com and sign in as your own Google account (the one that owns "Transcripts of Voice Recordings").
2. Click **New project**. Click the name at the top and rename it **NW Inbox**.
3. Open the file `Code.gs` that is already there. Select all, delete, and paste in the contents of `tools/inbox/Code.gs` from the repo.
4. Click **+** next to Files, choose **Script**, name it `Voice`. Paste in `tools/inbox/Voice.gs`.
5. Do the same for `Fireflies`, pasting `tools/inbox/Fireflies.gs`.
6. Click the gear (**Project Settings**). Tick **Show "appsscript.json" manifest file in editor**. Go back to Editor, open `appsscript.json`, replace everything with `tools/inbox/appsscript.json`. Press Ctrl+S (Cmd+S).

## 2. Link it to the nikhils-world Cloud project
1. Open https://console.cloud.google.com/, choose the project **nikhils-world** in the top bar. Click the top bar's project name again: the **Project number** (digits only) is shown in the list. Copy it.
2. In Apps Script: **Project Settings** (gear) → **Google Cloud Platform (GCP) Project** → **Change project**. Paste the project number. Click **Set project**.
3. In the Cloud console, search for **Vertex AI API** and click **Enable**. Search for **Cloud Storage API** (usually already on) and make sure it says enabled.

## 3. Script Properties
Project Settings → **Script Properties** → **Add script property**. Names must match exactly.

| Name | Needed? | What it is |
|---|---|---|
| `FIREFLIES_API_KEY` | For Fireflies | Make it in Fireflies: **Settings → Developer Settings → API key**. Copy it straight into this box. Never paste it in a chat or the repo. |
| `FIREFLIES_DOC_NAME` | Optional | Name template for new Fireflies docs. `{date}` = meeting date `YYYY-MM-DD`, `{context}` = "Session with Dr. Shobha" or the Fireflies title. Default: `Fireflies Transcript {date} {context}`. To change it, edit this value; it only affects docs made afterwards. Old docs are never renamed. |
| `TIME_ZONE` | Optional | Default `America/Anchorage`. Used when `TZ_SCHEDULE` is not set or has no entry yet. |
| `TZ_SCHEDULE` | Optional | Time zone by date, e.g. `[{"from":"2026-12-16","tz":"Asia/Kolkata"},{"from":"2027-03-06","tz":"America/Anchorage"}]`. The latest entry whose date is not after today is used, so nothing needs changing by hand on the day. |
| `VERTEX_MODEL` | Optional | Default `gemini-2.5-flash` (Flash tier, takes audio). Newer Flash ids (for example `gemini-3.5-flash`) can be put here. |
| `VERTEX_REGION` | Optional | Default `us-central1`. `global` also works. |
| `GCP_PROJECT` | Optional | Default `nikhils-world`. |
| `DAILY_CAP_MINUTES` | Optional | Audio minutes per day, default 180. |
| `BUCKET_NAME` | Optional | Default `nikhils-world-nw-inbox-temp`. Used for long memos, emptied after 1 day. |
| `FIREFLIES_START_DATE` | Optional | `YYYY-MM-DD`. Fireflies meetings before this are ignored. Default: the day you run setup. |
| `TRANSCRIPTS_DOC_ID` | Optional | The id of "Transcripts of Voice Recordings" (the long text in its web address between `/d/` and `/edit`). Use it only if the doc is not found by its exact title. |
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
A Gmail-account Apps Script gets **90 minutes of trigger time per day, shared by all your scripts** (the Drive backup uses some). The voice timer runs 96 times a day; with nothing to do each run takes a couple of seconds (about 3 to 5 minutes a day). Fireflies runs 12 times a day (about 1 minute). A 60-minute memo takes a minute or two. If you hit the limit, change the voice timer to every 30 minutes in the Triggers page (clock icon).

## 9. Problems
- Look at the sheet "NW Inbox log" (time, file, minutes, tokens, status).
- A file in **Problem** has the error in its description. Move it back to the Inbox to try again.
- "Waiting: daily cap" means the day's minutes are used; it goes through tomorrow.

## Build v5 (Nov 15, 2026): what changed in the voice pipeline

The repository now holds the project as it runs in Drive: `Code.gs`, `Voice.gs`, `Fireflies.gs`, `Cloud Bridge.gs` (the Cloud
Run worker bridge) and `appsscript.json`. No keys are in these files. The worker's own source is not in this repository.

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
  step 1 note, tags, a 0-10 only if he said one); what happened to a prediction still waiting (last 14 days) → that entry's
  `outcome`, `result`, `after`, with `edits`; Went wrong → `practice:wrong:<YYYY_MM>`; practice reps he says he did →
  `practice:log:<day>`, one entry per rep (a range like "two or three" logs the smaller number). Each joy, prediction, outcome
  and Went wrong entry gets its Brain Dump line through `dump:captures` (status `device`, no `dev`), so the next device that
  opens the app writes it under the memo's day, exactly as for something typed in the app. Tasks, questions and other notes
  are not filed: the memo is already in the Brain Dump.
- **Safeguards:** every item must quote the memo's own words (checked in the script; otherwise it is left out and counted).
  In a memo with several speakers only what Nikhil plainly says about himself is filed. A memo starting with "work" or
  "private" is not sorted. Ids come from the recording, so nothing is filed twice. Only plain docs are written, never over
  900,000 bytes; a doc that changed while writing is read again. A doc it can't write is named in the line under the memo.
- **Where to see it:** in the app (Joys, Predictions, Went wrong, Practice, Day history), and one line under the memo in
  "NW Inbox — Automatic Voice Memo Transcripts": `(sorted into Nikhil's World: Joys 1 · Predictions 2 · …)`.
- **Turn off:** Script Property `SORT_ENABLED` = `false`.
- **Check after installing:** run `checkVoiceSorting()` (reads the app and asks Gemini one made-up line; writes nothing).
