# Job 11: build the design he picked

For Codex, highest level. Nikhil starts it with one line that names the design he picked (1, 2 or 3 in `design/three-ways.html`, pull request 83).

Start when no other pull request that changes `index.html` is open. Read `CLAUDE.md` first ("Screens" and "Offline" above all).

1. Build the picked design into Home in `index.html`: one step first, everything else behind it. No feature, word or record goes away; what no longer stands on Home is one tap away. The tab bar stays at eight.
2. Everything he does there today still works: the brief's taps with undo, comments and Claude's answers, "The whole line", the two questions a day and "Catch up", Pending, Wake up, the card with people to call, offline, a 390-pixel phone.
3. Tests in `scripts/dec24-app-test.js`, `scripts/dec24-brief-talk-test.js` and one new file for the new layout. `NODE_PATH=$(npm root -g) node scripts/harness.js`, then a pull request with two pictures (before and after, invented entries). Leave it open: Nikhil decides about merging.
4. Tell him in three plain lines what is different and where the old things are now.

The repo is public: invented entries only.
