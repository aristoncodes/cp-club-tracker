import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { adminRoutes } from './admin';
import { adminClubRoutes } from './admin-club';
import { adminEngageRoutes } from './admin-engage';
import { accountRoutes } from './accounts';
import { adminAnnouncementRoutes, announcementRoutes } from './announcements';
import { requireStaff, requireUser, type AppEnv, type Bindings } from './auth';
import { badgeRoutes } from './badges';
import { assignmentRoutes, coachAssignmentRoutes } from './assignments';
import { coachRoutes } from './coach';
import { designerRoutes } from './contest-designer';
import { runCron } from './cron';
import { digestRoutes } from './digest';
import { duelRoutes } from './duels';
import { ingestRoutes } from './ingest';
import { learnRoutes } from './learn';
import { planRoutes } from './plan';
import { practiceRoutes, upsolveGoalRoutes } from './practice';
import { recapRoutes } from './recap';
import { rivalRoutes } from './rivals';
import { adminVirtualRoutes, virtualRoutes } from './virtuals';
import { studentRoutes } from './routes';
import { solvedRoutes } from './solved';

const app = new Hono<AppEnv>().basePath('/api');

app.use('*', (c, next) => cors({ origin: c.env.WEB_ORIGIN })(c, next));

// Per-member pages may be reused by the website's service worker and the app's API client for a short time (60 s for slow-changing pages); any write the member
// makes drops the saved copies. Live screens (auth, /me with handle verification, duels, contest check-ins and attendance, virtuals) and admin pages are never kept.
const KEPT_PAGES: [RegExp, number][] = [
  [/^\/api\/(leaderboard|challenge|recap|badges|seasons\/current|users\/|learn\/(ladders|problems|picks|topic|plan))/, 60],
  [/^\/api\/(feed|announcements|search|contests\/(upcoming|past)|practice\/(potd|upsolves|goal|assignments)|me\/(rival|bookmarks|upsolve-goals|point-notices|note))/, 30],
];

app.use('*', async (c, next) => {
  await next();
  if (c.req.method !== 'GET' || c.res.status !== 200 || c.res.headers.has('Cache-Control')) return;
  const seconds = KEPT_PAGES.find(([pattern]) => pattern.test(c.req.path))?.[1];
  c.res.headers.set('Cache-Control', seconds ? `private, max-age=${seconds}` : 'no-store');
});

app.onError((err, c) => {
  if (err instanceof SyntaxError) return c.json({ error: 'Invalid JSON' }, 400);
  console.error(err);
  return c.json({ error: 'Internal error' }, 500);
});

app.notFound((c) => c.json({ error: 'Not found' }, 404));

app.get('/health', async (c) => {
  await c.env.DB.prepare('SELECT 1 FROM users LIMIT 1').run();
  return c.json({ ok: true });
});

app.get('/app-version', (c) =>
  c.json({ latest: c.env.APP_LATEST, min: c.env.APP_MIN, url: c.env.APP_URL, notes: c.env.APP_NOTES, web: c.env.WEB_ORIGIN }),
);

app.route('/auth', accountRoutes);
app.route('/ingest', ingestRoutes);
app.use('/admin/*', requireUser, requireStaff);
app.route('/admin/coach/assignments', coachAssignmentRoutes);
app.route('/admin/coach', coachRoutes);
app.route('/admin/coach/contest-designer', designerRoutes);
app.route('/admin', adminClubRoutes);
app.route('/admin', adminEngageRoutes);
app.route('/admin/announcements', adminAnnouncementRoutes);
app.route('/admin/virtuals', adminVirtualRoutes);
app.route('/admin/digest', digestRoutes);
app.route('/admin', adminRoutes);
app.route('/announcements', announcementRoutes);
app.route('/practice/assignments', assignmentRoutes);
app.route('/practice', practiceRoutes);
app.route('/', upsolveGoalRoutes);
app.route('/me/rival', rivalRoutes);
app.route('/badges', badgeRoutes);
app.route('/duels', duelRoutes);
app.route('/recap', recapRoutes);
app.route('/virtuals', virtualRoutes);
app.route('/', solvedRoutes);
app.route('/', learnRoutes);
app.route('/', planRoutes);
app.route('/', studentRoutes);

export default {
  fetch: app.fetch,
  scheduled: (event, env, ctx) => ctx.waitUntil(runCron(env, Math.floor(event.scheduledTime / 1000))),
} satisfies ExportedHandler<Bindings>;
