// Stage 2: turns each title into a vector of numbers the model can learn from.
// Categories (genre, decade, country, language, type) become one-hot groups;
// numbers (year, runtime, rating, votes) are scaled to 0..1. Each group has a weight.

// Default weights per group (the weights screen can change them)
export const v_defaultWeights = {
  genre: 0.35,
  decade: 0.15,
  country: 0.15,
  language: 0.1,
  type: 0.05,
  numbers: 0.2,
};

// Labels shown on the weights screen
export const v_weightLabels = {
  genre: 'Gênero',
  decade: 'Época',
  country: 'País',
  language: 'Idioma',
  type: 'Filme ou série',
  numbers: 'Nota, votos e duração',
};

const v_limits = { countries: 30, languages: 20 }; // the rest goes to "other"

// TMDB uses different (English, combined) genres for series: map them to the movie genres
const v_seriesGenres = {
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

function topValues(p_list, p_limit) {
  const v_count = new Map();
  for (const v of p_list) v_count.set(v, (v_count.get(v) || 0) + 1);
  return [...v_count.entries()].sort((a, b) => b[1] - a[1]).slice(0, p_limit).map(([v]) => v);
}

// Learns the vocabulary (which genres, countries... exist) and the numeric ranges from the base
export function buildEncoder(p_titles) {
  const v_years = p_titles.map((t) => t.year).filter(Boolean);
  const v_logVotes = p_titles.map((t) => Math.log10(1 + (t.votes || 0)));
  const v_encoder = {
    genre: [...new Set(p_titles.flatMap(genresOf))].sort(),
    decade: [...new Set(p_titles.map(decadeOf).filter(Boolean))].sort(),
    country: [...topValues(p_titles.flatMap((t) => t.countries), v_limits.countries), 'other'],
    language: [...topValues(p_titles.map((t) => t.originalLanguage), v_limits.languages), 'other'],
    type: ['movie', 'series'],
    numbers: ['year', 'runtime', 'rating', 'votes'],
    ranges: {
      year: [Math.min(...v_years), Math.max(...v_years)],
      runtime: [0, 240],
      rating: [0, 10],
      votes: [Math.min(...v_logVotes), Math.max(...v_logVotes)],
    },
  };
  v_encoder.size = ['genre', 'decade', 'country', 'language', 'type', 'numbers'].reduce((s, g) => s + v_encoder[g].length, 0);
  return v_encoder;
}

// How "unknown" a title is, from 0 (huge hit) to 1 (very few votes). Used by the discovery bonus.
export function novelty(p_encoder, p_title) {
  const [v_min, v_max] = p_encoder.ranges.votes;
  return 1 - scale(Math.log10(1 + (p_title.votes || 0)), v_min, v_max);
}

// Builds the vector of one title
export function encode(p_encoder, p_title, p_weights = v_defaultWeights) {
  const v_vec = [];
  const oneHot = (p_group, p_values) => {
    const v_set = new Set(p_values);
    for (const v of p_encoder[p_group]) v_vec.push(v_set.has(v) ? p_weights[p_group] : 0);
  };
  const v_otherIfMissing = (p_group, p_values) =>
    p_values.length ? p_values.map((v) => (p_encoder[p_group].includes(v) ? v : 'other')) : [];

  oneHot('genre', genresOf(p_title));
  oneHot('decade', [decadeOf(p_title)]);
  oneHot('country', v_otherIfMissing('country', p_title.countries));
  oneHot('language', v_otherIfMissing('language', [p_title.originalLanguage]));
  oneHot('type', [p_title.type]);

  const { ranges } = p_encoder;
  const w = p_weights.numbers;
  v_vec.push(
    w * (p_title.year ? scale(p_title.year, ...ranges.year) : 0.5),
    w * (p_title.runtime ? scale(p_title.runtime, ...ranges.runtime) : 0.5),
    w * scale(p_title.rating || 0, ...ranges.rating),
    w * scale(Math.log10(1 + (p_title.votes || 0)), ...ranges.votes),
  );
  return v_vec;
}
