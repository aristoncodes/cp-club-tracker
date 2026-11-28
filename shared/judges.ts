import type { Platform } from './types';

export type Judge = { name: string; code: string; tile: string; colour: string; sync: 'live' | 'daily' | 'none' };

export const JUDGES: Record<Platform | 'usaco' | 'logged', Judge> = {
  cf: { name: 'Codeforces', code: 'CF', tile: 'CF', colour: '#60A5FA', sync: 'live' },
  cc: { name: 'CodeChef', code: 'CC', tile: 'CC', colour: '#FB923C', sync: 'live' },
  leetcode: { name: 'LeetCode', code: 'LC', tile: 'LC', colour: '#FFD23F', sync: 'live' },
  atcoder: { name: 'AtCoder', code: 'AC', tile: 'AT', colour: '#F4F4F7', sync: 'live' },
  cses: { name: 'CSES', code: 'CSES', tile: 'CS', colour: '#C4B5FD', sync: 'daily' },
  spoj: { name: 'SPOJ', code: 'SPOJ', tile: 'SP', colour: '#4ADE80', sync: 'daily' },
  vjudge: { name: 'VJudge', code: 'VJ', tile: 'VJ', colour: '#FF8FBF', sync: 'daily' },
  uva: { name: 'UVa', code: 'UVa', tile: 'UV', colour: '#7DD3FC', sync: 'daily' },
  usaco: { name: 'USACO', code: 'USACO', tile: 'US', colour: '#F4F4F7', sync: 'none' },
  logged: { name: 'Logged by hand', code: 'Logged', tile: 'ME', colour: '#9A9AAE', sync: 'none' },
};

// The handles a member can link, in the order they are asked for. `adminCheck` is set only for the judges a coordinator approves.
export type HandleHelp = { howTo: string[]; verify: string; adminCheck?: string };

export const HANDLE_ORDER: Platform[] = ['cf', 'cc', 'atcoder', 'leetcode', 'cses', 'spoj', 'vjudge', 'uva'];

const COORDINATOR_CHECK = 'Open the profile link. Check the name or institution matches the member, and that it has solves.';

export const HANDLE_HELP: Record<Platform, HandleHelp> = {
  cf: {
    howTo: ['Open your profile on codeforces.com.', 'Your handle is the name in the address: codeforces.com/profile/<handle>.'],
    verify: 'Tap Start verification and you get a random 800-rated problem. Submit code that gives Compilation Error within the time shown, then tap Verify.',
  },
  cc: {
    howTo: ['Open your profile on codechef.com.', 'Your handle is the name in the address: codechef.com/users/<handle>.'],
    verify: 'Tap Start verification and you get a problem. Submit a Wrong Answer to it within the time shown, then tap Verify.',
  },
  atcoder: {
    howTo: ['Open your profile on atcoder.jp.', 'Your username is the name in the address: atcoder.jp/users/<name>.'],
    verify: 'Counts as soon as it is linked. There is no check.',
  },
  leetcode: {
    howTo: ['Open your profile on leetcode.com.', 'Your username is in the address: leetcode.com/u/<name>. It is not your display name.'],
    verify: 'Counts as soon as it is linked. There is no check.',
  },
  cses: {
    howTo: ['Log in to cses.fi and click your name at the top right.', 'Copy the number in the address, like 316452 in cses.fi/user/316452. A pasted link is cut down to the number.'],
    verify: 'A coordinator approves it.',
    adminCheck: COORDINATOR_CHECK,
  },
  spoj: {
    howTo: ['Open your profile on spoj.com.', 'Your username is the name in the address: spoj.com/users/<name>.'],
    verify: 'A coordinator approves it.',
    adminCheck: COORDINATOR_CHECK,
  },
  vjudge: {
    howTo: ['Open your profile on vjudge.net.', 'Your username is the name in the address: vjudge.net/user/<name>.', 'Solves you made on UVa, LightOJ and others through VJudge are brought in too.'],
    verify: 'A coordinator approves it.',
    adminCheck: COORDINATOR_CHECK,
  },
  uva: {
    howTo: ['Use your uHunt username (uhunt.onlinejudge.org).', 'It is the same as your UVa Online Judge username.'],
    verify: 'A coordinator approves it.',
    adminCheck: 'uHunt has no profile page by name. Open uHunt, search the username, and check it has solves that match the member.',
  },
};

// Public profile page for a handle. uHunt has none by name, so it links to the site.
export function profileUrl(platform: Platform, handle: string): string {
  const h = encodeURIComponent(handle);
  const urls: Record<Platform, string> = {
    cf: `https://codeforces.com/profile/${h}`,
    cc: `https://www.codechef.com/users/${h}`,
    atcoder: `https://atcoder.jp/users/${h}`,
    leetcode: `https://leetcode.com/u/${h}`,
    cses: `https://cses.fi/user/${h}`,
    spoj: `https://www.spoj.com/users/${h}`,
    vjudge: `https://vjudge.net/user/${h}`,
    uva: 'https://uhunt.onlinejudge.org/',
  };
  return urls[platform];
}

// Judges a member can log a problem for by hand (usaco is also in JUDGES, for its tile).
export const LOGGED_JUDGES: Record<string, string> = { usaco: 'USACO', kattis: 'Kattis', hackerrank: 'HackerRank', gfg: 'GeeksforGeeks', other: 'Other' };

export const judgeName = (id: string) => (id in JUDGES ? JUDGES[id as keyof typeof JUDGES].name : (LOGGED_JUDGES[id] ?? id));

export type Found = 'live' | 'sync' | 'daily' | 'history' | 'logged';

// Rows from before the `found` column keep it NULL, so it is worked out from live, the judge and the points.
export function howFound(row: { found: string | null; platform: string; live: number; points: number }): Found {
  if (row.found) return row.found as Found;
  if (row.live) return 'live';
  if (JUDGES[row.platform as Platform]?.sync === 'daily') return 'daily';
  return row.points > 0 ? 'sync' : 'history';
}

export function foundText(found: Found, judge: string, own: boolean): string {
  if (found === 'daily') return 'seen in the 6 AM sync';
  if (found === 'history') return 'history import, no points';
  if (found === 'logged') return own ? 'logged by you' : 'logged by hand';
  return judgeName(judge);
}

export type ProblemLink ={ judge: string; platform?: Platform; problemId?: string };

// VJudge's remote OJ names -> our platform. Ids keep the formats the adapters store.
const VJUDGE_OJ: Record<string, Platform> = { codeforces: 'cf', gym: 'cf', codechef: 'cc', atcoder: 'atcoder', cses: 'cses', spoj: 'spoj', uva: 'uva' };

export function mapVjudge(oj: string, id: string): { platform: Platform; problemId: string } | null {
  const platform = VJUDGE_OJ[oj.toLowerCase()];
  return platform ? { platform, problemId: id } : null;
}

const link = (platform: Platform, problemId?: string): ProblemLink => ({ judge: platform, platform, ...(problemId && { problemId }) });

// Codeforces ids are `<contestId><index>` for problemset, contest and gym alike (gym contest ids are 6 digits), the same as the cf adapter stores.
const CF_PATH = /^\/(?:problemset\/problem\/(\d+)\/|(?:group\/\w+\/)?(?:contest|gym)\/(\d+)\/problem\/)([A-Za-z]\d?)\/?$/;

export function normaliseProblemLink(url: string): ProblemLink | null {
  let u: URL;
  try {
    const s = url.trim();
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  const path = u.pathname;
  let m: RegExpMatchArray | null;
  if (host === 'codeforces.com') {
    m = path.match(CF_PATH);
    return m ? link('cf', `${m[1] ?? m[2]}${m[3]}`) : null;
  }
  if (host === 'codechef.com') return (m = path.match(/\/problems\/(\w+)/)) ? link('cc', m[1]) : null;
  if (host === 'atcoder.jp') return (m = path.match(/^\/contests\/[\w-]+\/tasks\/(\w+)/)) ? link('atcoder', m[1]) : null;
  if (host === 'leetcode.com' || host === 'leetcode.cn') return (m = path.match(/^\/problems\/([\w-]+)/)) ? link('leetcode', m[1]) : null;
  if (host === 'cses.fi') return (m = path.match(/^\/problemset\/(?:task|view)\/(\d+)/)) ? link('cses', m[1]) : null;
  if (host === 'spoj.com') return (m = path.match(/\/problems\/(\w+)/)) ? link('spoj', m[1]) : null;
  if (host.endsWith('onlinejudge.org')) return link('uva', path.match(/^\/external\/\d+\/(\d+)\./)?.[1]);
  if (host === 'vjudge.net') {
    m = path.match(/^\/problem\/([^/-]+)-([^/]+)/);
    if (!m) return null;
    const mapped = mapVjudge(m[1], m[2]);
    return mapped ? link(mapped.platform, mapped.problemId) : link('vjudge', `${m[1]}-${m[2]}`);
  }
  if (host === 'usaco.org') return { judge: 'usaco' };
  if (host === 'open.kattis.com') return { judge: 'kattis' };
  if (host === 'hackerrank.com') return { judge: 'hackerrank' };
  if (host === 'geeksforgeeks.org') return { judge: 'gfg' };
  return null;
}
