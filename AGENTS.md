# Rules for working on Nikhil's World

The rules for this repo are in `CLAUDE.md`. Read it before changing anything; it applies to every assistant that works here.

Before you finish, run `bash scripts/check.sh` (the fast checks, about 10 seconds, no browser) and include its output. The full harness (`NODE_PATH=$(npm root -g) node scripts/harness.js`) runs in CI on every pull request.

Open a pull request and leave it open unless Nikhil explicitly authorizes merging it. Follow the **Pull requests and merges** section in `CLAUDE.md`. If he authorizes merges up front for a multipart job, merge each PR in scope after its checks pass and continue through completion without asking again.

## Review guidelines

Review against `REVIEW.md` in the repo root.
