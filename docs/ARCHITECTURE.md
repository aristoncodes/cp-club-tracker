# ARCHITECTURE — OOPS.Grind

## Overview

```
 Android app (Expo) ─┐                         ┌─ Expo Push API ─► phones
                     ├─► Cloudflare Worker ────┤
 Website (Worker) ───┘    (API + 1 cron/min)   ├─ Codeforces API (small calls)
                               │  ▲            └─ GitHub API (dispatch participation)
                               ▼  │ POST /ingest/* (shared secret)
                          Cloudflare D1        │
                                         GitHub Actions (jobs/)
                                   CF contest list, CodeChef, AtCoder,
                                   LeetCode adapters
```

- The **Worker** owns the database, the API and everything time-critical: reminders, RSVP pushes, starting verification.
- **GitHub Actions** do every large download or HTML scrape and post compact JSON to the Worker. They never touch D1 directly.

Everything runs on free tiers. Cloudflare Workers Free gives 100k requests/day, 10 ms CPU per invocation, 50 subrequests and 5 cron triggers. D1 Free gives 5 GB, 5M reads and 100k writes per day.

## Dependencies

| Package | Allowed |
|---|---|
| root | `typescript` (dev) |
| `shared` | `vitest` (dev) |
| `api` | `hono`, `jose`, `wrangler` (dev), `vitest` (dev), `@types/node` (dev) |
| `web` | `react`, `react-dom`, `react-router-dom`, `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `@react-oauth/google`, `@types/react` (dev), `@types/react-dom` (dev) |
| `app` | `react`, `react-native`, `expo`, `expo-router`, `expo-notifications`, `expo-task-manager`, `expo-device`, `expo-auth-session`, `expo-secure-store`, `expo-updates`, `expo-font`, `expo-constants`, `expo-linking`, `react-native-screens`, `react-native-safe-area-context`, `@expo/metro-runtime`, `@expo/log-box`, `react-native-svg`, `@expo-google-fonts/inter`, `@expo-google-fonts/space-grotesk`, `@expo-google-fonts/jetbrains-mono`, `@expo/vector-icons`, `@types/react` (dev) |
| `jobs` | `cheerio`, `tsx`, `@types/node` (dev), `vitest` (dev) |

Ask before adding anything else.

## Files

Target shape. Don't add files beyond this without a reason from `CLAUDE.md`.

```
shared/  scoring.ts  contests.ts  time.ts  types.ts  rating-color.ts  cf.ts  batch.ts  reasons.ts  *.test.ts
api/     migrations/  wrangler.toml  seed.dev.sql
         src/index.ts      Hono app, mounts routes, exports fetch + scheduled
         src/auth.ts       session JWT, requireUser/requireAdmin
         src/accounts.ts   /auth/* routes: Google sign-in, username rules, onboarding rules
         src/routes.ts     student routes
         src/admin.ts      admin routes
         src/ingest.ts     /ingest/* routes
         src/cron.ts       per-minute dispatcher
         src/records.ts    writing solves and contest results, used by cron and ingest
         src/cf.ts         Codeforces API client (user.status, user.info), used only by cf-queue.ts
         src/push.ts       push sender for Expo and web
         src/web-push.ts   RFC 8291 encryption and VAPID for web push
web/     wrangler.toml  src/main.tsx  src/api.ts  src/ui.tsx  src/pages/*.tsx  src/index.css  vite.config.ts
         public/sw.js  public/manifest.webmanifest  public/icon-*.png
app/     index.ts (registers the background task before any screen)
         app/(tabs)/*.tsx  app/user/[id].tsx  app/reason.tsx  app/onboarding.tsx  app/login.tsx  app/+native-intent.ts
         lib/api.ts  lib/push.ts  lib/ui.tsx  lib/profile-view.tsx  theme.ts
jobs/    lib.ts (fetch with UA + delay, ingest poster)
         adapters/{cf,cc,atcoder,leetcode}.ts
         sync-contests.ts  sync-solves.ts  backfill.ts  participation.ts
         fixtures/  (saved responses for tests)
```

## Data model (`api/migrations/`)

`0000_baseline.sql` is the schema that production already has, with `IF NOT EXISTS`, so it does nothing there. Every change is a new file, applied with `wrangler d1 migrations apply`.

```sql
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  batch_year INTEGER,                        -- year the student joined; shown as 1st to 4th year
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student','admin')),
  active INTEGER NOT NULL DEFAULT 1,
  cf_rating INTEGER,                         -- NULL = unrated
  created_at INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'student',      -- 'student', 'coach' or 'alumni' (0014); see trackedMember in records.ts
  username TEXT,                             -- lowercase; unique index, case-insensitive
  username_changes INTEGER NOT NULL DEFAULT 0,
  onboarding_step TEXT NOT NULL DEFAULT 'about', -- 'done' once the onboarding page is finished
  notify_hour INTEGER NOT NULL DEFAULT 1,
  notify_rsvp INTEGER NOT NULL DEFAULT 1,
  notify_result INTEGER NOT NULL DEFAULT 1,
  notify_streak INTEGER NOT NULL DEFAULT 0,
  notify_meals INTEGER NOT NULL DEFAULT 1,
  cf_rating_history TEXT                     -- JSON [{ at, rating, contestId, delta }], refreshed with solve sync
);

CREATE TABLE push_tokens (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('expo','web'))
);

CREATE TABLE handles (
  user_id INTEGER NOT NULL REFERENCES users(id),
  platform TEXT NOT NULL,
  handle TEXT NOT NULL,
  approved_at INTEGER,                       -- NULL = not approved; solves before this don't score
  broken INTEGER NOT NULL DEFAULT 0,         -- platform says the handle doesn't exist
  synced_at INTEGER,                         -- last club-virtual read of this handle (0022); nothing else writes it any more
  -- last_seen_submission (0022): Codeforces submissions read up to this time (stops before one still being judged); NULL = never fetched
  rating INTEGER,                            -- cc/atcoder/leetcode only, shown on profiles (0015); never used for scoring
  PRIMARY KEY (user_id, platform),
  UNIQUE (platform, handle)
);

CREATE TABLE contests (
  id INTEGER PRIMARY KEY,
  platform TEXT NOT NULL CHECK (platform IN ('cf','cc')),
  external_id TEXT NOT NULL,                 -- CF contest id / CC contest code
  alt_external_id TEXT,                      -- parallel CF Div. 1 round, checked too
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  counts INTEGER NOT NULL DEFAULT 1,
  stage INTEGER NOT NULL DEFAULT 0,          -- 0 new, 1 reminded, 2 rsvp sent, 3 verify requested, 4 verified
  UNIQUE (platform, external_id)
);

CREATE TABLE attendance (
  contest_id INTEGER NOT NULL REFERENCES contests(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  rsvp TEXT CHECK (rsvp IN ('yes','no')),
  status TEXT CHECK (status IN ('present','absent')),
  reason_type TEXT CHECK (reason_type IN ('exams','travel','illness','clash','forgot','other')),
  reason_text TEXT,
  PRIMARY KEY (contest_id, user_id)
);

CREATE TABLE problems (
  platform TEXT NOT NULL,
  problem_id TEXT NOT NULL,                  -- cf: "1900C", cc: code, etc.
  name TEXT,
  rating INTEGER,                            -- platform's own difficulty (leetcode: Easy/Medium/Hard)
  tags TEXT,                                 -- JSON array of strings
  url TEXT,
  PRIMARY KEY (platform, problem_id)
);

CREATE TABLE solves (
  user_id INTEGER NOT NULL REFERENCES users(id),
  platform TEXT NOT NULL,
  problem_id TEXT NOT NULL,
  solved_at INTEGER NOT NULL,
  live INTEGER NOT NULL DEFAULT 0,
  rp INTEGER NOT NULL,                       -- Codeforces-equivalent rating at insert
  points REAL NOT NULL,
  PRIMARY KEY (user_id, platform, problem_id)
);
CREATE INDEX solves_by_time ON solves (solved_at);
CREATE INDEX solves_by_user_time ON solves (user_id, solved_at);
```

- `INSERT OR IGNORE` into `solves` guarantees that only the first accepted submission counts.
- Submissions with `solved_at` before the handle's `approved_at` are stored with `points = 0`, on every path into `solves`. They count as history for profiles (activity, streak, top tags) and never for the leaderboard, feed, challenge or flags, which all filter on `points > 0`. A re-solve of a problem already in history doesn't score, because only the first accepted submission counts.
- Points are computed once at insert, using the student's rating at that moment, and never recomputed.

## Scoring (`shared/scoring.ts`)

```
points = round1( 10 × (Rp / 1000)² × m × b )
m      = clamp(1 + (Rp − Ru) / 400, 0.5, 2)
b      = 1.5 if solved live in a contest (on cf: CONTESTANT or OUT_OF_COMPETITION), else 1
Ru     = student's CF rating, or 1200 if unrated
```

Rp is the Codeforces-equivalent rating of the problem. The conversion is a constant table in `scoring.ts`; changing it is a code change, and only affects new solves.

| Platform | Rp |
|---|---|
| cf | problem rating; unrated → 1200 |
| cc | difficulty − 200; missing → 1200 |
| atcoder | estimated difficulty + 400, floored at 800; missing → 1200 |
| leetcode | Easy 1000, Medium 1300, Hard 1600 |

## Contest rules (`shared/contests.ts`)

- `countsForAttendance(platform, name)`:
  - **cf:** true if the name contains `Div. 2`, `Div. 3`, `Div. 4` or `Educational` (`Div. 1 + Div. 2` contains `Div. 2`), unless it also contains `Kotlin Heroes`, `April Fools`, `Testing Round` or `Q#`.
  - **cc:** true if the name starts with `Starters`.
- **Parallel CF rounds:** in `sync-contests`, a CF Div. 1 round whose `start_at` equals that of a counted Div. 2 round is stored as that round's `alt_external_id`, not as its own row.
- **Non-counted contests** are still stored, with `counts = 0`, so an admin can tick them on. `counts` is set only on insert, so re-syncing never overwrites an admin's choice.

## Time (`shared/time.ts`)

- `IST_OFFSET = 19800`.
- `periodStart(period, now)` returns the unix second of IST midnight today, IST Monday 00:00 this week, or IST 1st 00:00 this month.
- `formatIST(ts)` returns e.g. "Wed, 4 Nov · 8:00 PM".

## Worker cron: one trigger, `* * * * *` (`api/src/cron.ts`)

The contest steps make no Codeforces calls. Other Codeforces calls in a run are 2 s apart, and each run finishes well under 10 ms CPU. "Participants" below means active users, students and admins alike, with an approved handle on the contest's platform.

1. **Reminder:** for counted contests with `stage = 0` and `start_at − 3600 ≤ now < start_at − 300`, send the T−60 push to all participants and set `stage = 1`. A contest first seen inside T−5 skips this and gets only the RSVP push.
2. **RSVP:** for counted contests with `stage ≤ 1` and `now ≥ start_at − 300` (and `now < start_at`):
   - create `attendance` rows for every participant (`INSERT OR IGNORE`),
   - send the RSVP push (category `rsvp`, data `{ contestId }`),
   - set `stage = 2`.

   If the window was missed, still create the rows and skip to verify.
3. **Verify**, for counted contests with `stage < 3` and `now ≥ end_at + 900`: POST to GitHub `actions/workflows/participation.yml/dispatches` with inputs `platform`, `contest`, `alt`, `start` and `end`, and set `stage = 3`. The Action posts to `/ingest/participation`, which marks attendance (handles it lists as present → `present`, everyone else → `absent`), keeps any RSVP reason, sends result pushes (below) and sets `stage = 4`. A contest still at `stage = 3` is dispatched again every hour, up to 24 hours after `end_at + 900`. Codeforces no longer allows filtered `contest.standings` calls, and one call per student doesn't fit the Worker's 50 subrequests, so this runs in `jobs/`.
4. **Codeforces solves.** Runs last in every minute's cron, inside the Codeforces queue (`api/src/cf-queue.ts`), stopping after 16 handles or 48 s, 2 s apart. The handles are walked in id order, 16 a minute, from the last handle visited (kept in `sync_state.marker` of the `cf` row, one small write a minute, so a minute reads only its own slice, about 35 rows), so 100 members take about 7 minutes a pass and a handle the budget cut off is still next in line. A handle's first fetch (`last_seen_submission` NULL) reads its rating and `user.status?handle=…&from=1&count=50`; later fetches read `count=10` and only send solves newer than `last_seen_submission`. That column is the newest submission read, or one second before the oldest still being judged (no verdict or `TESTING`), so a verdict that lands later is read next visit; a visit with nothing new runs no solve queries. `handles` is written only when that time moves; rating history is read on a first fetch and on about one visit in 8, and written only when it changed. Keep `verdict = 'OK'`, upsert `problems`, and insert solves with `live = participantType is CONTESTANT or OUT_OF_COMPETITION`.
   `cf_rating_history` refreshes from `user.rating` once an hour per handle.
5. **Daily at 18:30 UTC (00:00 IST):** refresh `cf_rating` for all students with one `user.info?handles=…` call.
6. **Daily at 15:30 UTC (21:00 IST):** streak reminder to users with `notify_streak = 1`, a streak of at least 1 and no solve today.
   **At 03:30, 07:30, 11:30 and 15:30 UTC (9 AM, 1 PM, 5 PM, 9 PM IST):** meal-time push to users with `notify_meals = 1`, lines from `api/src/meal-pushes.ts`, chosen by IST day number. People the 15:30 streak reminder goes to skip dinner's line.
7. **GitHub jobs:** because GitHub's own schedules proved unreliable, the Worker dispatches `sync-solves.yml` every 5 minutes (one matrix job per platform, each with its own concurrency group, so each platform keeps at most one run and one queued) and `sync-contests.yml` every 6 hours.

8. **Health check:** `health.yml` runs on GitHub's own schedule at 01:00 UTC and is also dispatched by the Worker at 00:30 UTC, so one still fires if the other fails. `jobs/health.ts` reads `GET /api/ingest/health` and recent GitHub runs. Any problem fails the run, and GitHub's failure email is the alert. It covers: a stalled Codeforces fetch, no solves on a platform with 5+ students for 14 days, no upcoming contests, attendance unfinished 6 hours after a contest, broken handles, push errors from Expo in the last 24 hours (other than `DeviceNotRegistered`, stored in `push_errors`), and late or failing jobs. When a handle is first marked broken, its owner gets one push asking them to update it. Scraper fetches retry once on a dropped connection. Task 59 adds: more than 70,000 D1 rows written yesterday (read from the Cloudflare GraphQL Analytics API, skipped with a printed note when `CF_API_TOKEN` or `CF_ACCOUNT_ID` is unset), any cron minute in the last day with no `cron_runs` row (a run cut off for CPU), a `cc`, `atcoder` or `leetcode` lane with members whose `last_run_at` is over 10 minutes old (Codeforces keeps its 30-minute pass check), and more than 50 `push_queue` rows older than 5 minutes.

Every push checks its own preference column: reminder `notify_hour`, RSVP `notify_rsvp`, results `notify_result`, streak `notify_streak`, meal-time `notify_meals`.

**Result pushes:**
- present → "Marked present for X".
- absent with no `reason_type` → "You missed X. Why?" with data `{ contestId, screen: 'reason' }`.

**Push sending (`push.ts`):**
- **Expo:** batch up to 100 messages per request to `https://exp.host/--/api/v2/push/send`. Delete tokens that come back as `DeviceNotRegistered`.
- **Web:** `push_tokens.token` holds the browser's subscription as JSON. Send one encrypted request per subscription. Delete subscriptions that return 404 or 410. A tap opens `url` if the push has one, otherwise `/me`, where iPhone users answer RSVPs and give reasons.

## API (`/api/*`, JSON)

Auth: `Authorization: Bearer <session JWT>`. The session is an HS256 JWT with `{ sub: userId, role }`, signed with `SESSION_SECRET`, valid for 30 days.

Saved copies (`KEPT_PAGES` in `api/src/index.ts`): a successful GET of a per-member page answers `Cache-Control: private, max-age=60` (leaderboard, challenge, recap, badges, current season, profiles, Learn ladders, topics, problems, picks and plan) or `max-age=30` (feed, announcements, search, upcoming and past contests, Practice potd, upsolves, goal and assignments, rival, bookmarks, upsolve goals, point notices, note); every other response says `no-store`, so live screens (auth, `/me` with handle verification, duels, contest check-ins and attendance, virtuals) and admin pages are never kept. The website's service worker (`web/public/sw.js`) reuses a kept answer for max-age, then shows it while it fetches a fresh one (stale-while-revalidate); `api()` in `web/src/api.ts` sends `cache: 'no-cache'` so the browser's HTTP cache never answers, and drops every saved copy after any write, on sign-out and on a browser refresh. The app's `api()` (`app/lib/api.ts`) keeps the same answers in memory for max-age (at most 100), dropped after any write, on sign-out and on pull-to-refresh (`refresh`).

| Method | Path | Role | Notes |
|---|---|---|---|
| POST | /auth/google | none | `{ idToken }`. Verified with `jose` against Google's keys (audience = web + Android client ids). Creates the user on first sign-in; role `admin` if the email is in `ADMIN_EMAILS`. Returns `{ token, user }` |
| GET | /auth/username-available?u= | none | `{ available, error? }`: rules, reserved list and uniqueness |
| GET | /me | student | User (including `username`, `usernameChangesLeft`, `onboardingStep`, notification preferences), handles with approval state, contests with pending reasons, solve streak. The website reuses the answer across page changes for 60 s and fetches it again after any write |
| PUT | /me | student | `{ name, batchYear, kind?, username? }`. `kind` is `student` (needs `batchYear`), `coach` or `alumni` (no year). `username` only during onboarding, and it doesn't use up the one change |
| POST | /me/onboarding | student | Marks onboarding done. Needs a username, a year and Codeforces and CodeChef handles (admins may skip handles) |
| PATCH | /me/username | student | `{ username }`. 409 if taken, 403 if the one change is used |
| PATCH | /me/notifications | student | Any of `{ notifyHour, notifyRsvp, notifyResult, notifyStreak }` |
| PUT | /me/handles/:platform | student | `{ handle }`. A different handle clears `approved_at` and any verification in progress, and goes back to `waiting`. AtCoder and LeetCode are approved at once. 409 if the handle is taken |
| POST | /me/handles/:platform/verify/start | student | `cf`/`cc`: picks a random problem (`cf`: rating 800) into `verify_problem` and sets `verify_started_at`. `/me` returns the problem and `verifyDeadline` |
| POST | /me/handles/:platform/verify | student | `cf`: reads the last 20 submissions and approves on a `COMPILATION_ERROR` on `verify_problem` within `verify_minutes` of the start, else 400. `cc`: dispatches `verify-handle.yml` and returns `{ result: 'checking' }`; the app polls `/me`. Approving dispatches `backfill.yml` |
| POST | /me/push-token | student | `{ token, kind }` |
| POST | /me/delete-request | student | `{ reason }` (up to 500 characters) into `deletion_requests`; pushes every admin. `/me` returns `deletionRequestedAt` |
| GET | /contests/upcoming | student | Next 10 counted contests + my RSVP and length, plus how many said yes out of how many can take part. Counts only, never who |
| GET | /contests/past?before= | student | 20 past counted contests with my status, RSVP and reason |
| POST | /contests/:id/rsvp | student | `{ going: boolean, reasonType?, reasonText? }`; a reason is required when `going` is false. Accepted until the contest reaches `stage = 4`, then 409 |
| POST | /contests/:id/reason | student | `{ reasonType, reasonText? }`. Only allowed when my status is `absent` |
| GET | /leaderboard?period=day\|week\|month&batch=&platform= | student | `[{ rank, userId, name, batchYear, cfHandle, cfRating, points, solves, hardest }]`. `hardest` is the highest `solves.rp` in the period; `moved` is the rank change against the previous period of the same length, or null. Only users with a solve in the period; equal points share a rank |
| GET | /leaderboard/extras?period=&platform= | student | `{ years, climbers, toughest }`: points per batch, top 3 rank gains, 3 highest-rated solves. All from `solves`, with no rank-history table |
| GET | /challenge | student | `{ solved, mine, target, minRating }`; target and rating are constants in `shared/` |
| GET | /feed?before= | student | 30 latest solves with problem info. Clients poll it every minute while the feed is open |
| GET | /users/:id | student | `:id` is a user id or a username (usernames always have a letter). The website shows `/u/<username>` in the address bar. Profile, @username, period stats, total solves, streak, top and weak tags, heatmap counts, rating history, recent scored solves. `attendance` and `contests` only for your own profile or an admin |
| GET | /admin/attendance?from&to&platform&batch | admin | `{ contests, students, cells }`; the web builds the CSV |
| PATCH | /admin/contests/:id | admin | `{ counts }` |
| GET | /admin/students | admin | Students + handles + approval state |
| PATCH | /admin/handles/:userId/:platform | admin | `{ approved }`. `true` sets `approved_at` to now if unset; `false` clears it. Approving clears `last_seen_submission`, so the handle's next visit is a first fetch, and dispatches `backfill.yml` for 6 months of history on any platform |
| PATCH | /admin/users/:id | admin | `{ role?, active?, username? }` |
| POST | /admin/admins | admin | `{ email }`. Promotes the user, or inserts a `users` row with `role = 'admin'` and an empty name, filled in at first sign-in |
| GET | /admin/flags | admin | Users with > 30 solves in one IST day in the last 30 days, and handles with `broken = 1` |
| POST | /ingest/contests | secret | `[{ platform, externalId, altExternalId?, name, url, startAt, endAt, counts }]`, upserted; `counts` applies only on insert |
| POST | /ingest/ratings | secret | `[{ platform, handle, rating }]` from the nightly `sync-problemset`; sets `handles.rating` |
| POST | /ingest/solves | secret | `[{ platform, handle, problemId, name?, rating?, tags?, url?, solvedAt, live }]`. The Worker maps handle → user, computes points and inserts with `OR IGNORE` |
| POST | /ingest/participation | secret | `{ platform, externalId, presentHandles: string[], brokenHandles?: string[] }` |
| GET | /ingest/handles?platform=&due= | secret | Approved handles for the adapters to fetch. `due=1`: only members with a solve or a newly approved handle in the last 7 days, plus everyone when the lane's daily pass is due (`sync_state.pass_started_at` over a day old) |
| POST | /ingest/synced | secret | `{ platform }`: one `sync_state` write per run: `last_run_at`, and `pass_started_at` if the daily pass was due |
| POST | /ingest/verify | secret | `{ handle, wrongAnswers: [{ problemCode, at }] }`: approves the waiting CodeChef handle if one is on its `verify_problem` within the window (±60 s, as CodeChef times are to the minute) |

- Ingest routes check `X-Ingest-Secret` against `INGEST_SECRET`.
- Batches are processed with `D1.batch()`.

## Jobs (GitHub Actions, `jobs/`)

Every adapter exports pure functions: `fetchX(...)` for network and `parseX(raw)` for parsing. Parsers are tested on saved fixtures. One adapter failing logs an error and doesn't stop the others.

| Script | When | Does |
|---|---|---|
| `sync-contests.ts` | Every 6 hours, dispatched by the Worker | CF `contest.list?gym=false` (future contests only) + CodeChef upcoming contests → apply `countsForAttendance` and parallel-round merge → `/ingest/contests` |
| `health.ts` | Daily | Fails the run with a list of problems if anything looks wrong |
| `sync-solves.ts` | Every 5 minutes, dispatched by the Worker; matrix of `cc`, `leetcode`, `atcoder` in parallel | Accepted submissions from the last 48 hours for the platform's due handles (`/ingest/handles?due=1`) → `/ingest/solves`, one post per handle, then `/ingest/synced` once. A handle that failed is retried next run if active, otherwise in the next daily pass. Codeforces is left to the Worker |
| `verify-handle.ts` | `workflow_dispatch` (input `handle`) | CodeChef blocks Cloudflare, so this reads the handle's recent submissions and posts the wrong answers (verdict `wrong answer`) to `/ingest/verify` |
| `backfill.ts` | `workflow_dispatch` (inputs `platform`, `handle`) | On approval: up to 6 months of accepted submissions → `/ingest/solves`, 50 at a time. Codeforces and AtCoder give full history; CodeChef gives about the last page and LeetCode the last 20 |
| `participation.ts` | `workflow_dispatch` (inputs `platform`, `contest`, `alt`, `start`, `end`) | **cf:** `contest.status?contestId=…&handle=…` for each handle, and for `alt`; any submission with participantType `CONTESTANT` or `OUT_OF_COMPETITION` → present. A handle Codeforces says doesn't exist is reported in `brokenHandles`. **cc:** each handle's recent submissions; any submission linked to the contest or one of its divisions (`START263`, `START263A`…) with a time inside the contest → present. Any other failure stops the run without posting, so nobody is wrongly marked absent → `/ingest/participation` |

**Platform notes:**
- **Codeforces:** official API, 1 call per 2 s. Filtered `contest.standings` is rejected for non-admins; use `contest.status` with `handle`.
- **CodeChef:** no official API. One request per 7 s, measured: 1 per second is blocked at the 11th request and 1 per 4 s at the 12th, with a Cloudflare challenge page instead of JSON. `readCodeChef` waits 60 s and retries once; if it's still blocked it throws, so `participation.ts` posts nothing rather than marking people absent, and the hourly dispatch tries again. Use `/api/list/contests/all`, `/recent/user` (JSON wrapping an HTML table), `/api/contests/<code>` and `/api/contests/<code>/problems/<problem>`. `/api/rankings` isn't usable. Expect changes; keep parsing in `adapters/cc.ts` only.
- **AtCoder:** AtCoder Problems API for submissions (`from_second`), difficulty estimates, problem names and contest times. A solve is live if it falls inside its contest, for contests up to a day long. Be polite: one request per second.
- **LeetCode:** unofficial GraphQL `recentAcSubmissionList` (about the last 20) plus `question` difficulty. Solves are never live.

**GitHub secrets:** `API_URL`, `INGEST_SECRET`, `EXPO_TOKEN`, `CF_API_TOKEN` (read access to Account Analytics) and `CF_ACCOUNT_ID` (both only for the health check's D1 writes count; the database id comes from `api/wrangler.toml`).
**Worker secrets:** `SESSION_SECRET`, `INGEST_SECRET`, `ADMIN_EMAILS`, `GOOGLE_CLIENT_IDS`, `GITHUB_TOKEN` (fine-grained, Actions write on this repo only), `GITHUB_REPO`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`.
**Worker var:** `WEB_ORIGIN` in `wrangler.toml`, used for CORS and as the VAPID subject.

## App notifications (`app/lib/push.ts`)

- At startup, register category `rsvp` with two actions:
  - `yes`: buttonTitle "Yes", `opensAppToForeground: false`.
  - `no`: buttonTitle "No", with `textInput` (placeholder "Why not?") and `opensAppToForeground: false`.
- Handle responses in a background notification task (`expo-task-manager` via `Notifications.registerTaskAsync`). The handler calls `/contests/:id/rsvp`. A No with typed text uses `reasonType: 'other'`. A No with no text calls nothing and posts a local notification, "Tap to give a reason", which opens the Reason screen; that screen sends the reason to `/contests/:id/rsvp` with `going: false`.
- If background handling proves unreliable on test devices, switch both actions to `opensAppToForeground: true` and handle them in `useLastNotificationResponse`. Document the switch in this file.
- A push with `screen: 'reason'` opens `/reason?contestId=…`. A push with `url` opens that page.
- Google sign-in uses `expo-auth-session` with PKCE and the redirect `com.cpclub.tracker:/oauthredirect`.
- Android channel `contests`, importance HIGH.

## Distribution

- **Android:** the `build-apk` workflow runs the EAS `preview` profile locally on GitHub Actions, avoiding Expo's free queue, and publishes the APK as a GitHub Release. The website's `/download` links to the latest release. JS updates go over the air via `expo-updates` (EAS Update).
- **Web:** `vite build`, deployed as a static-assets Worker (`web/wrangler.toml`), because new Cloudflare Pages projects are now Workers. The API Worker has its own `workers.dev` domain, with CORS for the website's origin. Don't run `wrangler pages project create` from `api/`: it deploys that folder as a second Worker, cron included.

## Add-ons

Rules are in `PRD.md` (§9–§11) and screens in `DESIGN.md`. This section is the design for them. No new dependencies. Each block of schema below becomes one migration file, written and tested locally in its task, and shown for approval before it touches production. Numbers are fixed now so tasks can be built in parallel: 0021 push queue, 0022 sync state, 0023 cron runs, 0024 coach, 0025 record, 0026 upsolve goals, 0027 learn, 0028 assignments, 0029 divisions. Nothing has reached production yet, so a gap while a number is unbuilt is fine locally.

### New files

```
shared/  upsolve.ts  duel.ts  potd.ts  goal.ts  badges.ts  virtual.ts  app-version.ts  *.test.ts
api/     migrations/0004_announcements.sql … 0012_virtuals.sql
         src/announcements.ts  src/practice.ts  src/rivals.ts  src/badges.ts  src/duels.ts  src/recap.ts  src/virtuals.ts  src/digest.ts
         src/cf-queue.ts       the queue: the only place Worker code starts a Codeforces call
jobs/    sync-problemset.ts    problemset refresh + full history import
app/     app/(tabs)/practice.tsx  app/(tabs)/duels.tsx  app/announcements.tsx  app/badges.tsx  app/recap.tsx
         app/duel/new.tsx  app/duel/[id].tsx  app/virtual/[id].tsx
         lib/update-card.tsx  lib/practice-cards.tsx  lib/duel-cards.tsx  lib/badge-tile.tsx  lib/feed-panel.tsx
web/     src/pages/{practice,duels,duel,badges,recap,virtual,admin-tools}.tsx
.github/workflows/sync-problemset.yml
```

Feed moved from an app tab to `app/lib/feed-panel.tsx`, shown inside Board. Notification paths such as `/duel/5`, `/practice` and `/announcements` are the same on app and web.

### Schema

```sql
-- Announcements
CREATE TABLE announcements (
  id INTEGER PRIMARY KEY,
  author_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL CHECK (audience IN ('all','batch','admins')),
  batch_year INTEGER,                        -- for 'batch': the chosen year of study, converted when sending
  link TEXT,
  send_at INTEGER NOT NULL,
  sent_at INTEGER,                           -- NULL = still scheduled
  pinned INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE users ADD COLUMN inbox_seen_at INTEGER NOT NULL DEFAULT 0; -- unread and "seen by N of M" both compare this with sent_at

-- Upsolves. "Done" is never stored: it's a join on solves, so a practice solve completes the item with no extra write.
CREATE TABLE upsolves (
  user_id INTEGER NOT NULL REFERENCES users(id),
  contest_id INTEGER NOT NULL REFERENCES contests(id),
  problem_id TEXT NOT NULL,
  alt_problem_id TEXT,                       -- the same problem in a parallel Div. 1 round
  PRIMARY KEY (user_id, contest_id, problem_id)
) WITHOUT ROWID;
ALTER TABLE contests ADD COLUMN upsolve_pushes INTEGER NOT NULL DEFAULT 0; -- 0, 1 or 2 reminders sent

-- Problem of the day
ALTER TABLE problems ADD COLUMN contest_at INTEGER; -- round's start; NULL = not eligible for picks
CREATE TABLE cf_rounds (                     -- finished rounds, so a virtual can be looked up without a Codeforces call in the request
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  duration INTEGER NOT NULL
);
CREATE INDEX problems_pick ON problems (platform, rating, contest_at);
CREATE TABLE cf_history (                    -- every problem a member has ever solved on Codeforces
  user_id INTEGER NOT NULL REFERENCES users(id),
  problem_id TEXT NOT NULL,
  PRIMARY KEY (user_id, problem_id)
) WITHOUT ROWID;
ALTER TABLE handles ADD COLUMN history_imported_at INTEGER;
CREATE TABLE potd (
  day INTEGER NOT NULL,                      -- istDay
  band INTEGER NOT NULL,                     -- the band's lower edge; 0 for under 1200
  problem_id TEXT NOT NULL,
  PRIMARY KEY (day, band)
) WITHOUT ROWID;
CREATE TABLE potd_reveals (
  user_id INTEGER NOT NULL REFERENCES users(id),
  day INTEGER NOT NULL,
  revealed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;
ALTER TABLE solves ADD COLUMN potd_bonus INTEGER NOT NULL DEFAULT 0; -- already included in points; > 0 marks a problem-of-the-day solve

-- Weekly goal
CREATE TABLE goals (
  user_id INTEGER NOT NULL REFERENCES users(id),
  week_start INTEGER NOT NULL,               -- periodStart('week')
  target INTEGER NOT NULL CHECK (target IN (3,5,7,10)),
  min_rating INTEGER NOT NULL CHECK (min_rating IN (1000,1200,1300,1400)),
  PRIMARY KEY (user_id, week_start)
) WITHOUT ROWID;

-- Rivals
ALTER TABLE users ADD COLUMN rival_id INTEGER REFERENCES users(id);
ALTER TABLE users ADD COLUMN rival_ahead INTEGER NOT NULL DEFAULT 0;  -- last seen state, so a push fires only on a change
ALTER TABLE users ADD COLUMN rival_pushed_day INTEGER;                -- istDay of the last "passed you"

-- Badges
CREATE TABLE badges (
  user_id INTEGER NOT NULL REFERENCES users(id),
  badge TEXT NOT NULL,
  earned_at INTEGER NOT NULL,
  seen_at INTEGER,                           -- NULL = celebration still to show
  PRIMARY KEY (user_id, badge)               -- this is what makes each badge once-only
) WITHOUT ROWID;

-- Duels
ALTER TABLE users ADD COLUMN duel_rating INTEGER NOT NULL DEFAULT 1200;
CREATE TABLE duels (
  id INTEGER PRIMARY KEY,
  challenger_id INTEGER NOT NULL REFERENCES users(id),
  opponent_id INTEGER NOT NULL REFERENCES users(id),
  rating_min INTEGER NOT NULL,
  rating_max INTEGER NOT NULL,
  minutes INTEGER NOT NULL CHECK (minutes IN (30,45,60)),
  status TEXT NOT NULL CHECK (status IN ('invited','queued','live','judging','won','draw','declined','expired')),
  created_at INTEGER NOT NULL,
  problem_id TEXT,
  start_at INTEGER,                          -- S
  end_at INTEGER,                            -- E
  winner_id INTEGER REFERENCES users(id),
  winning_submission_id INTEGER,
  winning_time INTEGER,                      -- creationTimeSeconds − S
  gave_up_id INTEGER REFERENCES users(id),
  gave_up_at INTEGER,
  check_requested_at INTEGER,                -- "check now"; picked up by the queue
  last_check_at INTEGER,
  last_check_ok INTEGER NOT NULL DEFAULT 1,  -- 0 shows "Checking…"
  player_status TEXT,                        -- JSON for the status rows
  challenger_delta INTEGER,
  opponent_delta INTEGER
);
CREATE INDEX duels_by_status ON duels (status, start_at);

-- Club virtuals. Each virtual is also a contests row, so RSVP, reminders and the attendance grid need no second copy.
ALTER TABLE contests ADD COLUMN kind TEXT NOT NULL DEFAULT 'round' CHECK (kind IN ('round','virtual')); -- external_id is 'v<cfId>-<start>', so it can't clash with the real round
CREATE TABLE virtual_contests (
  contest_id INTEGER PRIMARY KEY REFERENCES contests(id),
  cf_contest_id INTEGER NOT NULL,
  problems TEXT NOT NULL                     -- JSON [{ index, name }]
);
CREATE TABLE virtual_results (               -- a row exists only for someone who started within 15 minutes
  contest_id INTEGER NOT NULL REFERENCES contests(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  started_at INTEGER NOT NULL,
  results TEXT NOT NULL,                     -- JSON { [index]: { solvedAt?, wrong } }
  PRIMARY KEY (contest_id, user_id)
) WITHOUT ROWID;

-- Notifications
ALTER TABLE users ADD COLUMN notify_practice INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify_rival INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify_badges INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify_recap INTEGER NOT NULL DEFAULT 1;
CREATE TABLE push_log (                      -- event-driven pushes only; scheduled ones fire once per tick by design
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  minute INTEGER NOT NULL,
  PRIMARY KEY (user_id, type, minute)
) WITHOUT ROWID;
```

`duels` also has `rating_gap` (the loser's rating minus the winner's, for Giant slayer) and `finished_at`; `users` also has `badges_checked`, which is 0 only for members who were here when badges launched, so their first check is silent. The recap and digest have no tables; they are computed from existing data when read.

### Pure functions (`shared/`)

```ts
upsolveTarget(contestType, n, rating, divisionPercentile?): number // PRD table, clamped to 2…n
contestType(name): 'div4' | 'div3' | 'div2' | 'educational' | 'div1+2' | 'global' | 'starters' | null
divisionFor(rating, override): 1 | 2 | 3 | 4                       // override wins; unrated → 4
practiceActive(solvesLast30Days, threshold): boolean               // not users.active
potdChain(own): Division[]                                         // own, then up to 1
potdChainBonus(problemDivision, own, chainDivisionsToday): boolean // j == own, or j + 1 already counted today
potdMultiplier(revealedBeforeSolve): 1.5 | 1
bonusExtras(normal, { potd, assignment }): { potd, assignment }    // extra = normal x (m - 1), 1 decimal; only the biggest applies, a tie goes to potd
decideDuel({ start, end, problem, a, b, now, gaveUp? }): { status: 'live' | 'checking' | 'judging' | 'won' | 'draw', winner?, submissionId?, time? }
duelRange(difficulty, ratingA, ratingB): { min, max }
elo(rA, rB, outcome): { a, b }
appVersionAction(current, latest, min): 'none' | 'optional' | 'required'
goalLocked(now): boolean; goalSuggestion(weeklyAverage): number
earnedBadges(stats): BadgeId[]; reachedNewColour(ratings): boolean
virtualStart(submissions, cfContestId, clubStart): number | null
applySubmissions(previous, submissions, cfContestId, startedAt); rankVirtual(rows)
```

`decideDuel` takes more than the five arguments first planned, because its tests need them: `problem` (only the duel problem counts), `a` / `b` as `null` when Codeforces didn't answer (returns `checking`, never a decision) and `gaveUp` as `{ player, at }` (an Accepted by that player before `at` still counts; otherwise the other player wins). Elo is applied once, in the same `D1.batch` that moves a duel to a final status, guarded by `WHERE status IN ('live','judging')`.

### Codeforces call queue (`api/src/cf-queue.ts`)

The hard limit is 30 calls a minute. Each cron run has a 48 s budget at 2 s a call, so 24 calls. Module state doesn't reach across isolates, so the only safe gap is having one caller: **only the cron run calls Codeforces from the Worker.** Request handlers record what they want and return.

Before every call, the run picks the most urgent work by reading D1:

1. **Duels:** any `live` or `judging` duel with a requested check (cooldown of 20 s), an automatic check due (60 s since the last), or `now ≥ end_at` with no check since. A check is 2 `contest.status` calls, one per player.
2. **Club virtuals in progress:** every approved handle during the first 15 minutes, then only those with a `virtual_results` row, each at most once per 2 minutes. These are `user.status?count=10` reads, so they also count as that handle's solve sync. `contest.standings` with any parameter is refused, so it can't be used here.
3. **Solve sync:** the existing oldest-first loop gets whatever is left.

Consequences:

- "Check now" returns straight away and the client polls `GET /duels/:id` every 5 s. A check normally starts within seconds, or up to about 12 s if no run is active.
- Approving a handle stops calling Codeforces in the request. It already clears `last_seen_submission`, so the handle's next visit is a first fetch.
- At the 10-duel cap, automatic checks take 20 of the 24 calls, so "check now" has little room and solve sync stops until duels end. A live duel lasts at most 75 minutes. The health check's 30-minute "stalled fetch" alert may fire in that rare case.
- 10 duels during the first 15 minutes of a virtual won't fit. Duels stay on time and standings can run late.

**Actions** run from a different IP, so they keep their own 2 s gap and aren't counted against the Worker's budget. `sync-solves` doesn't read Codeforces; the Worker's queue does.

| Source | Calls per minute at 50 handles |
|---|---|
| Live duel, automatic | 2 per duel (20 at the cap) |
| "Check now" | Up to 4 more per duel, when there's room |
| Virtual, first 15 min | About 25 |
| Virtual, after that | About half the number of participants |
| Solve sync | Whatever is left, up to 24 |
| Rating history | About 1 on average |

### D1 write budget

The limit is 100k rows written a day, and handle syncing already uses about 35k. The first problemset load is about 25k writes and full histories perhaps 30–60k, so `sync-problemset` loads the problemset first and stops each history run at 20k rows, continuing the next day. Check D1's usage page before the first run.

### Worker cron additions (`api/src/cron.ts`)

All IST times below are daily unless noted, and fire through `isDailyTick`.

| When | Step |
|---|---|
| Every minute | Send due announcements; expire invites older than 10 minutes; start `queued` duels when a slot is free; move finished virtuals on; run the badge sweep slice if due; process the queue above |
| Every 5 minutes | Rival check: push on a change to "rival ahead this week", at most once a day |
| 00:00 | After the rating refresh, pick each division's problem for the new day with one SQL statement per division (`pickPotd`): a CP Ladder problem on `cf` or `atcoder` with `est_rating` inside `POTD_RANGES[division]`, not solved (in `solves`, or `cf_history` for `cf`) by anyone in the division, and not a problem of the day in the last 90 days |
| 03:00–03:29 IST | Nightly badge sweep, one thirtieth of members a minute (`id % 30`); clear old `push_log` rows; on Mondays, award last week's #1 |
| 08:00 | Problem-of-the-day push (`notify_practice`) |
| Every 5 minutes | Upsolve reminders at end + 2 days and + 6 days (`notify_practice`), using `contests.upsolve_pushes` |
| Sunday 21:00 | Recap push (`notify_recap`); those people skip dinner's line |
| 22:00 | Dispatch `sync-problemset.yml` |

Picks run in the Worker, not an Action, because GitHub's timing is unreliable and the work is only SQL. The health check also reports a day with no problem picked.

**Upsolve lists** are generated when `/ingest/participation` finishes a Codeforces contest. `participation.ts` already reads each handle's contest submissions, so it also posts the round's problems and each handle's in-contest solves. The list comes from `problemset.problems`, falling back to the unparameterised `contest.standings?contestId=<id>` if the round isn't listed yet. The rating at contest time is read in SQL from `cf_rating_history`, so the Worker doesn't parse 50 JSON histories. `insertSolves` also writes `cf_history` and applies the problem-of-the-day bonus.

**Virtual attendance:** a virtual with `counts = 0` still gets reminders and RSVPs but no attendance result. With `counts = 1`, it finishes through `finishContest` using the handles in `virtual_results`, with no GitHub dispatch.

### API additions

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | /app-version | none | `{ latest, min, url, notes }` from `wrangler.toml` vars |
| GET | /announcements | student | Inbox for my audience and my own messages (`personal`), plus `unread` and `pinned` |
| POST | /announcements/seen | student | Sets `inbox_seen_at` |
| GET, POST | /admin/announcements | admin | List with seen counts; create |
| PATCH, DELETE | /admin/announcements/:id | admin | PATCH sets or clears the pin; DELETE cancels one still scheduled |
| GET | /practice/potd | student | My current problem in the chain (the first unsolved one from my division up), `solvedBefore` (the divisions already solved today), N of M in my division, the multiplier still available, next time, 7-day strip, my division's members' status. Tags only if revealed or solved |
| POST | /practice/potd/reveal | student | Body `{ division }`, one of my chain; saved once per (member, day, division) with `INSERT OR IGNORE` |
| PATCH | /admin/students/:id/division | admin | `{ division: 1-4 \| null }`; null clears it back to Auto; through `adminWrite` |
| GET | /practice/upsolves | student | Lists grouped by contest, with done state |
| GET, PUT | /practice/goal | student | Current goal, progress and suggestion; 409 from Thursday |
| PUT | /me/rival | student | `{ userId }`; any time |
| DELETE | /me/rival | student | Clears the rival at any time |
| GET | /me/rival | student | This week's side-by-side |
| GET | /me/note | student | The coordinators' note to me, or `null` |
| GET | /badges?user= | student | All 12 with earned date or progress |
| POST | /badges/seen | student | Marks celebrations as shown |
| GET | /duels | student | Hub: my rating and record, invites, live now, recent, board |
| GET | /duels/opponents?q= | student | Selectable members with approved CF handles |
| POST | /duels | student | Create invite; 409 past 3 open invites |
| GET | /duels/:id | student | State; the problem is hidden from spectators until the end |
| POST | /duels/:id/accept, /decline | student | Opponent only. Accept picks the problem, or queues past 10 live |
| POST | /duels/:id/check | student | Player only; records a request. Never calls Codeforces |
| POST | /duels/:id/give-up | student | Player only; records it, and the next check decides |
| GET | /recap?week= | student | My 3 pages |
| GET, POST | /admin/virtuals | admin | List; create from a contest id and start |
| GET | /admin/virtuals/lookup?contestId= | admin | Name, length and problem count, read from `cf_rounds` and `problems` |
| GET | /virtuals/:contestId/standings | student | Club-only table |
| GET | /admin/digest | admin | The last 7 days, for Admin → Digest |
| POST | /ingest/problemset | secret | `{ rounds, problems }`, up to 500 of each, with `json_each` upserts that write only changed rows |
| GET | /ingest/history-missing | secret | Handles with no `history_imported_at` |
| POST | /ingest/cf-history | secret | `{ handle, problemIds, done }` |

`/ingest/participation` gains optional `problems` and `solved`. `/feed` becomes solves plus finished duels. `/contests/upcoming` and `/contests/past` include virtuals. `PATCH /me/notifications` accepts `notifyPractice`, `notifyRival`, `notifyBadges` and `notifyRecap`.

### Jobs

| Script | When | Does |
|---|---|---|
| `sync-problemset.ts` | Daily, dispatched by the Worker | `problemset.problems` + `contest.list` → drop special rounds and non-`PROGRAMMING` problems, set `contest_at`, keep finished rounds → `/ingest/problemset` in chunks. Then full `user.status` for handles missing history → `/ingest/cf-history`, stopping at 20k rows |

### App and web

- **Over the air:** everything uses existing native modules. Check on open and on foreground with `Updates.checkForUpdateAsync` and `fetchUpdateAsync`, then show the card from `isUpdatePending`. The version and notes shown come from `extra.release` in `app/app.json`, so update those before publishing. `checkAutomatically: NEVER` isn't set, because it would need a new APK and members shouldn't have to reinstall. Because `runtimeVersion` follows the app version, a version bump stops over-the-air updates reaching older APKs, so those phones must first get an update containing the install prompt.
- **Notifications:** a new `duel` category with `duel_accept` and `duel_decline` actions, set up through the same JS calls as `rsvp`. The response handler opens a push's `data.path`.
- **Web toast:** on focus, fetch `/index.html` with `no-store` and compare its script name with the running one. No build changes.

## Admin redesign

Rules are in `PRD.md` (§14) and looks in `DESIGN.md` (§13). No new dependencies. Admin is web only.

### Schema (`api/migrations/0013_admin.sql`)

The migration is the truth for columns. `attendance` and `contests` are rebuilt, because SQLite can't change a CHECK. `contests` is recreated under its own name with `defer_foreign_keys` on: putting its rows back is what clears the violations the DROP leaves on its child tables, and a rename doesn't.

- **"Counts" stays `handles.approved_at IS NOT NULL`.** `handles.status` adds Waiting and Rejected for display, and every write sets both together.
- **`users.active` stays the test for "active".** `deactivated_at` records when.
- **Attendance words stay** `present` / `absent` / `excused`. Absent with no `reason_type` is the "?" cell. `manual = 1` means the automatic run must not touch the row. `exam_week_id` marks entries an exam week excused, so deleting it reverts only those.
- **Other-site and in-person contests** use `platform = 'other'`. `source` says how attendance is read. Participants for `platform = 'other'` are all active members.
- **Voiding** moves `solves.points` into `solves.voided_points` and sets points to 0. Every board already filters on `points > 0`, so nothing else changes and undo restores the exact value.
- **Adjusting** adds a `point_adjustments` row. Board queries add active adjustments dated inside the period.
- **`settings`** holds `value`, plus `pending_value` and `pending_from` for a change saved today, so today keeps the old value.

### Audit helper (`api/src/admin-write.ts`)

```ts
adminWrite(c, { area, action, target, before, after }, statements): Promise<D1Result[]>
```

Runs the statements and one `audit_log` insert in a single `D1.batch`, so a write can't happen without its log row. It's the only way admin routes write. A bulk action writes one row per thing changed: Approve all, one per handle; Rules, one per key. Cron jobs aren't admin writes and aren't logged.

### Settings (`api/src/settings.ts`)

`getSettings(db)` reads the table, with defaults from one object in `shared/settings.ts`, the only place those numbers exist. `effectiveValue` picks `pending_value` once `pending_from` has passed, so no job is needed to apply a change. `solvePoints`, `potdMultiplier` and `practiceActive` take their values as arguments. The per-minute cron reads settings once per run.

### API (`/api/admin/*`)

All need an admin session, validate input and write through `adminWrite`.

| Method | Path | Notes |
|---|---|---|
| GET | /badges | Sidebar counts: inbox, waiting handles, at-risk, open flags |
| GET | /overview | KPIs, inbox, trend, at-risk preview, upcoming RSVP splits |
| GET | /members | Table; the page filters it |
| GET, PUT | /members/:id, /members/:id/notes | Drawer data; notes (a changed, non-empty note pushes to the member) |
| GET | /students | Cards with handles; the page filters them |
| PATCH | /handles/:userId/:platform | `{ status }`: approve, reject or back to waiting |
| DELETE | /users/:id | Deletes a non-admin member and every row that is theirs (duels included; `member_of_month` and others' `rival_id` set to NULL), logged. 409 if foreign keys from admin history block it |
| POST | /deletion-requests/:userId/dismiss | Drops the request, logged |
| PATCH | /users/:id | `{ active?, username?, role? }`; role refuses yourself, the last admin and `ADMIN_EMAILS` |
| GET, POST | /admins | List; add by email, 404 "No account with this email" |
| GET | /audit?area=&before= | 50 per page |
| GET | /at-risk | Flagged, hiding snoozed and exam-week members |
| POST | /at-risk/:userId/snooze, /at-risk/:userId/nudge, /at-risk/nudge-all | Nudge returns 409 inside the limit; nudge-all skips those people |
| GET | /attendance | Existing grid, plus manual, note and mandatory |
| PATCH | /attendance/:contestId/:userId | `{ status, note? }`; sets `manual = 1` |
| GET, POST | /exam-weeks, /exam-weeks/preview | Preview returns N, M and K |
| PATCH, DELETE | /exam-weeks/:id | Delete reverts only non-manual entries |
| GET, POST | /contests | Upcoming and past; add custom |
| PATCH | /contests/:id | `{ counts?, mandatory? }` |
| GET, POST | /sessions | List; create, announce |
| GET, PUT | /sessions/:id/checkins, /sessions/:id/checkins/:userId | List; `{ here }` toggles present |
| GET | /engagement?batch= | Reads `stats_daily` |
| GET | /fairness | Open flags and history |
| POST | /fairness/:id/clear, /undo-clear, /adjust, /void | Adjust and void need a reason, and notify the member |
| POST | /fairness/adjustments/:id/undo | Restores points exactly |
| GET, POST | /seasons | List with the live board; start new. `startAt` must be an IST midnight (400 otherwise), since boards add up whole days |
| PATCH, POST | /member-of-month/:month, /member-of-month/:month/announce | Override the draft; announce |
| GET | /reports?from=&to=&sections=, /reports.csv | CSV is generated by the Worker |
| GET, PUT | /rules | PUT stores pending values |

Member routes added: `POST /contests/:id/took-part`, `GET /seasons/current`, `GET /me/point-notices`, `GET /badges/extra`, and `period=season` on `/leaderboard`.

### Cron additions (`api/src/admin-jobs.ts`)

| When (IST) | Job |
|---|---|
| 00:00 | Freeze a season ending today |
| 01:00 | At-risk |
| 01:01 | Fairness |
| 01:02 | `stats_daily` |
| 1st, 02:00 | Member of the month draft |
| Every minute | Session reminders; T−3h for mandatory contests |

Contest pushes, POTD and upsolve reminders leave out members in an active exam week.

**Staying under the CPU limit:** each job is `INSERT … SELECT` run inside D1, so the Worker parses almost no rows. Jobs run in separate minutes, and those minutes skip the Codeforces queue so the costs don't add up. Anything needing JS takes a slice of members per minute, as the badge sweep does. Test 10 measures `cpuTime` on a separate free staging Worker seeded with 50 members and 90 days of solves, because local runs don't enforce the limit.

## Redesign

Rules are in `PRD.md` and looks in `DESIGN.md`. No new dependencies. Each block of schema below becomes one migration file, written and tested locally in its task, and shown for approval before it touches production. Numbers are fixed now so tasks can be built in parallel: 0021 push queue, 0022 sync state, 0023 cron runs, 0024 coach, 0025 record, 0026 upsolve goals, 0027 learn, 0028 assignments, 0029 divisions. 0030 plans. 0031 read indexes. 0032 membership. Nothing has reached production yet, so a gap while a number is unbuilt is fine locally.

```sql
-- push queue (0021, task 57). push_errors already exists (0003) and is reused
CREATE TABLE push_queue (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('expo','web')), token TEXT NOT NULL,
  payload TEXT NOT NULL, not_before INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0);
CREATE INDEX push_queue_due ON push_queue (not_before);

-- fewer sync writes (0022, task 58; built). The solves (user_id, solved_at) index is solves_by_user_time (0020). 0031 adds `sync_state.marker`, where the Codeforces walk keeps its place
CREATE TABLE sync_state (lane TEXT PRIMARY KEY, pass_started_at INTEGER, last_run_at INTEGER);
ALTER TABLE handles ADD COLUMN last_seen_submission INTEGER;

-- cron slices (0023, task 59)
CREATE TABLE cron_runs (minute INTEGER PRIMARY KEY, finished_at INTEGER NOT NULL);

-- learn (0027, tasks 63-66)
ALTER TABLE problems ADD COLUMN est_rating INTEGER;
ALTER TABLE problems ADD COLUMN confidence TEXT;      -- 'official' | 'high' | 'medium' | 'low' (CP Ladder rs/rc)
ALTER TABLE problems ADD COLUMN stars INTEGER;
ALTER TABLE problems ADD COLUMN ladder INTEGER;
CREATE TABLE problem_topics (platform TEXT, problem_id TEXT, topic_id TEXT, essential INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (platform, problem_id, topic_id)) WITHOUT ROWID;
CREATE INDEX problem_topics_by_topic ON problem_topics (topic_id, essential);
CREATE TABLE bookmarks (user_id INTEGER, platform TEXT, problem_id TEXT, saved_at INTEGER,
  PRIMARY KEY (user_id, platform, problem_id)) WITHOUT ROWID;
CREATE INDEX solves_by_problem ON solves (platform, problem_id);  -- the Club column

-- coach (0024, tasks 67-68). users.role gains 'coach': the CHECK is `role IN ('student','admin')` in 0000_baseline.sql, so rebuild users the way 0013 did (PRAGMA defer_foreign_keys, users_new, copy, drop, rename). users.kind already allows 'coach' (0014)
CREATE TABLE groups (id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('all','year','ladder','custom')), rule TEXT, created_by INTEGER);
CREATE TABLE group_members (group_id INTEGER, user_id INTEGER, PRIMARY KEY (group_id, user_id)) WITHOUT ROWID;
CREATE TABLE group_handles (group_id INTEGER, cf_handle TEXT, PRIMARY KEY (group_id, cf_handle)) WITHOUT ROWID;

-- assignments (0028, tasks 69-72). due_at is the IST midnight that ends the last day (NULL = no deadline); flagged = 'group' until the coach picks a group; reminders_sent is a bitmask (1 = 2 days before, 2 = last day)
CREATE TABLE assignments (id INTEGER PRIMARY KEY, source TEXT NOT NULL DEFAULT 'cpladder', external_id TEXT NOT NULL,
  title TEXT NOT NULL, group_id INTEGER NOT NULL, due_at INTEGER, bonus INTEGER NOT NULL,
  arrived_at INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, flagged TEXT, sent_at INTEGER,
  reminders_sent INTEGER NOT NULL DEFAULT 0, last_nudge_at INTEGER, UNIQUE (source, external_id));
CREATE TABLE assignment_problems (assignment_id INTEGER, platform TEXT, problem_id TEXT, position INTEGER,
  manual INTEGER NOT NULL DEFAULT 0, added_at INTEGER NOT NULL, PRIMARY KEY (assignment_id, platform, problem_id)) WITHOUT ROWID;
CREATE TABLE cpladder_syncs (id INTEGER PRIMARY KEY, started_at INTEGER NOT NULL, finished_at INTEGER,
  ok INTEGER, summary TEXT, error TEXT);  -- summary: JSON {new, changed, unchanged, gone, problems, added}; shown on Coach > Assignments
ALTER TABLE solves ADD COLUMN assignment_bonus INTEGER NOT NULL DEFAULT 0;  -- extra points, already inside points (a decimal since 0029)
ALTER TABLE users ADD COLUMN notify_assignments INTEGER NOT NULL DEFAULT 1;
-- settings rows: assignment_bonus (0029 replaces it with assignment_multiplier), assignment_default_days, assignment_sync_minute, assignment_sync_until_minute, assignment_sync_cooldown_minutes,
-- assignment_push_delay_minutes, assignment_reminder_days, assignment_reminder_minute, assignment_stuck_percent, the four switches assignment_push / _reminders / _default_due / _home,
-- and cpladder_owner, a text row (SQLite keeps text in the REAL `value` column); no screen edits the owner, change it with SQL.

-- fewer rows read (0031). Indexes, one marker column, one cache table. Every index below is read by a query the read budget test measures
CREATE INDEX solves_scored_by_user ON solves (user_id, solved_at, points, rp, platform) WHERE points > 0;   -- leaderboard: a member's scored solves in a window, index only
CREATE INDEX solves_potd ON solves (solved_at, user_id) WHERE potd_division IS NOT NULL;                    -- admin: who solved the problem of the day this week
CREATE INDEX handles_live ON handles (platform, user_id, handle, approved_at) WHERE approved_at IS NOT NULL AND broken = 0;   -- sync queue and lane lists
CREATE INDEX handles_by_lower ON handles (platform, lower(handle), user_id, approved_at, history_imported_at) WHERE approved_at IS NOT NULL;  -- who owns a posted handle
CREATE INDEX users_by_rival ON users (rival_id) WHERE rival_id IS NOT NULL;
CREATE INDEX problem_topics_essential ON problem_topics (topic_id) WHERE essential = 1;                      -- Learn progress totals
CREATE INDEX problem_topics_essential_of ON problem_topics (platform, problem_id) WHERE essential = 1;       -- "is this problem essential"
CREATE INDEX problems_by_estimate ON problems (est_rating, platform, stars, ladder, problem_id) WHERE est_rating IS NOT NULL;  -- Problems list, problem of the day
ALTER TABLE sync_state ADD COLUMN marker TEXT;   -- cf lane: last handle visited; rivals lane: week|newest solve row|adjustments
CREATE TABLE plan_benchmarks (target INTEGER PRIMARY KEY, built_at INTEGER NOT NULL, benchmark TEXT NOT NULL);  -- My plan benchmark, once a day per target

-- membership (0032, task 89): 0 = not a member yet (everyone to start with). Only the practice tag reads it.
ALTER TABLE users ADD COLUMN club_member INTEGER NOT NULL DEFAULT 0;

-- personal inbox (0033): set = only that member sees the row in their bell (the membership welcome, inserted already sent; audience is 'all' and ignored).
-- The admin Sent list leaves these out, and deleting the member deletes them.
ALTER TABLE announcements ADD COLUMN user_id INTEGER REFERENCES users(id);

-- my plan (0030, task 88). day and rest_day: 0 = Monday ... 6 = Sunday; carried = 0, or the day the problem was moved from + 1
CREATE TABLE plans (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, week_start INTEGER NOT NULL, target INTEGER NOT NULL,
  per_day INTEGER NOT NULL, rest_day INTEGER NOT NULL, built_at INTEGER NOT NULL, UNIQUE (user_id, week_start));
CREATE TABLE plan_items (id INTEGER PRIMARY KEY, plan_id INTEGER NOT NULL, day INTEGER NOT NULL, position INTEGER NOT NULL, platform TEXT NOT NULL,
  problem_id TEXT NOT NULL, topic_id TEXT, kind TEXT NOT NULL CHECK (kind IN ('gap','warmup','assignment')), carried INTEGER NOT NULL DEFAULT 0,
  UNIQUE (plan_id, platform, problem_id));
-- settings rows: plan_per_day 3, plan_rest_day 6, plan_carry_max 2, plan_below 100, plan_above 150, plan_warmup_below 300, plan_you_below 300,
-- plan_min_members 5, plan_pink_percent 40, plan_sun_percent 70, plan_unrated 800

-- judges and the record (0025, tasks 76-81)
CREATE TABLE logged_problems (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, judge TEXT NOT NULL,
  platform TEXT, problem_id TEXT, name TEXT NOT NULL, url TEXT, solved_at INTEGER NOT NULL,
  rating INTEGER, topics TEXT, solution_url TEXT, created_at INTEGER NOT NULL, UNIQUE (user_id, judge, name));
CREATE INDEX logged_by_user ON logged_problems (user_id, solved_at);
CREATE UNIQUE INDEX logged_problem_once ON logged_problems (user_id, platform, problem_id) WHERE problem_id IS NOT NULL;
ALTER TABLE solves ADD COLUMN found TEXT;  -- 'live' | 'sync' | 'daily' | 'history'

-- upsolve goals (0026, tasks 82-84)
CREATE TABLE upsolve_goal_defaults (user_id INTEGER, contest_type TEXT, goal INTEGER NOT NULL,
  PRIMARY KEY (user_id, contest_type)) WITHOUT ROWID;
CREATE TABLE upsolve_goals (user_id INTEGER, contest_id INTEGER, goal INTEGER NOT NULL, set_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, contest_id)) WITHOUT ROWID;
ALTER TABLE upsolves ADD COLUMN added INTEGER NOT NULL DEFAULT 0;  -- 1 = added past the goal
CREATE TABLE upsolve_results (user_id INTEGER, contest_id INTEGER, goal INTEGER NOT NULL, n INTEGER NOT NULL,
  solved_in_contest INTEGER NOT NULL, PRIMARY KEY (user_id, contest_id)) WITHOUT ROWID;
```

### Divisions, practice tag and problem of the day by division (0029, tasks 86-87)

```sql
ALTER TABLE users ADD COLUMN division_override INTEGER CHECK (division_override BETWEEN 1 AND 4); -- NULL = from the Codeforces rating
INSERT INTO settings (key, value) VALUES ('inactive_solves_30d', 30), ('potd_multiplier', 1.5), ('potd_multiplier_revealed', 1), ('assignment_multiplier', 1.5);
DELETE FROM settings WHERE key IN ('potd_bonus', 'potd_bonus_revealed', 'assignment_bonus');
DROP TABLE potd; CREATE TABLE potd (day INTEGER, division INTEGER, platform TEXT, problem_id TEXT, PRIMARY KEY (day, division)) WITHOUT ROWID;
DROP TABLE potd_reveals; CREATE TABLE potd_reveals (user_id INTEGER, day INTEGER, division INTEGER, revealed_at INTEGER, PRIMARY KEY (user_id, day, division)) WITHOUT ROWID;
ALTER TABLE solves ADD COLUMN potd_division INTEGER;     -- the division of the day's problem this solve counted for in the chain; 0 = an old band-era solve
UPDATE solves SET potd_division = 0 WHERE potd_bonus > 0;
UPDATE assignments SET bonus = CASE WHEN bonus > 0 THEN 1.5 ELSE 1 END; -- `bonus` is now the multiplier
```

- **Notes:**
  - `solves.potd_bonus` and `solves.assignment_bonus` keep the *extra points* (decimals; INTEGER affinity keeps non-integral values, tested). `potd_division IS NOT NULL` is what streaks, badges and the engagement KPIs now read, because a revealed solve has an extra of 0.
  - The old band rows of `potd` and `potd_reveals` are dropped: only today's picks and reveals were ever read back. The 90-day repeat check starts from the first new pick.
  - `insertSolves` first looks up which incoming solves are already stored (by primary key, about a row each); syncs send those again and they are ignored at insert, so only the new ones go to the bonus checks, and a batch with none new skips them. It then calls `potdSolves` (which solves are in the member's unlocked chain, reading the day's picks, members' divisions, earlier chain solves and reveals in four statements), then `bonusExtras(normal, { potd, assignment })` decides which single extra is stored.
  - The Active / Inactive tag and division are returned by `/leaderboard`, `/users/:id` and `/admin/students` through `api/src/standing.ts`: one `LEFT JOIN (SELECT user_id, COUNT(*) ... GROUP BY user_id)` over `solves` in the window per list, never a count per row.
  - Learn problems share the `problems` table: a problem of the day is a row with `est_rating`, on `cf` or `atcoder`, with a name and URL.

### Shared functions (tests first)
- `shared/upsolve.ts` (exists; gains):
  - `goalFor(type, n, rating, contestGoal?, defaultGoal?, divisionPercentile?)` returns the contest goal ?? the default ?? `upsolveTarget(...)`, clamped to 1…n;
  - `upsolveItems(problems, goal, solvedNames)`;
  - `goalHit(goal, solvedInContest)` (every problem inside the goal solved in the contest);
  - `suggestRaise(results, n)`: results of one type, newest first; 3 of the last 4 hit and goal below n gives goal + 1, else null.
- `shared/judges.ts` (new): judge ids, display codes and colours, `normaliseProblemLink(url)` → `{ judge, platform?, problemId?, name? }`, `mapVjudge(oj, id)`.
- `shared/scoring.ts`: `problemRp` accepts CP Ladder's estimate; unrated daily-judge problems score 0.

### Jobs

| Script | When | Does |
|---|---|---|
| `jobs/sync-cpladder.ts` | 06:00 IST via the Worker, retried hourly until 12:00 on failure, plus Sync now | CP Ladder assignments → `/ingest/assignments` |
| `jobs/daily-judges.ts` | Daily after 03:00 IST via the Worker | CSES (signed in), SPOJ, VJudge, UVa for approved handles, one site at a time at 1 request/s → `/ingest/solves` with `found: 'daily'` |
| `jobs/sync-learn.ts` | Weekly, plus `workflow_dispatch` | CP Ladder content → static JSON in `web/public/learn/` (via a PR) and problems → `/ingest/learn` |

Workflows: `.github/workflows/{sync-cpladder,daily-judges,sync-learn}.yml`. The Worker dispatches `daily-judges.yml` at 03:40 IST (`isJudgesJobTick`), after the badge sweep's 03:00-03:29 slices. A daily-judge handle's first sync is history (`handles.history_imported_at` is set in the same batch); a VJudge solve of a problem on a judge we track is stored under that judge, so the same problem on two judges is one row (first one kept). Health allows a daily lane 26 hours. The Worker dispatches them with the existing `dispatchWorkflow` in `api/src/cron.ts`. Adapters: `jobs/adapters/{cses,spoj,vjudge,uva,cpladder}.ts`, each tested on a fixture in `jobs/fixtures/`.

**New secrets** (names only): `CSES_USER`, `CSES_PASSWORD` (GitHub Actions); `CPLADDER_TOKEN` (only if the coach provides one); `CF_API_TOKEN` (GitHub Actions, for health).

**Readers:**
- **SPOJ:** `spoj.com/users/<handle>/`, "List of solved classical problems" (no dates).
- **CSES:** `cses.fi/problemset/user/<id>/` while signed in.
- **VJudge:** the solved list per remote judge.
- **UVa:** uHunt `/api/uname2uid/<name>`, then `/api/subs-user/<uid>` (with dates).

### API additions

Route groups: `api/src/coach.ts` (`/admin/coach/*`), `api/src/learn.ts` (`/learn/*`, bookmarks), `api/src/solved.ts` (`/users/:id/solved`, `/me/solved.csv`, `/me/logged`). Upsolve-goal and member assignment routes go in the existing `api/src/practice.ts`.

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `/learn/ladders`, `/learn/topic/:id`, `/learn/content/:file`, `/learn/problems?…` | student | `ladders` = your ladder and per-topic essential solved/total; `topic` = problems with solved and saved flags, plus club finishers; `content` passes the website's `topics.json` / `resources.json` through for the app; `problems` is filtered in SQL, 30 per page. The matching ids are kept for a day per filter and sort (5 minutes for the club sort and the nobody-solved filter, which depend on solves); For you and Most important sit closest to the member's rating rounded to the nearest 100, so members share about 20 lists. The page's solved, saved, club and solvers columns are always live |
| GET | `/me/bookmarks` | student | Saved problems, newest first, with solved flags |
| PUT, DELETE | `/me/bookmarks/:platform/:problemId` | student | PUT answers 404 for a problem we don't know |
| GET | `/search?q=` | student | `{ people, problems }`; topics are matched in the browser from `topics.json` |
| GET | `/practice/assignments` | student | Open and past, with progress |
| GET | `/users/:id/solved?platform=&q=&rating=&topic=&sort=&page=` | student | Union of `solves` and `logged_problems`, 25 per page |
| GET | `/me/solved.csv?…` | student | Own list only |
| POST, PATCH, DELETE | `/me/logged(/:id)` | student | Rules in 12.3 |
| GET, PUT | `/me/upsolve-goals` | student | GET: `{ next, contests, record, suggestion, defaults }` for the Upsolves screens (queue rows stay on `/practice/upsolves`). PUT `{ type, goal \| null }` sets or clears one default (Global shares Div. 1 + 2) |
| PUT | `/contests/:id/upsolve-goal` | student | 409 after the start |
| POST | `/practice/upsolves/:contestId/:problemId/add` | student | Past-goal problem into the queue |
| GET, POST, PATCH | `/admin/coach/groups` | admin, coach | |
| GET, PATCH | `/admin/coach/assignments(/:id)` | admin, coach | Group, deadline, bonus only |
| POST | `/admin/coach/assignments/sync` | admin, coach | Dispatches the job; 429 within 10 min |
| POST | `/admin/coach/assignments/:id/nudge` | admin, coach | Once a day |
| POST | `/admin/coach/contest-designer/pick` | admin, coach | Never writes |
| POST | `/admin/coach/contest-designer/schedule` | admin, coach | `{ groupId, startAt, minutes, counts, problems }`: a designed club virtual |
| GET | `/learn/plan` | student | Reads only: this week's days with items (done flags from `solves`), contests and upsolve goals, the ring, the target and the gaps. `plan: null` means no plan this week yet and the page then calls `POST /learn/plan/build` |
| POST | `/learn/plan/build` | student | `{ perDay?, restDay?, target? }` (400 when invalid): builds the week from today, replacing today and later; keeps the last choices otherwise |
| POST | `/learn/plan/topic` | student | `{ topicId }`: adds that topic's problems to the first empty day (409 when none left) |
| POST | `/ingest/assignments`, `/ingest/learn` | secret | Writes only changed rows |

### D1 write budget at 100 members

| Writer | Rows/day |
|---|---|
| Sync bookkeeping | ~1,100 (measured, task 58) |
| Solves | ~12,300 (900 new solves at 13.7 rows each, index entries and the rebuilt `daily_points` day included; measured, read-budget step 5) |
| Push queue | ~3,000 |
| Attendance and upsolves | ~1,400 |
| Nightly admin jobs and badges | ~1,000 |
| Assignment sync | ~100 |
| Daily judges | ~300 |
| My plan (a build is about 20 items; 2 carried per member a night) | ~700 |
| **Total** | **~20,600 of 100,000** |

### D1 read budget at 100 members

The limit is 5M rows read a day; the aim is under 1M at 100 members. `api/src/read-budget.test.ts` runs a simulated day on a local D1 seeded with 100 members (15,000 solves, 6,000 problems with topics) and adds up `meta.rows_read` from every statement: all 1,440 cron minutes, the three 5-minute solve lanes with about 600 new solves, 200 member sessions (home screen for all, Learn for a third, feed and profile for a quarter) and 50 admin page loads. Run it with `pnpm --filter api exec vitest run src/read-budget.test.ts`; it prints the 25 biggest queries. Visits are evenly spaced, 4 minutes apart, by default, so nothing the isolate keeps (`memo.ts`) is reused across members: the pessimistic case. `ARRIVAL=bursts` puts them in four bursts of 50 sessions 12 seconds apart. `MEMBERS` and `SESSIONS_PER_MEMBER` change the size (defaults 100 and 2); even visits are then spaced so they fit in 15 hours. Add `--silent=false` to see the totals.

| Reader | Before `read-budget-cache`, even | After, even | Before, bursts | After, bursts | Before, 200 × 5 | After, 200 × 5 |
|---|---|---|---|---|---|---|
| Cron (rival check, Codeforces walk, problem of the day, nightly jobs) | 654,000 | 583,000 | 654,000 | 583,000 | 1,040,000 | 961,000 |
| Ingest (lane lists, handle owner lookup, badges) | 484,000 | 474,000 | 484,000 | 474,000 | 742,000 | 731,000 |
| Member and admin pages | 5,134,000 | 1,143,000 | 2,660,000 | 978,000 | 21,790,000 | 4,072,000 |
| **Total** | **6,272,000** | **2,200,000** | **3,798,000** | **2,034,000** | **23,572,000** | **5,764,000** |

The first measurement of all (task 58 and before) was 23.8M at 100 members. "200 × 5" is `MEMBERS=200 SESSIONS_PER_MEMBER=5`, even visits: 1,000 sessions in 15 hours. The test calls the API directly, so the browser and app copies (`Cache-Control: private, max-age`) are not counted; they only cut repeat loads inside a minute.

Not yet under 5M at 200 members × 5 sessions (5.76M). The test fails above 2.5M at its default size so it cannot get worse unnoticed. Biggest readers left at 200 × 5: the home screen's per-member reads (about 600 rows each for the rival card, the tag counts at about 900, the practice tag's today counts at about 740, the streak days at about 300), the ingest lanes' handle list (518k, about 600 rows a run), Learn's rating-ordered page (370k) and the admin students page (about 32,000 a load).

What was costing rows, and the rule that follows:
- **A row is read for every table row and index entry a statement visits, and for every row a window function, a materialized subquery or a GROUP BY sorter touches.** `ORDER BY` sorting alone is not counted. Look for `COUNT(*) OVER`, `ROW_NUMBER`, `WITH x AS (...)` read twice, and `GROUP BY` over a big window.
- **Look up, don't scan.** The owner of a posted handle is found by `lower(handle)` (index `handles_by_lower`); the Codeforces walk, the rival check and the Learn progress totals read a slice or an index only.
- **The rival check** keeps `week|newest solve row|adjustments` in `sync_state.marker`. A run with nothing new reads about 5 rows; a run with new solves rereads only the members who solved and the members who have them as a rival. A member picking or dropping a rival clears the marker, which makes the next run read every pair.
- **Same for everyone, read once.** `api/src/memo.ts` keeps an answer in the isolate and in the D1 `cache` table (migration `0034`), so every isolate shares it for one row read (leaderboard 60 s, previous period 10 min, Problems lists and problem totals a day). An entry is good while it was made after `since`: `now − seconds`, a fixed time, or 0 for "until a write clears it". adminWrite and the problemset, Learn and assignment ingests call `forgetAll`, which empties both; another isolate trusts its own copy for at most 60 s before looking at the table again, so a clear reaches every isolate within a minute. Values go through JSON (the previous-period ranks are an array of pairs, not a Map), and a key never holds one member's data unless the member is in the key. A miss writes one row; the 01:02 IST stats minute deletes rows older than a day. Keys starting with `problem` (Problems lists, problem totals, Learn topic totals) depend only on `problems` and `problem_topics`, so only the problemset, Learn and assignment ingests clear them (`forgetAll(db, true)`); every other clear keeps them.
- **Kept until the write that changes it** (`since` 0 unless noted): settings rows (Rules and the coach's switches go through adminWrite; pending values are applied per call, so every cron minute reads one cache row instead of the table), unfrozen seasons (admin start, midnight freeze), Learn topic totals (Learn ingest), the day's problem-of-the-day picks (`pickPotd`), group rows (coach and admin writes, the midnight rating refresh and a handle's first Codeforces fetch; also 10 minutes, since a member's own year or kind change has no clear), and the upcoming contests with their participant counts (contest ingest every 6 hours and admin writes; also an hour, and 20 are kept so contests that start meanwhile drop off; each member's RSVP and the going count stay live). Badge definitions are constants in `shared/badges.ts`, so they read nothing.
- **The past is final.** Solves dated before today stop changing once the nightly jobs are done, so answers about earlier days are kept until 04:30 IST (`PAST_FINAL_MINUTE`, `pastFinalSince` in `shared/time.ts`; the daily judges start at 03:40). A late solve for an earlier day (inactive pass, daily judges) shows after the next 04:30, inside PRD 11.2's "within a day"; a backfill (`/ingest/solves?backfill=1`) clears the cache at once, and so does every adminWrite (fairness adjustments).
  - **Daily points** (`daily_points`, migration `0035`): per member, IST day and platform, the scored solves' points, count, hardest `rp` and challenge solves (`rp` ≥ 1400). `rebuildDailyPoints` in `records.ts` rebuilds one member-day from `solves`; `insertSolves` runs it for the days of the solves it inserts (same batch), and the fairness void and its undo for the voided solves' days (inside adminWrite). The 01:02 IST stats job rebuilds yesterday for every member, so drift can't outlast a night. Boards, the weekly challenge, the recap's ranks and rivals (`/me/rival` and the rival check, which rounds both sides to 0.1) read it: a row per member-day instead of a row per solve. Every window they read starts and ends at an IST midnight (periods, today, and seasons, which must start at midnight); the season freeze and the admin Seasons board still sum `solves` from start to end, so a season's end time is free. Adjustments stay in `point_adjustments`, by time. The toughest solves still read `solves`. `read-budget.test.ts` compares the boards (each period, with year and platform filters), the challenge and rivals against the old one-query sums on its seeded day.
  - **Leaderboard:** a board is "days before today" (per member: scored points, solves, hardest, from `daily_points`; adjustments kept apart so they count for anyone who solved anywhere in the period) plus "today" (the same, kept 60 s and shared by the day, week, month and season boards), added up, then ranked with names from a 10-minute copy of the active members. The composed board is kept 60 s, so a solve shows within about 2 minutes. The previous period's ranks are final. The sidebar (`/leaderboard/extras`) uses the same parts: points per year add the parts plus that year's adjustments, the toughest solves merge each part's top 3, and climbers come from the board's `moved`.
  - **Practice tag on the board and profile:** each member's newest `inactive_solves_30d` solve times before today are kept until 04:30, and today's solve counts for 60 s; the count of times inside the last 30 days plus today's, capped, is exactly what `recentSolves` gives.
  - **Weekly challenge:** qualifying solves per member for the week's earlier days plus today (60 s), shared by everyone; `mine` is picked out of the same counts.
  - **Profile:** the week and month sums, total solves and the heatmap up to today are kept per member until 04:30; today's points, solves and adjustments are read live.
  - **Sunday recap:** this week's ranks are the week board; an earlier week's ranks are kept until 04:30, and so are the member's own numbers for it (`recap:<member>:<week>`). The streak is always live.
  - **Admin:** Reports for a range that ended before today are kept until 04:30; the overview is kept 15 minutes (adminWrite clears it); engagement reads `stats_daily`.
  - Not cached: attendance (each read is a member's own few rows or an admin page, not a measurable reader) and the digest, whose "last week" is a rolling `now − 7 days` window rather than whole days. The leaderboard's 60 s stays inside the "about 2 minutes" rule of PRD 11.2.
- **My plan's benchmark** is saved once a day per target rating (`plan_benchmarks`).
- **Still the biggest readers:** see the paragraph under the table. Next candidates: keep the ingest lane's handle list until a handle changes (adminWrite and the handle routes), and serve the home screen's per-member counts from `daily_points` instead of `solves`.

### Implementation notes

- **"Last synced" (task 58):** no handle carries a sync time any more, so health reads the lane rows of `sync_state`.
  - Codeforces: `pass_started_at` and `last_run_at` are set together each time the walk reaches the last handle (once per pass, about every 7 minutes at 100 members). Every handle was therefore visited within the time since the previous pass boundary, and `now - pass_started_at` over 30 minutes means passes are not finishing. `/ingest/health` returns it as `oldestCfSync`.
  - `cc`, `atcoder`, `leetcode`: `last_run_at` is set by every 5-minute run, and active members are read every run, so "no active member synced in 10 minutes" is `now - last_run_at > 10 min` (task 59 adds the check). `pass_started_at` is when the last daily pass over inactive members ran.
  - `handles.synced_at` is only the gate for club-virtual reads. `handles.last_seen_submission` is the newest Codeforces submission seen; NULL means a first fetch is due.
- **Measuring writes (task 58):** `api/src/sync-writes.test.ts` runs the sync on a local D1 seeded with 100 members, adds up `meta.rows_written` (index entries included) over a simulated hour and multiplies by 24, plus 900 new solves a day at the measured cost per solve.
- **Learn import:** CP Ladder `problems.json` (no `?v=` needed), and `/topics`, `/prerequisites` and `/topics/<id>` page data (575 requests at 1/s, about 10 minutes weekly). `/prerequisites` embeds `topics:[{id,t,l,c,s,r:[needed ids]}]` and `categories`; `/topics` embeds `topics:{id:{id,title,category,minRating,stars,ladder,seq,tag}}`; `/topics/<id>` embeds `resources:[…]`. Our problem ids come from `normaliseProblemLink` (judges it can't place keep CP Ladder's key and are Learn-only). **Essential** = a topic's problems at that topic's highest per-topic star (`ts`), normally 4, so every topic with problems has some; CP Ladder's own "essential problems" count is the problems with overall `st` 4. Fields `ro`, `o`, `alt`, `dv` (old rating, origin, alternate id, USACO division) are not used. `/ingest/learn` takes 100 problems per request and returns the rows D1 wrote (0 on an unchanged import). Topics with no problems are left out of progress counts. The workflow needs "Allow GitHub Actions to create pull requests" on in the repository settings.
- **Upsolve goal** is stored as a count of problems in contest page order (sub-problems like D1/D2 are separate positions). The picker shows the problem labels.
- **Push queue:** `push.ts` becomes enqueue plus `drainPushQueue`, called from `runCron`. The per-run web-push cap starts at 15 and is lowered if `wrangler tail` shows CPU over budget (web push encryption runs in the Worker). Expo rows go one request per 100. Each run keeps a subrequest budget so the minute stays under 50.
- **Health:** "D1 rows written yesterday" can't be read from D1, so `jobs/health.ts` reads it from the Cloudflare GraphQL Analytics API using the `CF_API_TOKEN` secret. CPU cut-offs are inferred from missing `cron_runs` minutes: `runCron` writes its minute row as its last step and prunes rows older than 2 days in the same batch; minutes before the first row and the last 2 minutes are not counted. Heavy-job schedule (IST, one per minute, constants in `admin-jobs.ts`): 00:00 season freeze, 00:01 plan carry-over, 01:00 at-risk, 01:01 fairness, 01:02 `stats_daily`, 02:00 member of the month (1st only), 03:00–03:29 badge sweep slices. Only at-risk, fairness and stats skip the Codeforces queue.
- **My plan (task 88):** topics, categories and prerequisites live only in the website's `topics.json`, so `api/src/plan.ts` reads it through the edge cache like `/learn/content/:file` (about 100 KB to parse, once per call) and hands the topic-to-category pairs to SQL as one JSON object (a category lookup in it reads no rows; joining the pairs as a table rereads them for every solve). Gaps are one aggregate query over the member's `solves` joined to `problem_topics`. The benchmark reads each active member's `cf_rating_history` with `json_each` for the first entry at or above the target, then counts that member's scored solves up to then; it runs only once at least `plan_min_members` members have reached the target. It is the same for everyone, so the view and the build use the copy in `plan_benchmarks` when it is under a day old and otherwise work it out and save it (a view can write one row; the benchmark is up to a day old). Nothing stores the gaps. The build is one batch (upsert the plan, delete today and later, insert the items from one `json_each`); the 00:01 IST carry-over is one `UPDATE … WHERE id IN (… ROW_NUMBER() …)` over all plans of the week.
- **Club virtual standings** read Codeforces only. A designed set's standings use one `user.status` call per participant through `cf-queue.ts` (2 s gap). A designed set is a `virtual_contests` row with `cf_contest_id` 0 and `problems` as `[{index, name, problemId}]`; everyone's clock is the club start.
- **Coach visibility** (PRD §3): a coach sees Members and Attendance for members of any group that is the target of a non-hidden assignment. `coachScope` in `api/src/coach.ts` is the one place that says so; Group rules are JSON in `groups.rule` (`{"year":1}`, `{"min":1200,"max":1399}`, `{"unrated":true}`); ladder ranges follow PRD 8.1, with L0 = unrated.
- **Assignments** (tasks 69-72): only `api/src/assignments.ts` knows the rules. `due_at` is the IST midnight ending the last day (NULL when the coach turns the 7-day default off). A new assignment goes to the built-in All members group with `flagged = 'group'`; its "New assignment" push is sent by the cron once `assignment_push_delay_minutes` have passed (not queued at ingest), to the group as it is then, so picking a group in those minutes works. Any coach edit clears the flag. Pushes take the `notify_assignments` preference. Sync now has no column: the cooldown is the last `ran assignment sync` row in `audit_log`, written before the dispatch, so a failed dispatch (502) still costs the cooldown. The four "when a new one arrives" switches are `settings` rows that the coach writes directly (value changes at once, no pending day), audited as rule changes. Needs a look counts only assignments still waiting for a group; problems that can't be checked are listed but never counted. Progress is the `DONE` join (solves, plus logged rows for `manual` problems matched by id or by link) on every read.
- **Assignment bonus and reminders** (task 71): `assignmentBonuses` is called once per `insertSolves` batch. A new scored solve gets the largest `bonus` among non-hidden assignments that contain the problem, whose group has the member now, and with `arrived_at <= solved_at < due_at` (no deadline = open-ended); it is stored in `solves.assignment_bonus` and added to `points`. A solve already stored is never changed, so an older solve ticks the problem off without a bonus and a removed problem keeps what it earned. `GET /practice/assignments` returns each visible assignment with per-problem done flags and earned bonus; open means no deadline or `due_at` in the future (a finished one stays open until its deadline). Reminders run at `assignment_reminder_minute` (20:00 IST): an assignment whose last day is `assignment_reminder_days` ahead (bit 1) or today (bit 2) claims its bit in `reminders_sent`, then pushes members with problems left who are not in a `mute_practice` exam week; changing the deadline resets the bits. Home shows the nearest open assignment with problems left in place of the next-contest card (the contest moves to the Today list) unless the Home switch is off; Learn topic pages return `assignment` for the chip; the feed adds `kind: 'assignment'` items for members who have done every problem of an assignment that arrived in the last 30 days.
- **Progress and nudge** (task 72): `GET /admin/coach/assignments/:id` returns the group's members against the problems (one boolean per problem, from the same `DONE` join), the finished / halfway / not started counts (halfway = at least one problem but not all), the problems solved by fewer than `assignment_stuck_percent` of the group (hardest first, at most 5) and the nudge preview. `POST /:id/nudge` pushes the members with nothing solved yet, with no preference check (always on), once per IST day: the claim is a conditional update of `last_nudge_at` inside `adminWrite`. Changing the deadline (Extend deadline uses the same `PATCH`) resets `reminders_sent`.
- **Daily-judge solves** score 0 until the problem has an official rating or an imported CP Ladder estimate.
- **Live-behaviour changes** the PRD and DESIGN require (code changes inside the listed task):
  - Result pushes about 20 minutes after the end instead of 15 (`VERIFY_DELAY`, task 57).
  - Mandatory T−3h copy "Must attend: … starts at 8:05 PM" (57).
  - Breakfast also gets the "already solved" and "N clubmates" lines (57).
  - Every push goes through the queue, contest pushes included, with the per-minute limit applying to all types (57).
  - Web "New version · Refresh" toast, Inter 800, and the `faint`, `info-tint` and `info` tokens (60).
  - Ratings converted to one scale on the profile, if not already built (79).
  - The CodeChef Starters top-20% fallback is actually applied (83).
