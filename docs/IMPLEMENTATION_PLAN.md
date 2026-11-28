# IMPLEMENTATION_PLAN — OOPS.Grind

Build in this order. Each task ends with its "Done when" verified (see `TESTING.md`) and a commit. Tick boxes as you go.

## Phase 0 — Setup (done by the human)

- [ ] Cloudflare account; `wrangler login`; `wrangler d1 create cp-tracker`
- [ ] Google Cloud project: OAuth client IDs for Web and Android (SHA-1 from the EAS keystore, package `com.cpclub.tracker`, custom URI scheme enabled under the Android client's advanced settings)
- [ ] Expo account; `eas init` in `app/`
- [ ] Firebase project with an Android app; FCM credentials uploaded to Expo (needed for Android push)
- [ ] Public GitHub repo; fine-grained token with Actions write on that repo
- [ ] Generate `SESSION_SECRET` and `INGEST_SECRET` (`openssl rand -hex 32`)

## Phase 1 — Day 1: backend and attendance

1. [x] **Repo skeleton.** pnpm workspace with `shared`, `api`, `web`, `app`, `jobs`; a strict `tsconfig` in each; root scripts `typecheck` and `test`.
   - Done when: `pnpm -r typecheck` passes on empty packages.
2. [x] **`shared/`.** `time.ts`, `scoring.ts`, `contests.ts`, `rating-color.ts`, `types.ts`, with unit tests.
   - Done when: the tests in `TESTING.md → shared` pass.
3. [x] **Schema + Worker shell.** `schema.sql`, `wrangler.toml` (D1 binding, cron `* * * * *`), Hono app, CORS, error handler.
   - Done when: `GET /api/health` returns `{ ok: true }` locally with the schema applied.
4. [ ] **Auth.** `/auth/google`, session JWT, `requireUser` / `requireAdmin`, `ADMIN_EMAILS` bootstrap.
   - Done when: a real Google ID token signs in, and an admin email gets `role: 'admin'`.
5. [x] **Profile + handles.** `/me`, `PUT /me`, `PUT /me/handles/:platform`, `/me/push-token`, admin approve endpoint.
6. [x] **Ingest.** `/ingest/contests`, `/ingest/solves`, `/ingest/participation`, `/ingest/handles`, protected by the secret.
7. [x] **Contest sync job.** `jobs/lib.ts`, `adapters/cf.ts` (contest list), `adapters/cc.ts` (contest list), `sync-contests.ts`, and the workflow.
   - Done when: running it locally against `wrangler dev` fills `contests` with the correct `counts` and merged parallel rounds.
8. [x] **RSVP + reason endpoints and `push.ts`.**
9. [ ] **Cron steps 1–2** (reminder, RSVP push).
   - Done when: with `seed.dev.sql` (a contest starting in 6 min) and `--test-scheduled`, the pushes go to your own token.
10. [ ] **App: login → onboarding → home.** Google sign-in, handle form, approval-waiting state, upcoming ContestCard, push registration, `rsvp` category, Reason screen.
    - Done when: on a real Android device, Yes and No + text from the notification are stored.

## Phase 2 — Day 2: verification, leaderboard, website

11. [ ] **Cron step 3 and Codeforces verification** (`participation.ts`, its workflow, the Worker dispatch call, result pushes).
    - Done when: verified against a finished real CF contest with one handle that took part and one that didn't.
12. [ ] **CodeChef participation** in `participation.ts`.
13. [x] **Codeforces solves.** Cron step 4 and step 5 (ratings).
    - Done when: a new AC appears in `solves` with correct points.
14. [ ] **CodeChef and LeetCode solves and the Codeforces backstop** in `sync-solves.ts` + workflow.
15. [ ] **Leaderboard endpoint + app Leaderboard tab + Profile (basic).**
16. [x] **Website.** Login, leaderboard, profile, `/me`, `/download`; admin pages Attendance (grid + CSV), Students & handles, Admins, Flags.
17. [ ] **Ship.**
    - Deploy the Worker and set its secrets.
    - Deploy the website.
    - Build the APK with EAS, link it on `/download`.
    - Onboard 3 test students, then the whole club.

## Phase 3 — Week 2

18. [ ] AtCoder adapter in `sync-solves.ts`
19. [ ] Feed (endpoint, app tab, web page)
20. [ ] Streaks, heatmap, top tags on profiles
21. [ ] Web push for the installed website (iPhone users)

## Phase 4 — Redesign + accounts

22. [ ] **Design tokens and fonts.** Done when: web and app use the `DESIGN.md` tokens and old ones are gone.
23. [ ] **Shared UI pieces** used by 2+ screens. Done when: toggle, pills, avatar button and screen header exist and are used.
24. [ ] **Navigation.** Done when: web has Home, Leaderboard, Contests, Feed, Admin; the app has Home, Board, Contests, Feed; the avatar opens Profile; no "Me" anywhere.
25. [ ] **Accounts backend.** Done when: migrations apply cleanly on a copy of production's shape, usernames and onboarding work locally, and the `TESTING.md` accounts tests pass.
26. [ ] **Sign-in and onboarding UI.** Done when: Google sign-in and onboarding work on web and on a real Android phone, and onboarding resumes where it stopped.
27. [ ] **Home** (web + app). Done when: every `DESIGN.md` Home element shows real data.
28. [ ] **Leaderboard** (web + app). Done when: filters re-rank, and extras match a hand-written query.
29. [ ] **Profile** (web + app) and `/u/:id`. Done when: another student's profile shows no attendance.
30. [ ] **Settings** (web + app). Done when: all three username states and all switches work.
31. [ ] **Contests and Feed** (web + app). Done when: past contests show your own result.
32. [ ] **Streak reminder and preference checks.** Done when: each notification respects its switch.
33. [ ] **Final check.** Done when: `TESTING.md` passes, every web page works at 375 px and desktop, one sign-up works on a real phone, and `wrangler tail` shows no `exceededCpu`.

## Add-ons

Rules are in `PRD.md` (§9–§11), looks in `DESIGN.md` and the design in `ARCHITECTURE.md → Add-ons`. One task at a time: state its "Done when" and files, build, run `pnpm -r typecheck` and `pnpm -r test`, give the manual check, tick and commit, then wait. Ask before every deploy, production migration, over-the-air update or APK build.

### Phase A — Quick wins

34. [ ] **In-app updates.** Update card, foreground check, `/app-version`, optional sheet and required screen, web toast. No new APK.
    - Done when: publishing an update makes the card appear on a running phone within one foreground cycle, and tapping it restarts into the new version.
35. [x] **Announcements.** Admin composer, scheduled send, push, app inbox, web bell dropdown, pin on Home, seen counts.
    - Done when: a scheduled announcement to one year of study reaches only that year's members at the right time, shows as unread, and the seen count goes up when they open the inbox.
36. [x] **Codeforces call queue.** `cf-queue.ts`, approval stops calling Codeforces, `sync-solves` reads Codeforces hourly.
    - Done when: the Worker has one Codeforces caller, solve sync behaves as before, and approving a handle syncs it on the next run.
37. [ ] **Upsolve tracker.** `upsolveTarget`, `contestType`, list generation on verify, Practice list, Home tile, reminders. CodeChef stays a follow-up until its adapter returns per-problem results.
    - Done when: for a verified Codeforces round, each member's list matches the table for their rating, excludes problems they solved during the contest, and an item solved later in practice is marked done within one sync.
38. [ ] **Problem of the day.** `sync-problemset`, history import, picks, reveal, bonus, streak, Practice and Home cards, "Your band today", 08:00 push.
    - Done when: at 00:00 IST each band gets a fresh unsolved problem. Solving without revealing adds normal points + 5; revealing first and then solving adds normal points + 2.
39. [ ] **Navigation.** App tabs, Feed under Board, web nav and bell, phone-width bottom tabs, push routing.
    - Done when: both clients match `DESIGN.md` (navigation), and the Feed tab file is gone.

### Phase B — Habits

40. [x] **Weekly goal.** Editor, suggestion, ring, Thursday lock.
    - Done when: qualifying solves fill the ring, and the goal locks on Thursday.
41. [ ] **Rivals.** Set from a profile, Home card, pushes.
    - Done when: the card updates as both people solve, and the "passed you" push fires at most once a day.
42. [ ] **Badges.** Rules, event hooks, nightly sweep, silent first sweep, page, celebration, profile section.
    - Done when: each badge is awarded exactly once when its rule is met, including by the nightly sweep for missed events.

### Phase C — Duels

43. [x] **`decideDuel`, `duelRange`, `elo`** in `shared/`, with every duel test passing before any endpoint exists.
    - Done when: the `TESTING.md → decideDuel` cases all pass.
44. [ ] **Duel backend.** Challenge, invite expiry, problem selection, queue checks, judging wait, result, Elo, feed items.
    - Done when: a full duel between two test accounts can be played over the API, and all three decision cases come out right.
45. [ ] **Duel UI.** Hub, new duel, live view with all status states, result, Accept/Decline push, duel board.
    - Done when: two test accounts can play a full duel on a real problem; the winner is decided correctly in all three cases (no click, the slower player clicks, an earlier pending verdict); and ratings update correctly.

### Phase D — Wrap-ups

46. [ ] **Sunday recap.** Query, 21:00 push, 3-page story on app and web.
    - Done when: every active member gets a recap built from that week's data.
47. [ ] **Club virtual contests.** Scheduler, Contests integration, RSVP and reminders, live standings, optional attendance.
    - Done when: virtual participants appear in club standings within 2 minutes of a submission, and non-participants don't.
48. [ ] **Coordinator digest.** Admin → Digest. No email.
    - Done when: admins can read it at Admin → Digest with figures that match the admin pages.
49. [ ] **Final check.**
    - Done when: everything in `TESTING.md` passes, every add-on page works at 375 px and desktop, duels on two real phones cover both decision scenarios, and `wrangler tail` shows no `exceededCpu` and no Codeforces "Call limit exceeded" over a full day.

## Admin redesign

Rules are in `PRD.md` §14, looks in `DESIGN.md` §13 and the design in `ARCHITECTURE.md → Admin redesign`.

50. [x] **Docs and schema.**
    - Done when: migration `0013` passes on a populated copy of production's data.
51. [ ] **Shell and existing pages.** Layout, audit helper, Students & handles, Admins & audit log, mounted Announcements and Digest.
    - Done when: every old admin action works in the new shell and is logged, and only approved handles count anywhere.
52. [ ] **Run the club.** Overview, Members, At-risk, Attendance, Exam weeks, Contests, Sessions.
    - Done when: each page's "Done when" in `PRD.md` §14 holds.
53. [ ] **Engagement.** `stats_daily`, Engagement, Fairness, Seasons.
    - Done when: each page's "Done when" holds.
54. [x] **Reports and Rules.**
    - Done when: a Rules change applies the next day without a deploy, and Reports prints to A4 and exports CSV.
55. [ ] **Tests.** `TESTING.md → admin`.
    - Done when: all 10 pass, including the CPU measurement.

## Redesign

Rules are in `PRD.md`, looks in `DESIGN.md` and the design in `ARCHITECTURE.md → Redesign`. One task at a time, as in Add-ons. Ask before every deploy, production migration, over-the-air update or APK build.

### Phase E — Docs and scale

56. [x] **Docs.** One `PRD.md` and `DESIGN.md`, `ARCHITECTURE.md → Redesign`, references updated.
    - Done when: no doc points at a removed file, and nothing in the docs contradicts `PRD.md`.
57. [x] **Push queue** (PRD 15). `push_queue`, `drainPushQueue`, every push through it, `VERIFY_DELAY` 20 min, T−3h and breakfast copy changes.
    - Done when: a push to 100 test subscriptions (60 Expo, 40 web) reaches all within 3 cron runs, with no run over 50 subrequests.
58. [x] **Fewer sync writes** (PRD 15). `sync_state` per lane, `handles` written only on a new submission.
    - Done when: a simulated day for 100 members writes under 10,000 rows.
59. [x] **Cron slices and health checks** (PRD 15). One heavy job per minute, `cron_runs`, `jobs/health.ts` checks.
    - Done when: `wrangler tail` on staging with 100 made-up members shows no `exceededCpu` over 2 hours, and each check fires at its threshold on local D1.

### Phase F — Five sections

60. [x] **Web navigation and URL map** (PRD 6, `DESIGN.md` §5). Five sections, old URLs redirect, "New version · Refresh" toast, new tokens.
    - Done when: every page opens from the nav in at most 2 clicks, every old URL lands on its new page, and every page works at 375 px and desktop.
61. [x] **App tabs** (PRD 6).
    - Done when: the app has the five tabs from `DESIGN.md`, every old screen is reachable in at most 2 taps, and push routing still opens the right screen.
62. [x] **Home** (PRD 7).
    - Done when: Home shows the right cards on local D1 for: no handles yet, a pending reason, an open assignment, and nothing due.

### Phase G — Learn

63. [x] **Content import** (PRD 8.1). Spike done (2026-11-28): `problems.json` is public; ladders, topics, resources and prerequisites come from parsed page data.
    - Done when: topics, graph and resources are static JSON, problems are in D1, and a re-import with no changes writes nothing.
64. [x] **Ladders and topic pages** (PRD 8.2).
    - Done when: for a member with known solves on local D1, ladder progress and topic done marks match a hand count.
65. [x] **Problems and Saved** (PRD 8.2, 9.5).
    - Done when: Problems filters match a hand count and a bookmark shows in Saved.
66. [x] **Map** (PRD 8.2).
    - Done when: topics show done, in progress and not started marks matching a hand count, and selecting one shows what it needs and leads to.

### Phase H — Coach tools

67. [x] **Coach role** (PRD 3, 14). Rebuild `users` for the `coach` role, coach visibility, `/admin/coach/*` access.
    - Done when: a coach reaches only the coach pages and the Members and Attendance of members in a group targeted by a non-hidden assignment, and every coach write is in the audit log.
68. [x] **Groups** (PRD 14.15).
    - Done when: a member who moves up a year or crosses a ladder's rating is in the right group the next day without anyone editing it.
69. [x] **CP Ladder assignment sync, backend** (PRD 9.1). Spike done (2026-11-28): fixtures in `jobs/fixtures/cpladder-*.json`.
    - Done when: with the fixture, a new assignment reaches exactly its group, a changed one updates and pushes once, a deleted one disappears, and a new one is flagged until the coach picks a group.
70. [x] **Admin › Coach › Assignments** (PRD 14.16).
    - Done when: sync status, Sync now (429 within 10 min), editable group, deadline and bonus, and "Needs a look" (assignments waiting for a group) work on local D1.
71. [x] **Member assignment views, pushes and bonus** (PRD 9.1).
    - Done when: a solve made after arrival gets +3, an older solve ticks off without a bonus, and the new-assignment and reminder pushes reach only the right members.
72. [x] **Assignment progress and nudge** (PRD 14.17).
    - Done when: the grid matches a hand count, and a nudge reaches only members who haven't started.
73. [x] **Contest designer** (PRD 14.18).
    - Done when: every pick respects the "already solved by" setting for a group with known solves, and a scheduled set shows in Compete › Virtuals.

### Phase I — Judges and the record

74. [x] **Shared judge helpers and scoring** (PRD 11.1). `shared/judges.ts`, `problemRp` with CP Ladder estimates, unrated daily-judge problems score 0.
    - Done when: `normaliseProblemLink`, `mapVjudge` and the scoring cases pass in tests.
75. [x] **SPOJ adapter.**
    - Done when: the parser returns the solved list from a fixture in `jobs/fixtures/` and the adapter keeps to 1 request/s.
76. [x] **VJudge and UVa adapters.** VJudge: `vjudge.net/user/solveDetail/<name>` is public JSON (no dates), fixture `jobs/fixtures/vjudge-solve-detail.json`.
    - Done when: both parsers return the solved lists from fixtures, VJudge problems map to their real judge, and UVa solves carry dates.
77. [ ] **CSES adapter.** Spike first: confirm a signed-in account can read another user's statistics, report, wait.
    - Blocked: CSES credentials.
    - Done when: the parser returns the solved list from a fixture, and a signed-in run reads a real user's solves.
78. [x] **Daily judges job and Settings handles** (PRD 5, 12.4). `jobs/daily-judges.ts`, workflow, Worker dispatch, handle linking and approval for CSES, SPOJ, VJudge and UVa.
    - Done when: a run over approved handles posts solves with `found: 'daily'`, one site at a time at 1 request/s, and a CSES link is cut down to its user number. (Done without the CSES reader: it is one more line in `sites` in `jobs/daily-judges.ts` once task 77 has credentials.)
79. [x] **Problems solved: API, web tab, CSV** (PRD 12.2).
    - Done when: for a member with solves on 5 judges and 2 logged problems on local D1, every count matches a hand count, filters narrow correctly, and the CSV has every filtered row.
80. [x] **Log a problem** (PRD 12.3), on web and app.
    - Done when: each logging rule holds over HTTP on local D1.
81. [x] **App Problems solved screen and profile row** (PRD 12.2).
    - Done when: the app screen shows the same counts and rows as the web tab for the same member.

### Phase J — Own upsolve goals

82. [x] **Shared goal functions and migration** (PRD 9.4), with tests first.
    - Done when: `goalFor`, `goalHit` and `suggestRaise` pass their tests and the migration applies on a populated local D1.
83. [x] **Goals API and queue building** (PRD 9.4). Includes the CodeChef Starters top-20% fallback.
    - Done when: for a verified Codeforces round on local D1, a member with a contest goal, one with only a default, and one with neither each get the right queue; a goal change after the start is refused; + Add works.
84. [x] **Upsolves screens on web and app** (PRD 9.4).
    - Done when: the goal picker, default-goals editor, "Past your goal" with + Add, and the goal record show real data on both clients.

### Phase K — Divisions and bonuses

86. [x] **Divisions and the active tag** (PRD 9.2.1). `shared/divisions.ts` with tests first, migration `0029`, `PATCH /admin/students/:id/division` through `adminWrite`, the badge and tag on profile, leaderboard, admin Students (with the editor) and the POTD card, web and app.
    - Done when: a division follows the rating until set by hand and stays until cleared, every set is audited, and the Inactive tag flips at the `inactive_solves_30d` setting on profile, board and Students list.
87. [x] **Problem of the day by division and bonus multipliers** (PRD 9.1, 9.2, 11.1). Four picks a day from CP Ladder problems on `cf` and `atcoder`, the chain, reveal per problem, `bonusExtras` with the POTD and assignment multipliers (biggest only), API, push, web and app cards.
    - Done when: on local D1 each division gets a problem in its range that nobody in it has solved, a chain solved in order earns 1.5× at each step while one solved out of order earns nothing for the early one, a revealed solve earns 1×, a solve that is also in an assignment gets only the bigger extra, and the extra keeps its decimal.

### Phase L — My plan

88. [x] **My plan** (PRD 8.2; replaces Map).
    - Done when: for seeded members on local D1, gaps and the club benchmark match a hand count (and fall back to the fixed table under 5 members), a built week has one ready topic a day with the light, due and rest days right, solves tick problems off without a write, the 00:01 IST carry-over moves at most two problems once, and viewing the page writes nothing.

### Phase M — Membership

89. [x] **Membership** (PRD 9.2.1; changes the practice tag only).
    - Done when: a new user shows "Not a member yet" whatever they solved; after an admin marks them a member (audited, undoable, admin only) they show Active or Inactive by the 30-solve rule, on the profile, leaderboard rows and admin Students, web and app.

### Wrap-up

85. [ ] **Final check.**
    - Done when: everything in `TESTING.md` passes, every page works at 375 px and desktop with no console errors, a real CP Ladder sync and a real daily-judges run work on staging, and `wrangler tail` shows no `exceededCpu` over a full day.

## Later (don't build until asked)

Weekly club problem set, admin-editable challenge, best-of-three duels, admin-editable badge rules.
