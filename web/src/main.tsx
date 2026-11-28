import { GoogleOAuthProvider } from '@react-oauth/google';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { api, getSession, type Announcement, type Me } from './api';
import { WebNav } from './nav';
import './index.css';
import { AdminLayout } from './pages/admin';
import { Attendance as AdminAttendance, AtRisk, Contests as AdminContests, ExamWeeks, Overview, Sessions } from './pages/admin-club';
import { CoachAssignments, CoachProgress } from './pages/admin-assignments';
import { Groups } from './pages/admin-coach';
import { ContestDesigner } from './pages/admin-contest-designer';
import { Engagement, Fairness, Seasons } from './pages/admin-engage';
import { AdminsAudit, Members, Students } from './pages/admin-people';
import { Reports, Rules } from './pages/admin-reports';
import { Announcements as AdminAnnouncements, Digest } from './pages/admin-tools';
import { Badges, Celebration } from './pages/badges';
import { Contests } from './pages/contests';
import { Download } from './pages/download';
import { Duel } from './pages/duel';
import { Duels } from './pages/duels';
import { Feed } from './pages/feed';
import { Home } from './pages/home';
import { Leaderboard } from './pages/leaderboard';
import { Ladders, Topic } from './pages/learn';
import { LearnPlan } from './pages/learn-plan';
import { Problems } from './pages/learn-problems';
import { Login } from './pages/login';
import { Assignments, Daily, Saved, Upsolves } from './pages/practice';
import { Profile } from './pages/profile';
import { Reason } from './pages/reason';
import { RecapPage } from './pages/recap';
import { Settings } from './pages/settings';
import { Signup } from './pages/signup';
import { VirtualStandings, Virtuals } from './pages/virtual';
import { Banner, Button, ErrorText, InboxList, Logo, SectionLayout, useLoad, type SectionTab, type ShellContext } from './ui';

function Shell() {
  const { pathname } = useLocation();
  const { data: me, error, reload } = useLoad(() => api<Me>('/me'), [pathname]);

  if (!getSession()) return <Navigate to="/login" replace />;
  if (error) return <div className="p-6"><ErrorText>{error}</ErrorText></div>;
  if (!me) return null;
  if (me.user.onboardingStep !== 'done') return <Navigate to="/signup" replace />;

  return (
    <div className="pb-20 sm:pb-10">
      <WebNav me={me} reload={reload} />
      {me.newBadges[0] && <Celebration id={me.newBadges[0]} onDone={() => api('/badges/seen', 'POST').finally(reload)} />}
      <main className="mx-auto flex max-w-[1200px] flex-col gap-4 px-4 py-6 sm:px-6">
        {me.pendingReasons.length > 0 && pathname !== '/' && !pathname.startsWith('/reason') && (
          <Banner
            title={`You missed ${me.pendingReasons[0].name}`}
            helper="Tell the coordinators why so it isn't left blank."
            action="Add reason"
            to={`/reason/${me.pendingReasons[0].id}`}
          />
        )}
        <Outlet context={{ me, reload } satisfies ShellContext} />
      </main>
      <footer className="mx-auto flex max-w-[1200px] flex-col gap-3 border-t border-line px-4 py-6 text-sm text-muted sm:flex-row sm:items-end sm:justify-between sm:px-6">
        <div>
          <p className="font-bold text-text">What are we if not problem solvers.</p>
          <p>Made with <span className="text-lime">♥</span> by joyboy24</p>
        </div>
        <Link to="/download" className="font-bold hover:text-text">Get the app</Link>
      </footer>
    </div>
  );
}

function Announcements() {
  const { data, error } = useLoad(async () => {
    const inbox = await api<{ items: Announcement[] }>('/announcements');
    await api('/announcements/seen', 'POST');
    return inbox.items;
  }, []);
  if (error) return <ErrorText>{error}</ErrorText>;
  return (
    <div className="flex max-w-[800px] flex-col gap-4">
      <h1 className="display text-[40px] leading-none tracking-[-0.035em] sm:text-[52px]">Announcements</h1>
      <div className="overflow-hidden rounded-[20px] border border-line bg-card">{data && <InboxList items={data} />}</div>
    </div>
  );
}

function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-[640px] flex-col justify-center gap-4 px-4 sm:px-6">
      <Logo />
      <h1 className="display text-5xl leading-none tracking-[-0.035em]">Page not found</h1>
      <p className="text-muted">That link goes nowhere. Your streak is still fine.</p>
      <Link className="font-bold text-lime" to="/">Go home</Link>
    </main>
  );
}

const LEARN_TABS: SectionTab[] = [
  { to: '/learn', label: 'Ladders', end: true },
  { to: '/learn/problems', label: 'Problems' },
  { to: '/learn/plan', label: 'My plan' },
];
const PRACTICE_TABS: SectionTab[] = [
  { to: '/practice', label: 'Assignments', end: true },
  { to: '/practice/daily', label: 'Daily' },
  { to: '/practice/upsolves', label: 'Upsolves' },
  { to: '/practice/saved', label: 'Saved' },
];
const COMPETE_TABS: SectionTab[] = [
  { to: '/compete', label: 'Contests', end: true },
  { to: '/compete/duels', label: 'Duels' },
  { to: '/compete/virtuals', label: 'Virtuals' },
];
const LEADERBOARD_TABS: SectionTab[] = [
  { to: '/leaderboard', label: 'Rankings', end: true },
  { to: '/leaderboard/feed', label: 'Feed' },
  { to: '/leaderboard/badges', label: 'Badges' },
];

// Old links and pushes still point at the pre-sections paths.
function Redirect({ to }: { to: string }) {
  const params = useParams();
  const { search } = useLocation();
  return <Navigate replace to={to.replace(/:(\w+)/g, (_, key: string) => params[key] ?? '') + search} />;
}

const RELEASE_CHECK_MS = 5 * 60_000;
const RELEASE_SCRIPT = /\/assets\/[^"]+\.js/;

// A deploy changes the hashed script name in index.html, so comparing names needs no build step.
function RefreshToast() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const running = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')?.getAttribute('src')?.match(RELEASE_SCRIPT)?.[0];
    if (!running) return;
    const check = () =>
      fetch('/index.html', { cache: 'no-store' })
        .then((response) => response.text())
        .then((html) => setReady((html.match(RELEASE_SCRIPT)?.[0] ?? running) !== running))
        .catch(() => undefined);
    const timer = setInterval(check, RELEASE_CHECK_MS);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, []);

  if (!ready) return null;
  return (
    <div role="status" className="fixed right-4 bottom-20 z-20 flex items-center gap-3 rounded-2xl border border-line bg-card p-3 sm:bottom-4">
      <span className="font-bold">New version</span>
      <span aria-hidden className="text-muted">·</span>
      <Button onClick={() => window.location.reload()}>Refresh</Button>
    </div>
  );
}

const IOS_HINT_KEY = 'ios-home-hint';

// iPhones never offer to install a site, so tell people how. Hidden once it's on the Home Screen or dismissed.
function IosInstallHint() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  const safari = !/CriOS|FxiOS|EdgiOS|OPiOS/.test(navigator.userAgent);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(IOS_HINT_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (!ios || installed || hidden) return null;
  return (
    <div role="status" className="fixed inset-x-4 bottom-20 z-20 flex items-start gap-3 rounded-2xl border border-line bg-card p-4 sm:bottom-4 sm:left-auto sm:max-w-sm">
      <p className="flex-1 text-sm">
        <span className="font-bold">Keep OOPS.Grind on your Home Screen.</span>{' '}
        {safari ? 'Tap the Share button, then Add to Home Screen.' : 'Open this page in Safari, tap the Share button, then Add to Home Screen.'} Notifications only work from there.
      </p>
      <button
        aria-label="Dismiss"
        className="min-h-11 min-w-11 cursor-pointer font-bold text-muted"
        onClick={() => {
          try {
            localStorage.setItem(IOS_HINT_KEY, '1');
          } catch {
            // The hint just comes back on the next visit.
          }
          setHidden(true);
        }}
      >
        ✕
      </button>
    </div>
  );
}

function App() {
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
  }, []);

  return (
    <GoogleOAuthProvider clientId={import.meta.env.VITE_GOOGLE_CLIENT_ID}>
      <RefreshToast />
      <IosInstallHint />
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/download" element={<Download />} />
          <Route element={<Shell />}>
            <Route path="/" element={<Home />} />
            <Route path="/learn" element={<SectionLayout title="Learn" tabs={LEARN_TABS} />}>
              <Route index element={<Ladders />} />
              <Route path="ladder/:n" element={<Ladders />} />
              <Route path="problems" element={<Problems />} />
              <Route path="plan" element={<LearnPlan />} />
              <Route path="map" element={<Redirect to="/learn/plan" />} />
            </Route>
            <Route path="/learn/topic/:slug" element={<Topic />} />
            <Route path="/practice" element={<SectionLayout title="Practice" tabs={PRACTICE_TABS} />}>
              <Route index element={<Assignments />} />
              <Route path="daily" element={<Daily />} />
              <Route path="upsolves" element={<Upsolves />} />
              <Route path="saved" element={<Saved />} />
            </Route>
            <Route path="/compete" element={<SectionLayout title="Compete" tabs={COMPETE_TABS} />}>
              <Route index element={<Contests />} />
              <Route path="duels" element={<Duels />} />
              <Route path="virtuals" element={<Virtuals />} />
            </Route>
            <Route path="/compete/duel/:id" element={<Duel />} />
            <Route path="/compete/virtual/:id" element={<VirtualStandings />} />
            <Route path="/leaderboard" element={<SectionLayout title="Leaderboard" tabs={LEADERBOARD_TABS} />}>
              <Route index element={<Leaderboard />} />
              <Route path="feed" element={<Feed />} />
              <Route path="badges" element={<Badges />} />
            </Route>
            <Route path="/contests" element={<Redirect to="/compete" />} />
            <Route path="/duels" element={<Redirect to="/compete/duels" />} />
            <Route path="/duel/:id" element={<Redirect to="/compete/duel/:id" />} />
            <Route path="/virtual/:id" element={<Redirect to="/compete/virtual/:id" />} />
            <Route path="/feed" element={<Redirect to="/leaderboard/feed" />} />
            <Route path="/badges" element={<Redirect to="/leaderboard/badges" />} />
            <Route path="/recap" element={<RecapPage />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/profile/solved" element={<Profile tab="solved" />} />
            <Route path="/u/:id" element={<Profile />} />
            <Route path="/u/:id/solved" element={<Profile tab="solved" />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/announcements" element={<Announcements />} />
            <Route path="/reason/:contestId" element={<Reason />} />
          </Route>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<Navigate to="overview" replace />} />
            <Route path="overview" element={<Overview />} />
            <Route path="coach/groups" element={<Groups />} />
            <Route path="coach/contest-designer" element={<ContestDesigner />} />
            <Route path="coach/assignments" element={<CoachAssignments />} />
            <Route path="coach/assignments/:id" element={<CoachProgress />} />
            <Route path="members" element={<Members />} />
            <Route path="students" element={<Students />} />
            <Route path="at-risk" element={<AtRisk />} />
            <Route path="attendance" element={<AdminAttendance />} />
            <Route path="exam-weeks" element={<ExamWeeks />} />
            <Route path="contests" element={<AdminContests />} />
            <Route path="sessions" element={<Sessions />} />
            <Route path="engagement" element={<Engagement />} />
            <Route path="fairness" element={<Fairness />} />
            <Route path="seasons" element={<Seasons />} />
            <Route path="announcements" element={<AdminAnnouncements />} />
            <Route path="digest" element={<Digest />} />
            <Route path="reports" element={<Reports />} />
            <Route path="admins" element={<AdminsAudit />} />
            <Route path="rules" element={<Rules />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </GoogleOAuthProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
