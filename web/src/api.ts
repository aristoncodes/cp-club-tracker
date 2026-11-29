import type { BadgeId } from 'shared/badges';
import type { MemberKind } from 'shared/batch';

const API_URL = import.meta.env.VITE_API_URL;
const SESSION_KEY = 'session';

export type Handle = {
  platform: string;
  handle: string;
  approved: number;
  status?: string;
  verifyDeadline?: number | null;
  verifyProblem?: string | null;
  verifyProblemName?: string | null;
  verifyProblemUrl?: string | null;
};
export type User = {
  id: number;
  email: string;
  name: string;
  username: string | null;
  usernameChangesLeft: number;
  batchYear: number | null;
  kind: MemberKind;
  role: string;
  onboardingStep: string;
  cfRating: number | null;
  notifyHour: number;
  notifyRsvp: number;
  notifyResult: number;
  notifyStreak: number;
  notifyMeals: number;
  notifyPractice: number;
  notifyRival: number;
  notifyBadges: number;
  notifyRecap: number;
  notifyAssignments: number;
  rivalId: number | null;
};

export type Contest = {
  id: number;
  platform: string;
  name: string;
  url: string;
  startAt: number;
  endAt: number;
  kind?: string;
  mandatory?: number;
  rsvp: string | null;
  goingCount: number;
  canRsvp?: number;
  participantCount: number;
};

export type PastContest = {
  id: number;
  platform: string;
  name: string;
  url: string;
  startAt: number;
  status: string | null;
  rsvp: string | null;
  reasonType: string | null;
  reasonText: string | null;
  note?: string | null;
  source?: string;
  claimedAt?: number | null;
  liveSolves: number;
  ratingDelta: number | null;
};

export type Me = {
  user: User;
  handles: Handle[];
  pendingReasons: { id: number; name: string }[];
  streak: number;
  unreadAnnouncements: number;
  newBadges: BadgeId[];
  deletionRequestedAt: number | null;
};

export type RivalStats = { points: number; solves: number; contests: number; duels: number };
export type Rival = { rival: null } | { rival: { id: number; name: string; username: string | null }; me: RivalStats; them: RivalStats };

export type Announcement = {
  id: number;
  title: string;
  body: string;
  audience: string;
  batchYear: number | null;
  link: string | null;
  sentAt: number | null;
  pinned: number;
  authorName: string;
  unread?: number;
  personal?: number;
};

export function getSession(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function signOut(): void {
  setSession(null);
  window.location.assign('/login');
}

export function setSession(token: string | null): void {
  try {
    if (token) localStorage.setItem(SESSION_KEY, token);
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // Without storage the session lasts only until the next page load.
  }
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`${API_URL}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getSession()}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json();
  if (response.status === 401 && getSession()) {
    signOut();
  }
  if (!response.ok) throw new Error(json.error ?? 'Something went wrong');
  return json;
}

// Fetches a file with the session and saves it, since a plain link can't send the token.
export async function download(path: string, filename: string): Promise<void> {
  const response = await fetch(`${API_URL}/api${path}`, { headers: { Authorization: `Bearer ${getSession()}` } });
  if (!response.ok) throw new Error((await response.json()).error ?? 'Something went wrong');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await response.blob());
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}
