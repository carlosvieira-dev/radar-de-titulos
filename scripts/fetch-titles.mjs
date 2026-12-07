// Fetches a random, mixed batch of movies and series from TMDB and ADDS them to data/titles.json.
// Each run brings new titles (no duplicates), mixing three layers:
//   anchor    = big hits, to calibrate taste quickly
//   eras      = good titles from random decades, countries and languages
//   offRadar  = well-rated titles with few votes (smaller productions)
// Usage: node scripts/fetch-titles.mjs
// Requires TMDB_API_KEY in .env (see .env.example).

import { mkdir, readFile, writeFile } from 'node:fs/promises';

process.loadEnvFile('.env');
const v_apiKey = process.env.TMDB_API_KEY;
if (!v_apiKey) throw new Error('TMDB_API_KEY is missing in .env');

// Tuning
const v_config = {
  batchSize: 3000,                                    // new titles per run
  mix: { anchor: 0.2, eras: 0.4, offRadar: 0.4 },     // share of each layer
  typeShare: { movie: 0.6, tv: 0.4 },                 // movies vs series
  anchorMinVotes: { movie: 1000, tv: 500 },
  minRating: 7,                                       // eras and offRadar
  offRadarVotes: [50, 1000],                          // min and max votes for offRadar
  firstDecade: 1950,
  languages: ['ko', 'ja', 'fr', 'it', 'es', 'pt', 'de', 'fa', 'hi', 'zh', 'sv', 'da', 'pl', 'tr'],
  language: 'pt-BR',
  concurrency: 8,
  file: 'data/titles.json',
};

const pick = (p_list) => p_list[Math.floor(Math.random() * p_list.length)];

async function tmdb(p_path, p_params = {}) {
  const v_url = new URL(`https://api.themoviedb.org/3${p_path}`);
  v_url.search = new URLSearchParams({ api_key: v_apiKey, language: v_config.language, ...p_params });
  for (let v_try = 1; v_try <= 3; v_try++) {
    const v_res = await fetch(v_url);
    if (v_res.ok) return v_res.json();
    if (v_res.status !== 429 || v_try === 3) throw new Error(`TMDB ${v_res.status} on ${p_path}`);
    await new Promise((r) => setTimeout(r, 1000 * v_try)); // rate limit: wait and retry
  }
}

// Discover filters for each layer (a new random variation on every call)
function layerFilters(p_layer, p_type) {
  const v_dateField = p_type === 'movie' ? 'primary_release_date' : 'first_air_date';
  if (p_layer === 'anchor') {
    return { sort_by: 'vote_average.desc', 'vote_count.gte': v_config.anchorMinVotes[p_type] };
  }
  if (p_layer === 'eras') {
    const v_thisDecade = Math.floor(new Date().getFullYear() / 10) * 10;
    const v_decades = [];
    for (let d = v_config.firstDecade; d <= v_thisDecade; d += 10) v_decades.push(d);
    const v_decade = pick(v_decades);
    const v_filters = {
      sort_by: 'popularity.desc',
      'vote_average.gte': v_config.minRating,
      'vote_count.gte': 100,
      [`${v_dateField}.gte`]: `${v_decade}-01-01`,
      [`${v_dateField}.lte`]: `${v_decade + 9}-12-31`,
    };
    if (Math.random() < 0.5) v_filters.with_original_language = pick(v_config.languages);
    return v_filters;
  }
  const [v_min, v_max] = v_config.offRadarVotes;
  return { sort_by: 'popularity.desc', 'vote_average.gte': v_config.minRating, 'vote_count.gte': v_min, 'vote_count.lte': v_max };
}

// Returns the ids of one random page for a layer
const v_totalPages = new Map();
async function randomPageIds(p_layer, p_type) {
  const v_filters = layerFilters(p_layer, p_type);
  const v_key = `${p_type}|${JSON.stringify(v_filters)}`;
  if (!v_totalPages.has(v_key)) {
    const v_first = await tmdb(`/discover/${p_type}`, { ...v_filters, page: 1 });
    v_totalPages.set(v_key, Math.min(v_first.total_pages, 500)); // TMDB serves up to page 500
  }
  const v_pages = v_totalPages.get(v_key);
  if (!v_pages) return [];
  const v_data = await tmdb(`/discover/${p_type}`, { ...v_filters, page: 1 + Math.floor(Math.random() * v_pages) });
  return v_data.results.map((r) => r.id);
}

function toTitle(p_type, p_d, p_layer) {
  const v_isMovie = p_type === 'movie';
  const v_date = v_isMovie ? p_d.release_date : p_d.first_air_date;
  return {
    id: `${p_type}-${p_d.id}`,
    type: v_isMovie ? 'movie' : 'series',
    layer: p_layer,
    title: v_isMovie ? p_d.title : p_d.name,
    originalTitle: v_isMovie ? p_d.original_title : p_d.original_name,
    year: v_date ? Number(v_date.slice(0, 4)) : null,
    runtime: v_isMovie ? p_d.runtime : (p_d.episode_run_time?.[0] ?? null),
    seasons: v_isMovie ? null : p_d.number_of_seasons,
    genres: p_d.genres.map((g) => g.name),
    countries: v_isMovie ? p_d.production_countries.map((c) => c.iso_3166_1) : p_d.origin_country,
    originalLanguage: p_d.original_language,
    rating: p_d.vote_average,
    votes: p_d.vote_count,
    directors: v_isMovie
      ? p_d.credits.crew.filter((c) => c.job === 'Director').map((c) => c.name)
      : p_d.created_by.map((c) => c.name),
    overview: p_d.overview,
    poster: p_d.poster_path ? `https://image.tmdb.org/t/p/w342${p_d.poster_path}` : null,
  };
}

// Load what we already have, so each run only adds new titles
let v_existing = [];
try { v_existing = JSON.parse(await readFile(v_config.file, 'utf8')); } catch { /* first run */ }
for (const t of v_existing) t.layer ??= 'anchor'; // titles from the first version were all hits
const v_known = new Set(v_existing.map((t) => t.id));

// Collect new ids per layer and type
const v_queue = []; // { type, id, layer }
for (const [v_layer, v_layerShare] of Object.entries(v_config.mix)) {
  for (const [v_type, v_typeShare] of Object.entries(v_config.typeShare)) {
    const v_target = Math.round(v_config.batchSize * v_layerShare * v_typeShare);
    let v_found = 0, v_tries = 0;
    while (v_found < v_target && v_tries < v_target) { // tries cap avoids endless loops
      v_tries++;
      for (const id of await randomPageIds(v_layer, v_type)) {
        const v_id = `${v_type}-${id}`;
        if (v_found >= v_target || v_known.has(v_id)) continue;
        v_known.add(v_id);
        v_queue.push({ type: v_type, id, layer: v_layer });
        v_found++;
      }
    }
    console.log(`${v_layer} / ${v_type}: ${v_found} new`);
  }
}

// Fetch details
const v_new = [];
for (let v_i = 0; v_i < v_queue.length; v_i += v_config.concurrency) {
  const v_batch = v_queue.slice(v_i, v_i + v_config.concurrency);
  const v_details = await Promise.all(
    v_batch.map((q) => tmdb(`/${q.type}/${q.id}`, { append_to_response: 'credits' }).catch(() => null))
  );
  v_details.forEach((d, i) => d && v_new.push(toTitle(v_batch[i].type, d, v_batch[i].layer)));
  process.stdout.write(`\rdetails: ${v_new.length}/${v_queue.length}`);
}
process.stdout.write('\n');

const v_all = [...v_existing, ...v_new];
await mkdir('data', { recursive: true });
await writeFile(v_config.file, JSON.stringify(v_all, null, 2), 'utf8');
console.log(`Added ${v_new.length} titles. Total: ${v_all.length} in ${v_config.file}`);
