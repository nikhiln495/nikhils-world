# The backend: copying the deployed rules and the AI proxy into the repo

Two parts of Nikhil's World run on Google and are **not in this repo yet**:

| What | Where it runs | What it does |
|---|---|---|
| The Firestore Security Rules | Firebase project `nikhils-world`, Firestore Database | Decide who may read and write the `appdata` collection. |
| The `anthropic` function | Google Cloud project `nikhils-world`, region `us-central1` (`https://us-central1-nikhils-world.cloudfunctions.net/anthropic`, called by `pCallClaude` in `index.html`) | The AI proxy: the app sends its Claude requests here, never to `api.anthropic.com`. |

The goal is a copy of each, **exactly as deployed**, in the repo: `firestore.rules` at the root and the function's source in
`functions/`. Nothing here changes what runs. Only Nikhil can do this: the consoles need his Google sign-in, and build
sessions are not allowed to touch the live rules or the Cloud Functions. Nobody, Claude included, should type either file from
memory; if a step below does not match what you see, stop and say what you see instead.

Total: about **20 minutes** (estimates, not timed), at a computer (the consoles are hard to use on a phone).

## Before you start (1 minute)

- Open a laptop browser signed in to the Google account that owns the Firebase project.
- Know this: **the repo may be public, and GitHub Pages serves every file in it.** Anything you put in `functions/` can be
  read by anyone at `https://nikhiln495.github.io/nikhils-world/functions/…`. (Firebase Hosting leaves `firestore.rules` and
  `functions/` out: they are in `firebase.json`'s `ignore` list since Phase 0. GitHub Pages has no such list.) Step 3 checks
  for keys before anything is committed.
- Copying these files in does **not** deploy them. The deploy on every push to `main`
  (`.github/workflows/firebase-deploy.yml`) runs `firebase deploy --only hosting`, so the rules and the function are never
  sent from the repo.

## 1. Copy the Firestore rules (4 minutes)

1. Go to `https://console.firebase.google.com/`, click the **nikhils-world** project. *(1 min)*
2. In the left menu, click **Build**, then **Firestore Database**, then the **Rules** tab at the top. *(1 min)*
   The editor shows the rules that are published now, with the date they were published above or beside it.
3. Click inside the editor, press **Ctrl+A** (Mac: **Cmd+A**), then **Ctrl+C** (Mac: **Cmd+C**). Do **not** click Publish,
   and do not type in the editor. If you changed something by accident, close the tab without publishing. *(1 min)*
4. Paste it into a plain text file on the laptop named `firestore.rules` (TextEdit: Format → Make Plain Text first;
   Windows: Notepad). Write down the published date shown in the console; it goes in the pull request. *(1 min)*

## 2. Download the `anthropic` function's source (6 minutes)

1. Go to `https://console.cloud.google.com/functions/list?project=nikhils-world`. If it says the page moved, use
   `https://console.cloud.google.com/run?project=nikhils-world` (newer functions are listed under **Cloud Run**). *(1 min)*
2. Click **anthropic** (region `us-central1`). *(1 min)*
3. Click the **Source** tab. *(1 min)*
   - If there is a **Download ZIP** (or **Download**) button: click it. The ZIP has the function's files as deployed
     (usually `index.js` and `package.json`, maybe `package-lock.json`).
   - If there is no download button but the files are listed: open each file, select all, copy, and save it on the laptop
     with the same name. Keep every file, including `package.json`.
4. Click the **Variables** (or **Variables & Secrets**, or **Edit** → **Runtime, build, connections and security**) tab and
   write down only the **names** of the environment variables and secrets the function uses (for example a name like
   `ANTHROPIC_API_KEY`). **Never copy their values.** The names go in the pull request so the repo says what the function
   needs. *(2 min)*
5. Unzip the download into a folder named `functions`. If it has a `node_modules` folder, delete that folder (it is
   installed by `npm`, not written by hand). *(1 min)*

## 3. Check for keys before anything goes in the repo (3 minutes)

Open each file in `functions/` and in `firestore.rules`, press **Ctrl+F** (Mac: **Cmd+F**) and search for each of these:
`sk-ant`, `key`, `secret`, `token`, `password`, `BEGIN PRIVATE`. *(3 min)*

- A **name** of a variable (`process.env.ANTHROPIC_API_KEY`, `defineSecret('ANTHROPIC_API_KEY')`) is fine.
- A **value** (a long random string, anything starting `sk-ant-`, a private key block) is **not**. If you find one: stop,
  do not commit, and tell the next build session "the deployed function has a key written in its source". That key would
  then need to be moved into Secret Manager and replaced at Anthropic (console.anthropic.com → API Keys) before the source
  can go in the repo. Do not paste the key into any chat.

## 4. Put both into the repo on a new branch (5 minutes)

On `https://github.com/nikhiln495/nikhils-world`:

1. Click **Add file** → **Upload files**. *(1 min)*
2. Drag in `firestore.rules` and the whole `functions` folder (drag the folder itself, so the files land under
   `functions/`). *(2 min)*
3. Under **Commit changes**, choose **Create a new branch for this commit and start a pull request**, name it
   `backend-copy`, and write in the description: the rules' published date from step 1, the date you downloaded the
   function, and the variable and secret names from step 2.4 (names only). Click **Propose changes**, then
   **Create pull request**. *(2 min)*

Do not merge it yet. The next build session reads it, checks that `firebase.json` and the deploy workflow still deploy only
Hosting, and adds a test that the copy in the repo is never deployed by accident.

## 5. Afterwards: keeping the copy true (1 minute, each time)

The copy is only right until someone changes the rules or the function in a console. Each time that happens, repeat
steps 1 to 4 (only the part that changed) on a new branch, so the repo always says what is deployed.

## Undo

Close the `backend-copy` pull request without merging and delete its branch on GitHub (**Branches** → the trash icon
next to `backend-copy`). Nothing deployed was changed by any step above.
