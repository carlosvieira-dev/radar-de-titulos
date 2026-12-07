// Fetches well-rated movies and series from TMDB and saves their features to data/titles.json.
// Usage: node scripts/fetch-titles.mjs
// Requires TMDB_API_KEY in .env (see .env.example).

import { mkdir, writeFile } from 'node:fs/promises';

process.loadEnvFile('.env');
const v_apiKey = process.env.TMDB_API_KEY;
if (!v_apiKey) throw new Error('TMDB_API_KEY is missing in .env');

// Tuning: how many list pages to read (20 titles per page) and the minimum vote count.
const v_config = {
  movie: { pages: 15, minVotes: 1000 }, // ~300 movies
  tv: { pages: 10, minVotes: 500 },     // ~200 series
  language: 'pt-BR',
  concurrency: 5,
};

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

async function listIds(p_type) {
  const { pages, minVotes } = v_config[p_type];
  const v_ids = [];
  for (let v_page = 1; v_page <= pages; v_page++) {
    const v_data = await tmdb(`/discover/${p_type}`, {
      sort_by: 'vote_average.desc',
      'vote_count.gte': minVotes,
      page: v_page,
    });
    v_ids.push(...v_data.results.map((r) => r.id));
  }
  return v_ids;
}

function toTitle(p_type, p_d) {
  const v_isMovie = p_type === 'movie';
  const v_date = v_isMovie ? p_d.release_date : p_d.first_air_date;
  return {
    id: `${p_type}-${p_d.id}`,
    type: v_isMovie ? 'movie' : 'series',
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

async function fetchDetails(p_type, p_ids) {
  const v_titles = [];
  for (let v_i = 0; v_i < p_ids.length; v_i += v_config.concurrency) {
    const v_batch = p_ids.slice(v_i, v_i + v_config.concurrency);
    const v_details = await Promise.all(
      v_batch.map((id) => tmdb(`/${p_type}/${id}`, { append_to_response: 'credits' }))
    );
    v_titles.push(...v_details.map((d) => toTitle(p_type, d)));
    process.stdout.write(`\r${p_type}: ${v_titles.length}/${p_ids.length}`);
  }
  process.stdout.write('\n');
  return v_titles;
}

const v_all = [];
for (const v_type of ['movie', 'tv']) {
  const v_ids = [...new Set(await listIds(v_type))];
  v_all.push(...(await fetchDetails(v_type, v_ids)));
}

await mkdir('data', { recursive: true });
await writeFile('data/titles.json', JSON.stringify(v_all, null, 2), 'utf8');
console.log(`Saved ${v_all.length} titles to data/titles.json`);
