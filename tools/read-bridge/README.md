# NW Read Bridge (Apps Script)

A separate Apps Script project, "NW Read Bridge", owned by Nikhil's own Google account. Copied here from the live project on Dec 20, 2026, so the code has a home in the repo. It was written in ChatGPT.

What it does: `syncNW()` reads every document in Firestore `appdata` (read only, over REST with the script's own sign-in), and writes it to a private Drive folder as text files named `NW Chunk <hash>.txt`, plus one `NW Live Mirror INDEX.txt` that lists which chunk holds which key. Other assistants read the mirror from Drive. A chunk whose content has not changed is reused, not written again. It stops if the folder or any file in it is shared.

- `installNWSync()` adds an hourly trigger for `syncNW` (it does nothing if one exists).
- `checkNWBridge()` checks that the folder is private and the index is there.
- Script property `NW_TEXT_FOLDER_ID` holds the folder.

Known gap: chunks that are no longer listed in the index are never removed, so the folder grows over time (902 files on Dec 20, of which 525 were from the first version on Dec 2).
