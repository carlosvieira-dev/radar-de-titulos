// Stage 2: turns each title into a vector of numbers the model can learn from.
// Categories (genre, keyword, decade, country, language, type) become one-hot groups;
// ratings and numbers are scaled to 0..1; people (cast, director/writer, composer) become
// "affinity" numbers learned from the person's own ratings. Each group has a weight.

// Default weights per group (the weights screen can change them)
export const v_defaultWeights = {
  rating: 0.25,
  genre: 0.3,
  keyword: 0.1,
  cast: 0.15,
  crew: 0.15,
  music: 0.05,
  castProfile: 0.05,
  decade: 0.1,
  country: 0.1,
  language: 0.05,
  type: 0.05,
  numbers: 0.05,
};

// Labels shown on the weights screen
export const v_weightLabels = {
  rating: 'Nota (IMDb e TMDB) e popularidade',
  genre: 'Gênero',
  keyword: 'Temas e subgêneros',
  cast: 'Atores que você já curtiu',
  crew: 'Direção e roteiro que você já curtiu',
  music: 'Compositor da trilha',
  castProfile: 'Perfil do elenco (estrelas ou desconhecidos)',
  decade: 'Época',
  country: 'País',
  language: 'Idioma',
  type: 'Filme ou série',
  numbers: 'Ano e duração',
};

const v_limits = { countries: 30, languages: 20, keywords: 150 }; // the rest goes to "other" / is ignored

// TMDB uses different (English, combined) genres for series: map them to the movie genres
export const v_seriesGenres = {
  'Action & Adventure': ['Ação', 'Aventura'],
  'Sci-Fi & Fantasy': ['Ficção científica', 'Fantasia'],
  'War & Politics': ['Guerra', 'Política'],
  Kids: ['Família', 'Infantil'],
  News: ['Notícias'],
  Reality: ['Reality'],
  Soap: ['Novela'],
  Talk: ['Talk show'],
};
export const genresOf = (p_title) => [...new Set(p_title.genres.flatMap((g) => v_seriesGenres[g] || [g]))];

const decadeOf = (p_title) => (p_title.year ? Math.floor(p_title.year / 10) * 10 : null);
const scale = (p_value, p_min, p_max) => (p_max > p_min ? Math.min(1, Math.max(0, (p_value - p_min) / (p_max - p_min))) : 0);
const logVotes = (p_title) => Math.log10(1 + (p_title.imdbVotes || p_title.votes || 0));

// Best available public rating (IMDb first, TMDB as fallback), 0..10
export const publicRating = (p_title) => p_title.imdbRating || p_title.rating || 0;

function topValues(p_list, p_limit) {
  const v_count = new Map();
  for (const v of p_list) v_count.set(v, (v_count.get(v) || 0) + 1);
  return [...v_count.entries()].sort((a, b) => b[1] - a[1]).slice(0, p_limit).map(([v]) => v);
}

// Learns the vocabulary (which genres, countries... exist) and the numeric ranges from the base
export function buildEncoder(p_titles) {
  const v_years = p_titles.map((t) => t.year).filter(Boolean);
  const v_logVotes = p_titles.map(logVotes);
  const v_encoder = {
    genre: [...new Set(p_titles.flatMap(genresOf))].sort(),
    keyword: topValues(p_titles.flatMap((t) => t.keywords || []), v_limits.keywords),
    decade: [...new Set(p_titles.map(decadeOf).filter(Boolean))].sort(),
    country: [...topValues(p_titles.flatMap((t) => t.countries), v_limits.countries), 'other'],
    language: [...topValues(p_titles.map((t) => t.originalLanguage), v_limits.languages), 'other'],
    type: ['movie', 'series'],
    ranges: {
      year: [Math.min(...v_years), Math.max(...v_years)],
      runtime: [0, 240],
      rating: [0, 10],
      votes: [Math.min(...v_logVotes), Math.max(...v_logVotes)],
      popularity: [0, 2],   // log10 of TMDB person popularity (0 = unknown, 2 = big star)
    },
  };
  const v_fixed = 3 /* rating */ + 3 /* affinities */ + 2 /* cast profile */ + 2 /* numbers */;
  v_encoder.size = ['genre', 'keyword', 'decade', 'country', 'language', 'type'].reduce((s, g) => s + v_encoder[g].length, v_fixed);
  return v_encoder;
}

// How "unknown" a title is, from 0 (huge hit) to 1 (very few votes). Used by the discovery bonus.
export function novelty(p_encoder, p_title) {
  return 1 - scale(logVotes(p_title), ...p_encoder.ranges.votes);
}

// ---------- People affinity ----------
// For each person, sums how much you liked the titles they are in (-1 = hated .. +1 = loved).
const v_peopleOf = {
  cast: (t) => (t.cast || []).map((c) => c.name),
  crew: (t) => [...(t.directors || []), ...(t.writers || [])],
  music: (t) => t.composers || [],
};

export function buildAffinity(p_trainSet) {
  const v_maps = { cast: new Map(), crew: new Map(), music: new Map() };
  for (const s of p_trainSet) {
    const v_value = (s.score - 0.5) * 2;
    for (const [v_kind, v_people] of Object.entries(v_peopleOf)) {
      for (const v_name of new Set(v_people(s.title))) {
        const v_cur = v_maps[v_kind].get(v_name) || { sum: 0, n: 0 };
        v_maps[v_kind].set(v_name, { sum: v_cur.sum + v_value, n: v_cur.n + 1 });
      }
    }
  }
  return v_maps;
}

// Affinity of one title for one kind, -1..1. p_ownScore removes the title's own rating (no cheating in training).
function affinity(p_maps, p_kind, p_title, p_ownScore) {
  if (!p_maps) return 0;
  const v_own = p_ownScore === undefined ? null : (p_ownScore - 0.5) * 2;
  let v_total = 0, v_people = 0;
  for (const v_name of new Set(v_peopleOf[p_kind](p_title))) {
    const v_entry = p_maps[p_kind].get(v_name);
    if (!v_entry) continue;
    const v_sum = v_entry.sum - (v_own ?? 0);
    const v_n = v_entry.n - (v_own === null ? 0 : 1);
    if (v_n <= 0) continue;
    v_total += v_sum / (v_n + 1); // +1 keeps one single title from weighing too much
    v_people++;
  }
  return v_people ? Math.max(-1, Math.min(1, v_total / v_people)) : 0;
}

// Names of people in a title you already liked (used to explain a recommendation)
export function likedPeople(p_maps, p_title) {
  if (!p_maps) return [];
  const v_out = [];
  for (const v_kind of ['crew', 'cast', 'music']) {
    for (const v_name of v_peopleOf[v_kind](p_title)) {
      const v_entry = p_maps[v_kind].get(v_name);
      if (v_entry && v_entry.sum > 0.5) v_out.push(v_name);
    }
  }
  return [...new Set(v_out)];
}

// ---------- Vector ----------
export function encode(p_encoder, p_title, p_weights = v_defaultWeights, p_affinity = null, p_ownScore = undefined) {
  const v_vec = [];
  const w = { ...v_defaultWeights, ...p_weights };
  const oneHot = (p_group, p_values) => {
    const v_set = new Set(p_values);
    for (const v of p_encoder[p_group]) v_vec.push(v_set.has(v) ? w[p_group] : 0);
  };
  const v_otherIfMissing = (p_group, p_values) =>
    p_values.length ? p_values.map((v) => (p_encoder[p_group].includes(v) ? v : 'other')) : [];
  const { ranges } = p_encoder;

  // Ratings: public rating (IMDb or TMDB), TMDB rating, popularity (votes)
  v_vec.push(
    w.rating * scale(publicRating(p_title), ...ranges.rating),
    w.rating * scale(p_title.rating || 0, ...ranges.rating),
    w.rating * scale(logVotes(p_title), ...ranges.votes),
  );

  oneHot('genre', genresOf(p_title));
  oneHot('keyword', p_title.keywords || []);
  oneHot('decade', [decadeOf(p_title)]);
  oneHot('country', v_otherIfMissing('country', p_title.countries));
  oneHot('language', v_otherIfMissing('language', [p_title.originalLanguage]));
  oneHot('type', [p_title.type]);

  // People you already liked (or not)
  v_vec.push(
    w.cast * affinity(p_affinity, 'cast', p_title, p_ownScore),
    w.crew * affinity(p_affinity, 'crew', p_title, p_ownScore),
    w.music * affinity(p_affinity, 'music', p_title, p_ownScore),
  );

  // Cast profile: star power and share of women in the main cast (as TMDB reports it)
  const v_cast = p_title.cast || [];
  const v_stars = v_cast.length ? v_cast.reduce((s, c) => s + Math.log10(1 + (c.popularity || 0)), 0) / v_cast.length : 0;
  const v_women = v_cast.length ? v_cast.filter((c) => c.gender === 1).length / v_cast.length : 0.5;
  v_vec.push(w.castProfile * scale(v_stars, ...ranges.popularity), w.castProfile * v_women);

  // Year and runtime
  v_vec.push(
    w.numbers * (p_title.year ? scale(p_title.year, ...ranges.year) : 0.5),
    w.numbers * (p_title.runtime ? scale(p_title.runtime, ...ranges.runtime) : 0.5),
  );
  return v_vec;
}
