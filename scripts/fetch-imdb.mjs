// Downloads IMDb's public ratings file and adds the IMDb rating and vote count to each title.
// IMDb datasets are for personal and non-commercial use: the file stays in data/ (never committed).
// Info: https://developer.imdb.com/non-commercial-datasets/
// Usage: npm run imdb   (re-downloads at most once a day)

import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

const v_config = {
  url: 'https://datasets.imdbws.com/title.ratings.tsv.gz',
  dir: 'data/imdb',
  file: 'data/imdb/title.ratings.tsv.gz',
  titlesFile: 'data/titles.json',
  maxAgeHours: 24,
};

async function download() {
  const v_age = await stat(v_config.file).then((s) => (Date.now() - s.mtimeMs) / 36e5).catch(() => Infinity);
  if (v_age < v_config.maxAgeHours) return console.log('IMDb file is recent, using the local copy.');
  await mkdir(v_config.dir, { recursive: true });
  console.log('Downloading IMDb ratings...');
  const v_res = await fetch(v_config.url);
  if (!v_res.ok) throw new Error(`IMDb download failed: ${v_res.status}`);
  await pipeline(Readable.fromWeb(v_res.body), createWriteStream(v_config.file));
}

await download();
const v_titles = JSON.parse(await readFile(v_config.titlesFile, 'utf8'));
const v_wanted = new Map(v_titles.filter((t) => t.imdbId).map((t) => [t.imdbId, t]));

let v_found = 0;
const v_lines = createInterface({ input: createReadStream(v_config.file).pipe(createGunzip()) });
for await (const v_line of v_lines) {
  const [v_id, v_rating, v_votes] = v_line.split('\t');
  const v_title = v_wanted.get(v_id);
  if (!v_title) continue;
  v_title.imdbRating = Number(v_rating);
  v_title.imdbVotes = Number(v_votes);
  v_found++;
}

await writeFile(v_config.titlesFile, JSON.stringify(v_titles, null, 2), 'utf8');
console.log(`IMDb rating added to ${v_found} of ${v_titles.length} titles (${v_wanted.size} have an IMDb id).`);
