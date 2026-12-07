// Adds the newer fields (cast, writers, composers, keywords, IMDb id) to titles fetched before they existed.
// Safe to run again: it only touches titles that are still missing them, and saves as it goes.
// Usage: npm run enrich

import { readFile, writeFile } from 'node:fs/promises';
import { fetchDetails, toTitle } from './tmdb.mjs';

const v_config = { file: 'data/titles.json', concurrency: 8, saveEvery: 400 };

const v_titles = JSON.parse(await readFile(v_config.file, 'utf8'));
const v_todo = v_titles.filter((t) => !Array.isArray(t.keywords));
const save = () => writeFile(v_config.file, JSON.stringify(v_titles, null, 2), 'utf8');
let v_done = 0, v_failed = 0;

for (let i = 0; i < v_todo.length; i += v_config.concurrency) {
  const v_batch = v_todo.slice(i, i + v_config.concurrency);
  await Promise.all(v_batch.map(async (p_title) => {
    const [v_type, v_id] = p_title.id.split('-');
    try {
      const v_fresh = toTitle(v_type, await fetchDetails(v_type, v_id), p_title.layer);
      Object.assign(p_title, v_fresh); // same id and layer; updates everything else
    } catch { v_failed++; }
    v_done++;
  }));
  process.stdout.write(`\rdetails: ${v_done}/${v_todo.length}`);
  if (v_done % v_config.saveEvery < v_config.concurrency) await save();
}
await save();
console.log(`\nUpdated ${v_done - v_failed} titles (${v_failed} failed, run again to retry).`);
