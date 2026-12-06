import { describe, expect, it } from 'vitest';
import { brokenHandle, cfSeenUpTo, cfSolves, type CfSubmission } from './cf';

const submission = (participantType: string, verdict = 'OK'): CfSubmission => ({
  id: 1, creationTimeSeconds: 100,
  verdict,
  problem: { contestId: 1900, index: 'C', name: 'P', rating: 1400, tags: ['dp'] },
  author: { participantType },
});

describe('cfSolves', () => {
  it('keeps only accepted submissions and extracts the problem', () => {
    expect(cfSolves('me', [submission('PRACTICE', 'WRONG_ANSWER'), submission('PRACTICE')])).toEqual([
      {
        platform: 'cf',
        handle: 'me',
        problemId: '1900C',
        name: 'P',
        rating: 1400,
        tags: ['dp'],
        url: 'https://codeforces.com/contest/1900/problem/C',
        solvedAt: 100,
        live: false,
      },
    ]);
  });

  it.each([
    ['CONTESTANT', true],
    ['OUT_OF_COMPETITION', true],
    ['VIRTUAL', false],
    ['PRACTICE', false],
  ])('treats %s as live: %s', (type, live) => {
    expect(cfSolves('me', [submission(type)])[0].live).toBe(live);
  });
});

describe('brokenHandle', () => {
  it('reads the handle from either error form', () => {
    expect(brokenHandle('handle: User with handle gone not found')).toBe('gone');
    expect(brokenHandle('handles: User with handle gone not found')).toBe('gone');
    expect(brokenHandle('Call limit exceeded')).toBeNull();
  });
});

describe('cfSeenUpTo', () => {
  const at = (creationTimeSeconds: number, verdict: string | undefined = 'OK'): CfSubmission => ({ ...submission('PRACTICE'), creationTimeSeconds, verdict });

  it('moves to the newest judged submission', () => {
    expect(cfSeenUpTo([at(300), at(200, 'WRONG_ANSWER')], 100)).toBe(300);
  });

  it('stays put when nothing is newer, so the same solve is not sent again', () => {
    expect(cfSeenUpTo([at(300), at(200)], 300)).toBe(300);
  });

  it('stops just before a submission still being judged, so its verdict is read next visit', () => {
    expect(cfSeenUpTo([at(400, 'TESTING'), at(300), at(350)], 100)).toBe(399);
    expect(cfSeenUpTo([at(400), at(250)], 100)).toBe(400);
    expect(cfSeenUpTo([at(400), { ...at(250), verdict: undefined }], 100)).toBe(249);
  });

  it('is 0 for a handle with no submissions', () => {
    expect(cfSeenUpTo([], null)).toBe(0);
  });
});
