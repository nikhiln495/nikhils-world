# Review instructions

Failure in this repo means Nikhil loses something he entered (an entry, note, draft, capture or Brain Dump text), or text that has to stay on his device reaches Firestore, which anyone can read. Either one is always Important.

- A claim about behavior needs a file and a line as evidence.
- If a bug is part of a pattern, say so, so every case gets fixed.
- A screen may say "Saved" only when `window.storage.set` returned `'cloud'` (CLAUDE.md, Data 3).
- A test or a dry run that writes to the live Firestore, Drive, Gmail, the Ledger or the Brain Dump is Important.
- When code edits Brain Dump Doc text, check that it can't remove anything outside the capture it edits. Shortening a capture could delete a table (review of PR #48).
- When `tools/inbox/` changes, check that the dry run writes nothing live and that old saved plans are re-planned, not replayed (review of PR #47).
- When the storage layer, or anything that writes `appdata` from outside the app, changes, check it against `docs/DATA-FORMAT.md`.
- Every change has to work offline and at both addresses (nikhils-world.web.app and nikhiln495.github.io/nikhils-world/).
- Skip lockfiles, generated code and what the checks already catch: writes outside the storage layer, direct api.anthropic.com calls, forced tool_choice, keys in the repo.
- Style and naming are a Nit. Report five of those at most.
