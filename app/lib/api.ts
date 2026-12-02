import * as SecureStore from 'expo-secure-store';
import type { BadgeId } from 'shared/badges';
import type { MemberKind } from 'shared/batch';

const API_URL = process.env.EXPO_PUBLIC_API_URL;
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
  sentAt: number;
  pinned: number;
  authorName: string;
  unread: number;
  personal: number;
};

export type Contest = {
  id: number;
  platform: string;
  name: string;
  url: string;
  startAt: number;
  kind?: string;
  mandatory?: number;
  rsvp: string | null;
  goingCount: number;
  canRsvp?: number;
  participantCount: number;
};

export type Potd =
  | { problem: null; reason: 'needsHandle' | 'notPicked' }
  | {
      division: number;
      currentDivision: number;
      solvedBefore: number[];
      problem: { platform: string; problemId: string; name: string; rating: number; url: string; tags: string[] | null };
      revealed: boolean;
      multiplied: number;
      solvedAt: number | null;
      solvedCount: number;
      divisionCount: number;
      nextAt: number;
      streak: number;
      strip: { label: string; state: 'done' | 'today' | 'other' }[];
      multiplier: number;
      multiplierRevealed: number;
      members: { userId: number; name: string; username: string | null; solvedAt: number | null }[];
    };
export type Upsolve = { contestId: number; contestName: string; endAt: number; problemId: string; name: string | null; rating: number | null; url: string | null; done: number; added: number };
export type UpsolveContest = {
  contestId: number;
  name: string;
  endAt: number;
  goal: number;
  goalLabel: string;
  solved: number;
  status: 'hit' | 'missed' | 'cleared';
  past: { problemId: string; name: string; rating: number | null; url: string | null; label: string }[];
};
export type UpsolveGoals = {
  next: { contestId: number; name: string; startAt: number; type: string; locked: boolean; labels: string[]; goal: number | null; defaultGoal: number } | null;
  contests: UpsolveContest[];
  record: { contestId: number; name: string; hit: boolean }[];
  suggestion: { type: string; from: string; to: string; goal: number } | null;
  defaults: { type: string; label: string; options: string[]; goal: number | null; suggested: number }[];
};
export type Goal = { goal: { target: number; minRating: number } | null; done: number; locked: boolean; suggestions: Record<string, number> };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const getSession = () => SecureStore.getItemAsync(SESSION_KEY);
export const setSession = (token: string) => SecureStore.setItemAsync(SESSION_KEY, token);
// GET answers the API marks `private, max-age=N` are reused for N seconds, so moving between tabs doesn't fetch them again.
// Any write drops them all, so a member's own action shows at once; so do sign-out and pull-to-refresh (`forgetSaved`).
const SAVED_MAX = 100;
const saved = new Map<string, { until: number; value: unknown }>();
export const forgetSaved = () => saved.clear();

// Pull-to-refresh: fetch again without the saved copies.
export function refresh(load: () => unknown): void {
  forgetSaved();
  load();
}

export const clearSession = () => {
  forgetSaved();
  return SecureStore.deleteItemAsync(SESSION_KEY);
};

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const hit = method === 'GET' ? saved.get(path) : undefined;
  if (hit && hit.until > Date.now()) return hit.value as T;
  const token = await getSession();
  const response = await fetch(`${API_URL}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new ApiError("Can't reach OOPS.Grind. Check your connection.", 0);
  });
  if (method !== 'GET') forgetSaved();
  const json = await response.json().catch(() => {
    throw new ApiError('Something went wrong', response.status);
  });
  if (!response.ok) throw new ApiError(json.error ?? 'Something went wrong', response.status);
  const seconds = Number(/max-age=(\d+)/.exec(response.headers.get('Cache-Control') ?? '')?.[1] ?? 0);
  if (method === 'GET' && seconds > 0) {
    saved.delete(path);
    if (saved.size >= SAVED_MAX) saved.delete(saved.keys().next().value!);
    saved.set(path, { until: Date.now() + seconds * 1000, value: json });
  }
  return json;
}
