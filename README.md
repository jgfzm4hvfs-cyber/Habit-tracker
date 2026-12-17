# Discipline OS

A habit tracker with Habits, Exercise, Train, Caffeine, and Amulet, backed by Google Sheets sync.

## Included

- Habits: daily check-offs, notes, weekly-goal charts, and a yearly history grid
- Exercise: meals, calorie/protein goals, workout sessions and PRs, body weight, and history
- Caffeine: cup logging, daily limits, and intake history
- Train: builds today's gym workout from the time available and what each muscle still needs this week
- Amulet: rewarded habits, virtual KR wallet, wishlist, and purchases
- An account menu with folder visibility, today's habits, and a separate habit editor
- Google Sign-In and Google Sheets sync, with a local cache for fast startup
- Phone-friendly forms, keyboard saves, accessible dialogs, and reduced-motion support

## Run locally

```bash
cd "/Users/michael/Desktop/Habit-tracker-main"
python3 -m http.server 4173
```

Open: `http://localhost:4173`

## Cloud sync setup

Use:

- `google-apps-script/Code.gs`
- `google-apps-script/SETUP.md`
- `cloud-config.js`

## Storage model

- Primary durable data lives in your Google Sheet through Apps Script sync.
- A browser local cache is used for quicker startup and longer sign-in continuity.

## Security before publishing

- Never commit real tokens or deployment URLs to this repo.
- Keep `cloud-config.js` as placeholders in public repos.
- If a token was previously committed, rotate it in Apps Script Script Properties.

## Amulet

The nine starter habits are available from October 12, 2026, including backdated check-offs. Newly added habits start on their creation date.

Amulet rewards completed daily habits with a personal spending allowance in Norwegian kroner. It is a virtual wallet, not real money. It includes editable rewards and schedules, completion history, 7- and 30-day rolling progress, withdrawals, a wishlist, and purchase history. Menu → Visible folders hides/restores any main tab without removing its data.

The existing local project stays at `/Users/michael/Desktop/Habit-tracker-main`. Both Codex and Claude Code should edit this same directory, one at a time. `amulet.js` owns the feature and its normalized `state.amulet` slice; `amulet.css` scopes its design. The existing `app.js` handles Google login and saves the complete state through the same Google Sheets sync. No Apps Script redeployment is needed for Amulet.

Money is stored as integer øre. The wallet is derived from its transaction ledger; a daily check-off captures the reward at that moment. Editing/removing a habit does not rewrite past earnings. Undoing a check-off reverses its original reward. Purchasing deducts its saved price once; undoing the purchase refunds it. Removing a habit archives it so earlier progress and earnings remain.

Before publishing an asset change, update the version query strings in `index.html` and `sw.js`, add new offline assets to `APP_ASSETS`, and bump `CACHE_NAME`. Stage only intended files explicitly. Keep credentials out of commits. Local changes appear on the hosted website after they are committed/pushed and GitHub Pages finishes deployment.

## Train

Train builds one gym session at a time. Pick 30–90 minutes (and optionally sore muscles), and it chooses exercises, sets, rep ranges, supersets and warm-up sets. Nothing is logged per set: **Finish workout** records the session and adds a normal session entry (with a `trainId`) to the Exercise folder, so "Days since last trained" stays current. Undo removes both.

- `train.js` owns the feature and its `state.training` slice (`minutes`, learned `pace`, today's `current` plan, finished `sessions`); `train.css` scopes its design. It reuses Amulet's dialog and button styles.
- Muscle needs come from the last 7 days: finished Train sessions count exactly (a direct set is 1, an assisting set 0.5); Exercise-folder logs count as a typical session per muscle group, shown with ≈. A lift logged on the same day as a Train session is treated as part of it.
- The builder scores each exercise by growth value per minute: weekly targets per muscle with diminishing returns, at most 8 direct sets per muscle per session, recovery (big muscles about 48 h, small ones sooner), Mike's priorities (legs, lats, side delts) and preferences from his training doc. Quads and chest start with a squat or press. Pairs never share a muscle; overhead triceps work only follows pressing or pushdowns.
- Warm-ups follow session order: the first exercise for a muscle gets the full ramp, later ones less. Weights are shown in kg when the Exercise folder has a matching logged lift, otherwise as a percentage.
- Time estimates learn from real session length when **Start** is used. Calves are deliberately not in the library.
- The folder is added once to saved data that predates it (`introducedTopTabs`); hiding it in Menu → Visible folders sticks.

## Checks

Run the money/history and sync regression checks with Node (no dependencies needed):

```bash
TZ=Europe/Oslo node tests/amulet-model.cjs
TZ=Europe/Oslo node tests/sync.cjs
node tests/startup.cjs
node tests/service-worker.cjs
node tests/core-ux.cjs
node tests/interface.cjs
TZ=Europe/Oslo node tests/train-model.cjs
TZ=Europe/Oslo node tests/train-integration.cjs
```

The checks use isolated in-memory data and never contact your Google Sheet. Phone layouts were also checked at 320, 393 and 402 pixels wide, with desktop at 1280 pixels.

## Startup

The app shows its saved state immediately and syncs with Google Sheets in the background. Only the visible tracker is rendered; other trackers render when opened. The service worker returns cached cloud configuration immediately while refreshing it for the next visit. Pending local edits stay protected during background sync. The first visit on a new device still needs to download the app.

## Shared interface

`ui.css` and `ui.js` refine navigation, forms, dialog focus and scroll behavior across all five folders. Keep new dialogs outside `.app-column`, label their headings, and use `data-dialog-dismiss` for their close button. Feature handlers own Save/Cancel and data changes. Google account entry uses Google's rendered sign-in buttons in both the banner and menu; One Tap is not used as the button action.

Wallet withdrawals now appear with wishlist purchases in Purchased and can be undone there. Undo reverses the original amount only once.
