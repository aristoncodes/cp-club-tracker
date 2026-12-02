# CODEMAP — where things are

Read this first, then open only what the task needs. Update it in the same commit when a file, route group or table is added, removed or changes job.

## Which doc to read

| Task touches | Read |
|---|---|
| Attendance, scoring or who can see what | `PRD.md` in full; `ARCHITECTURE.md → Scoring` |
| Redesign work (Learn, Coach, judges, upsolve goals, scale) | `PRD.md → Decisions` (§17), then that feature's section; `ARCHITECTURE.md → Redesign` |
| Practice, Compete or Leaderboard rules | `PRD.md` §9, §10 or §11 |
| Duel results | `PRD.md → 10.2`, all of it |
| Schema | `ARCHITECTURE.md → Data model`, `Add-ons → Schema` and `Redesign → Migrations`; `api/migrations/` is the truth |
| Endpoints | `ARCHITECTURE.md → API`, `Add-ons → API additions` and `Redesign → API additions` |
| Cron, pushes or Codeforces calls | `ARCHITECTURE.md → Worker cron`, `Add-ons → Codeforces call queue`, `Add-ons → Worker cron additions`, `Redesign → Implementation notes` |
| How a screen looks | `DESIGN.md`: Tokens (§2), Components (§6), then its screen |
| Testing a change | The matching section of `TESTING.md` |
| Admin pages | `PRD.md` §14, `DESIGN.md` §13, `ARCHITECTURE.md → Admin redesign` |
| Releasing | `SETUP.md → Releasing the add-ons` |

Current state and what's left: `PROGRESS.md`.

## shared/ (pure TS, used by every package)

| File | Holds |
|---|---|
| `scoring.ts` | `cfScaleRating` (other judges' user ratings on the CF scale, display only), `problemRp` (daily judges score only with an official rating or CP Ladder estimate), `solvePoints`, `bonusExtras` (the extra for each bonus, biggest only), challenge constants |
| `judges.ts` | `JUDGES` (name, code, tile, colour, live or daily sync), `normaliseProblemLink`, `mapVjudge`, `HANDLE_ORDER`, `HANDLE_HELP` (how to find and verify each handle, admin check) and `profileUrl`, `LOGGED_JUDGES`, `howFound`, `foundText` |
| `contests.ts` | `countsForAttendance`, `SPECIAL_CF_ROUNDS` |
| `time.ts` | IST helpers: `periodStart`, `istDay`, `istDate`, `istDateStart`, `formatIST`, `solveStreak`, `weekStrip`, `heatmapWeeks`, `pastFinalSince` (the last 04:30 IST: answers about earlier days made before it are stale) |
| `groups.ts` | `groupMembers(group, users, now, picked)`: members of a rule or custom group, computed at read time |
| `batch.ts` | Joining year ↔ year of study; Coach and Alumni (`MEMBER_CHOICES`, `isTracked`) |
| `reasons.ts` | Absence reasons, `contestResult` |
| `rating-color.ts` | `ratingColor` |
| `cf.ts` | `CfSubmission`, `cfSolves`, `isLiveSubmission` |
| `types.ts` | Platform and ingest types, `HealthReport` |
| `upsolve.ts` | `contestType`, `upsolveTarget`, `TRACKED_TYPES`, `goalFor`, `goalLabels`, `goalHit`, `suggestRaise`, `upsolveItems`, `upsolveReminderDue` |
| `divisions.ts` | `DIVISION_CUTOFFS`, `divisionFor(rating, override)`, `divisionLabel`, `practiceStatus`, `PRACTICE_LABELS` (the Not a member yet / Active / Inactive tag), `PRACTICE_WINDOW_DAYS` |
| `potd.ts` | `POTD_RANGES`, `POTD_PLATFORMS`, `potdChain`, `potdChainBonus` (the chain rule), `potdMultiplier` |
| `goal.ts` | `goalLocked`, `goalSuggestion`, choices |
| `badges.ts` | The 12 `BADGES`, `earnedBadges` |
| `duel.ts` | `decideDuel`, `playerStatus`, `duelRange`, `elo`, `duelCheckDue`, duel view types and text |
| `virtual.ts` | `virtualStart`, `applySubmissions`, `designedStart`, `applyDesigned`, `rankVirtual` |
| `designer.ts` | Contest designer `PRESETS` (rating range per slot), `SOLVED_BY`, `solvedByFrom` |
| `app-version.ts` | `appVersionAction` |
| `settings.ts` | `SETTING_DEFAULTS`, `effectiveValue` |
| `learn.ts` | `LADDERS`, `ladderFor`, `forYou` (the Problems range), `topicState`, `ladderSummary`, `ratingLabel`, Learn content types |
| `plan.ts` | My plan rules: `RANKS`, `nextTarget`, `benchmarkFor` (median, fixed-table fallback), `gapRows` and colours, `readyTopics`, `pickProblems`, `buildWeek`, `freeDay` |

## api/src/ (Cloudflare Worker; mounted in `index.ts`)

| File | Routes | Also holds |
|---|---|---|
| `index.ts` | `/health`, `/app-version`, mounts everything | Exports `fetch` and `scheduled` |
| `auth.ts` | | `requireUser`, `requireStaff` (coach pages and GET members/attendance for coaches, admin for the rest of `/admin/*`), `USER_COLUMNS`, `Bindings` |
| `accounts.ts` | `/auth/*` | Username and onboarding rules |
| `routes.ts` | `/me*`, `/contests/*`, `/leaderboard*`, `/challenge`, `/feed`, `/search`, `/users/:id` | `withRanks`, `biggestClimbers`, `duelFeedText`, `weekRanks` (recap); boards are past days plus today (`boardPart`, `periodParts`, `addUp`), `recentCounts` (the practice tag) |
| `admin.ts` | `/admin/` badges, students (with division and practice tag), `PATCH students/:id/division`, `PATCH students/:id/member`, handles, users, admins, audit | |
| `standing.ts` | | `recentSolves` (a member's solves in the window, counted only up to the Active threshold), `standing` (division and practice tag for a row; the tag needs `users.club_member`) |
| `ingest.ts` | `/ingest/*` (secret) | Health report; `/handles` and `/synced` read and write `sync_state`; `/broken` marks a handle the site doesn't know |
| `learn.ts` | `/learn/*` (content pass-through of the website's static JSON, `ladders` progress, `topic/:id`, `problems`, `picks`), `/me/bookmarks*` | Progress is computed from solves on every call; Problems filters, sort and paging are one SQL query (`problemFilter`), and the `picks` counts reuse it |
| `announcements.ts` | `/announcements`, `/admin/announcements` | `sendDueAnnouncements`, `welcomeInsert` (the membership welcome in one member's bell) |
| `practice.ts` | `/practice/*` (potd, upsolves, goal), `/me/upsolve-goals`, `/contests/:id/upsolve-goal` | `createUpsolves` (uses `goalFor`, records `upsolve_results`), `pickPotd` (one pick per division), `potdSolves` (the unlocked chain), reminders |
| `rivals.ts` | `/me/rival` | `checkRivals` |
| `badges.ts` | `/badges` | `checkBadges`, `sweepBadges`, `badgeStats` |
| `duels.ts` | `/duels/*` | `checkNextDuel`, `duelHousekeeping` |
| `recap.ts` | `/recap` | `sendRecapPush` |
| `virtuals.ts` | `/virtuals`, `/admin/virtuals` | `nextVirtualRead`, `recordVirtual` (`cf_contest_id` 0 means a designed set), `finishVirtual` |
| `contest-designer.ts` | `/admin/coach/contest-designer` (`pick` never writes, `schedule`) | |
| `digest.ts` | `/admin/digest` | |
| `coach.ts` | `/admin/coach/groups` (list, create, edit custom groups) | `loadGroups`; `coachScope`: the members a coach may see (null for admins) |
| `admin-club.ts` | `/admin/` overview, members, at-risk, attendance, exam-weeks, contests, sessions | |
| `admin-engage.ts` | `/admin/` engagement, fairness, seasons, member-of-month, reports, rules | |
| `admin-jobs.ts` | | Nightly plan carry-over (00:01 IST), at-risk, fairness, stats; member of the month; the heavy-job minute schedule (`SWEEP_*`, 03:40 IST is the daily judges dispatch); season freeze; session reminders; `inExamWeek` |
| `admin-write.ts` | | `adminWrite`: the only way admin routes write |
| `settings.ts` | | `getSettings` |
| `memo.ts` | | `remember(db, key, since, now, produce)`, `forgetAll(db)`: answers that are the same for every member, kept in the isolate (trusted for 60 s) and in the D1 `cache` table shared by every isolate; good while made after `since` (leaderboard, Problems lists, problem totals, settings, seasons, groups, upcoming contests, problem of the day, topic totals). `forgetAll(db)` keeps `problem*` keys; `forgetAll(db, true)` (problem imports) clears them too. Never put one member's data under a shared key |
| `solved.ts` | `/users/:id/solved`, `/me/solved.csv`, `/me/logged` | The record: solves and logged problems as one list |
| `plan.ts` | `/learn/plan` (GET only reads; `POST /build`, `POST /topic`) | `carryOver` (00:01 IST), gaps and benchmark in SQL (`json_each` over `cf_rating_history`) |
| `assignments.ts` | `/ingest/assignments` (mounted in `ingest.ts`), `/admin/coach/assignments` (list with sync status and Needs a look, `PATCH` group, deadline and bonus, `PUT switches`, `POST sync`, `GET count`, `GET :id` progress grid, `POST :id/nudge`), `/practice/assignments` (a member's open and past assignments with progress) | `DONE` (the join that says what is done: solves, and logged rows for `manual` problems; progress is never stored), `doneCounts`, `assignmentBonuses` (used by `insertSolves`), `topicAssignment` (Learn chip), `openAssignmentIds` (Problems "In my assignment"), `finishedAssignments` (feed), `sendAssignmentReminders`, `ingestAssignments` (writes only changed rows, records `cpladder_syncs`), `sendNewAssignmentPushes`, `assignmentSyncDue` (06:00 IST sync and its hourly retry) |
| `cron.ts` | | `runCron` (per-minute dispatcher, writes `cron_runs` last), `contestAction`, tick checks, `dispatchWorkflow`, streak and meal pushes |
| `verify.ts` | | `startVerify` (random problem), `verifyHandle` (Codeforces check, CodeChef dispatch), `finishCcVerify`, `approveHandle` |
| `cf-queue.ts` | | `runCfQueue`: the only starter of Worker Codeforces calls; walks handles from the cursor in `sync_state.marker`, writes the pass times once per pass; `refreshRatings` |
| `cf.ts` | | Codeforces client with the 2 s gap |
| `records.ts` | | `rebuildDailyPoints` (one member-day of `daily_points` from `solves`), `rebuildDailyPointsDay` (everyone, nightly), `insertSolves` (points, the one biggest potd or assignment extra, history; daily judges: `via` finds the handle's owner, ratings and estimates come from `problems`, first sync is history), `finishContest`, `createAttendanceRows` |
| `push.ts` | | `pushUsers` (preference and per-minute limit; enqueues into `push_queue`), `drainPushQueue` (called from `runCron`) |
| `web-push.ts` | | RFC 8291 encryption, VAPID |
| `meal-pushes.ts` | | Meal lines and timing |

Migrations: `0000` baseline, `0001` accounts, `0002` meals, `0003` push errors, `0004` announcements + `push_log`, `0005` upsolves, `0006` problem of the day + `cf_history`, `0007` goals, `0008` rivals, `0009` badges, `0010` duels, `0011` recap switch, `0012` virtuals, `0013` admin redesign, `0014` member kind (coach, alumni), `0015` handle rating (CodeChef, AtCoder, LeetCode), `0016` handle verify code, `0017` verify by a failed submission (drops the code), `0018` deletion requests, `0019` rival any time (drops `rival_set_at`), `0020` solves by user and time index, `0021` push queue, `0022` sync state (`sync_state`, `handles.last_seen_submission`), `0023` cron runs (`cron_runs`, one row per finished minute), `0024` coach (users rebuilt for the `coach` role; `groups`, `group_members`, `group_handles` and the built-in groups), `0025` record (`logged_problems`, `solves.found`, `logged_per_day`), `0026` upsolve goals (`upsolve_goal_defaults`, `upsolve_goals`, `upsolves.added`, `upsolve_results`), `0027` learn (problem estimates, `problem_topics`, `bookmarks`, `solves_by_problem`), `0028` assignments (`assignments`, `assignment_problems`, `cpladder_syncs`, `solves.assignment_bonus`, `users.notify_assignments`, assignment settings), `0029` divisions (`users.division_override`, `potd` and `potd_reveals` rebuilt per division, `solves.potd_division`, `inactive_solves_30d`, the POTD and assignment multipliers replace the flat bonuses), `0030` plans (`plans`, `plan_items`, `plan_*` settings), `0031` read indexes (eight indexes, `sync_state.marker`, `plan_benchmarks`), `0032` membership (`users.club_member`), `0033` personal inbox (`announcements.user_id`: one member's bell, used for the membership welcome), `0034` shared cache (`cache`: key, time, JSON value; see `memo.ts`; rows older than a day are pruned at 01:02 IST), `0035` daily points (`daily_points`: per member, IST day and platform; boards, challenge, recap ranks and rivals read it; filled from `solves`).

Tests: pure logic sits next to each file as `*.test.ts`. `read-budget.test.ts` simulates a day for 100 members on local D1 and fails above 2,500,000 rows read (the aim is 1,000,000; `MEMBERS` and `SESSIONS_PER_MEMBER` change the size); `sync-writes.test.ts` does the same for rows written. `admin.integration.test.ts` runs the real Worker on a throwaway local D1, and adds about 2 minutes to `pnpm -r test`.

## jobs/ (GitHub Actions; `.github/workflows/` has one file per script)

| File | Does |
|---|---|
| `lib.ts` | `politeFetch`, ingest helpers, `healthProblems` |
| `adapters/{cf,cc,atcoder,leetcode}.ts` | Fetch and parse per platform; tests use `fixtures/` |
| `adapters/spoj.ts`, `adapters/uva.ts`, `adapters/vjudge.ts` | Daily judges: SPOJ profile page (no dates; caller sets `solvedAt`), UVa via uHunt (first AC per problem, real times; `/api/p` read once), VJudge `solveDetail` JSON (no dates; `mapVjudge` puts a problem on its real judge with `via: 'vjudge'`). Tested in `adapters/judges.test.ts` |
| `sync-contests.ts` | Contest list |
| `daily-judges.ts` | SPOJ, VJudge, UVa (CSES joins as one more entry in `sites`): approved handles, one site at a time at 1 request/s, posts `found: 'daily'` solves, `/ingest/broken` for an unknown handle, `/ingest/synced` per site. Dispatched by the Worker at 03:40 IST. Test: `daily-judges.test.ts` |
| `sync-solves.ts` | CodeChef, LeetCode or AtCoder solves (one platform per matrix job); active members every run, others daily |
| `sync-problemset.ts` | Problems, rounds, full history import, and nightly CodeChef/AtCoder/LeetCode ratings |
| `sync-cpladder.ts` | The coach's public CP Ladder assignments (the list, then each one, via `parseAssignmentList` and `parseAssignment` in `adapters/cpladder.ts`) posted to `/ingest/assignments`; posts the error when it fails. The Worker dispatches it at 06:00 IST and retries hourly until 12:00 |
| `adapters/cpladder.ts`, `sync-learn.ts` | CP Ladder content: problems.json plus topics, prerequisites and resources parsed from its page data (throws on a changed shape). Writes `web/public/learn/{topics,resources}.json`, posts problems to `/ingest/learn` (changed rows only). Weekly workflow opens a PR for changed JSON. `fixtures/cpladder-snapshot.json` is a full public export (2026-11-28) the parser tests check against |
| `participation.ts` | Attendance and upsolve data after a contest |
| `backfill.ts` | 6 months of solves on approval; posts to `/ingest/solves?backfill=1`, which clears the shared cache |
| `verify-handle.ts` | Reads a CodeChef handle's recent wrong answers for verification |
| `health.ts` | Daily check; failure emails via GitHub; also reads yesterday's D1 rows written from the Cloudflare GraphQL API (`parseRowsWritten` in `lib.ts`) |

## web/src/ (Vite + React + Tailwind)

- `main.tsx`: routes (five sections and old-URL `Redirect`s), `Shell`, `RefreshToast`, `/announcements`.
- `nav.tsx`: `WebNav` (section pills with the weekly rank chip, member search with `/`, bell, streak, avatar menu, bottom tabs with icons under 640 px).
- `ui.tsx`: shared pieces (`Button`, `Card`, `Banner`, `Tabs`, `SectionLayout` (header + link tabs for a section), `Avatar`, `ContestRow`, `InboxList`, `useLoad`, `useMe`).
- `api.ts`: `api()` (drops the service worker's saved answers after a write, on sign-out and on a refresh), `signOut()` and shared types. `index.css`: tokens. `public/sw.js`: push, and stale-while-revalidate for GET answers the API marks `max-age`.
- URLs: `/learn`, `/learn/ladder/:n`, `/learn/topic/:slug`, `/learn/problems`, `/learn/plan` (`/learn/map` redirects); `/practice` (Assignments), `/practice/daily|upsolves|saved`; `/compete` (Contests), `/compete/duels|virtuals`, `/compete/duel/:id`, `/compete/virtual/:id`; `/leaderboard`, `/leaderboard/feed|badges`. Old `/contests`, `/duels`, `/duel/:id`, `/virtual/:id`, `/feed`, `/badges` redirect.
- `pages/`: `home`, `learn` (Ladders, Topic, shared problem row and bookmarks), `learn-problems` (Problems), `learn-plan` (My plan), `leaderboard`, `practice` (Assignments, Daily, Upsolves with the goal picker, defaults, past-goal + Add and goals-hit card, Saved; also exports `PotdCard`, `GoalRing`), `duels` (also exports `InviteCard`), `duel`, `contests`, `virtual` (Virtuals list and standings), `feed`, `badges` (also exports `Celebration`), `recap`, `profile`, `settings`, `reason`, `login`, `signup`, `download`, `admin` (layout and sidebar), `admin-ui` (shared pieces), `admin-club` (Overview, At-risk, Attendance, Exam weeks, Contests, Sessions), `admin-people` (Students, Members, Admins), `admin-engage` (Engagement, Fairness, Seasons), `admin-reports` (Reports, Rules), `admin-tools` (Announcements, virtuals, Digest), `admin-coach` (Groups), `admin-contest-designer` (Coach › Contest designer), `admin-assignments` (Coach › Assignments).

## app/ (Expo; pushed screens use the same paths as web where possible)

- `app/_layout.tsx`: root, fonts, notification routing (`pushPath` maps old and new web paths to screens). `app/(tabs)/`: five tabs `index` (Home), `learn` (Ladders · Problems · My plan; topics open the pushed `topic/[id]`), `practice` (Assignments · Daily · Upsolves · Saved), `compete` (Contests · Duels · Virtuals), `leaderboard` (Board: Rankings · Feed · Badges). Each takes a `section` param to open a section.
- Pushed screens in `app/`: `profile`, `solved` (Problems solved), `user/[id]`, `settings`, `reason`, `announcements`, `badges`, `recap`, `duel/new`, `duel/[id]`, `virtual/[id]`, `login`, `signup`.
- `lib/`: `api.ts` (in-memory copies of GET answers the API marks `max-age`; `refresh` for pull-to-refresh), `ui.tsx` (incl. `SectionTabs`, `SelectPill` bottom-sheet picker), `push.ts`, `update-card.tsx` (update card and APK prompts), `practice-cards.tsx`, `upsolves-panel.tsx` (Practice > Upsolves: next-contest picker, contest sections, defaults sheet), `duel-cards.tsx`, `badge-tile.tsx`, `assignments-panel.tsx` (Practice › Assignments and the Home Up next card), `learn-problems.tsx` (Learn › Problems: quick picks, filter sheets, card list), `learn-plan.tsx` (Learn › My plan), `learn-cards.tsx` (`useLearn`, Home ladder card, marks, problem row with bookmark, Practice › Saved panel), `badges-panel.tsx` (Board › Badges and the pushed `badges` screen), `duels-panel.tsx` (Compete › Duels), `feed-panel.tsx`, `profile-view.tsx`. Tokens: `theme.ts`.

## Things that are easy to get wrong

- Only `cf-queue.ts` may start a Codeforces call in the Worker; request handlers record what they want.
- Duel winners come only from submission data, through `decideDuel`.
- Points are set once at insert in `insertSolves`, and the problem-of-the-day and assignment bonuses are part of them.
- Anything that writes `solves.points` also runs `rebuildDailyPoints` for those days (void and undo in the same batch; `insertSolves` right after, only for solves it really added); boards read `daily_points`, not `solves`.
- Shared answers live in `memo.ts`'s cache: a new write path that changes one must call `forgetAll` (adminWrite and the ingests already do).
- Web and app have separate UI code, so a screen change usually means both.
- Admin writes go through `adminWrite`, and thresholds come from `settings`.
- `eas update` needs the `EXPO_PUBLIC_*` values exported by hand (`SETUP.md`).
