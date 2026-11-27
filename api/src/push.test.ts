import { describe, expect, it } from 'vitest';
import { afterFailure, planDrain, ticketErrors } from './push';

const row = (id: number, kind: 'expo' | 'web') => ({ id, kind, token: `t${id}`, payload: '{}', attempts: 0 });

describe('ticketErrors', () => {
  it('reports real failures once each, but not unregistered phones or successes', () => {
    expect(
      ticketErrors([
        { status: 'ok' },
        { status: 'error', details: { error: 'DeviceNotRegistered' } },
        { status: 'error', details: { error: 'InvalidCredentials' } },
        { status: 'error', details: { error: 'InvalidCredentials' } },
      ]),
    ).toEqual(['InvalidCredentials']);
  });
});

describe('planDrain', () => {
  it('sends at most 3 Expo requests of 100 and 15 web pushes per run', () => {
    const rows = [...Array.from({ length: 350 }, (_, i) => row(i, 'expo')), ...Array.from({ length: 40 }, (_, i) => row(1000 + i, 'web'))];
    const plan = planDrain(rows);
    expect(plan.expoBatches.map((b) => b.length)).toEqual([100, 100, 100]);
    expect(plan.web).toHaveLength(15);
  });

  it('makes one short batch for a few rows, and none for no rows', () => {
    expect(planDrain([row(1, 'expo'), row(2, 'expo')]).expoBatches.map((b) => b.length)).toEqual([2]);
    expect(planDrain([])).toEqual({ expoBatches: [], web: [] });
  });
});

describe('afterFailure', () => {
  it('retries twice, then drops on the third failure', () => {
    expect([1, 2, 3].map(afterFailure)).toEqual(['retry', 'retry', 'drop']);
  });
});
