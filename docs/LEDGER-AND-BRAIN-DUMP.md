# The Ledger and the Brain Dump, from the app (build v3, Part 2)

The Ledger is a Google Sheet and the Brain Dump is a Google Doc. The app is a phone-friendly front end for both.
It does **not** keep a second task list and does **not** sort the Brain Dump (his Gemini sorter does that).

## Sign-in

The app reuses the Drive sign-in (`NW-TOKEN-CACHE`, scope `https://www.googleapis.com/auth/drive`). That scope
already covers the Sheets and Docs APIs, so **no new scope** is requested. If there is no token the Ledger strip and
the Dump panel show **Connect Google**, which opens the same Google sign-in as "Sync to Google Drive".

## One-time setup (Google Cloud, once)

The Google Cloud project that owns the Drive sign-in (OAuth client `55888993304-…`) must have two more APIs on:

1. Open https://console.cloud.google.com/apis/library, choose the project that owns that OAuth client.
2. Search **Google Sheets API** → **Enable**.
3. Search **Google Docs API** → **Enable**.
4. In the app: System tab → paste the Ledger link → **Save link**. Then **Connect Google** if it asks.

If an API is off, the app says so in one line ("The Google Sheets API is not turned on for the project that owns the
Drive sign-in.") and everything else keeps working.

## What stays on the device (never Firestore)

`NW-DEVICE-CACHE` in `index.html`: the Ledger link (`__nw_ledger_link`), the last read with its time and the Rules
text (`__nw_ledger_cache`, work rows already removed), changes waiting to be sent (`__nw_ledger_pending`), Brain
Dump confidential: captures with their status (`__nw_dump_queue`; every other capture, work: included since Nov 25, is in `dump:captures:<YYYY_MM>`), and drafts of Ledger / Brain Dump text (`__nw_dev_draft:*`).
appdata is publicly readable, so none of it may be written there. The only Ledger text that can reach Firestore is
inside saved **What now?** results and the first step he saves for tomorrow, and only from rows the work filter allows.

## Reading

`values:batchGet` for the `Ledger` and `Rules` tabs. Columns are found by the **header name in row 1**
(`Done, Auto_Status, Bucket, Domain, Parent_Task, Step_Num, Step_Action, First_Physical_Step, Hands_On_Mins,
Waiting_Time, Deadline, Priority_Labels, Completed_At, Trello_Board, Status_Flags, Comments, AI_Queue, Actual_Mins,
Flow_Order`), never by position.

**Work filter.** A row is dropped when its `Bucket`, `Domain` or `Trello_Board` contains the whole word VINE, ASMP,
STARR, RTI or Work (any case; "Homework" does not match). If any row of a `Parent_Task` is a work row, the whole task
is dropped. Dropped rows are never shown, cached, sent to Claude or written.

## The strip

Open rows (`Done` is not TRUE) in `1. 🎯 TODAY SPARK (Max 3)` and `2. 🔥 THIS WEEK (Hard Deadlines)`, plus open rows
with a `Deadline` in the next 14 days, grouped by `Parent_Task`, ordered by `Flow_Order` then `Step_Num`. Tap a task for
all its steps (done ones too) and comments.

## Writes (each shows a preview; one tap confirms)

| Action | Cells written |
|---|---|
| Mark a step done | `Done` = TRUE, `Completed_At` = ISO time (`toISOString()`), `Actual_Mins` = "N mins" only when a timer ran |
| Add a comment | `Comments` = what was there + a new line `[Nov 3 08:10] his words (from Nikhil's World)` |
| Add a step | one new row at the end: same `Parent_Task`, `Bucket`, `Domain`, next `Step_Num`, `Step_Action` (+ `Hands_On_Mins` if given) |
| Add a task | new rows at the end, first physical step = `Step_Num` 1: `Parent_Task`, `Bucket`, `Domain`, `Step_Num`, `Step_Action` |

Rules every write follows:

- Before the first write in a session the tab is read with `valueRenderOption=FORMULA`. A column that holds a
  formula is **never written**; the app says which column and writes nothing.
- Before each write the target row is read again and `Parent_Task`, `Step_Num`, `Step_Action` must still match. If
  the row moved it is found again by those three fields; if there is not exactly one match, nothing is written and
  the app says so.
- Never deletes rows, never changes other cells, never writes `My_*` columns or `Pin`.
- Appended rows send `null` for every cell the app does not name, so formulas and checkboxes are left alone.
- Offline, the change is kept on the device and listed; **Send to Ledger** sends it when back online.

## Brain Dump

The newest Google Doc named exactly `Brain Dump <Mon> <YYYY>` (for example `Brain Dump Nov 2026`) is found with the Drive
API. Since Dec 18, 2026 a month can have parts (`Brain Dump Dec 2026 part 2`, made by the NW Inbox at 400,000 characters); the app
writes to the highest part of the month (`nwDumpPartOf`). New text goes to the top: under today's H1 heading (`Monday, Nov 2, 2026` format) when that is the document's
first heading, otherwise a new H1 heading for today is inserted first. Each capture ends with
`(from Nikhil's World, 8:10 AM)`; an optional tag (`task:`, `note:`, `wins:`, `class:`, `geog:`, `stagecraft:`, `work:`,
`life:`, `private:`) goes in front. The write uses the Docs API with `writeControl.requiredRevisionId` from a fresh read
(if the revision is stale it reads again and retries, up to 3 times). It only inserts text; it never edits or deletes. (The one exception is a capture edit that makes it shorter: it deletes only the extra paragraphs the app itself wrote, after the same exact-text checks.)

**Shape (build v5, Nov 15).** Send writes at once (no preview).
- Several tags can be picked at once (Nov 20); they go in front in the order of the buttons (`wins: life: …`).
- `task:`, `done:` and `wins:` give one paragraph per typed line, each with the tags; the stamp goes once, after the last
  line (Nov 17). Since Dec 12 a **pasted** `task:` block defaults to one task, and the panel shows the count with a switch
  ("Each line a task" / "All one task") before saving (`taskSplit: "one"` on the capture). A done mark is read in any case, with or
  without a dash (`docs/DATA-FORMAT.md`, "Done marks"). An edit that makes a sent capture shorter also removes the extra
  paragraphs the app wrote (same exact-text checks); Undo adds them back.
- Any other tag, or none, with at most 12 lines and 1,500 characters gives **one paragraph**: the tag once at the front,
  the lines kept as soft line breaks (U+000B; checked against a real Google Doc on Nov 15, it shows as a line break), the
  stamp once at the end. A line that starts with a name and a colon ("Corky:", "Me:") stays its own line.
- Longer text is a **paste**: the full text goes to a Doc named `Brain Dump Pastes <Mon YYYY>` (made on first use in the
  Brain Dump's folder, same day headings), and the Brain Dump gets one line:
  `paste: N lines, N characters, starts '…' (from Nikhil's World, 5:04 PM)`.
- **Whose words?** Mine (default) adds nothing. A name gives `(from Nikhil's World, 5:04 PM, words: Corky)`; AI draft gives
  `(from Nikhil's World, 5:04 PM, AI draft)`. No AI model or company is named in the Doc. Several can be picked (Nov 23):
  `words: Corky, Priya` (Mine shows as Nikhil). Any name used on an earlier capture is offered again.
- **`confidential:`** (Nov 18, research data) is kept on this device only (`__nw_dump_queue`), never in
  the database, never sent to Claude by the app. It goes only to a private Doc `Brain Dump Confidential <Mon YYYY>` made in the
  Brain Dump's folder, all of it (no pointer line in the main Brain Dump, even for a paste). The main Brain Dump is never
  chosen from a doc named `Brain Dump Pastes …` or `Brain Dump Confidential …`. The panel reminds him to use study IDs, not
  participants' names or emails.

Captures are kept through `window.storage` (`dump:captures:<YYYY_MM>`, see DATA-FORMAT.md), so every device lists them.
Offline they wait and go out, oldest first, when back online (if signed in); only the device that made a capture sends it.
**Since Dec 18, 2026** the NW Inbox also sends them (every 15 minutes) when the device that made one has not after 5 minutes, so an
entry reaches the Brain Dump even if that device is closed. The app writes what the NW Inbox needs on the capture (`send`, see
`docs/DATA-FORMAT.md`). Since the Dec 19 review, both sides save the delivery's exact version and destination before writing and
identify it by its capture id, so separate daily entries with identical words remain separate. A retry uses the original Doc,
and an edit made during sending stays pending until that newer text is delivered. The waiting text in the list
says so: "saved · waiting to go in the Brain Dump doc (if this device cannot send it, the NW Inbox adds it after 5 minutes; it runs
every 15 minutes)". This means the next scheduled run after the five-minute wait, normally 5–20 minutes with working services.
The NW Inbox leaves a split or otherwise unwritable capture list for the app and records the reason in its log. Older captures
without delivery data are marked sent only with identity evidence; an unmarked manual copy needs review. `confidential:` captures
still stay on the device that made them.

## Past Brain Dumps for What now? (Nov 4)

The phone does the finding; Claude only thinks. When he taps What now?, the app:

1. lists every Google Doc whose name starts with "Brain Dump" (Drive API), newest first, up to 100;
2. reads each one through the Docs API, only when Drive says it changed since the copy kept on this device (`__nw_dump_hist`, in `NW-DEVICE-CACHE`);
3. leaves out work lines: a paragraph that starts with `work:` or names VINE, ASMP, STARR or RTI (the plain word "work" is not enough);
4. scores every remaining paragraph by how many of his words (4+ letters, stop words dropped, first 5 letters compared) it shares, best first;
5. sends Claude the best matches, up to 80 lines and about 14,000 characters, as "Older Brain Dump lines that match (context only)".

All matching, in any month, happens on the phone with no Claude tokens. Nothing from the old docs is saved to the database. If Google isn't signed in, the Docs API is off, or the phone is offline, What now? still answers and says "Past Brain Dumps not used: …".
