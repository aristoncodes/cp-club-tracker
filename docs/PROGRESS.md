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

## Still needed from you

- [ ] Approve the production migration
- [ ] Test on your Android phone

## Earlier phases

All written. Still waiting on a real-world check: app Google sign-in, a push reaching a phone, the RSVP buttons with the app closed, CodeChef attendance on a just-finished Starters, and an iPhone test.
