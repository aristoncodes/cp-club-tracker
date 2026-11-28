import { describe, expect, it } from 'vitest';
import { forYou, ladderFor, ladderSummary, ratingLabel, topicState, type LearnTopic, type TopicProgress } from './learn';

const topic = (id: string, ladder: number, seq: number, stars: number): LearnTopic => ({ id, title: id, category: 'c', ladder, seq, stars, tag: '', minRating: 0, needs: [] });

describe('ladders', () => {
  it.each([[null, 0], [0, 1], [1199, 1], [1200, 2], [1487, 3], [1599, 3], [1600, 4], [1899, 4], [1900, 5], [2099, 5], [2100, 6], [3000, 6]])('puts %s on L%i', (rating, ladder) => {
    expect(ladderFor(rating)).toBe(ladder);
  });

  it('marks topics done, in progress and not started', () => {
    expect(topicState([3, 3])).toBe('done');
    expect(topicState([1, 3])).toBe('now');
    expect(topicState([0, 3])).toBe('todo');
    expect(topicState(undefined)).toBe('todo');
  });

  it('counts a ladder and picks the next topic, must-know first', () => {
    const topics = [topic('a', 1, 0, 4), topic('b', 1, 1, 3), topic('c', 1, 2, 4), topic('d', 1, 3, 4), topic('x', 2, 0, 4), topic('empty', 1, 4, 4)];
    const progress: TopicProgress = { a: [2, 2], b: [0, 4], c: [1, 5], d: [0, 1], x: [9, 9] };
    const s = ladderSummary(topics, progress, 1);
    expect(s.mustKnow).toEqual([1, 3]);
    expect(s.topics).toEqual([1, 4]);
    expect(s.essential).toEqual([3, 12]);
    expect(s.next?.id).toBe('c');
    expect(ladderSummary(topics, { a: [2, 2], b: [1, 4] }, 1).next?.id).toBe('b');
  });

  it('shows estimates with a tilde', () => {
    expect(ratingLabel(1900, 'official')).toBe('1900');
    expect(ratingLabel(1700, 'low')).toBe('~1700');
    expect(ratingLabel(null, null)).toBe('');
  });
});

describe('forYou', () => {
  it('gives the ladder range and the rating to sit closest to', () => {
    expect(forYou(1487)).toEqual({ ladder: 3, min: 1400, max: 1700, anchor: 1487 });
    expect(forYou(null)).toEqual({ ladder: 1, min: 800, max: 1300, anchor: 1050 });
    expect(forYou(2400)).toMatchObject({ ladder: 6, min: 2100, max: 3000 });
  });
});
