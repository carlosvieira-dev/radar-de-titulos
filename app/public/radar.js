// Recommendations page: trains the model (stage 3), shows the two rankings (stage 4)
// and lets the person change weights and filters (stage 5).

import { buildEncoder, genresOf, likedPeople, novelty, publicRating, v_defaultWeights, v_weightLabels } from './features.js';
import { predictAll, readiness, trainModel, trainingSet } from './model.js';
import { matchesSubgenre } from './subgenres.js';

// Optional focus from the rating screen: radar.html?genre=Terror&sub=Found%20footage
const v_params = new URLSearchParams(location.search);
const v_pageFocus = { genre: v_params.get('genre') || '', sub: v_params.get('sub') || '' };
const inPageFocus = (t) => !v_pageFocus.genre
  || (genresOf(t).includes(v_pageFocus.genre) && (!v_pageFocus.sub || matchesSubgenre(t, v_pageFocus.genre, v_pageFocus.sub)));

const v_el = (p_id) => document.getElementById(p_id);
const v_typeLabel = { movie: 'Filme', series: 'Série' };
const v_pageConfig = {
  listSize: 12,            // titles per ranking
  defaultDiscovery: 0.5,
  uncertainCount: 100,     // titles sent back for active learning
  qualityFloor: 6,         // ratings at or below this count as low quality in the Radar ranking
};

let v_titles = [];
let v_ratings = [];
let v_encoder = null;
let v_settings = null;

const defaultSettings = () => ({
  weights: { ...v_defaultWeights },
  discovery: v_pageConfig.defaultDiscovery,
  decades: v_encoder.decade.map(String),
  types: ['movie', 'series'],
});

const post = (p_url, p_body) => fetch(p_url, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p_body),
});

// ---------- Settings form (stage 5) ----------
function renderSettings() {
  v_el('weights').innerHTML = '';
  for (const [v_group, v_label] of Object.entries(v_weightLabels)) {
    const v_row = document.createElement('label');
    v_row.className = 'slider';
    v_row.innerHTML = `<span>${v_label} <output></output></span><input type="range" min="0" max="1" step="0.05">`;
    const v_input = v_row.querySelector('input');
    v_input.value = v_settings.weights[v_group];
    v_row.querySelector('output').textContent = Number(v_input.value).toFixed(2);
    v_input.oninput = () => {
      v_settings.weights[v_group] = Number(v_input.value);
      v_row.querySelector('output').textContent = Number(v_input.value).toFixed(2);
    };
    v_el('weights').append(v_row);
  }
  v_el('discovery').value = v_settings.discovery;
  v_el('discovery-out').textContent = Number(v_settings.discovery).toFixed(2);
  v_el('discovery').oninput = () => {
    v_settings.discovery = Number(v_el('discovery').value);
    v_el('discovery-out').textContent = v_settings.discovery.toFixed(2);
    if (v_last) showRankings(); // discovery does not need retraining
  };
  checks('decades', v_encoder.decade.map((d) => [String(d), d < 2000 ? `Anos ${String(d).slice(2)}` : `${d}s`]), 'decades');
  checks('types', [['movie', 'Filmes'], ['series', 'Séries']], 'types');
}

function checks(p_box, p_items, p_key) {
  v_el(p_box).innerHTML = '';
  for (const [v_value, v_label] of p_items) {
    const v_lab = document.createElement('label');
    v_lab.innerHTML = '<input type="checkbox"> <span></span>';
    v_lab.querySelector('span').textContent = v_label;
    const v_input = v_lab.querySelector('input');
    v_input.checked = v_settings[p_key].includes(v_value);
    v_input.onchange = () => {
      v_settings[p_key] = v_input.checked
        ? [...v_settings[p_key], v_value]
        : v_settings[p_key].filter((v) => v !== v_value);
      if (v_last) showRankings(); // filters do not need retraining
    };
    v_el(p_box).append(v_lab);
  }
}

// ---------- Training (stage 3) ----------
let v_last = null; // { preds: Map(id -> chance), likedGenres: Map }

async function trainAndRecommend() {
  const v_set = trainingSet(v_titles, v_ratings);
  const v_ready = readiness(v_set);
  if (!v_ready.ok) return showNotReady(v_ready);

  post('/api/settings', v_settings);
  v_el('training').hidden = false;
  v_el('train').disabled = true;
  const { model, hitRate, tested, affinity } = await trainModel(v_set, v_encoder, v_settings.weights, (p_epoch, p_total) => {
    v_el('training-bar').max = p_total;
    v_el('training-bar').value = p_epoch;
    v_el('training-text').textContent = `Treinando o modelo... ${Math.round((p_epoch / p_total) * 100)}%`;
  });

  const v_seen = new Set(v_ratings.map((r) => r.id));
  const v_unseen = v_titles.filter((t) => !v_seen.has(t.id));
  const v_chances = predictAll(model, v_unseen, v_encoder, v_settings.weights, affinity);
  model.dispose();

  const v_liked = new Map();
  for (const s of v_set.filter((s) => s.score >= 0.5)) for (const g of genresOf(s.title)) v_liked.set(g, (v_liked.get(g) || 0) + 1);
  v_last = { unseen: v_unseen, chances: new Map(v_unseen.map((t, i) => [t.id, v_chances[i]])), likedGenres: v_liked, affinity };

  // Active learning: the titles the model is most unsure about go to the rating screen first
  const v_doubts = v_unseen
    .map((t, i) => [t.id, Math.abs(v_chances[i] - 0.5)])
    .sort((a, b) => a[1] - b[1])
    .slice(0, v_pageConfig.uncertainCount)
    .map(([id]) => id);
  post('/api/uncertain', { ids: v_doubts });

  v_el('training').hidden = true;
  v_el('train').disabled = false;
  v_el('settings').open = false; // fold the settings so the results show first
  v_el('quality').hidden = false;
  v_el('quality').textContent = `O modelo aprendeu com ${v_set.length} marcações. Em ${tested} marcações que ele não viu no treino, acertou ${Math.round(hitRate * 100)}% (se você gostaria ou não).`;
  showRankings();
}

function showNotReady(p_ready) {
  v_el('not-ready').hidden = false;
  v_el('results').hidden = true;
  const v_missing = Math.max(0, p_ready.min - p_ready.total);
  v_el('not-ready-text').textContent =
    `O modelo precisa de pelo menos ${p_ready.min} marcações com opinião (gostei, não gostei, tenho ou não tenho interesse, comecei e parei), ` +
    `com pelo menos 3 positivas e 3 negativas. Você tem ${p_ready.total} (${p_ready.yes} positivas, ${p_ready.no} negativas)` +
    (v_missing ? `: faltam ${v_missing}.` : '.');
}

// ---------- Rankings (stage 4) ----------
function showRankings() {
  const v_decades = new Set(v_settings.decades);
  const v_types = new Set(v_settings.types);
  const v_pool = v_last.unseen.filter((t) => t.year && v_decades.has(String(Math.floor(t.year / 10) * 10)) && v_types.has(t.type) && inPageFocus(t));

  const v_default = [...v_pool].sort((a, b) => b.votes - a.votes).slice(0, v_pageConfig.listSize);
  // Radar = chance you like it x quality (critics/public rating) x discovery bonus for lesser-known titles
  const quality = (t) => Math.min(1, Math.max(0.1, (publicRating(t) - v_pageConfig.qualityFloor) / (10 - v_pageConfig.qualityFloor)));
  const radarScore = (t) => v_last.chances.get(t.id) * quality(t) * (1 + v_settings.discovery * novelty(v_encoder, t));
  const v_radar = [...v_pool].sort((a, b) => radarScore(b) - radarScore(a)).slice(0, v_pageConfig.listSize);

  renderList('default-list', v_default);
  renderList('radar-list', v_radar);
  v_el('results').hidden = false;
}

function reasons(p_title) {
  const v_out = [];
  const v_genres = genresOf(p_title).filter((g) => v_last.likedGenres.has(g))
    .sort((a, b) => v_last.likedGenres.get(b) - v_last.likedGenres.get(a)).slice(0, 2);
  const v_people = likedPeople(v_last.affinity, p_title).slice(0, 2);
  if (v_people.length) v_out.push(`tem ${v_people.join(' e ')}, de quem você já gostou`);
  if (v_genres.length) v_out.push(`você gostou de outros de ${v_genres.join(' e ')}`);
  if (publicRating(p_title) >= 7.5) v_out.push(`nota ${publicRating(p_title).toFixed(1)}${p_title.imdbRating ? ' no IMDb' : ''}`);
  if (novelty(v_encoder, p_title) > 0.55) v_out.push('pouco conhecido');
  return v_out.length ? `Por quê: ${v_out.join(' · ')}` : '';
}

function renderList(p_box, p_titles) {
  v_el(p_box).innerHTML = '';
  if (!p_titles.length) {
    v_el(p_box).innerHTML = '<p class="note">Nada com esses filtros.</p>';
    return;
  }
  for (const t of p_titles) {
    const v_item = document.createElement('article');
    v_item.className = 'list-item';
    v_item.innerHTML = `
      <img alt="">
      <div>
        <p class="meta"></p>
        <h3></h3>
        <p class="chance"></p>
        <p class="note why"></p>
        <div class="list-actions">
          <button type="button" data-act="interested">Tenho interesse</button>
          <button type="button" data-act="liked">Já vi e gostei</button>
          <button type="button" data-act="never">Não tenho interesse</button>
        </div>
      </div>`;
    if (t.poster) v_item.querySelector('img').src = t.poster;
    v_item.querySelector('.meta').textContent = [v_typeLabel[t.type], t.year, genresOf(t).slice(0, 3).join(', '), t.countries.slice(0, 2).join(', ')].filter(Boolean).join(' · ');
    v_item.querySelector('h3').textContent = t.title;
    v_item.querySelector('.chance').textContent = `Chance de você gostar: ${Math.round(v_last.chances.get(t.id) * 100)}%`;
    v_item.querySelector('.why').textContent = reasons(t);
    v_item.querySelectorAll('button').forEach((p_btn) => {
      p_btn.onclick = async () => {
        await post('/api/rate', { id: t.id, choice: p_btn.dataset.act });
        v_ratings.push({ id: t.id, choice: p_btn.dataset.act });
        v_last.unseen = v_last.unseen.filter((x) => x.id !== t.id);
        showRankings();
      };
    });
    v_el(p_box).append(v_item);
  }
}

// ---------- Start ----------
async function boot() {
  const v_data = await (await fetch('/api/data')).json();
  v_titles = v_data.titles;
  v_ratings = v_data.ratings;
  v_encoder = buildEncoder(v_titles);
  const v_saved = await (await fetch('/api/settings')).json();
  v_settings = { ...defaultSettings(), ...v_saved, weights: { ...v_defaultWeights, ...(v_saved.weights || {}) } };
  renderSettings();
  if (v_pageFocus.genre) {
    const v_name = [v_pageFocus.genre, v_pageFocus.sub].filter(Boolean).join(' · ');
    v_el('focus-title').textContent = `Recomendações de ${v_name}`;
    v_el('focus-title').hidden = false;
    v_el('back-link').href = `index.html`;
  }
  v_el('train').onclick = trainAndRecommend;
  v_el('reset').onclick = () => { v_settings = defaultSettings(); renderSettings(); };

  if (typeof tf === 'undefined') {
    v_el('not-ready').hidden = false;
    v_el('not-ready-text').textContent = 'Não consegui carregar o TensorFlow.js. Confira se o computador está conectado à internet e recarregue a página.';
    return;
  }
  // The data is small: the CPU backend is fast enough and gives the same numbers on every machine
  // (the WebGL backend gave unstable results in background tabs during tests)
  await tf.setBackend('cpu');
  trainAndRecommend();
}

boot();
