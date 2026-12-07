// Shared TMDB helpers: API call with retry and the conversion of a TMDB title into our format.

process.loadEnvFile('.env');
const v_apiKey = process.env.TMDB_API_KEY;
if (!v_apiKey) throw new Error('TMDB_API_KEY is missing in .env');

export const v_tmdbConfig = {
  language: 'pt-BR',
  castSize: 5,                                         // main actors kept per title
  keywordsSize: 15,                                    // keywords (themes / subgenres) kept per title
  details: 'credits,keywords,external_ids',            // extra data fetched with each title
};

export async function tmdb(p_path, p_params = {}) {
  const v_url = new URL(`https://api.themoviedb.org/3${p_path}`);
  v_url.search = new URLSearchParams({ api_key: v_apiKey, language: v_tmdbConfig.language, ...p_params });
  for (let v_try = 1; v_try <= 3; v_try++) {
    const v_res = await fetch(v_url);
    if (v_res.ok) return v_res.json();
    if (v_res.status !== 429 || v_try === 3) throw new Error(`TMDB ${v_res.status} on ${p_path}`);
    await new Promise((r) => setTimeout(r, 1000 * v_try)); // rate limit: wait and retry
  }
}

export const fetchDetails = (p_type, p_id) => tmdb(`/${p_type}/${p_id}`, { append_to_response: v_tmdbConfig.details });

const crewBy = (p_crew, p_test) => [...new Set(p_crew.filter(p_test).map((c) => c.name))];

export function toTitle(p_type, p_d, p_layer) {
  const v_isMovie = p_type === 'movie';
  const v_date = v_isMovie ? p_d.release_date : p_d.first_air_date;
  const v_crew = p_d.credits?.crew || [];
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
    directors: v_isMovie ? crewBy(v_crew, (c) => c.job === 'Director') : p_d.created_by.map((c) => c.name),
    writers: crewBy(v_crew, (c) => c.department === 'Writing').slice(0, 4),
    composers: crewBy(v_crew, (c) => c.job === 'Original Music Composer' || c.job === 'Music'),
    cast: (p_d.credits?.cast || []).slice(0, v_tmdbConfig.castSize).map((c) => ({
      name: c.name,
      gender: c.gender,          // 1 female, 2 male, 0/3 not set / non-binary (as TMDB reports)
      popularity: c.popularity,
    })),
    keywords: (p_d.keywords?.keywords || p_d.keywords?.results || []).slice(0, v_tmdbConfig.keywordsSize).map((k) => k.name),
    imdbId: p_d.external_ids?.imdb_id || p_d.imdb_id || null,
    overview: p_d.overview,
    poster: p_d.poster_path ? `https://image.tmdb.org/t/p/w342${p_d.poster_path}` : null,
  };
}
