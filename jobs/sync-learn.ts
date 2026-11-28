import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Resource } from 'shared/learn';
import { fetchPage, fetchProblems, parseProblems, parseResources, parseTopics } from './adapters/cpladder';
import { postIngest } from './lib';

// Anything far below today's size (about 575 topics and 6,200 problems) means the page format changed: stop before writing anything.
const MIN_TOPICS = 500;
const MIN_PROBLEMS = 5000;
const CHUNK = 100;
const OUT = fileURLToPath(new URL('../web/public/learn/', import.meta.url));

const problems = parseProblems(await fetchProblems());
const content = parseTopics(await fetchPage('/topics'), await fetchPage('/prerequisites'));
if (content.topics.length < MIN_TOPICS || problems.length < MIN_PROBLEMS) throw new Error(`CP Ladder returned ${content.topics.length} topics and ${problems.length} problems; expected at least ${MIN_TOPICS} and ${MIN_PROBLEMS}`);
const known = new Set(content.topics.map((t) => t.id));
const unknown = problems.flatMap((p) => p.topics.map((t) => t.id)).find((id) => !known.has(id));
if (unknown) throw new Error(`A CP Ladder problem uses unknown topic ${unknown}`);

const resources: Record<string, Resource[]> = {};
for (const topic of content.topics) resources[topic.id] = parseResources(await fetchPage(`/topics/${topic.id}`));

// One line per topic keeps the weekly pull request diff readable.
await mkdir(OUT, { recursive: true });
await writeFile(`${OUT}topics.json`, `{"categories":${JSON.stringify(content.categories)},"topics":[\n${content.topics.map((t) => JSON.stringify(t)).join(',\n')}\n]}\n`);
await writeFile(`${OUT}resources.json`, `{\n${content.topics.map((t) => `${JSON.stringify(t.id)}:${JSON.stringify(resources[t.id])}`).join(',\n')}\n}\n`);

let written = 0;
for (let i = 0; i < problems.length; i += CHUNK) {
  const response = await postIngest<{ written: number }>('/learn', problems.slice(i, i + CHUNK));
  written += response.written;
}
console.log(`${content.topics.length} topics, ${problems.length} problems, ${written} rows written`);
