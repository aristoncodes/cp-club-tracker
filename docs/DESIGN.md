# DESIGN — OOPS.Grind (with CP Ladder)

This is the one design document for the whole product. It replaces `DESIGN.md` (v1), `DESIGN_ADDONS.md`, `DESIGN_ADMIN.md` and `DESIGN_REDESIGN.md`. Rules are in `PRD.md`.

The reference designs are the canvas **"OOPS.Grind + CP Ladder redesign"** (https://claude.ai/artifact/KZ5UGAVGpJEMGyBYzXFHRx). Screens below name their artboard; open one with `<canvas link>#artboard-<Name>`, e.g. `#artboard-WebHome`. When this file and the canvas disagree, this file wins. When this file says nothing, match the canvas. All names and numbers on the canvas are sample data; never ship them.

---

## 1. Direction

**Arcade scoreboard.** Dark and dense like a ratings table, but fun: big colour-filled cards, chunky pill buttons, huge monospace numbers, and small playful touches (a tilted logo, a tilted highlight, rank arrows, a streak flame).

- **60-30-10:** 60% neutral (charcoal backgrounds and cards), 30% structure (violet: brand, contest and assignment cards), 10% accents (lime, pink and sun for actions, points and highlights).
- Fun comes from colour blocks, type scale and rounded shapes. **No gradients** (except the admin season and session cards, 13.2), **no drop shadows, no emoji, no illustrations.**
- Every number (points, ranks, ratings, countdowns, percentages, counts) is in **monospace**.
- Copy is short, friendly and never shaming: "Can't make it", not "Absent"; "Goal missed · 2 of 4", not "Failed".
- **Dark only**, on app and web.

**Page rules:**
1. One main job per page; the title says what it is.
2. At most 4 tabs and 1 sidebar.
3. **One lime button per screen**: the main action. Everything else is an outline or text button.
4. Search everywhere (`/` on web).

## 2. Tokens

Define once: CSS variables in `web/src/index.css` (mapped through Tailwind's `@theme`) and one `app/theme.ts` object. Use token names in code, never raw hex.

### 2.1 Colours

| Token | Hex | Use |
|---|---|---|
| `ink` | `#0E0E14` | Page background; text on bright fills |
| `card` | `#17171F` | Cards, tables, inputs, segmented track |
| `card-2` | `#20202B` | Progress tracks, chips, inactive cells |
| `card-3` | `#262633` | Empty activity cells |
| `line` | `#2C2C3A` | 1 px borders and dividers |
| `text` | `#F4F4F7` | Primary text |
| `muted` | `#9A9AAE` | Secondary text, labels, inactive tabs |
| `faint` | `#6E6E80` | Admin sidebar group labels only |
| `violet` | `#8B5CF6` | Logo tile, next-contest, assignment and next-goal cards |
| `violet-deep` | `#4C1D95` | Tiles and tracks inside violet cards |
| `violet-tint` | `#2A1F4D` | Eyebrow chips, admin active item, pinned strip |
| `violet-soft` | `#C4B5FD` | Text and outlines on violet; CSES |
| `violet-pale` | `#EDE9FE` | Secondary text on violet |
| `lime` | `#C6F432` | Primary buttons, active tab, points, #1, present, progress |
| `lime-tint` | `#232B12` (border `lime-line` `#4D6B10`) | Your own row, success strips, "Goal hit" |
| `pink` | `#FF5FA2` | #2, absent with reason, rank drops, challenge bar |
| `pink-tint` | `#3A1427` (border `#6B2546`, text `pink-text` `#FF8FBF`) | "Can't make it", duel invites, losses, upsolve tiles, "Goal missed" |
| `sun` | `#FFD23F` | #3, streak, "no reason yet", warnings |
| `sun-tint` | `#2A2111` (border `sun-line` `#5C4613`, text `sun-text` `#FFE58A`) | Pending-reason banner, Needs a look, failed sync |
| `info-tint` | `#13263A` (text `info` `#7DD3FC`) | Excused, "changed" tags, exam-week banner |
| `sky` | `#4CC9F0` | Avatars and chart series only |
| `orange` | `#FB923C` | Avatars; CodeChef |
| `lilac` | `#A78BFA` | Avatars only |
| `cf-blue` | `#60A5FA` | Codeforces |
| `lock` | `#20202B` with `#5A5A6E` glyph | Locked badges |

Text on `lime`, `pink`, `sun` and `sky` is always `ink`. Text on `violet` is white, with `violet-soft` or `violet-pale` for secondary text.

### 2.2 Rating colours

Via `ratingColor(r)` in `shared/rating-color.ts`, for handles and problem ratings only. An estimated rating shows `~` before the number (`~1500`).

| Rating | < 1200 | 1200–1399 | 1400–1599 | 1600–1899 | 1900–2099 | 2100–2399 | ≥ 2400 |
|---|---|---|---|---|---|---|---|
| Hex | `#B4B4C2` | `#4ADE80` | `#22D3EE` | `#60A5FA` | `#C084FC` | `#FBBF24` | `#F87171` |

### 2.3 Judge codes and colours

One map in `shared/judges.ts` serves web and app. Codes are always monospace on a `card-2` chip. Tiles (36–40 px) use the short code.

| Judge | Code | Tile | Colour |
|---|---|---|---|
| Codeforces | `CF` | `CF` | `#60A5FA` |
| CodeChef | `CC` | `CC` | `#FB923C` |
| LeetCode | `LC` | `LC` | `#FFD23F` |
| AtCoder | `AC` | `AT` | `#F4F4F7` |
| CSES | `CSES` | `CS` | `#C4B5FD` |
| SPOJ | `SPOJ` | `SP` | `#4ADE80` |
| VJudge | `VJ` | `VJ` | `#FF8FBF` |
| UVa | `UVa` | `UV` | `#7DD3FC` |
| USACO (Learn only) | `USACO` | `US` | `#F4F4F7` |
| Logged by hand | `Logged` | `ME` | `#9A9AAE` |
| Club virtual | `Club` | — | `violet-soft` on `violet-tint` |

In the admin area, platform chips use tinted fills: CF `#13263A`/`#60A5FA`, CC `#2A1A0E`/`#FB923C`, LC `sun-tint`/`sun`, AtCoder `card-2`/white.

### 2.4 Avatars

No photos. Avatars are initials on a solid colour chosen by `userId % 6` from [lime, pink, sun, sky, lilac, orange], with `ink` text. Sizes: 28–30 px in tables, 36–44 px in rows and cards, 64–96 px in profile headers.

## 3. Typography

| Role | Font | Size / weight / tracking |
|---|---|---|
| Display (titles, card titles, brand) | Space Grotesk | Web H1 44–52 / 700 / −0.035em; admin H1 38; app title 26–30 / 700 / −0.03em; card title 17–24 / 700 / −0.02em |
| Body and UI | Inter | 14 / 400–700; small 12–13 |
| Labels | Inter | 11–12 / 700, uppercase, +0.06–0.08em |
| Numbers, handles, codes, ratings, countdowns | JetBrains Mono | 800 for values, 700 for handles |
| Big stat | JetBrains Mono | 30–40 / 800 / −0.03em |

The web loads one Google Fonts request: `Inter:wght@400;500;600;700;800`, `Space+Grotesk:wght@500;700`, `JetBrains+Mono:wght@500;700;800`. The app uses `@expo-google-fonts/inter`, `/space-grotesk` and `/jetbrains-mono`.

## 4. Shape, spacing, motion, accessibility

- **Radius:** 999 for buttons, tabs, chips and badges; 22 for main cards; 20 for stat, sidebar and admin cards; 16 for banners and app rows; 12–14 for web rows and countdown tiles; 7–10 for grid cells, the logo tile and judge tiles.
- **Spacing:** scale 4, 6, 8, 10, 12, 14, 16, 20, 24, 28. Page gutter 24 on web, 18 in the app. Web max width 1200 (880 for Settings).
- **Borders:** 1 px `line` on neutral cards. Coloured cards have no border.
- **Motion:** buttons get `translateY(-1px)` + `brightness(1.08)` on hover over 150 ms ease-out. No page transitions and no looping animation, except the small pulsing dot on "Testing…" in a live duel.
- **Accessibility:**
  - touch targets ≥ 44 px; text contrast ≥ 4.5:1, including 11 px muted labels;
  - status is never shown by colour alone: it always has a symbol, letter or word;
  - real `<button>`, `<a href>`, `<input>` + `<label>`; icon-only buttons have an `aria-label`;
  - toggles and pickers use `aria-pressed`;
  - modals use `role="dialog"`, trap focus and close on Esc;
  - SVG charts have an `aria-label` summary.

---

## 5. Navigation

### 5.1 Structure (artboard `Main`)

| Section | Tabs |
|---|---|
| Home | — |
| Learn | Ladders · Problems · My plan |
| Practice | Assignments · Daily · Upsolves · Saved |
| Compete | Contests · Duels · Virtuals |
| Leaderboard (app: Board) | Rankings · Feed · Badges |
| Profile (behind the avatar) | Overview · Problems solved |

### 5.2 Web nav (`WebNav`, 76 px)

- **Left:** the logo tile (34 px, radius 10, `violet`, rotated −6°, `>_` in lime mono 800) + the wordmark "OOPS" + lime "." + "Grind" in Space Grotesk 18 / 700.
- **Links** (pills): Home · Learn · Practice · Compete · Leaderboard. The active link is a `lime` fill with `ink` text; inactive links are `muted`. Leaderboard carries a rank chip (`#6`, mono, `card-2`).
- **Right:**
  - a search field ("Search problems, topics, people", with a `/` key hint), which searches problems, topics and members;
  - the bell (40 px, `card` fill, pink unread dot), which opens a 380 px dropdown of announcements;
  - the streak pill (`sun`, flame icon + mono number);
  - the avatar.
- **Avatar menu:** Profile · Settings · Admin (admins and coaches) · Sign out. On Profile pages the avatar gets a 2 px `lime` outline.
- **Under 640 px:** links become the five bottom tabs (5.3), and search becomes an icon.

### 5.3 App tabs (`AppTabs`, 84 px)

Home · Learn · Practice · Compete · Board, with 22 px stroke icons: house, open book, target, crossed swords, bar chart. The active tab is `lime`, inactive tabs `muted`, with a 1 px top border. Profile, Settings and other pushed screens show no active tab.

- **Avatar button:** a 44 px avatar at the top right of Home and Board opens Profile.
- **Screen header (pushed):** a 44 px back chevron and the title. On Profile, the title is centred with a 44 px gear on the right.

### 5.4 Section tabs

A segmented pill track (`card`, 1 px `line`, 4 px padding) in the page header: right-aligned on web, under the title in the app. The active tab is a `lime` fill with `ink` text; inactive tabs are `muted`. Counts sit in a small mono chip (lime on ink for Assignments, pink for Upsolves). In the app the track scrolls sideways if needed.

### 5.5 URL map

| Page | URL | Old URL (redirects) |
|---|---|---|
| Home | `/` | — |
| Learn › Ladders | `/learn` | — |
| Ladder | `/learn/ladder/:n` | — |
| Topic | `/learn/topic/:slug` | — |
| Learn › Problems | `/learn/problems` | — |
| Learn › My plan | `/learn/plan` (`/learn/map` redirects) | — |
| Practice › Assignments | `/practice` | — |
| Practice › Daily | `/practice/daily` | — |
| Practice › Upsolves | `/practice/upsolves` | — |
| Practice › Saved | `/practice/saved` | — |
| Compete › Contests | `/compete` | `/contests` |
| Compete › Duels | `/compete/duels` | `/duels` |
| Live duel | `/compete/duel/:id` | `/duel/:id` |
| Compete › Virtuals | `/compete/virtuals` | — |
| Virtual standings | `/compete/virtual/:id` | `/virtual/:id` |
| Leaderboard › Rankings | `/leaderboard` | — |
| Leaderboard › Feed | `/leaderboard/feed` | `/feed` |
| Leaderboard › Badges | `/leaderboard/badges` | `/badges` |
| Profile | `/profile`, `/u/:user` | — |
| Problems solved | `/profile/solved`, `/u/:user/solved` | — |
| Sign in (`/login`), Sign-up (`/signup`), Settings, Announcements, Recap, Reason (`/reason/:contestId`), Download, every existing `/admin/*` page | unchanged | — |
| Coach | `/admin/coach/groups`, `/admin/coach/assignments`, `/admin/coach/assignments/:id`, `/admin/coach/contest-designer` | — |

Keep today's profile parameter (id or username).

App: New duel stays a pushed screen at `duel/new`.

---

## 6. Components

Build only these. Each lives in the file that uses it unless 2+ screens need it.

### 6.1 Basics

- **Button:**
  - **Primary:** `lime` fill, `ink` text, 800, pill; 40–44 px on web, 48 in the app.
  - **Secondary:** transparent with a 1–2 px outline (`line`, or `violet-soft` on violet).
  - **Warning:** `sun` fill. **Danger:** text in `pink-text`.
- **Chip:** 3–5 × 10–12 padding, 999 radius, 11–12 / 700. Status variants:
  - `lime-tint`/`lime`: OK;
  - `sun-tint`/`sun-text`: waiting;
  - `pink-tint`/`pink-text`: problem;
  - `info-tint`/`info`: excused, changed;
  - `violet-tint`/`violet-soft`: scheduled, admin.
- **Toggle:**
  - **Member pages:** 52 × 30 track with a 24 px knob. On: `lime` track, `ink` knob on the right. Off: `line` track, `muted` knob on the left.
  - **Admin:** 44–48 × 26–28.
  - It's a `<button aria-pressed>` with an `aria-label` (app: `accessibilityRole="switch"`), in a row with a bold title and a muted description.
- **Stepper (admin):** − value +, with 34 px buttons on `card-2` and a mono value. The border turns lime when changed.
- **Card:** `card`, 1 px `line`, 20–22 px radius, 20 px padding. Rows inside it use `ink` with 12–14 px radius.
- **Segmented tabs:** see 5.4. The Today / Week / Month / Season control uses the same style.
- **Modal:** an `rgba(8,8,12,.75)` scrim; the card is 520–640 px, 24 px padding, 22 px title, × top right. In the app it's a bottom sheet.
- **Toast:** a small `card` at the bottom right, e.g. "New version available" + Refresh.
- **Skeleton:** rows in `card-2`. Never a spinner over content.

### 6.2 Member components

- **Pending-reason banner:** a `sun-tint` card with a `sun` "!" tile, a bold line naming the contest, one helper line, and an "Add reason" warning button. In the app the whole banner is the button.
- **Pinned announcement strip:** `violet-tint`, a pin icon, bold title and one line, linking to its target.
- **Bell inbox:**
  - **App:** a screen. **Web:** a 380 px dropdown.
  - **Unread rows:** `#1F1F29` with a pink dot.
  - **Each item:** author · time, bold title, body, and an audience chip.
- **Next-contest card:**
  - `violet` fill, platform pill, name in display, IST time, and a 3-tile countdown on `violet-deep`.
  - **RSVP states:**
    - before answering: "I'm in" (primary) + "Can't make it" (outline; "Can't" in the app);
    - after Yes: a `lime` strip "You're in. Good luck!" + "Change";
    - after No: "What's stopping you?" with reason chips (Exams, Travel, Unwell, Clash, Other) + "Actually, I'm in".
  - **Footer:** anonymous dots + "31 of 47 are going".
  - A **"Must attend"** `sun` chip with ★ on mandatory contests.
- **Assignment card (Up next):**
  - `violet`, with the eyebrow "UP NEXT · FROM YOUR COACH";
  - title in display, "8 problems · due Sun, 16 Nov · 1.5× points before the deadline";
  - a lime progress bar on `violet-deep` with mono `5/8`;
  - "Next: <problem>" and "See all 8".
- **Problem row:**
  - a 28–32 px mark or tile (✓ `lime` when done, the letter, or the judge tile);
  - name (struck through and muted when done) and source;
  - a rating chip in rating colour;
  - optional `1.5×` multiplier (shows the extra points in lime once earned) and an action button (Solve / Open / Done / Log it).
- **Problem of the day card:**
  - a `lime` card with `ink` text and the eyebrow "PROBLEM OF THE DAY · DIV 3" (the division of the problem shown);
  - the name in display 20 (app) or 30–36 (web), and a rating chip on an `ink` pill;
  - "Solved by N of M in your division · 1.5× points", and after a solve "Solved! Next: Div 3 problem unlocked";
  - a dashed "Reveal tags · 1.5× → 1×" chip, which opens a confirm ("Reveal tags? You'll get normal points instead of 1.5×." with **Keep hidden** primary and **Reveal** outline). Revealed tags show as chips, and the line reads "normal points · tags revealed";
  - an `ink` button with `lime` text, "Open on Codeforces" or "Open on AtCoder";
  - **Practice adds:** "next in 8h 12m", a 7-day strip, and (web) a "Your division today" card: @username + "solved · time" (lime), "trying · 2 WA" (sun) or "not yet" (muted).
- **Division badge and practice tag:** a small `card-2` pill "Div 2" and a pill "Not a member yet" (`muted`, the default), "Active" (`lime-tint`) or "Inactive" (`pink-tint`) beside a member's name on the profile, leaderboard rows and the admin Students list. Admin Students labels the chip "Not a member yet" / "Active member" / "Inactive member" (so it never reads like the account-enabled chip), and has a "Member" checkbox and a select (Auto, Div 1–4) per member.
- **Weekly goal ring:**
  - a 52–72 px SVG ring, with an 8 px `lime` arc on `card-2` and mono "6/7" inside, next to "7 at 1300+ · 1 to go";
  - **Editor:** two rows of 4 mono chips (count, minimum rating) and Save. It's hidden from Thursday.
- **Streak card:** a 7-day strip of radius-10 tiles: done = `sun` with ✓; today = dashed `sun`; future or missed = `card-2`. Helper: "Solve one problem today to make it 13."
- **Rival card:**
  - "You vs @x" with "X leads by N" in pink (or "You lead by N" in lime);
  - two avatars and "VS";
  - four mono rows: Points, Solves, Contests, Duels. The leader's number is lime, the trailer's muted.
- **Chase bar:** "You're #6 · 22.3 pts behind @meera" + a 10 px lime bar + a hint chip ("One 1500 problem ≈ +N", using the real formula). In the app it's a pinned lime "You" bar above the tabs.
- **Leaderboard row:**
  - rank (mono 800) + movement (▲ lime, ▼ pink, — muted);
  - avatar, name + year, `@username` in rating colour;
  - solves, a max-rating chip, and points in lime mono right-aligned.
  - Radius 14, no dividers. Your row is `lime-tint`.
- **Podium:**
  - **Web:** three cards in lime / pink / sun with ink text: avatar, "1st", name, `@username · rating`, mono points 40, and a "N solves · max R" chip. Heights 250 / 226 / 210.
  - **App:** columns ordered 2-1-3 with coloured blocks 84 / 112 / 68.
- **Leaderboard side cards:**
  - **Weekly challenge:** mono "31/50" in pink, a 12 px pink bar, and your contribution.
  - **Year vs year:** 12 px bars (1st sky, 2nd pink, 3rd sun, 4th lilac).
  - **Biggest climbers:** "now #N" + a `lime-tint` "▲4" pill.
  - **Toughest solves.**
- **Feed item:** avatar, "**Name** solved 1700 C on Codeforces", tags · time ago in muted, rating chip. Duel results and "finished an assignment" use the same row.
- **Coming-up list:** a date tile (weekday + day on `card-2`; violet for club virtuals), name, platform · time, and an RSVP pill: "Going" (`lime-tint`), "Not answered" (`card-2`/muted) or "Can't make it" (`pink-tint`).
- **Badge tile:**
  - a card with a 54–68 px tile rotated −6° and a mono glyph (AC, 7d, 30d, 5×, 10×, UP, PD, GO, ↑, VS, GS, #1);
  - **Earned:** the accent fill, plus an "Earned 29 Oct" chip.
  - **Locked:** a `lock` fill, a 5–6 px progress bar and "8 of 10".
  - **Celebration:** a sheet or modal with static confetti (small rotated rectangles and dots), "NEW BADGE", a 110–120 px tile, the name in display 32–36, the next goal, and "Nice!".
- **Duel components:**
  - **Rating hero:** `violet`, mono duel rating 40–56, a lime "▲32 this week" chip, W/L/D tiles on `violet-deep`, "Challenge someone" (primary) and "Random" (outline).
  - **Invite card:** `pink-tint`, "@x challenged you", "range · minutes · expires in 8:42", Decline (outline) and Accept (pink fill).
  - **New duel form:**
    - opponent search with rows (avatar, @username, CF rating, duel rating, and a radio that turns lime ✓);
    - three difficulty cards (Easy / Even / Hard with the mono range) and three time chips;
    - a `violet-tint` explainer;
    - a full-width CTA naming everything: "Challenge @riyacodes · 1400–1600 · 45 min".
  - **Live duel:**
    - both avatars (yours with a 3 px lime outline), a mono 64–72 timer with "LIVE", and a `violet` problem card;
    - one status row per player: "No submissions yet" (muted), "Testing… · submitted 8:30:05" (sun, pulsing dot), "WA on test 4" (`pink-tint`), "Accepted · 18:52" (lime);
    - "I submitted, check now" (primary), which shows "Checked a moment ago" for 20 s, and "Give up" (pink text);
    - **Judging… / Checking…:** a `sun-tint` strip;
    - **Spectators** don't see the problem card.
  - **Result:** a tilted 120–140 px "W" tile (pink "L", `card-2` "D"), "You won!", the time from the submission, both rating changes, and Rematch + Back.
  - **Duel board and recent duels:** rank, @username, W–L, mono rating; your row is `lime-tint`.
- **Sunday recap story:**
  - **Layout:** a full-screen `violet` card in the app; on web, a 460 × 860 card on `#08080C` with prev/next buttons.
  - **Top:** 3 progress segments and ×.
  - **Headlines:** "Big week, {name}." / "Your highlights." / "Around the club."
  - **Content:** page 1 has a tilted lime points card; page 2, four highlight rows; page 3, a tilted `ink` shoutout card and next week.
- **Club virtual:**
  - a white "CLUB VIRTUAL" pill with violet text;
  - a `violet` feature card with date, name, "N going", I'm in and Standings;
  - **Standings:** a violet header with LIVE and countdown, and per-problem cells (solved = lime "+N" with the minute; wrong = `pink-tint` "−N"; untried = `card-2`).
- **Update ready card:**
  - a `card` panel above the tab bar: a lime refresh tile, "Update ready", "Restarting takes 2 seconds.", **Later** (1/3) and **Restart to update** (2/3);
  - Later → a lime "Update" pill in the header;
  - afterwards → a `lime-tint` "✓ Updated to version X" note.
- **New APK sheet:**
  - **Optional:** a bottom sheet with "New app version", sizes, What's new, "Download update" and "Not now".
  - **Required:** a full screen with a tilted `sun` tile and "Please update the app".
- **Profile header:**
  - avatar, name in display 44, `@username` in lime mono, and chips for year and every linked judge;
  - a judge chip shows its code in the judge colour + the handle · rating (or "88 solved"). Unapproved handles show "pending" in muted (visible to you and admins only);
  - the ladder chip (`lime-tint`, "L3 · Specialist → Expert");
  - the Settings outline pill (own profile only).
- **Stat tiles:** points this month (lime fill), solves, attendance (own and admins only), streak (sun value), CF rating (rating colour, "max 1512").
- **Activity card:**
  - 26 weeks × 7 days of 14 px squares (11 px in the app, 21 weeks), 4 px gap;
  - levels: 0 = `card-3`; 1, 2–3, 4–5, 6+ = lime at 25 / 50 / 75 / 100%;
  - a tooltip "3 solves · Tue, 4 Nov"; a 2×2 stat grid (active days, longest streak, best day, topics done);
  - empty state: "Nothing here yet. Your first AC lights this up."
- **Rating chart:** a lime 3 px CF rating line over faint rank bands, with a dot on the latest value.
- **Ratings on one scale:** tiles converting CC and LC ratings to CF (± spread) and a combined Score.
- **Top topics:** 6 bars in rotating accents, plus "Least solved: …".
- **Contest history:** the same cells as the admin grid (Present ✓ lime, Excused X info, reason letter pink, no reason ? dashed sun), with name and "date · result". A coordinator note sits under its entry.
- **Handle row (Settings):**
  - a 40 px judge tile, name, "Required" / "Optional" and the "How do I find it?" disclosure;
  - **Linked:** the handle in mono, a status pill ("Approved" lime-tint, "Waiting for a coordinator" sun-tint, "Rejected — contact an admin" pink-tint), "Start verification" / Edit.
  - **Unlinked:** an input + a lime "Link".
- **Username field:** normal, editing and used states as specified for the one-time change: "1 change left", a `sun-tint` warning, "Use this name for good", and Locked.

### 6.3 New in the redesign

- **Ladder row:** the ladder code (L0–L6) in its colour (L0 muted, L1 `#B4B4C2`, L2 `#4ADE80`, L3 `#22D3EE`, L4 `#60A5FA`, L5 `#C084FC`, L6 `#FBBF24`), name, rating target, and "✓ done" or `14/34`. Your ladder is highlighted.
- **Topic row:** a done / now / todo mark (✓ lime, ◐ violet-soft, empty), name, category in muted, stars (`★★★★` in sun, empty `☆` in `card-2`), and progress `4/9`.
- **Letter picker (upsolve goal):**
  - a `violet-deep` track with round 40 px buttons (32 px in the app) A–F, or 1–n for Starters;
  - the chosen one is a lime fill with ink text; the others violet-pale text;
  - `role="group"`, `aria-label="Goal for this contest"`, and `aria-pressed` on each button;
  - after the start it becomes the read-only chip "Goal: up to D · locked".
- **Upsolve status badge:** "Goal missed · 2 of 4" (`pink-tint`), "Goal hit" (`lime-tint`) or "Queue cleared" (`card-2`/muted).
- **Past-goal row:** a dashed `line` border, muted text, "Past your goal", and a "+ Add" button (lime text, `lime-line` border).
- **Goals-hit card:** `lime-tint`, "5 of 8" in big mono, 8 bars (lime = hit, `#5A2A3F` = missed) with an `aria-label` listing the results, and the suggestion line only when it applies.
- **Judge counter button:** the judge code in its colour, a LIVE (lime) or DAILY (muted) tag, the count in 24 px mono, and the name. Selected = lime fill with ink text. Laid out as an auto-fill grid with a minimum of 124 px.
- **Sync status strip (coach):**
  - `lime-tint` with a ✓ tile, "Synced today at 6:02 AM", one summary line, and mono counters;
  - on failure: `sun-tint` with "Last sync failed at 6:02 AM. We'll try again at 7:00 AM." plus the error in one line.

---

## 7. Home (`WebHome`, `AppHome`)

**Web**
- Date eyebrow, then "Evening, Aditya." in display 48.
- One line: "#6 this week · 12-day streak, solve one today to keep it".
- The reason banner (if any) and the pinned strip (if any).
- **Main column:**
  - the assignment card (Up next);
  - **Today:** up to 3 rows (POTD, upsolves left, the next contest RSVP). The RSVP row's "I'm in" is the screen's lime button.
  - **This week:** three mono numbers + "22.3 pts behind @meera for #5 →".
- **Sidebar:** your ladder card (must-know `9/16` + "Continue: Dijkstra's algorithm →"), the rival card, and the "Waiting for approval" banner if no handle counts yet.

**App:** the same order in one column, with the bell, streak pill and avatar in the header.

## 8. Learn

**Ladders (`WebLearn`, `AppLearn`)**
- Subtitle: "Seven ladders from Newbie to Master. Pick a topic, read, then practise."
- The ladder list on the left (web) or a chip row (app).
- **Your ladder card:** "Target rating 1600 · you're at 1487", "Continue: <topic>" (lime), and counters (must-know, all topics, essential problems).
- Topics in study order, with "Must-know only" and "Hide done".

**Topic (`WebTopic`, `AppTopic`)**
- Breadcrumb, title, chips ("★★★★ Must-know", "Learn at 1600", "In your coach's assignment").
- **1 · Read:** resource rows with a source tile (CPA, USG, BK), title, source and tag ("Start here", "Guide", "Book").
- **2 · Practice:** problem rows with stars and ratings, plus the legend "1900 = official · ~1700 = estimated".
- **Side:** Learn first (✓), Unlocks next, "Add to my plan →", and In the club (avatars + "11 members have finished this topic").

**Problems (`WebProblems`)**
- Full width, no sidebar. The Learn title and the Ladders · Problems · Map tabs sit above; the subtitle is "<N> problems from <J> judges on one Codeforces-style scale." (mono numbers).
- **Quick picks** (pills, one active: the screen's only lime button; a pick only sets the filters below, and any manual change clears it):
  - *For you* (shows your range, e.g. 1400–1700): your ladder, its rating range, Unsolved, sorted For you. This is the page's first view. The range comes from your Codeforces rating (unrated = L1).
  - *Essentials left (n)*: essential problems on your ladder that you haven't solved.
  - *In my assignment (n)*: problems in your open assignments.
  - *Club favourites*: sorted by Most solved in club (one `ORDER BY` on the club solve count; bookmarks are not used).
  - *Not tried by anyone*: problems nobody in the club has solved. "Tried" means solved: only solves are stored, never failed attempts.
- **Filter card:** row 1 is a search (name, ID or topic) and pill selects Ladder, Rating, Topic, Status, Judge, Stars ("Ladder: L3"); a set filter has `lime-tint` fill, `lime-line` border and `lime` text. Row 2 (top border): "<n> match · <active filters> · Clear all", then Hide ratings (toggle, `aria-pressed`), Sort (For you, Most important, Rating low→high, Rating high→low, Most solved in club, Newest) and an outline Shuffle. Pills wrap at 375 px.
- **Table card** (scrolls sideways inside the card): header row (11 px uppercase `muted`), then status · Problem · Topics · Importance · Solved in club · Rating · Save.
  - Status: a 22 px circle, empty = not solved, `lime` ✓ = solved (solved rows at 60% opacity, name struck through).
  - Problem: bold name with ESSENTIAL (`sun-tint`) and IN ASSIGNMENT (`violet-tint`) tags; below, the judge chip and the mono problem ID.
  - Topics: two chips and "+N". Importance: stars (`sun`, empty `#33333F`). Solved in club: up to 3 overlapping 24 px avatars and "N solved", or "Nobody yet". Rating: a chip (`~` for estimates, `?` while ratings are hidden). Save: a bookmark button, filled `lime` when saved.
  - Footer: "Showing 1–30 of N · 1500 official · ~1500 estimated" and an outline "Show 30 more". Paging, filtering and sorting happen in SQL, 30 per page.
- **Sort order:** For you = essential first, then stars, then the rating closest to yours. Most important = stars first, then essential, then closest. The pending-reason banner belongs to Home only.

**My plan (`WebLearnMap`, canvas artboard "Web · Learn · My plan"; web only for now)**
- Subtitle: "What stands between you and your next rank, turned into this week's work." Tabs: Ladders · Problems · My plan.
- **Target card:**
  - "Target: <rank> <rating>" in the rating colour, "+N to go · peak X" in mono;
  - a track from the previous rank to the target with three faint rank bands, a lime fill up to the member's rating, a ring marker there and a flag at the target, and mono labels under it (previous rank, rating, target);
  - on the right a 76 px SVG ring "7/15" (lime arc on `card-2`) with "This week", "On track" (lime) or "Behind" (sun), and "Last week 12/15".
- **Main column:** "Week of 24 Nov" and a helper line, then seven day cards:
  - a 56 px day tile (day of the week and a mono date) and the title "<Category>: <topic>";
  - a tag chip: GAP (`pink-tint`), CONTEST (`violet-tint`, title "Light day · <contest>" and a note with the time and upsolve goal), DUE (`lime-tint`, title "Due: <assignment>"), CATCH-UP (`card-2`, the rest day);
  - a `sun-tint` chip "+N from <day>" when problems were carried over, and a note line;
  - problem pills: a checkbox, the name and the rating in its colour; a done pill has a lime tick, a `lime-tint` fill and a struck-through name;
  - **today:** `#1B1630` fill, 2 px violet border, a violet day tile, and the page's one lime button "Start <first unsolved problem>";
  - **past days** at 75% opacity with a mono done / planned score.
- **Side:**
  - **"Biggest gaps to <rank>":** per category the name, mono `you/benchmark`, a bar and "N to go" in the bar's colour (pink under 40%, sun under 70%, lime), and "Practise →" (Problems filtered to that category's topic and the target band); the footnote names how many members the benchmark comes from and the strongest categories;
  - **"Your plan":** problems a day 2–5 (the selected pill is white), a rest day select, a target select, and the outline button "Rebuild this week's plan".
- **Mobile:** the side cards move under the plan and the day cards stack.

**App · Learn (`app/(tabs)/learn.tsx`)**
- A segmented control under the title: Ladders (unchanged) · Problems · My plan. The pushed Topic screen has "Add to my plan →" (shows "Added to <day>." with a link to My plan, or the API's message, such as the 409 "No unsolved problems left in that topic").
- **Problems** is a `FlatList` with the title, tabs and filters as its header; 30 more load on `onEndReached`. Quick picks are a horizontal row of pills (one lime). Under the search field the filter pills (Ladder, Rating, Topic, Status, Judge, Stars) wrap and each opens a bottom sheet of choices (`SelectPill`); a set filter has the lime-tint look. Then "n match · Clear all" with Hide ratings, and a Sort pill (includes Shuffle). Each problem is a card: status circle, bold name (solved rows 60% opacity, struck), ESSENTIAL / IN ASSIGNMENT tags, judge code and mono ID, up to two topics and +N, stars, "N solved" or "Nobody yet", rating chip (`~` estimated, `?` hidden) and a bookmark. Tapping the card opens the problem link.
- **My plan** is one scroll: the target card (rank in its rating colour, "+N to go · peak X", a lime progress track from the previous rank with a ring marker and flag, and the 76 px week ring from `react-native-svg`), "Week of <date>", seven stacked day cards as on the web (today has the violet border and the one lime "Start <problem>" button; past days at 75% with a done / planned score), the "Biggest gaps to <rank>" card whose "Practise →" opens Problems with that topic and the target band, and the "Your plan" card (problems a day, rest day and target sheets, outline "Rebuild this week's plan"). A week with no plan is built once on the first visit.

## 9. Practice

**Assignments (`WebPractice`, `AppPractice`)**
- Subtitle: "Everything you're meant to solve, in one place."
- **The current assignment** as a big card:
  - violet header: "DUE IN 2 DAYS · SUN, 16 NOV", "From your coach on **CP Ladder** · for **All members**", the title, and a progress bar `5/8`;
  - links: "Read the topic first →", "1.5× points before the deadline", "18 of 42 members finished", "Synced from CP Ladder today, 6:02 AM";
  - problem rows below. A `manual` problem's button is "Log it".
- **Side:** "Also due" (other open assignments with progress) and "Past assignments" (`✓ 7/7` lime, `5/6` sun).
- **Empty:** "No assignments right now. Your coach adds them on CP Ladder."

**Daily (`WebPracticeDaily`, `AppDaily`)**
- Subtitle: "One problem a day, and a goal for the week."
- The POTD card, last 7 days, the weekly goal ring with its editor, and "Your division today".

**Upsolves (`WebPracticeUpsolves`, `AppUpsolves`)**
- Subtitle: "Set your goal for each contest. Whatever you miss inside it waits here."
- **Next contest card** (violet):
  - eyebrow "NEXT CONTEST · SAT, 29 NOV · 8:05 PM", the name, and "Your Div. 2 default is up to C. Change it for this round only; it locks when the contest starts.";
  - "Solve up to" + the letter picker.
- **Contest sections**, newest first: name, a note ("Goal: up to D · solved A and B in the contest · reminder in 4 days"), and a status badge. Items:
  - inside the goal and unsolved: a `pink-tint` letter tile, "Inside your goal · not solved yet", rating, Open;
  - done: a lime ✓, struck through, 65% opacity;
  - past the goal: the past-goal row.
- **Side:**
  - **Your default goals:** one select per tracked type — CF Div. 1+2 / Global, Div. 2, Div. 3, Div. 4, Educational, CodeChef Starters. With no default set, the suggested value is pre-selected with "Suggested from your rating". AtCoder and LeetCode rows from the canvas are left out.
  - the goals-hit card;
  - "How it works" in 2–3 sentences.
- **App:** next-contest card → contests with status chips → a `lime-tint` row "Goals hit 5 of 8 · set your defaults ›" that opens a defaults sheet.
- **Empty:** "No upsolves. Set a goal for the next contest above."

**Saved (`WebPracticeSaved`)**
- Subtitle: "Problems you bookmarked from Learn, to come back to."
- "5 saved · 2 solved" and "Hide solved".

## 10. Compete

**Contests (`WebCompete`, `AppCompete`)**
- Subtitle: "Contests that count, 1v1 duels and club virtuals."
- **Main:** the next must-attend contest (next-contest card) and "Coming up".
- **Side:** "Your past contests" (`8/9`, ✓ / E / ? rows, and "I took part" on other-site contests, which becomes a sun "Waiting for a coordinator" chip), the duel rating card, and the club-virtual card.

**Duels (`WebDuels`, `AppDuels`) and Live duel (`WebDuelLive`, `AppDuelLive`)**
- **Web:** the main column has the rating hero, invite, recent duels + duel board and Live now; the new duel form is the sidebar. The live duel is a centred 900 px column.
- **App:** New duel and Live duel are pushed screens.

**Virtuals (`WebVirtuals`) and standings (`WebVirtualStandings`):** upcoming club virtuals (including coach-designed sets) and the standings page, with per-problem solve bars in the web sidebar.

## 11. Leaderboard

**Rankings (`WebClub`, `AppClub`)**
- Subtitle: "Who's grinding this week."
- Today / Week / Month / Season, year chips and a platform select, the podium, then the leaderboard card (chase bar, rows, scoring footnote) next to the sidebar cards.
- **Empty:** "No solves today yet. One problem gets you on the board."

**Feed (`WebFeed`, `AppFeed`):** the full feed, paginated.

**Badges (`WebBadges`, `AppBadges`):** "5 of 12 earned · closest next", then an auto-fill grid of badge cards (minimum 170 px).

## 12. Profile, Settings and the record

**Overview (`WebProfile`, `AppProfile`)**
- The profile header and the tab bar (Overview · Problems solved `641`).
- A coordinator note (`sun-tint`) on your own profile, and a points notice (`sun-tint`) when Fairness adjusted points.
- Stat tiles, then the Activity card.
- Two columns: CF rating + ratings on one scale; top topics + contest history.
- **App:** centred header, 2×2 tiles, a "Problems solved" row (title, judges list in muted, `641` in lime mono, chevron), Activity, and the note.

**Problems solved (`WebProfileSolved`, `AppProfileSolved`)**
- **Header actions** (own profile only): "Download CSV" (outline) and "Log a problem" (lime).
- **Judge counter grid:** All judges first.
- **Toolbar:** search ("Search by name or code, e.g. 1201C or Factory"), Rating, Topic, Sort.
- **Table** (rows on `ink`, 6 px spacing; it scrolls sideways under 820 px):
  - Problem: bold name + mono muted code; the cell links out;
  - Judge (code chip);
  - Rating (`~` for estimates);
  - Topics;
  - Solved: date + how it was found in 11 px muted ("Codeforces", "seen in the 6 AM sync", "history import, no points", "logged by you");
  - Points: lime mono `+6.2`, muted `0`.
- **Footer:** "Showing 1–25 of 641 · a problem solved on two judges counts once", plus Newer / Older.
- **Note paragraph:** "Codeforces, CodeChef, LeetCode and AtCoder sync within minutes. CSES, SPOJ, VJudge and UVa sync once a day, and their dates show when the sync first saw the problem, because those sites don't publish solve times. Problems you log yourself are kept in your record but don't give points. Anyone in the club can see this list."
- **App:**
  - a title bar with back and "+" (Log a problem);
  - "641 problems across 8 judges";
  - horizontally scrolling judge chips; search;
  - rows grouped by day (Today, Yesterday, date): a 36 px judge tile, name, "code · time · points", and a rating chip.
- **Empty:** "Nothing here yet. Link a handle in Settings, or log a problem."

**Log a problem** (not on the canvas; build to this spec)
- **Web:** a 520 px modal. **App:** a bottom sheet.
- Title "Log a problem", with the sub-line "For problems on sites we don't sync. They stay in your record and don't give points."
- **Fields:**
  1. **Problem link** ("Paste the problem link"). When recognised, a chip shows the judge and name.
  2. **Judge** (select: USACO, Kattis, HackerRank, GeeksforGeeks, Other) and **Problem name**, shown only when the link isn't recognised.
  3. **Date solved:** a date picker, default today, no future dates.
  4. **More (optional)**, collapsed: Rating, Topics (chips), Solution link. Values filled from CP Ladder show a small "from CP Ladder" note.
- **Buttons:** "Save" (lime) and "Cancel" (text).
- **Errors:** inline in `pink-text`. A duplicate shows "Already in your list" with a link to the row.
- **Logged rows** get an overflow menu: Edit, Delete. Delete asks "Remove from your record?".

**Settings (`WebSettings`, `AppSettings`)**
- "← Back to profile" and H1 "Settings".
- **About you:** username with the one-time change, name, year.
- **Coding handles:** all eight, in the order CF, CC (required), AtCoder, LC, CSES, SPOJ, VJudge, UVa. Each has a collapsed "How do I find it?" with numbered steps and a "Verification" line (from `shared/judges.ts`). Coordinator-approved judges show "Waiting for a coordinator" then "Approved".
- **Notifications:** the switches from `PRD.md` 12.5.
- "Get the Android app →", "Delete my account", and Sign out (pink outline).

**Other member screens**
- **Sign in (`WebLogin`):**
  - two columns: the headline "Welcome back. **Let's grind.**" (line 2 lime), a white "Continue with Google" pill, and Android / iPhone hints;
  - on the right, example cards marked as examples;
  - stacks under 900 px.
- **Sign-up (`WebSignup`, `AppOnboarding`):** "Welcome to the club", name, username with live "✓ available", year chips, and all eight handles (required ones first, the rest marked "Optional", each with the "How do I find it?" disclosure); Continue → Home.
- **Reason (`WebReason`):** reason chips + optional text.
- **Announcements (`WebAnnouncements`):** the inbox.
- **Recap (`WebRecap`, `AppRecap`):** the story.
- **Download (`WebDownload`):** Android APK and iPhone steps.
- **Not found (`WebNotFound`):** logo, "Page not found", and a lime "Go home". No nav.

---

## 13. Admin (web only)

### 13.1 Layout

- **Desktop (≥ 1024 px):** a 232 px sidebar and a main column (28 px top, 32 px sides, 20 px gaps). Content has no max width, and cards wrap.
- **Below 1024 px:** the sidebar becomes a drawer opened by ☰ in a 56 px top bar. Tables scroll inside their card.
- **Page header:** H1 (Space Grotesk 38 / 700), one muted line, and the primary action on the right.
- **Sidebar:**
  - **Top:** logo tile (32 px), wordmark, and an ADMIN chip (`violet-tint`/`violet-soft`); coaches see a COACH chip instead.
  - **Group labels:** 11 / 700, uppercase, `faint`. The "Coach · new" label is lime.
  - **Items:** 8 × 12 padding, 12 px radius, 600, muted. The active item is `violet-tint` with `violet-pale` text and a 6 px lime dot. Count badges sit on the right (11 / 800 on pink for urgent, sun for waiting).
  - **Bottom:** "← Back to the app" and the admin's own card.
  - **For coaches:** COACH: Groups · Assignments · Contest designer; Club: Members · Attendance; and the note "Coaches see these pages only. Coordinators see the full admin."
- **Admin-only deviations:** segmented tabs use a white active pill with ink text; toggles are 44 × 26.

### 13.2 Pages

1. **Overview:**
   - 4 KPI cards (the first, attendance, is solid lime);
   - the action inbox (type tabs with counts; rows of avatar + type chip + title + sub + two buttons);
   - attendance bars (lime ≥ 70%, otherwise `#3A3A4A`);
   - the at-risk preview;
   - upcoming contests with a stacked RSVP bar (lime going, pink not going, line no reply).
2. **Members:** a filter row and table (the last column, Member, is a checkbox that sets club membership; read-only for coaches); a right drawer with a stats grid, an 8-cell contest strip, handles, a notes textarea ("Note (shown to the member)") and danger buttons.
3. **Students & handles:**
   - search and an "Only show handles waiting for approval" pill (`lime-tint` when on);
   - **Student cards:** a 40 px avatar, name, year, status chip, email · @username (`violet-soft`), Change username, Deactivate;
   - **Handle rows:** an 86 px judge chip, mono handle, detail, status chip, actions, and a pink "Not found" chip when broken; a waiting CSES, SPOJ, VJudge or UVa handle also shows "How to check: …" and an "Open profile" link;
   - deactivated cards drop to 55% opacity with a lime "Reactivate";
   - empty: "Nothing waiting. Every handle is reviewed ✓".
4. **At-risk:** 3 signal KPI cards and member cards (signal chips, three mini stats, "OK for 2 weeks" / Open / Nudge). The Nudge modal has template pills, a textarea and a phone preview on `#1B2233`.
5. **Attendance:**
   - KPIs: attendance (lime), contests counted, "said yes, didn't show" (pink), reasons pending (sun);
   - **Grid:** sticky member column, rate and No-show columns, contest headers (platform colour, ★), and 26 px cells: Present lime ✓, Excused info X, reason pink letter (E exams, T travel, U unwell, C clash, F forgot, O other), no reason dashed sun ?;
   - the selected cell gets a white outline and its column a `#1F1F29` tint;
   - an edit panel above "Why people missed";
   - an exam-week banner (`info-tint`);
   - the arrow keys move across the grid and Enter opens the edit panel.
6. **Exam weeks:** a create card (fields, batch pills, 3 toggles, an `info-tint` preview) next to exam-week cards (Active has a blue border).
7. **Contests:**
   - a table with Counts and ★ Mandatory toggles (rows with Counts off at 55% opacity) and an RSVP bar;
   - the custom contest form (source pills switch the fields) next to a "What mandatory does" card (`#1E1A0E` / `#4A3B12`).
8. **Sessions:** a suggested-topics card (violet gradient), the create form, and the session list (date tile + title + status chip). The check-in panel has a big mono counter and tappable rows with 26 px check boxes.
9. **Engagement:**
   - batch tabs, 4 KPIs, a weekly bar chart (exam-week dip pink, current week lime) and feature-use bars;
   - the topic map: tags × batches with 38 px cells in 4 shades (`pink-tint` < 30%, `sun-tint` < 45%, `lime-tint` < 65%, `#4D6B10` above) and "Plan a session".
10. **Fairness:**
    - rule chips; flag cards (pink or sun border by severity) with an evidence timeline;
    - actions: Clear / Adjust… / Void (pink primary), with a reason modal ("Reason (the member sees this)");
    - History.
11. **Seasons:**
    - a live-season card (violet gradient, violet→lime progress bar, top 3);
    - member-of-the-month rows (selected = `violet-tint` with a violet border, "AUTO PICK" in sun);
    - past seasons, and a "Start new season" modal.
12. **Announcements:**
    - **Composer:** title, message with a mono "142 / 280", audience pills, link, Send now / Schedule, "Pin to Home", and a CTA with the count ("Send to 47 members");
    - a phone preview and a Sent list with "seen by N of M" bars;
    - **Club virtual scheduler:** contest id, start, a `lime-tint` confirmation, a "Counts for attendance" switch (off), and "Schedule virtual".
13. **Digest:** 4 KPI tiles, a contest table, a pink "Needs a nudge" box, top climbers, and handles-waiting / sign-up tiles.
14. **Reports:** a builder card (range pills, checkboxes, PDF/CSV, download) and a **white A4 preview** in light colours only (`#16161E` text, `#F3F2F8` boxes), which is also the print stylesheet.
15. **Admins & audit log:** "Add an admin" (email + lime Add), the admin list ("You" chip without Remove; "Owner" chip for `ADMIN_EMAILS`), and the audit log (mono time, area chip, text, who) with filter tabs.
16. **Rules:** a 2-column grid of setting groups with steppers (including the new Assignments and Record groups), the read-only upsolve fallback table, and a sticky save bar ("N unsaved changes"; sun when unsaved, lime when saved).

### 13.3 Coach pages

**Groups (`WebCoachGroups`)**
- Subtitle: "Who an assignment or contest is for. Year and ladder groups keep themselves up to date."
- **Table:** Group · Kind (Built-in / Year / Ladder / Custom tag) · Members · Updates · Used by.
- **New custom group panel:** member chips with ×, a textarea "Or paste Codeforces handles, one per line", a helper about non-members, and "Save group · 6 people".

**Assignments (`WebCoachAssign`)**
- Subtitle: "Your coach sets them on CP Ladder. OOPS.Grind copies them here every morning and handles the reminders."
- **Header buttons:** "Sync now" (outline with a refresh icon; disabled as "Synced 3 min ago" for 10 minutes) and "New on CP Ladder ↗" (lime, new tab).
- The sync status strip.
- **"From CP Ladder" cards**, one per assignment:
  - title + tag (lime "NEW TODAY", `info-tint` "2 PROBLEMS ADDED", `card-2` "LIVE");
  - a meta line ("6 problems · CSES, Codeforces, USACO · pushed to 14 members at 6:05 AM");
  - Group select, Due and Bonus fields;
  - the done count (mono) and "Progress →".
- **Needs a look** (`sun-tint`, only when there's something): new assignments still on All members with a group select (sun button "Pick a group"); problems that can't be checked automatically.
- **When a new one arrives:** four switches.
- **Empty:** "No assignments on CP Ladder yet." + "New on CP Ladder ↗".

**Assignment progress (`WebCoachProgress`)**
- "← Assignments".
- Title, plus a sub-line ending "· from CP Ladder, synced 6:02 AM".
- Extend deadline (outline) and "Nudge N not started" (lime), with a push preview.
- Finished / halfway / not started counts, the who-solved-what grid (✓ lime, empty `card-2`), and the problems the group is stuck on.

**Contest designer (`WebCoachContest`)**
- Subtitle: "A fair contest for a group in under a minute. Lock what you like, shuffle the rest."
- Preset pills (Div. 4–1), a "For <group>" select, "Already solved by" pills (Nobody / Up to 1 / Up to 3) and "Shuffle unlocked".
- **Slot rows:** letter, rating range, topic, problem, source, rating, a lock button, and "✓ 0 of 12 solved".
- "Schedule as club virtual" (lime).

---

## 14. States

- **Loading:** skeleton rows in `card-2`.
- **Error:** one line in `pink-text` + "Try again". Never show raw API errors.
- **Waiting for approval:** a banner on Home, and the member isn't on boards.
- **Offline (app):** a slim `card-2` strip "You're offline. Showing what we had."

## 15. Copy

- Times are in IST, written "Fri, 6 Nov · 8:05 PM".
- Buttons: "I'm in", "Can't make it" ("Can't" in the app), "Add reason", "Export CSV", "Log it", "+ Add", "Sync now".

| Where | Text |
|---|---|
| POTD push | Problem of the day is up. Your Div 3 problem is waiting. |
| New assignment push | **New from your coach:** Prefix sums warm-up · 6 problems, due Sat |
| Problems added push | **2 new problems** in Binary search on the answer |
| Assignment reminder | **Due tomorrow:** Binary search on the answer · 3 left |
| Coach nudge | **Your coach is waiting on you:** Binary search on the answer · start with Interesting Drink |
| Duel in feed | @a beat @b on a 1500 in 18 min |
| Upsolve lock note | Change it for this round only; it locks when the contest starts. |
| Upsolve suggestion | You hit "up to C" in 3 of your last 4 Div. 2 rounds. Ready to try up to D? |
| Log a problem | For problems on sites we don't sync. They stay in your record and don't give points. |
| Duplicate log | Already in your list |
| Upsolves | "2 upsolves left", never "you failed 2 problems"; a draw is "nobody solved it" |

**Admin copy:** plain words ("Approve", "Remove approval", "OK for 2 weeks"). Destructive actions say what happens and that they're reversible. Text the member will see is labelled as such.
