# PRD — OOPS.Grind (with CP Ladder)

This is the one requirements document for the whole product. It replaces `PRD.md` (v1), `PRD_ADDONS.md`, `PRD_ADMIN.md` and `PRD_REDESIGN.md`. Looks are in `DESIGN.md`, and the technical design is in `ARCHITECTURE.md`. The reference designs are the canvas **"OOPS.Grind + CP Ladder redesign"**: https://claude.ai/artifact/KZ5UGAVGpJEMGyBYzXFHRx.

Each feature heading carries a status:
- **[live]**: built already. Keep its behaviour; only restyle or move it as the design says.
- **[changed]**: built, but its rules change here.
- **[new]**: not built yet.

The build plan at the end lists only the work still to do.

---

## 1. Problem

The college competitive programming club has gone inconsistent: people skip contests and practise irregularly, and nobody can see it happening. Learning happens on the coach's site, CP Ladder (cpladder.vercel.app), while contests and points live on OOPS.Grind. Two sites means two habits. Assignments get forgotten because CP Ladder can't remind anyone. The club is also growing from about 50 members towards 100, and some of today's jobs break at that size.

## 2. Goals

1. Make contest participation a habit by treating every counted contest as **attendance**, with a reason required for every absence.
2. Create healthy competition by showing **who is grinding and what they are solving**, through leaderboards weighted by problem difficulty.
3. Give members a reason to open the app **every day**, and a clear next step: problem of the day, weekly goal, upsolves and assignments.
4. Make OOPS.Grind the **one place** for the club: learn (CP Ladder content), practise, compete and see where you stand.
5. Let 3–5 coordinators and a coach run the club in a few minutes a day.
6. Run at **₹0** for 100 members.

**Success measures:**

| After | Measure |
|---|---|
| 1 month of v1 | Contest attendance ≥ 70%; ≥ 60% of students with at least one solve per week |
| 1 month of add-ons | ≥ 50% of members open the app on 4+ days a week; ≥ 40% solve at least one problem of the day a week; ≥ 20 duels a month |
| 1 month of the redesign | ≥ 70% of members open an assignment within 24 h of it arriving; ≥ 50% finish each assignment by its deadline; ≥ 60% have set an upsolve goal at least once |

## 3. Users, roles and visibility

| Role | Who | Can |
|---|---|---|
| Student | Club members | Link handles, answer RSVPs, give absence reasons, learn, practise, compete, see leaderboards, feed and profiles |
| Coach **[new role]** | The club's coach | Everything a student can, plus Admin › Coach (Groups, Assignments, Contest designer) and Members and Attendance for the groups they assign to |
| Admin | 4–5 coordinators | Everything, including the whole admin area. Everyone on the Admins page is a full admin |

- **Who becomes an admin:** the first admin comes from the `ADMIN_EMAILS` secret. Others are added on the Admins page and must already have an account.
- **Role vs member kind:** `users.kind` (student / coach / alumni) says whether someone is tracked for attendance. `users.role` (student / coach / admin) says what they can open. A person can be kind `coach` with role `coach`.
- **Attendance visibility:** RSVPs, statuses and reasons are visible only to admins (and to a coach, for their own groups only).
  - Students see only their own attendance, plus an anonymous count of how many said they're going.
  - Another student's profile never shows their attendance.
  - Rival cards and badges may show "present" counts, never RSVPs or reasons.
- **Visible to every signed-in member:** leaderboards, the feed, profiles and **Problems solved** lists.

## 4. Accounts [live]

- **Sign in:** Google only. The same button signs up new members, who fill in one page (name, username, year, handles) and go straight to Home.
- **Verification never blocks the app.** Until a member's handles count, they can use everything; they just aren't tracked or on the leaderboard. Admins may leave handles empty.
- **Username:** required.
  - Lowercase letters, numbers, `_` and `.`; 3–20 characters with at least one letter.
  - Unique, with a short reserved list.
  - The member can change it once; after that only an admin can.
- **Year:** 1st–4th year, Alumni or Coach. The joining year is stored, so everyone moves up on 1 August and 4th years become Alumni then.
- **Coaches and alumni** are on the leaderboards, feed and profiles but aren't tracked for attendance: no contest reminders, RSVPs, Present/Absent or reasons, and no at-risk. They need only a Codeforces handle.
- **Onboarding is resumable:** the API says whether it's finished, and clients route there until it is.
- **Deleting an account:**
  - In Settings, a member taps "Delete my account" and writes why. Every admin gets a push, and the request waits in the admin inbox.
  - An admin deletes the account, which removes everything that is theirs (handles, solves, attendance, badges, duels played, logged problems, goals), or dismisses the request.
  - Admin accounts can't be deleted; remove the role first.

## 5. Platforms and judges

- **Android app** (Expo, "OOPS.Grind"): the main way members use it, because of notifications. It's distributed as an APK from the website, and updates ship over the air.
- **Website:** everything, including the admin area. iPhone users use it as an installable PWA with web push.
- No iOS app, desktop app or Play Store listing.

| Judge | id | Synced | Counts for attendance | Points |
|---|---|---|---|---|
| Codeforces | `cf` | Within ~2 min (Worker) | Yes | Yes |
| CodeChef | `cc` | Within 5–10 min for active members, daily for others | Starters | Yes |
| AtCoder | `atcoder` | Same as CodeChef | No | Yes |
| LeetCode | `leetcode` | Same as CodeChef (last ~20 solves) | No | Yes |
| CSES **[new]** | `cses` | Once a day | No | If rated |
| SPOJ **[new]** | `spoj` | Once a day | No | If rated |
| VJudge **[new]** | `vjudge` | Once a day | No | If rated |
| UVa **[new]** | `uva` | Once a day | No | If rated |

"Active" means the member solved something or linked a handle in the last 7 days; their first solve makes them active again. "If rated" means the problem has an official rating or a CP Ladder estimate (see 11.1).

## 6. Navigation [changed]

Five sections, the same on web and app, each answering one question:

| Section | Question | Tabs |
|---|---|---|
| **Home** | What do I do now? | none |
| **Learn** | What should I study? | Ladders · Problems · My plan (+ topic pages) |
| **Practice** | What should I solve? | Assignments · Daily · Upsolves · Saved |
| **Compete** | When and who do I play? | Contests · Duels · Virtuals |
| **Leaderboard** (app: Board) | Where do I stand? | Rankings · Feed · Badges |

- **Behind the avatar:** Profile (Overview · Problems solved), Settings, and Admin (for admins and coaches).
- **Bell:** announcements. **Streak pill:** in the header.
- **Page rules:** one main job per page; at most 4 tabs and 1 sidebar; one lime (primary) button per screen; search everywhere (`/` on web).
- **Old URLs** redirect to their new place (`DESIGN.md → URL map`).

*Done when:* every page opens from the nav in at most 2 clicks on web and app, every old URL lands on its new page, and every page works at 375 px and desktop.

---

## 7. Home [changed]

One question: "What do I do now?"

- **Greeting:** date, "Evening, {name}.", your rank this week and streak status.
- **Pending-reason banner** while any absence reason is missing.
- **Pinned announcement**, if one is pinned.
- **Up next:** the single most urgent thing, in this order:
  1. a missing absence reason (already shown as the banner, so skip to the next);
  2. the nearest open assignment ("UP NEXT · FROM YOUR COACH", progress, next problem);
  3. the next counted contest without an RSVP.
- **Today:** up to 3 to-dos with a button each: problem of the day, upsolves left, next contest RSVP.
- **This week:** points, solves and streak; the gap to the next rank; your ladder progress with "Continue: <topic>"; your rival card.
- **"Waiting for approval"** shows while no handle counts yet.

*Done when:* Home shows the right cards on local D1 for: no handles yet, a pending reason, an open assignment, and nothing due.

## 8. Learn [new]

Content comes from CP Ladder's public site, read-only (decided 2026-11-28):
- problems from its public `/data/problems.json`;
- ladders, topics, resources and prerequisites parsed from its page data. That format can change with any CP Ladder deploy, so the import fails loudly and keeps the last good copy.
- Learn pages credit CP Ladder and its sources (USACO Guide, CC BY-NC-SA 4.0; CP-Algorithms; the YouKn0wWho topic list).

**8.1 Content**
- **Seven ladders:**
  - L0 Foundations;
  - L1 Newbie → Pupil (to 1200);
  - L2 Pupil → Specialist (to 1400);
  - L3 Specialist → Expert (to 1600);
  - L4 Expert → Candidate Master (to 1900);
  - L5 Candidate Master → Master (to 2100);
  - L6 Master and beyond (2100+).
- **About 575 topics** in 11 categories. Each sits on one ladder, has 1–4 stars, a prerequisite list and resources (articles, videos, books with stars).
- **About 6,000 problems** from Codeforces, AtCoder, CSES, CodeChef, LeetCode, USACO and SPOJ. Each has an official or estimated rating (with confidence `official` / `high` / `low`), stars, a ladder, and 1–3 topics, some marked essential.
- Topics, the prerequisite graph and resources are served as static JSON from the website. Problems are in D1. A re-import writes only changed rows.

**8.2 Pages**
- **Ladders:** your ladder (from your CF rating) opens first, with must-know topics done, all topics done, essential problems solved, and "Continue: <next topic>". Topics are listed in study order, with filters "Must-know only" and "Hide done".
- **Topic page:**
  - read (resources) → practise (problems with stars and ratings) → what it needs → what it unlocks;
  - "In your coach's assignment" when it is in one;
  - club members who finished it.
- **Problems:**
  - one filter bar: search, ladder, rating range, topic, status (unsolved / solved / all), source, stars;
  - sort by importance, rating or newest; Shuffle; a toggle that hides ratings;
  - 30 per page, with a "Club" column showing how many members solved each problem.
- **My plan** (`/learn/plan`; `/learn/map` redirects here. It replaces Map, decided 2026-11-28): what stands between a member and their next rank, turned into this week's work.
  - **Target:** the next Codeforces rank above the member's rating (1200 Pupil, 1400 Specialist, 1600 Expert, 1900 Candidate Master, 2100 Master, 2300, 2400, 2600, 3000), so an unrated member aims at 1200. The member can change it in "Your plan"; a new week keeps the last target until the rating reaches it, then moves to the next rank.
  - **Gaps, per Learn category** (a solve counts in every category of its problem's topics, once per category):
    - **you** = the member's scored solves (`points > 0`) with a Codeforces-equivalent rating (`rp`) of at least target − 300;
    - **benchmark** = the median of the same count over club members at the moment they first reached the target (the first `cf_rating_history` entry at or above it; only solves up to then count; a member with none in a category counts 0, and a benchmark is at least 1);
    - with fewer than 5 such members, a fixed table per target instead (`FALLBACK_BENCHMARK` in `shared/plan.ts`: 6 / 10 / 15 / 22 / 30 / 36 / 40 / 46 / 56 per category for 1200 … 3000, set from the size of the ladder's must-know topics; tune it when the club has data);
    - **show the 5 largest gaps** (lowest you / benchmark); the bar is pink under 40%, sun under 70%, lime otherwise; "N to go" = benchmark − you. A footer names the 3 strongest categories and how the benchmark was made (member count, or the fixed table).
  - **Ready topic:** a topic on a ladder up to the target's, with essential problems, that is not done, and whose prerequisites are all done. A topic is done as in the rules below (every essential problem solved); a prerequisite with no essential problems counts as done.
  - **Weekly plan** (Monday to Sunday, IST). It is built on the member's first visit of the week, and again on "Rebuild"; nothing is written when the page is only viewed. A first visit mid-week builds from today.
    - Each day gets one ready topic, taken in turn from the biggest gaps (the next category in turn each day), plus N unsolved problems (N = problems a day, 2 to 5, default 3). A category with no ready topic or no unsolved problems is skipped.
    - Problems are chosen with ratings from rating − 100 to rating + 150 (an unrated member plans from 800); essential problems are chosen first, then the day lists them from easiest to hardest. If the window runs short, the nearest problems outside it fill in. A problem appears once a week.
    - **Counted-contest days** (contests with `counts = 1` that start that IST day) are "Light day": one warm-up rated at most rating − 300 and unsolved, the contest name and time, and the member's upsolve goal for it (contest goal, then default, then the fallback, as in 9.4).
    - **Days up to an assignment's deadline** use that assignment's remaining problems (N a day, earliest deadline first, up to the Monday after the week; problems the member must log by hand are left out). They count for the plan and for the assignment.
    - **Rest day** (default Sunday) holds only what was carried over. A contest day beats the rest day.
    - Problems tick off by themselves when a solve of that problem exists.
    - **Carry-over** at 00:01 IST: the unsolved problems of the day that just ended move to today, two at most per member, earliest first. Warm-ups are not carried, a problem is carried once, and nothing moves into a new week. The rest stay on their day as missed. Today then shows a "+N from <day>" chip.
    - **Weekly ring** = done / planned for the week. "On track" when done is at least the problems planned on days before today; otherwise "Behind". The target card also shows last week's done / planned.
    - **Rebuild** replaces today and the days after it (including carried problems) and keeps past days; the problems a day, rest day and target in "Your plan" are saved with it and carry into next week's plan.
  - **Add to my plan →** on a topic page puts that topic's unsolved problems (N, chosen as above) on the first empty day from today that is not the rest day, or on today when there is none, building the week first if needed, then opens My plan.
  - **Practise →** on a gap opens Problems filtered to a ready topic of that category (else any topic of it), unsolved, rated target − 300 to target.
- **Bookmarks:** any problem can be saved to Practice › Saved.

**Rules:** a topic is **done** when the member has solved every problem marked essential for it. Progress is computed from solves, never stored. Estimated ratings show a `~`.

*Done when:* for a member with known solves on local D1, ladder progress, topic done marks and Problems filters match a hand count; a bookmark shows in Saved; and a re-import with no changes writes nothing.

## 9. Practice

### 9.1 Assignments [new]

The coach creates assignments **on CP Ladder only**. OOPS.Grind reads them **once a day at 06:00 IST**, plus "Sync now". It never writes to CP Ladder.

- **Sync:** the Worker dispatches the `sync-cpladder` job at 06:00 IST. The job reads the **public** assignments owned by the coach's CP Ladder account (`cpladder_owner` in `settings`, default `Anshul_Johri`) from `/api/assignments` and `/api/assignments/<id>`: id, title, description, problems (judge and problem id) and last update. It posts them to `/ingest/assignments`. CP Ladder has no deadlines, groups or assignees, and only public assignments can be read, so the coach publishes the ones meant for the club.
- **New assignment:**
  - Created for All members and flagged under "Needs a look", so the coach can pick the group.
  - The "New assignment" push is queued for about 5 minutes later, so a coach can still fix the group.
  - With no deadline on CP Ladder, it's due 7 days after it arrives.
- **Changed:** title and problems update in place, and added problems trigger one push. A removed problem disappears; bonus already earned stays.
- **Gone from CP Ladder:** hidden from members. Points earned stay.
- **What OOPS.Grind sets:** group, deadline and bonus multiplier (editable on the admin page), pushes, the Home card, progress and nudges.
- **Bonus:**
  - a **×1.5 multiplier** (default from the setting `assignment_multiplier`; editable per assignment, where 1 means no bonus): the solve earns an extra of half its normal points;
  - only for solves made **after the assignment arrived and before its deadline**;
  - older solves still tick the problem off, with no bonus;
  - if the problem is in two assignments, the larger multiplier applies;
  - the extra is stored in `solves.assignment_bonus` and already included in `points` (see 11.1 for stacking with other bonuses).
- **Judges we can't track** (USACO, Kattis…): the problem is marked `manual`. The member ticks it off by logging it (12.3). No bonus.
- **Members see** Practice › Assignments:
  - the current assignment with deadline, "From your coach on CP Ladder · for <group>", progress, bonus earned per problem, "N of M members finished" and "Synced from CP Ladder today, 6:02 AM";
  - "Also due" and "Past assignments" alongside.
- **Reminders:** 2 days before the deadline and at 20:00 IST on the last day, only to members with problems left.
- **Progress** is a join of the assignment's problems with solves (and logged problems for `manual` ones). It is never stored.

*Done when:* with a saved CP Ladder response as a fixture, a new assignment reaches exactly its group, a changed one updates and pushes once, a deleted one disappears, and a solve made after arrival earns 1.5× its normal points (an extra of half) while an older solve ticks it off without a bonus.

### 9.2 Daily: problem of the day [live, changed]

Four problems a day, one per division, published at 00:00 IST. Divisions are defined in 9.2.1.

- **Source:** the CP Ladder problems (the Learn problems), not Codeforces' whole problemset, by their difficulty estimate, both ends included:

  | Division | Range |
  |---|---|
  | Div 4 | 1000–1300 |
  | Div 3 | 1300–1500 |
  | Div 2 | 1500–1800 |
  | Div 1 | 1900–2300 |

- **Judges:** only Codeforces (`cf`) and AtCoder (`atcoder`), the judges whose solves we sync automatically, so every solve can be checked.
- **Picking:** at random within the range. Never a problem anyone currently in that division has solved (their synced solves and full Codeforces histories), and never one used as a problem of the day in the last 90 days.
- **The chain:** a member sees only their own division's problem. Once they solve it, the next division up unlocks (Div 4 → Div 3 → Div 2 → Div 1), and so on until Div 1. A Div 1 member has just the one. See the rule below.
- **Tags** are hidden by default, per problem. "Reveal tags" asks first ("Reveal tags? You'll get normal points instead of 1.5×."). The reveal is saved on the server and can't be undone.
- **Reward:** the solve earns **1.5× its normal points** (an extra of half the normal points), or **1×** (no extra) if the tags of that problem were revealed first. It applies only on that problem's IST day and only to a problem in the member's unlocked chain, and is added at insert (see 11.1 for how bonuses add up and stack).
- **Streak:** solving the member's own division's problem extends the problem-of-the-day streak. The chain problems above it don't count towards it.
- **Card:** the current problem and its division ("Problem of the day · Div 3"), "Solved! Next: Div 3 problem unlocked" after a solve, "Solved by N of M in your division", the multiplier still available, and when the next problems arrive. Practice shows who in your division has solved it.
- **Push:** 08:00 IST: "Problem of the day is up. Your Div 3 problem is waiting."

**Chain rule (exact).** Let *k* be the member's division when the solve is inserted. A solve of division *j*'s problem of the IST day it was solved on is in the chain, and counts as a problem-of-the-day solve (`solves.potd_division = j`), when:

- *j* = *k*; or
- the member already has a counted solve of division *j + 1*'s problem that same IST day (the chain goes up, so division numbers fall).

Solving a problem before the one below it is solved gives no extra for it, and it stays that way even if the earlier problem is solved afterwards. Solves are judged oldest first, in the order they were made. A counted solve earns the multiplier above unless a bigger bonus applies to it (11.1).

### 9.2.1 Divisions and the practice tag [new]

- **Division from rating:** from the member's current Codeforces rating: under 1200 or unrated → **Div 4**; 1200–1399 → **Div 3**; 1400–1899 → **Div 2**; 1900 and above → **Div 1**.
- **Set by hand:** an admin can set a member's division on Admin › Students. A division set by hand stays fixed, even if the rating changes, until the admin clears it back to "Auto". Each set or clear is logged.
- **Where it shows:** a small "Div 2" badge on the profile, leaderboard rows, the admin Students list (with the editor) and the problem-of-the-day card.
- **Practice tag**, visible to everyone, with three states: **Not a member yet** (the default for everyone, including all existing accounts), **Active member** and **Inactive member**. An admin chooses who is a club member on Admin › Students or in the Member column of Admin › Members (a toggle that can be undone; each change is logged; coaches see the column but cannot change it). Becoming a member puts a message in their bell (labelled "Just you") and pushes it: "Welcome to the club 🎉 / Congrats! You're now an official member of the club.", opening their profile (always on; nothing is sent when it is undone, and making them a member again sends it again). Only for members: **Inactive** if they solved fewer than **30** distinct problems in the last 30 days (rolling; any row in `solves`, history included), otherwise **Active**. The 30 is the setting `inactive_solves_30d`. It shows on the profile, leaderboard rows and the admin Students list. **Scope: this changes the tag only.** It does not change leaderboard eligibility, attendance, the problem of the day, scoring or anything else. This is not `users.active` (an enabled account) and not the "active member" of the engagement KPIs (synced in 7 days).

### 9.3 Daily: weekly goal [live]

- **Setting it:** N problems (3, 5, 7 or 10) rated at least R (1000, 1200, 1300 or 1400). The suggestion is the 4-week average + 1.
- **Timing:** each goal runs Monday 00:00 to Sunday 23:59 IST. It can be changed until Wednesday 23:59, then it locks.
- **What counts:** scored solves on any judge with a Codeforces-equivalent rating ≥ R.
- **Display:** a progress ring on Home and Practice.

### 9.4 Upsolves [changed]

After every counted contest, each member gets an upsolve queue: the problems **inside their goal** that they didn't solve during the contest. The queue is the same whether they took part or not, because missing the contest doesn't skip the upsolve.

**Goals [new]**
- **Defaults:** one per contest type. For Codeforces types the goal is a letter ("up to C" = the first 3 problems; sub-problems such as D1/D2 count separately). For CodeChef Starters it's a number of problems.
- **One contest:** the next counted contest shows a picker (A–F, or 1–n). A choice applies to that contest only.
- **Lock:** a goal can be set or changed until the contest's start; the API refuses changes after that.
- **Which goal applies:** the contest goal, else the member's default for that type, else the **fallback table** below. It's always clamped to 1…n.
- **Types:** Codeforces Div. 4, Div. 3, Div. 2, Educational, Div. 1 + 2, Global, and CodeChef Starters. These are the contest types the club tracks; AtCoder and LeetCode contests are not included.

**Fallback table** (the old rule, used only when a member set no goal). Problems are taken in order from A. *n* is the number of problems; *R* is the member's CF rating at contest time, with unrated counting as under 1200.

| Contest type | Top | Just under | Middle | Lower | Lowest |
|---|---|---|---|---|---|
| Div. 4 (rated < 1400) | 1400+: all *n* | 1300–1399: *n* − 1 | 1200–1299: *n* − 2 | under 1200: *n* − 3 | — |
| Div. 3 (rated < 1600) | 1600+: all *n* | 1400–1599: *n* − 1 | 1200–1399: *n* − 2 | under 1200: *n* − 3 | — |
| Div. 2 and Educational (rated < 2100) | 2100+: all *n* | 1900–2099: *n* − 1 | 1600–1899: *n* − 2 | 1400–1599: *n* − 3 | under 1400: *n* − 4 |
| Div. 1 + 2 and Global | 2100+: first 7 | 1900–2099: first 6 | 1600–1899: first 5 | 1400–1599: first 4 | 1200–1399: first 3; under 1200: first 2 |
| CodeChef Starters | — | top 20% of their division: all *n* | everyone else: *n* − 2 | — | — |

The fallback is never fewer than 2 or more than *n*. For Div. 1 + 2 and Global, "first k" uses the contest page order. In the default-goals editor, a member's suggested value comes from this table.

**Queue rules**
- **Past the goal:** problems past the goal are shown as "Past your goal" with **+ Add**, which puts them in the queue.
- **Done:** an item is done as soon as the member solves it, any time and any way.
- **Reminders:** 2 days and 6 days after the contest while items remain. After that the queue stays but goes quiet.
- **Goal hit:** every problem inside the goal was solved during the contest. Each contest shows "Goal hit", "Goal missed · 2 of 4" or "Queue cleared".
- **Record:** "Goals hit X of Y" over the last 8 counted contests. When a member hit their goal in 3 of their last 4 contests of a type and the goal is below *n*, the app suggests one more problem ("Ready to try up to D?"). It never raises the goal by itself.
- **Which contests:** counted contests only, starting with contests verified after launch. A parallel Div. 1 round uses the Div. 2 list, and a solve of the same problem in Div. 1 counts.
- **Platforms:** Codeforces first; CodeChef once its adapter returns per-problem results.

*Done when:*
- for a verified Codeforces round on local D1, a member with a contest goal, one with only a default, and one with neither each get the right queue;
- a goal change after the start is refused;
- + Add works;
- an item solved later is marked done within one sync;
- the goal record matches a hand count.

### 9.5 Saved [new]

Problems bookmarked from Learn, with "Hide solved".

---

## 10. Compete

### 10.1 Contests and attendance [live]

**Contests that count**
- **Codeforces:** only Div. 2, Div. 3, Div. 4, Educational and Div. 1 + Div. 2 rounds.
  - Everything else doesn't count: Global Rounds (unless an admin ticks one on), pure Div. 1 rounds, and special rounds (Kotlin Heroes, April Fools, testing rounds, Q#).
  - A pure Div. 1 round running in parallel with a counted Div. 2 round is merged into the Div. 2 entry, so a member in either one is present.
- **CodeChef:** Starters (all divisions are one entry).
- **Admin controls:** admins can untick any contest, mark one ★ mandatory, or add custom contests (10.4).

**Rules**
- Every counted contest creates one attendance entry per active student (1st–4th year, admins included) with an approved handle on that platform. Coaches and alumni get none.
- **Present:** a submission in the contest as a live participant, during the contest. On Codeforces, `CONTESTANT` and `OUT_OF_COMPETITION` both count.
- **Excused:** set by an admin or an exam week. It doesn't count against the member.
- **Absent:** no live submission, and a reason is required.
  - A virtual or practice attempt later is still absent, though its solves count for points.
  - The exception is a club virtual set to count (10.3).
- **Decided by data:** present or absent comes from the platform's data, not the RSVP. Someone who said No but took part is present.
- **RSVP:** kept separately, so admins see "said Yes, didn't show". RSVPs are accepted until the contest is verified.
- **Reason types:** `exams`, `travel`, `illness`, `clash`, `forgot` and `other`, plus optional free text (required for `other`).
- **Manual edits win:** a manual edit by an admin always wins over the automatic result.

**Notifications**

| When | Message | Action |
|---|---|---|
| T − 3 h (mandatory only) | "Must attend: … starts at 8:05 PM" | Opens contest |
| T − 60 min | "Codeforces Round 1095 (Div. 2) starts at 8:05 PM — in 1 hour." | Opens contest |
| T − 5 min | "Codeforces Round 1095 starts in 5 min. Giving it?" | **Yes** / **No** (No asks for a reason) |
| About 20 min after the end (present) | "Marked present for Codeforces Round 1095." | none |
| About 20 min after the end (absent, no reason yet) | "You missed Codeforces Round 1095. Why?" | Opens the reason form |

A No with a reason becomes the absence reason, and no "why" push follows. Members with a pending reason see a banner on Home until they answer. Members in an exam week get none of these pushes.

**Contests page:**
- the next must-attend contest with RSVP and countdown;
- "Coming up" with RSVP pills;
- "Your past contests" with results;
- an "I took part" button on other-site contests;
- the duel rating card;
- a club-virtual card.

*Done when:* a contest inserted locally 6 minutes ahead produces the T−5 push on a real device; answering No + reason from the notification stores it; after the end, a handle with a live submission is present and one without is absent with the stored reason.

### 10.2 Duels [live]

Both players need an approved Codeforces handle. Unrated players count as 1200.

1. **Challenge:**
   - an opponent, or "random within ±200 CF rating";
   - difficulty Easy (average − 300 to − 100), Even (average ± 100) or Hard (average + 100 to + 300), where the average is the two CF ratings rounded to 100;
   - a time limit of 30, 45 or 60 minutes (default 45).
2. **Invite:** a push with Accept / Decline, expiring after 10 minutes. Each person can have at most 3 open invites and 1 live duel.
3. **Start:** a random Codeforces problem in range that neither player has solved, not from a round in the last 3 months. The server records start *S* and end *E* = *S* + limit. Both players see the problem at the same moment.
4. **Result:**
   - the first Accepted wins, and nobody solving it in time is a draw;
   - "Give up" is a loss, unless that player's Accepted made before giving up is found.

**How the result is decided.** Only Codeforces submission data decides, never button presses.
- **What counts:** submissions on the duel problem (matched by contest id and index) made at or after *S* and before *E*.
- **Each check:** reads both players with `contest.status` on the problem's contest (2 s apart).
- **When checks run:** every minute; on "I submitted, check now" (at most once every 20 s per duel); and once just after *E*.
- **Deciding:**
  1. The earliest `OK` by `creationTimeSeconds` wins; on an exact tie, the lower submission id.
  2. If the other player has an earlier counting submission still being judged, the duel shows "Judging…" and waits.
  3. After *E*, with nothing Accepted and nothing pending, it's a draw. A pending submission made before *E* is waited on for up to 15 minutes, then treated as not Accepted.
  4. If Codeforces is down, the duel shows "Checking…" and is decided from the timestamps later.
- **Time shown:** `creationTimeSeconds − S`.

**Rating and limits**
- **Duel rating:** Elo from 1200, K = 32, separate from leaderboard points.
- **Where it shows:** a duel board, feed items ("@a beat @b on a 1500 in 18 min"), and a live status anyone can watch. Spectators don't see the problem until it ends.
- **Cap:** at most 10 live duels at once; further accepts wait with "Starting soon".

*Done when:* two test accounts play a full duel; the winner is right in all three cases (no click, the slower player clicks, an earlier pending verdict); ratings update.

### 10.3 Club virtuals [live, changed]

- **Scheduling:** an admin, or a coach from the contest designer, schedules a past Codeforces round (by contest id) or a designed set for a start time.
- **Members get:** RSVP, the usual reminders and a "Club virtual" tag.
- **Who counts:** members who start the virtual within 15 minutes of the club start.
- **Attendance:** "Counts for attendance" is off by default. When on, participants are present and everyone else is absent.
- **Standings:** live club-only standings, refreshed every 2 minutes, with solve times and wrong-try counts.
- *Done when:* participants appear in standings within 2 minutes of a submission, and non-participants don't.

### 10.4 Custom contests [live]

- **CF gym/group:** read automatically like normal rounds. Private groups we can't read need manual entry.
- **Other site:** the member taps "I took part", and an admin confirms on Attendance.
- **In person:** attendance comes from Sessions check-in.
- Every type gets the normal reminders.

---

## 11. Leaderboard

### 11.1 Scoring [live]

- Every first accepted submission per problem, on any tracked judge, made after that handle counts.
  - Solves from before then show on the profile as history and earn nothing.
  - A new handle's first sync is always history.
- Each solve earns points by the formula in `ARCHITECTURE.md → Scoring`: harder problems are worth much more, problems above your own rating get a bonus, and live contest solves get ×1.5.
- **Bonuses** are always added on top of the solve's normal points, never replacing them:
  - **Normal points** are what the solve earns by the usual formula, including the above-rating bonus and the live ×1.5. Those stay part of normal points.
  - Every bonus is an **extra** = normal points × (multiplier − 1), rounded to 1 decimal, added to `points` at insert and recorded in its own column (`solves.potd_bonus`, `solves.assignment_bonus`; both keep decimals).
  - **Problem of the day:** multiplier 1.5, or 1 (no extra) if the tags were revealed first (9.2). Settings `potd_multiplier` and `potd_multiplier_revealed`.
  - **Assignment:** multiplier 1.5 by default (9.1). Setting `assignment_multiplier`.
  - **Stacking:** if one solve qualifies for several bonuses (for example today's problem of the day that is also in an assignment), **only the biggest extra applies** and the other columns get 0. On a tie the problem of the day is used. A problem-of-the-day solve still counts for the chain and the streak even when the assignment's extra is the bigger one.
- **Daily judges [new]:**
  - CSES, SPOJ, VJudge and UVa solves score only when the problem has an official rating or a CP Ladder estimate; otherwise they're kept at 0 points;
  - their `solved_at` is the run that first saw them (UVa gives real times), and they are never live.
- **Same problem on two judges** counts once. VJudge solves are mapped to the original judge where we track it.
- **Fairness changes:** points are never recomputed when rules change; new values apply to new solves. Fairness can void or adjust points (14.10).

### 11.2 Rankings [live]

- **Periods:** Today, This week (Monday–Sunday IST), This month and Season. Filters: year and platform.
- **Each row:** rank, movement vs the previous period, name, year, points, solves, and the hardest problem by Codeforces-equivalent rating.
- Only members with at least one solve in the period are listed. Equal points share a rank.
- **Top three:** a podium.
- **Your row:** highlighted, with a chase bar ("22.3 pts behind @meera for #5").
- **Sidebar:** points per year of study, biggest climbers, toughest solves, and the weekly challenge (the club solves 50 problems rated 1400+ this week, with your contribution).
- **Rank chip:** your weekly rank shows in the nav.

*Done when:* a Codeforces AC appears within about 2 minutes, other platforms within 5–10 minutes for active members and within a day for others, and points match the formula.

### 11.3 Feed [live, changed]

The latest solves across the club ("Aman solved 1700 · dp, greedy · 12 min ago"), duel results, and **finished assignments [new]**.

### 11.4 Badges [live]

12 badges, each earned once:

| Badge | How to earn it |
|---|---|
| First AC | First tracked accepted solve |
| On a roll | 7-day solve streak |
| Unbreakable | 30-day solve streak |
| Regular | Present at 5 counted contests in a row |
| Iron attendance | Present at 10 in a row |
| Upsolver | Clear 10 upsolve items |
| Daily driver | Solve the problem of the day 7 days in a row |
| Goal getter | Hit the weekly goal 4 weeks in a row |
| New colour | Reach a new Codeforces rank colour |
| Duelist | Win a first duel |
| Giant slayer | Beat a duel opponent whose duel rating is 200+ higher |
| Top of the board | Finish a week at #1 |

- **When checked:** on events, plus a nightly sweep.
- **Earning one:** a push, and a celebration the next time the app opens.
- **Locked badges:** show progress ("8 of 10").
- Season and member-of-the-month badges are extra (14.11).

### 11.5 Rivals [live]

- **Picking:** each member picks one rival from any profile, and can change or remove it at any time. The person picked isn't told.
- **Home card:** this week's points, solves, contests and duels side by side.
- **Push:** when your rival passes you this week, at most once a day.

### 11.6 Sunday recap [live]

At Sunday 21:00 IST, a push opens a 3-page story:
1. points, rank and change, solves and hardest solve, contests;
2. streak, top topic, duel record, weekly goal;
3. a club shoutout (the biggest climber) and next week's contests.

It replaces the dinner nudge that evening.

---

## 12. Profile, handles and the record

### 12.1 Profile overview [live]

- **Header:** name, @username, year, and handle chips for every linked judge (rating where there is one, otherwise "88 solved").
- **Stat tiles:** points this month, solves, attendance (own profile and admins only), streak, CF rating with max.
- **Activity:** 26 weeks, with active days, longest streak and best day.
- **Ratings:** CF rating chart, and other ratings converted to one scale (display only; scoring uses the CF rating). CodeChef, AtCoder and LeetCode ratings refresh nightly.
- **Topics:** top topics with a weak-topic hint.
- **Contest history:** own profile and admins only, with any coordinator note.
- **Coordinator note:** shown on your own profile.

### 12.2 Problems solved [new]

A second profile tab, **Problems solved**, visible on anyone's profile.
- **Judge counters:** All, CF, CC, LC, CSES, SPOJ, AtCoder, VJudge, UVa, Logged by you. Each has a "live" or "daily" tag and acts as a filter.
- **Search and filters:** search by name or code; filter by rating and topic; sort by newest, oldest, rating high or rating low.
- **Each row:**
  - problem name and code, linking to the problem;
  - judge;
  - rating (`~` for estimates);
  - topics;
  - solved date with how it was found ("Codeforces", "seen in the 6 AM sync", "history import, no points", "logged by you");
  - points.
- **Paging:** 25 per page.
- **Download CSV** of the whole filtered list, on your own profile only.
- A note explains live vs daily judges and logged problems.

*Done when:* for a member with solves on 5 judges and 2 logged problems on local D1, every count matches a hand count, filters narrow correctly, and the CSV has every filtered row.

### 12.3 Log a problem [new]

For problems on sites we don't sync.
- **Form:**
  - problem link (judge and name filled in when recognised); otherwise judge (USACO, Kattis, HackerRank, GeeksforGeeks, Other) and name;
  - date solved (default today, never in the future);
  - optional rating, topics and solution link;
  - if CP Ladder knows the problem, its rating and topics fill in.
- **Rules:**
  - 0 points;
  - a duplicate is refused ("Already in your list");
  - only the owner can edit or delete;
  - a later synced solve of the same problem deletes the logged row;
  - logging a `manual` assignment problem ticks it off;
  - at most 30 logged problems per member per day (from `settings`).

*Done when:* each rule holds over HTTP on local D1.

### 12.4 Handles [live, changed]

- **Required handles:** each student needs Codeforces and CodeChef to finish onboarding; coaches and alumni need only Codeforces; admins may skip. Everything else is optional.
- **Onboarding and Settings ask for all eight handles** (Codeforces, CodeChef, AtCoder, LeetCode, CSES, SPOJ, VJudge, UVa). Only the required ones block onboarding; the rest are marked "Optional". Each field has a collapsed "How do I find it?" with short steps and how it is verified, written once in `shared/judges.ts`.
- **Uniqueness:** one handle per judge per member, and a handle can't be linked by two members.
- **Codeforces and CodeChef verify themselves:**
  - after linking, the member taps "Start verification" and gets a random problem (Codeforces: rated 800);
  - they submit code that gives a Compilation Error (Codeforces) or Wrong Answer (CodeChef) within `verify_minutes` (5 by default), then tap "Verify";
  - a verified handle stays verified, and a different handle needs verifying again.
- **AtCoder and LeetCode** count as soon as they're linked.
- **CSES, SPOJ, VJudge and UVa [new]** go to coordinator approval. CSES asks for the user ID number: the digits in `cses.fi/user/316452`, and a pasted link is cut down to the number.
- **Admin check [new]:** next to each waiting CSES, SPOJ, VJudge or UVa handle the admin sees a "How to check" hint and a link to the public profile (UVa links to uHunt, which has no page by name).
- **Admin override:** admins can approve or reject any handle by hand, which overrides verification. Unverified or rejected handles aren't tracked, and a rejected one shows "Rejected — contact an admin".

### 12.5 Notification preferences [live]

Settings has a switch for each of:
- 1 hour before;
- 5-min RSVP;
- after contest;
- assignments **[new]**;
- practice reminders;
- streak about to break (9 PM, off by default);
- meal-time nudges;
- rival alerts;
- badges;
- weekly recap.

Duel, announcement and nudge pushes are always on. Nobody gets more than one push of the same type in a minute.

### 12.6 Streak reminder and meal nudges [live]

- **Streak reminder:** opt-in, at 21:00 IST, if you haven't solved today and have a streak of at least 1.
- **Meal nudges:** on by default, at breakfast 9 AM, lunch 1 PM, snacks 5 PM and dinner 9 PM IST.
  - Lines don't repeat for 30 days per meal.
  - If you've already solved that day, a congratulating line is used instead (these repeat every 10 days).
  - If you haven't, and at least 2 others have, the line adds "{n} clubmates already have."
  - The streak reminder replaces dinner's line.

---

## 13. Announcements and updates [live]

- **Announcements:**
  - title (≤ 80), message (≤ 280), audience (everyone, one year of study, or admins), optional link, send now or schedule, and "Pin to Home" (one pin at a time);
  - delivered as a push plus an inbox behind the bell, with an unread dot;
  - the sent list shows "seen by N of M".
- **In-app updates:**
  - over-the-air updates download silently and show "Update ready · Restart to update" ("Later" shrinks it to an Update pill);
  - `GET /api/app-version` drives a dismissible "New app version" sheet (below `latest`, at most once a day) and a blocking screen (below `min`);
  - the website shows a "New version · Refresh" toast after a deploy.

---

## 14. Admin (web only)

The admin area is a sidebar workspace at `/admin/*`. The app has no admin screens, but admins get pushes there.

**Principles:**
- every write is logged in `audit_log` (who, when, what, before → after) through `adminWrite`;
- nothing is punished automatically: checks only flag;
- every threshold lives in `settings` and is editable on Rules, with changes applying from 00:00 IST the next day.

**Sidebar:**
- **Run the club:** Overview · Members · Students & handles · At-risk · Attendance · Exam weeks · Contests · Sessions
- **Coach [new]:** Groups · Assignments · Contest designer
- **Engagement:** Engagement · Fairness · Seasons
- **Communicate:** Announcements (incl. club virtuals) · Digest · Reports
- **Settings:** Admins & audit log · Rules

Count badges: Overview (open inbox items), Students & handles (handles waiting), At-risk (flagged), Fairness (open flags), Coach › Assignments (Needs a look items) **[new]**.

**What coaches see:** a short sidebar labelled COACH with Groups · Assignments · Contest designer, then Club with Members · Attendance (their groups only), and the note "Coaches see these pages only."

### 14.1 Overview [live]
- **KPIs:** attendance over 4 weeks vs the 70% goal; active this week; POTD solve rate; duels this week.
- **Action inbox**, with tabs per type:
  - **Handle:** Approve / Reject;
  - **Reason:** absent with no reason for 2+ days → Remind / Excuse;
  - **Flag:** Review / Clear;
  - **Deletion:** Delete account / Dismiss.
- **Charts and lists:** an attendance trend over the last 10 contests (lime when ≥ 70%), the top 3 at-risk members, and upcoming contests with an RSVP split.

### 14.2 Members [live]
- **Table:** name, batch, @username, CF rating, attendance %, last solve and status, with filters and search.
- **Drawer:** stats, the last 8 contests, handles, a note to the member (shown on their profile; saving a change pushes them), and deactivate / make admin.

### 14.3 Students & handles [live]
- **One card per student:** change username, deactivate / reactivate.
- **One row per handle:** Waiting / Approved / Rejected, plus a "Not found" chip.
  - Waiting → Approve / Reject.
  - Approved → Remove approval.
- A "Only show handles not verified yet" filter. No bulk approve.
- **Deactivating:** hides the member everywhere and keeps their history. Reactivating restores everything.

### 14.4 At-risk [live]
- **Built nightly at 01:00 IST.** A member is flagged by any of:
  - no solves in 7 days;
  - 2 absences in a row (no reason, not excused; a missed mandatory contest counts as two);
  - attendance down 20% vs their previous month.
- **Nudge:** a push from a template, at most once per person every 3 days.
- **"OK for 2 weeks":** hides the member until the date.

### 14.5 Attendance [live]
- **Grid:** members × contests, with each cell Present ✓, Excused X, absent with reason (letter) or no reason ?. ★ marks mandatory contests.
- **Editing:** a side panel to edit an entry, with an optional note shown to the member.
- **Rate:** present ÷ (contests − excused), next to "said yes, didn't show".
- **Also:** KPIs, reasons by type, an exam-week banner, filters and Export CSV.
- Manual entries survive automatic runs.

### 14.6 Exam weeks [live]
- **Create:** name, dates and batches, with a preview of the entries affected.
- **Toggles:** excuse contests automatically; mute POTD and upsolve reminders; hide from at-risk during the week and for 3 days after.
- **Deleting** un-excuses entries that weren't edited by hand.

### 14.7 Contests [live]
- **Tabs:** Upcoming and Past.
- **Per contest:** a Counts toggle (Div. 1 off by default) and a ★ Mandatory toggle.
  - Mandatory means a "Must attend" tag, the T−3h reminder, double weight in reports and at-risk, and an alert on a no-reason absence.
- **Add custom contest:** see 10.4.

### 14.8 Sessions [live]
- **Suggested topics:** from the topic map.
- **Create:** title, date, time, room, batches, an optional practice set, and "announce + remind 1 hour before".
- **Check-in:** a live counter and a tappable name list.

### 14.9 Engagement [live]
- **Shows:** a batch filter, KPIs, weekly active members over 10 weeks, and feature use over 30 days (POTD, upsolve, duels, virtuals, rivals, **assignments [new]**).
- **Topic map:** the share of each batch's members with 3+ solves per tag.
- **Data:** precomputed nightly into `stats_daily`.

### 14.10 Fairness [live]
- **Nightly checks:**
  - more than 30 solves in a day;
  - 3+ solves rated ≥ 400 above own rating within 20 minutes;
  - the same problem solved by two members within 10 minutes with identical language, time and memory (live contest solves skipped);
  - another club member solving a duel's problem during that duel.
- **Actions:** Clear, Adjust points (± with a reason the member sees) or Void solves (requires a reason).
- Everything is reversible from History.

### 14.11 Seasons [live]
- **Season leaderboard:** each season is a separate leaderboard for a date range; all-time points never reset. A season starts at midnight IST (decided 2026-12-03).
- **Member of the month:** picked automatically on the 1st (biggest % gain, minimum 10 solves). An admin can override, and announcing it gives a badge.
- **Season end:** the board freezes, the top 3 get a season badge, and everyone gets a recap.

### 14.12 Announcements, Digest, Reports [live]
- **Announcements:** see 13; club virtual scheduling sits here too.
- **Digest:** last 7 days at Admin › Digest, with no email:
  - attendance and its change, active members, club solves, turnout per contest;
  - members with no solves in 7 days, pending reasons, handles waiting;
  - top 3 climbers and new sign-ups.
- **Reports:** for a period, with summary, attendance by batch, top performers, rating growth, a per-member table and sessions. PDF via the browser's print, CSV from the Worker.

### 14.13 Admins & audit log [live]
- **Adding admins:** by email (the account must exist).
- **Removing admins:** you can't remove yourself, the last admin, or an `ADMIN_EMAILS` admin.
- **Audit log:** filterable, 50 per page.

### 14.14 Rules [live, changed]

Every number lives here, with a save bar. Saving is logged. Changes apply from 00:00 IST the next day.

| Group | Setting | Default |
|---|---|---|
| Points | POTD multiplier / with tags revealed | ×1.5 / ×1 |
| | Live contest multiplier | ×1.5 |
| | Assignment multiplier before the deadline **[new]** | ×1.5 |
| Practice tag **[new]** | Inactive if fewer solves in 30 days than | 30 |
| Assignments **[new]** | Default deadline when CP Ladder has none | 7 days |
| | Sync time | 06:00 |
| | Sync now cooldown | 10 min |
| | Nudge limit | 1 per assignment per day |
| | CP Ladder owner | `Anshul_Johri` |
| Fairness | Max solves per day | 30 |
| | Fast hard solves | 3 in 20 min |
| | Matching solves window | 10 min |
| At-risk | No solves for / absences in a row / attendance drop | 7 days / 2 / 20% |
| | Nudge limit / "OK for" snooze | 1 per 3 days / 14 days |
| Attendance | Goal / reason inbox after / exam-week grace | 70% / 2 days / 3 days |
| Seasons | Member of the month minimum | 10 solves |
| Record **[new]** | Logged problems per day | 30 |
| Reminders | POTD / mandatory reminder / streak / recap | 08:00 / 3 h before / 21:00 / Sun 21:00 |

The upsolve fallback table is shown read-only.

### 14.15 Coach › Groups [new]
- **Built-in groups:** All members, each year (1st–4th), each ladder (from CF rating).
- **Year and ladder groups** store a rule, not members, so they never go stale.
- **Custom groups:** pick members, or paste Codeforces handles. Handles that aren't members count only for the contest designer's "already solved" check.
- **Table:** group, kind, members, how it updates, and what uses it.
- *Done when:* a member who moves up a year or crosses a ladder's rating is in the right group the next day without anyone editing it.

### 14.16 Coach › Assignments [new]
A read-only mirror of CP Ladder (rules in 9.1).
- **Header:**
  - subtitle: "Your coach sets them on CP Ladder. OOPS.Grind copies them here every morning and handles the reminders.";
  - "Sync now" (cooldown 10 min);
  - "New on CP Ladder ↗".
- **Sync status:** last run, what changed (new / changed / unchanged), next run, and counters. A failure shows the error and the retry time; failed syncs retry hourly until 12:00 IST.
- **Each assignment:**
  - a tag: New today, N problems added, or Live;
  - a meta line with problems, judges and who was pushed;
  - editable group, deadline and bonus multiplier;
  - the done count, and Progress →.
- **Needs a look:** new assignments still on All members (pick a group), and problems that can't be checked automatically.
- **When a new one arrives:** switches for push right away, reminders, the 7-day default deadline, and showing on Home.

### 14.17 Coach › Assignment progress [new]
- **Counts:** finished, halfway and not started.
- **Grid:** who solved which problem, plus the problems the group is stuck on.
- **Nudge:** "Nudge N not started", with a push preview, at most once per assignment per day.
- **Extend deadline.**
- *Done when:* the grid matches a hand count, and a nudge reaches only members who haven't started.

### 14.18 Coach › Contest designer [new]
- **Presets:** Div. 4 / 3 / 2 / 1 set a rating range per slot. Each slot has a topic, can be locked, and "Shuffle unlocked" re-picks the rest.
- **For:** a group.
- **"Already solved by":** Nobody / Up to 1 / Up to 3. It loosens automatically when a slot has no match, and says so.
- **"Schedule as club virtual"** creates a club virtual (10.3).
- **Picking** runs one SQL query per slot and never writes.
- *Done when:* every pick respects the "already solved by" setting for a group with known solves, and a scheduled set shows in Compete › Virtuals.

---

## 15. Ready for 100 members [new]

The Worker and Actions split stays. Already done: active members sync every run and others daily; platforms sync in parallel.

- **Push queue:**
  - everything that pushes inserts into `push_queue`;
  - each cron run sends due Expo rows in batches of up to 100 and up to 15 web rows;
  - failures retry a minute later and are dropped after 3 tries (logged in `push_errors`), and dead tokens are removed;
  - the T−5 RSVP is queued for web at T−7.
  - *Done when:* a push to 100 test subscriptions (60 Expo, 40 web) reaches all within 3 cron runs, with no run over 50 subrequests.
- **Fewer writes:**
  - one `sync_state` row per sync lane, updated once per run;
  - `handles` is written only when a new submission appears.
  - *Done when:* a simulated day for 100 members writes under 10,000 rows.
- **Cron slices:** at most one heavy job per minute (at-risk, fairness, `stats_daily`, and the badge sweep in 30 slices).
- **Health checks:** warn on more than 70,000 D1 writes yesterday, any cron run cut off for CPU, any active member not synced in 10 minutes, and more than 50 push rows older than 5 minutes.
  - *Done when:* `wrangler tail` on staging with 100 made-up members shows no `exceededCpu` over 2 hours, and each check fires at its threshold on local D1.

## 16. Notifications (all)

| Push | When | Switch |
|---|---|---|
| Contest T−3h (mandatory) / T−60 / T−5 RSVP / present / why missed | See 10.1 | 1 hour before / 5-min RSVP / after contest |
| Problem of the day | 08:00 IST | Practice reminders |
| Upsolve reminder | 2 and 6 days after a contest | Practice reminders |
| New assignment **[new]** | ~5 min after the sync finds it (~06:05 IST) | Assignments |
| Problems added **[new]** | After the sync that finds them | Assignments |
| Assignment reminder **[new]** | 2 days before the deadline, and 20:00 IST on the last day, if problems remain | Assignments |
| Coach nudge **[new]** | When pressed (once a day per assignment) | Always on |
| Duel invite / start / result | Immediately | Always on |
| Rival passed you | Immediately, once a day max | Rival alerts |
| New badge | Immediately | Badges |
| Sunday recap | Sun 21:00 IST | Weekly recap |
| Streak about to break | 21:00 IST | Streak (off by default) |
| Meal nudges | 9 AM, 1 PM, 5 PM, 9 PM IST | Meal-time nudges |
| Announcement, admin nudge, coordinator note | When sent | Always on |
| Welcome to the club | When an admin makes someone a club member | Always on |

Members in an exam week get no contest, POTD or upsolve reminders. Every push goes through the push queue.

## 17. Decisions (redesign)

| Topic | Decision |
|---|---|
| Where assignments are created | On CP Ladder only. OOPS.Grind never creates or edits an assignment's problems and never writes to CP Ladder |
| Learn content | Read-only from CP Ladder's public site: `problems.json` plus parsed page data for ladders, topics, resources and prerequisites |
| Assignment source | Public assignments owned by the coach's CP Ladder account; no user matching, since CP Ladder exposes no assignees |
| CP Ladder estimates | Count for points on daily judges, at every confidence level |
| New judges' verification | Coordinator approval; none of these sites gives a reliable self-check |
| CSES access | CSES statistics pages need a login, so the job signs in with a club CSES account (GitHub secrets) |
| Points on daily judges | Only when rated (official or CP Ladder estimate) |
| Logged problems | 0 points, owner-only edits, replaced by a synced solve |
| Upsolve goal default | The fallback table, so members who never set a goal see no change |
| Upsolve goal types | Only contest types the club tracks (no AtCoder or LeetCode contests) |
| Navigation | Five sections; every old URL redirects |
| Coach | A `coach` role, separate from `users.kind` |
| Divisions | From the current Codeforces rating (under 1200 or unrated Div 4, 1200–1399 Div 3, 1400–1899 Div 2, 1900+ Div 1); an admin can set one by hand and it stays until cleared to Auto |
| Practice tag | Three states: Not a member yet (default for everyone), and for members an admin has chosen, Inactive under 30 distinct solves in the last 30 days (a setting), otherwise Active; shown to everyone. Changes the tag only, nothing else. Not `users.active` |
| Problem of the day | Four a day, one per division, from CP Ladder problems on Codeforces and AtCoder in fixed ranges (Div 4 1000–1300, Div 3 1300–1500, Div 2 1500–1800, Div 1 1900–2300); never solved by the division, never repeated within 90 days |
| POTD chain | A member sees their own division's problem; solving it unlocks the next division up, to Div 1. A solve counts for division j if j is their division or they already have a counted solve of j + 1 that day. The streak counts only their own division's |
| Bonuses | Always an extra on top of normal points (normal × (multiplier − 1), 1 decimal), never a replacement. POTD ×1.5 (×1 if tags revealed first), assignment ×1.5. If a solve qualifies for several, only the biggest applies; a tie goes to the problem of the day |
| Learn Map | Replaced by My plan: gaps to the next rank turned into a weekly plan. No Map page; `/learn/map` redirects |

## 18. Out of scope

- Creating or editing assignments in OOPS.Grind, or writing to CP Ladder.
- Upsolve goals for AtCoder and LeetCode contests.
- Setting the upsolve goal from the T−5 push.
- Syncing Kattis, HackerRank or GeeksforGeeks (they can be logged).
- Calendar sync and streak freeze.
- **Needs a new APK:** QR attendance, sharing the recap as an image, a home-screen widget.
- Best-of-three duels and admin-editable badge rules.
- iOS app, Play Store, chat, comments, email to members, password sign-in, automatic cheating penalties.

## 19. Open questions

- [x] Learn content: read CP Ladder's public data (see 8).
- [x] Assignments: public `/api/assignments`, no login; no deadlines, groups or assignees (see 9.1).
- [x] CP Ladder's estimated ratings count for points, at every confidence level.
- [ ] Should LeetCode browser imports count after approval?
- [ ] Can a signed-in CSES account read another user's statistics page? (Test first.)

## 20. Constraints

- ₹0 running cost and no credit card: Cloudflare free plan (10 ms CPU and 50 subrequests per Worker run, 100,000 D1 rows written a day), GitHub Actions on a public repo, Expo. Workers Paid ($5/month) only if CPU cut-offs continue for a week after section 15 ships.
- **Rate limits:** Codeforces at most 1 call every 2 s; CodeChef 1 request every 7 s; every other site at most 1 request per second, with a descriptive User-Agent.
- One broken adapter must never break the others. A failed fetch is retried on the next scheduled run, never in a loop.
- Everything for members ships over the air; no new APK is needed.

---

## 21. Build plan (only what's left)

Phases A–D (add-ons) and the admin redesign are written. Their remaining real-world checks stay in `PROGRESS.md`. The work below is the redesign. Number tasks after the last one in `IMPLEMENTATION_PLAN.md` (55 today). Technical detail goes in `ARCHITECTURE.md → Redesign` (written in task 56).

### Phase E — Docs and scale
56. **Docs.**
    - Replace the old PRD and DESIGN files with this `PRD.md` and `DESIGN.md` (delete `PRD_ADDONS.md`, `PRD_ADMIN.md`, `DESIGN_ADDONS.md`, `DESIGN_ADMIN.md`, `PRD_REDESIGN.md`, `DESIGN_REDESIGN.md`).
    - Write `ARCHITECTURE.md → Redesign`, and update every reference in `CLAUDE.md`, `CODEMAP.md`, `IMPLEMENTATION_PLAN.md`, `TESTING.md` and `ARCHITECTURE.md` that pointed at the removed files.
    - Add these tasks and their tests.
    - *Done when:* no doc points at a removed file, and nothing in the docs contradicts this file.
57. **Push queue** (15).
58. **Fewer sync writes** (15).
59. **Cron slices and health checks** (15).

### Phase F — Five sections
60. **Web navigation and URL map** (6).
61. **App tabs** (6).
62. **Home** (7).

### Phase G — Learn
63. **Content import** (8.1). Spike done: `problems.json` plus parsed page data.
64. **Ladders and topic pages** (8.2).
65. **Problems and Saved** (8.2, 9.5).
66. **Map** (8.2; replaced by task 88).

### Phase H — Coach tools
67. **Coach role** (3, 14).
68. **Groups** (14.15).
69. **CP Ladder assignment sync, backend** (9.1). Spike done: fixtures in `jobs/fixtures/cpladder-*.json`.
70. **Admin › Coach › Assignments** (14.16).
71. **Member assignment views, pushes and bonus** (9.1).
72. **Assignment progress and nudge** (14.17).
73. **Contest designer** (14.18).

### Phase I — Judges and the record
74. **Shared judge helpers and scoring** (11.1).
75. **SPOJ adapter.**
76. **VJudge and UVa adapters.**
77. **CSES adapter.** Spike first: confirm a signed-in account can read another user's statistics.
78. **Daily judges job and Settings handles** (5, 12.4).
79. **Problems solved: API, web tab, CSV** (12.2).
80. **Log a problem** (12.3), on web and app.
81. **App Problems solved screen and profile row** (12.2).

### Phase J — Own upsolve goals
82. **Shared goal functions and migration** (9.4), with tests first.
83. **Goals API and queue building** (9.4).
84. **Upsolves screens on web and app** (9.4).

### Phase K — My plan
88. **My plan** (8.2).

### Wrap-up
85. **Final check.**
    - *Done when:* everything in `TESTING.md` passes, every page works at 375 px and desktop with no console errors, a real CP Ladder sync and a real daily-judges run work on staging, and `wrangler tail` shows no `exceededCpu` over a full day.

---

Technical notes for the redesign are in `ARCHITECTURE.md → Redesign`.
