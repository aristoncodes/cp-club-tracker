# Progress — OOPS.Grind

Last updated: 2026-11-05. `IMPLEMENTATION_PLAN.md` has the full detail of each task, and `SETUP.md` has the steps to go live.

**Where it stands:** the redesign, one-page sign-up, per-minute fetch, meal-time pushes and daily health check are built. Website, API and app updates are deployed from `main`; the APK download link serves the newest release. Still to check on a real phone: push arrival, RSVP buttons with the app closed, and sign-up.

## Admin redesign

**Live for testing since 2026-11-06:** migration `0013` applied, Worker and website deployed, over-the-air update 1.3.0 published. Not announced to the club. `cp-tracker-staging` stays on Cloudflare for measuring, with made-up data and no cron.

| Task | Status |
|---|---|
| 50. Docs and schema | Done. Migration `0013` passed on a populated copy of production's data |
| 51. Shell and existing pages | Works on local D1 and in Chrome. Not on production |
| 52. Run the club | Pages checked in Chrome; rules covered by `admin.integration.test.ts` |
| 53. Engagement | Same. Member of the month and season freeze have no automated test |
| 54. Reports and Rules | Done on local D1. PDF not printed to paper |
| 55. Tests | All 10 run. Test 10's CPU part was measured by hand on a staging Worker with 50 made-up members: at-risk 5–13 ms, fairness 4–13 ms, stats 3–7 ms, all `ok`, against the documented 10 ms limit |

**Still to check:**

- [ ] Badge sweep CPU: 8–32 ms per minute at 50 members on staging, the highest of any job. All runs were `ok`
- [ ] Solve sync CPU at club size: the live Worker uses 16–30 ms with 5 handles, against 3–4 ms for a tick with no Codeforces reads on staging, so it likely grows with handles. Not measured at 25 handles
- [ ] Member-facing changes on a real phone
- [ ] Exam-week muting with real pushes (only the SQL it uses is tested)
- [ ] A real gym contest with a handle, and the behaviour for private groups

## Add-ons

**Live for testing since 2026-11-05:** migrations applied, Worker and website deployed, over-the-air update published to `preview` (runtime 1.1.0), and the first problem and history import done. Not announced to the club yet.

| Task | Status |
|---|---|
| 34. In-app updates | Web toast and `/app-version` written; card and APK screens bundle. Needs a real phone and a published update |
| 35. Announcements | Scheduling, audience, unread and seen counts tested on local D1. The push itself is untested on a phone |
| 36. Codeforces queue | Done. Tested with real Codeforces reads |
| 37. Upsolves | Lists tested on local D1 with a made-up round. Needs a real round, checked against the table for two members |
| 38. Problem of the day | Picks, reveal and the +5 / +2 bonus tested on local D1. The first real import hasn't run |
| 39. Navigation | Web checked in Chrome at 375 px and desktop. App bundles; not seen on a phone |
| 40. Weekly goal | Done on the web and API. App not seen on a phone |
| 41. Rivals | Tested on local D1. Pushes not seen on a phone |
| 42. Badges | Rules tested at every threshold, and award-once and silent first check tested on local D1 |
| 43. `decideDuel` | Done |
| 44. Duel backend | One full duel decided from a real Codeforces submission on local D1, including Elo, the feed and the badge. The cap and queue tested |
| 45. Duel UI | Web checked in Chrome. Needs real duels between two accounts on two phones, covering the three decision cases |
| 46. Recap | API and web story checked. The Sunday push hasn't fired |
| 47. Club virtuals | Scheduling, RSVP and standings tested; result parsing has unit tests. Needs a real virtual on Codeforces |
| 48. Digest | Admin → Digest works. No email, by decision |
| 49. Final check | Web pages pass at 375 px and desktop with no console errors. Phones, a full day of `wrangler tail` and real duels are still to do |

## Before announcing the add-ons

- [ ] Test on real phones: the update, pushes, and three duels between two accounts
- [ ] Watch `wrangler tail` for a full day. The first 5 cron runs took 16–30 ms CPU against the documented 10 ms limit, all with outcome `ok`, so check whether any hit `exceededCpu`
- [ ] Announce it to the club

## Phase 4: redesign + accounts

| Task | Status |
|---|---|
| 22–24. Tokens, shared UI, navigation | Written. Web checked in Chrome; app typechecks and bundles |
| 25. Accounts backend | Written. Usernames, onboarding and privacy tested over HTTP on local D1; migration tested on production-shaped data |
| 26. Sign-in and onboarding UI | Web onboarding and resume tested in Chrome. App untested on a phone. Real Google sign-in on the new build untested |
| 27–31. Home, Leaderboard, Profile, Settings, Contests, Feed | Written. Web checked in Chrome at 375 px and desktop; app untested on a phone |
| 32. Streak reminder, notification switches | Written. Targeting checked on local D1; no real push sent |
| 33. Final check | Not done: needs production and a real phone |

## Redesign (tasks 56–85)

| Task | Status |
|---|---|
| 56. Docs | Consolidated into one `PRD.md` and `DESIGN.md`, plus `ARCHITECTURE.md → Redesign`. Nothing code-tested |
| 57. Push queue | `push_queue` (`0021`) and `drainPushQueue` (3 Expo requests of 100 and 15 web pushes per run); every push goes through them, and the Codeforces queue gets the run's leftover subrequest budget. Tested on local D1 with a stub: 100 pushes (60 Expo, 40 web, real encryption) arrived in 3 runs, at most 16 requests a run. Not tested: real Expo or browser delivery, real CPU on Cloudflare |
| 60. Web nav and URL map | Five-section nav, section tabs, old URLs redirect, member search (`/` key, `GET /search`), toast text, Inter 800, `faint`/`info-tint`/`info` tokens. Checked: typecheck, tests, `pnpm --filter web build`. Not checked in a browser at 375 px or desktop. Left for task 62: weekly rank chip and bottom-tab icons. Push paths keep the old URLs (web redirects them, and older app builds only know those) |
| 61. App tabs | Home · Learn · Practice · Compete · Board with section tabs; push `path` routing accepts old and new web paths. Practice opens on Daily until assignments exist (task 71). Checked: typecheck, tests, `expo export --platform android`. Not run on a device, no real push tapped |
| 62. Home | Web and app Home in the new order: greeting with IST hour, rank and streak line, reason banner, pinned strip, Up next (the next counted contest without an RSVP), Today (problem of the day, upsolves left, next contest), This week (points, solves, streak, gap to the next rank with the real hint), rival card, duel invites, and "Waiting for approval" in the sidebar. Also the weekly rank chip on the Leaderboard pill and icons on the under-640 px bottom tabs. Reuses existing endpoints (no API change). Checked: typecheck, tests, `pnpm --filter web build`. Not checked: Home in a browser or on a phone for the four cases (no handles, pending reason, nothing due, open assignment). The assignment slot is absent until tasks 69–71, so that case is untested. The ladder card is left out until Learn (task 64) |
| 63. Learn import | Migration `0027`, `adapters/cpladder.ts` (parsers tested on trimmed fixtures cut from real CP Ladder pages, and run on the real 6,200-problem file and 575-topic pages), `sync-learn.ts`, `/ingest/learn`, weekly workflow with PR. On local D1 a repeated import wrote 0 rows (integration test 12). Not run: the full 575-page fetch, the real workflow, the PR step; no spot-check of 10 problems on CP Ladder yet |
| 64. Ladders and topic pages | `shared/learn.ts` (ladder choice, topic state, ladder counts; unit tests), `/learn/ladders`, `/learn/topic/:id`, `/learn/content/:file` (app reads the website's JSON through it); web `/learn`, `/learn/ladder/:n`, `/learn/topic/:slug`, Home ladder card; app Learn tab, `topic/[id]` screen, Home ladder card. Progress and finishers checked by hand count on local D1 (integration test 13). Checked: typecheck, tests, web build. Not checked: any screen in a browser or on a phone (no `topics.json` exists until the first weekly import PR is merged, so the pages show "not imported yet" until then). "In your coach's assignment" chip left out until task 71; profile ladder chip not done. The Ladders tab is not highlighted on `/learn/ladder/:n` |
| 65. Problems and Saved | `GET /learn/problems` (search, ladder, rating range, topic, status, source, stars; importance, rating, newest, seeded shuffle; 30 per page; Club counts), bookmarks API, web Problems page and Practice › Saved, app Saved (bookmark from the topic screen), problems and topics in the nav search (`/search` now returns `{ people, problems }`). Each filter, sort, shuffle stability, Club count and the bookmark round trip checked against hand counts on local D1 (integration test 14). Not checked: the pages in a browser or on a phone. The app has no Problems page (DESIGN lists it for web only). Sort "newest" uses the contest date, so it only orders Codeforces problems |
| 66. Map | Web `/learn/map`: category chips, a column per ladder, done / in progress / not started marks from the same `topicState` and progress as the ladders (hand-counted in tasks 64's test and `shared/learn.test.ts`), selection shows Needs and Leads to with Open topic; "See it on the map" on a topic opens it selected. App: the Learn tab already lists each ladder's topics vertically with marks, so no separate map screen. Checked: typecheck, tests, web build. Not checked in a browser; the 5-topic hand count was not repeated on the map screen itself |
| 74. Judge helpers and scoring | `shared/judges.ts` (`JUDGES`, `normaliseProblemLink`, `mapVjudge`) and daily-judge scoring in `problemRp`, with unit tests. Nothing uses them yet |
| 75. SPOJ adapter | `jobs/adapters/spoj.ts` (cheerio, 1 request per handle via `politeFetch`; 404 returns null for a broken handle). Parser tested on `fixtures/spoj-user.html`, which is hand-built from SPOJ's markup because SPOJ answers curl with a Cloudflare challenge (403), so no real page was captured. Not run against real SPOJ; the first real run may need a different fetch route or markup fixes. Nothing calls it yet (task 78) |
| 76. UVa adapter, VJudge spike | UVa: `jobs/adapters/uva.ts` (uHunt `/api/uname2uid`, `/api/subs-user`, and `/api/p` once for pid to problem number). Parser tested on hand-built fixtures in uHunt's documented format: uHunt returned 502 for every request, so the format is not checked against the live API. VJudge adapter not built. Spike: `GET vjudge.net/user/solveDetail/<name>` returns public JSON with no login and no Cloudflare block for curl, shape `{"acRecords":{"<OJ>":["<id>",...]},"failRecords":{}}` (no dates), fixture `fixtures/vjudge-solve-detail.json`; OJ names feed `mapVjudge` |
| 58. Fewer sync writes | Migration `0022`, `sync_state`, `last_seen_submission`. Tested: `sync-writes.test.ts` on local D1 (100 members, 1 idle hour = 46 rows, 8.6 rows per new solve, a day about 8,900 rows); integration test 1c for the daily pass. Not tested: a real Codeforces run, `wrangler tail` on staging, the old data migration on production's copy |
| 59. Cron slices, health | Badge sweep now 30 slices at 03:00-03:29 IST (`id % 30`); schedule in `admin-jobs.ts`; `cron_runs` (`0023`) written last by `runCron` and pruned past 2 days. Health adds 4 checks: D1 writes over 70,000 yesterday (Cloudflare GraphQL, needs `CF_API_TOKEN` and `CF_ACCOUNT_ID`; skipped if unset), missing cron minutes, non-Codeforces lane unsynced over 10 min, over 50 push rows older than 5 min. Tested: unit tests for each threshold, GraphQL fixture, integration test 12 on local D1. Not tested: the real Cloudflare API call, `wrangler tail` on staging (needs the user) |
| 79. Problems solved | `0025_record.sql` (`logged_problems`, `solves.found`, setting `logged_per_day` 30, shown under Rules › Record). `api/src/solved.ts`: `GET /users/:id/solved` (id or username; union of solves and logged rows, 25 a page, filters in SQL, per-judge counters not affected by filters), `GET /me/solved.csv` (whole filtered list). `insertSolves` sets `found` (`live`, `sync`, or `history` before approval; `daily` comes with task 78) and deletes a matching logged row. Web: Overview · Problems solved tabs at `/profile/solved` and `/u/:id/solved`, counter grid, toolbar, table, paging, note, CSV; profile "Ratings on one scale" card (`cfScaleRating`, rough fixed offsets, display only). Tested on local D1 (integration): 5 judges + 2 logged hand count, every filter, CSV rows. The logging routes were built and tested in the same file (task 80). Not checked: the web tab in a browser. No estimate marker (`~`) until Learn adds `est_rating` |
| 80. Log a problem | `POST /me/logged`, `PATCH`/`DELETE /me/logged/:id` in `api/src/solved.ts`: 0 points; 409 "Already in your list" for the same platform and problem id (also against synced solves) or the same judge and name; 403 for another member's row; 400 for a future date; 429 past `logged_per_day` (by `created_at` IST day); a synced solve deletes the logged row (`insertSolves`). Rating and topics left out are filled from `problems` (rating, tags). Web 520 px modal with Edit/Delete menu on logged rows; app bottom sheet (`app/lib/log-sheet.tsx`, date typed as YYYY-MM-DD). Each rule tested over HTTP on local D1. Not built: the "from CP Ladder" note (needs `est_rating`, Learn 0027), the link from a duplicate error to its row, ticking off `manual` assignment problems (progress joins `logged_problems` in task 71). Not run in a browser or on a phone |
| 81. App Problems solved | Pushed screen `app/app/solved.tsx` (own or `?user=`): title bar with back and "+", "N problems across K judges", scrolling judge chips with counts, search, rows grouped by day (Today, Yesterday, date) with judge tile, "code · time · points" and rating chip, Show more paging (25 a page), own logged rows open Edit/Delete; profile row "Problems solved" with judge codes and the count. Uses the same endpoint as web, so counts match by construction (hand count tested on the API). Checked: typecheck. Not run on a device or exported. No rating or topic filters in the app (not in the DESIGN app bullets) |
| 67. Coach role | `0024_coach.sql` rebuilds `users` for `role` 'coach' (checked on seeded local D1: row counts, rivals, solves, duels and audit rows intact, `PRAGMA foreign_key_check` clean, foreign keys still enforced) and creates the group tables with the built-in groups. `requireStaff`: coaches open `/admin/coach/*` and GET members and attendance, everything else stays admin. `coachScope` limits a coach to members of groups targeted by non-hidden assignments; with no `assignments` table yet it returns nobody (task 69 removes the table check). Admins make coaches on Members (audited). Web: COACH sidebar and note. Integration test 67 passes, with a stand-in `assignments` table. Not checked in a browser |
| 68. Groups | `api/src/coach.ts` (`GET`, `POST`, `PATCH /admin/coach/groups`) and `shared/groups.ts` `groupMembers`; year and ladder groups are computed on every read from year of study and current CF rating, custom groups hold picked members plus pasted handles (a handle owned by a member makes them a member, the rest go to `group_handles`). Writes are audited under the `members` area. Web `/admin/coach/groups`. Unit tests with a mocked 1 August and rating boundaries; integration test 68 moves a member's year and rating and checks the group counts and audit rows. Left out: the "Used by" column, until assignments (task 69) and the contest designer exist. L0 is defined as unrated (PRD gives no range). Not checked in a browser |
| 69. CP Ladder assignment sync | `0028_assignments.sql` (tables, `solves.assignment_bonus`, `users.notify_assignments`, assignment settings; `cpladder_owner` is a text row in `settings`, no screen edits it), `parseAssignmentList`/`parseAssignment` in `jobs/adapters/cpladder.ts` (tested on the real fixtures), `jobs/sync-cpladder.ts` + workflow (posts its error on failure), `POST /ingest/assignments` and `GET /ingest/assignments/owner` (`api/src/assignments.ts`; writes only changed rows; records `cpladder_syncs`), the cron dispatches the job at 06:00 IST and hourly until 12:00 while today has no successful sync, and sends each new assignment's push 5 minutes after arrival to the group as it is then (not queued at ingest, so a group picked in those minutes applies). `coachScope` lost its table check; `notify_assignments` switch added to Settings on web and app. Integration test 69 (new flagged on All members, exactly the group pushed, changed updates once and pushes once, gone hidden, failure recorded) and a schedule unit test pass, and test 67 now uses the real table. Not checked: the job against live CP Ladder, the real GitHub dispatch, a real push |
| 70. Coach › Assignments | `GET /admin/coach/assignments` (sync status with next run and Sync now cooldown, cards with NEW TODAY / N PROBLEMS ADDED / LIVE, pushed-to count, finished count from the `DONE` join, Needs a look), `PATCH /:id` (group, deadline date, bonus; clears the flag), `PUT /switches` (the four arrival switches, applied at once), `POST /sync` (429 inside the cooldown from settings), `GET /count`; all writes through `adminWrite`. Web page, sidebar link with the Needs a look badge (also for coaches), Assignments group on Rules. Integration test 70 (audit rows, validation, 429, switches, failed sync and manual list) passes. Not checked: the page in a browser, a real GitHub dispatch (the test's dispatch fails by design and the cooldown still applies); the Progress link comes with task 72 |
| 71. Member assignments | `assignmentBonuses` in `insertSolves` (stored in `solves.assignment_bonus`, inside `points`; max of overlapping assignments, only between arrival and deadline), `GET /practice/assignments`, 20:00 IST reminders (2 days before, last day; members with problems left, exam-week members excluded), `topicAssignment` on `/learn/topic/:id`, finished-assignment feed items. `shared/assignments.ts` (due and synced text, tested). Web Practice › Assignments, Home Up next card (replaces the next-contest card while an assignment has problems left; the contest stays in Today), Learn chip, feed row; app Practice › Assignments (now the default section), Home card, topic chip, feed row; the Settings switch from task 69. Integration test 71 (older solve no bonus, +3 after arrival, max of two assignments, past deadline none, manual problem ticked by logging, finished count, feed, chip, reminder recipients, gone and removed problem) passes. Not checked: any screen in a browser or on a phone, a real push. Left out: the "Read the topic first" link (CP Ladder assignments carry no topic), and the Log it button opens the Problems solved screen rather than a prefilled form |
| 82. Upsolve goal functions | `goalFor`, `goalHit`, `suggestRaise` and `upsolveItems(problems, goal, solved)` in `shared/upsolve.ts`, tests first; migration `0026` (adds `n`, the contest's problem count, to `upsolve_results` so the raise suggestion can compare against it). Migration applied on a local D1 holding an existing upsolve row (`added` defaults to 0). `createUpsolves` now calls `goalFor` with no goals, so queues are unchanged |
| 83. Upsolve goals API | `GET/PUT /me/upsolve-goals`, `PUT /contests/:id/upsolve-goal` (409 after start), `POST /practice/upsolves/:c/:p/add`; `createUpsolves` uses contest goal, default, then the fallback and records `upsolve_results`. Integration test 12 on local D1 covers all three goal cases, the 409, + Add, a later solve marking done, and the goal record. Starters top-20%: `goalFor` takes `divisionPercentile`, but nothing passes it yet because no CodeChef queue is built; CC queues start when the adapter returns per-problem results (PRD 9.4) |
| 84. Upsolves screens | Web `/practice/upsolves` and app Practice > Upsolves per DESIGN section 9 (next-contest card with letter picker and locked chip, status badges, inside-goal / done / past-goal rows with + Add, default goals with the suggested value pre-selected, goals-hit card with suggestion, How it works; app defaults sheet). Weekly goal ring restored on web and app Home (shown once a goal is set). Checked: typecheck, tests, `pnpm --filter web build`. Not checked in a browser or on a device; the `/me/upsolve-goals` data is covered by integration test 12 |

## Still needed from you

- [ ] Approve the production migration
- [ ] Test on your Android phone

## Earlier phases

All written. Still waiting on a real-world check: app Google sign-in, a push reaching a phone, the RSVP buttons with the app closed, CodeChef attendance on a just-finished Starters, and an iPhone test.
