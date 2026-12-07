// Radar de Títulos page: first-run setup, title download and the rating screen.

import { genresOf } from './features.js';

const v_el = (p_id) => document.getElementById(p_id);
const v_typeLabel = { movie: 'Filme', series: 'Série' };
let v_current = null;
let v_options = [];

function show(p_section) {
  for (const v_id of ['setup', 'loading', 'rating', 'list']) v_el(v_id).hidden = v_id !== p_section;
  v_el('list-btn').hidden = !['rating', 'list'].includes(p_section);
  v_el('radar-btn').hidden = v_el('list-btn').hidden;
  v_el('focus').hidden = p_section !== 'rating';
}

// ---------- Focus: rate one genre / subgenre ----------
let v_focus = { genre: '', sub: '' };
try { v_focus = { ...v_focus, ...JSON.parse(localStorage.getItem('radar-focus') || '{}') }; } catch { /* no storage */ }
let v_genres = [];
const focusQuery = () => new URLSearchParams(v_focus).toString();

async function loadGenres() {
  v_genres = (await (await fetch('/api/genres')).json()).genres;
  const v_select = v_el('focus-genre');
  v_select.innerHTML = '<option value="">Todos os gêneros</option>';
  for (const g of v_genres) v_select.add(new Option(`${g.genre} (${g.count})`, g.genre));
  v_select.value = v_focus.genre;
  fillSubgenres();
}

function fillSubgenres() {
  const v_entry = v_genres.find((g) => g.genre === v_focus.genre);
  const v_select = v_el('focus-sub');
  v_select.innerHTML = '<option value="">Todos</option>';
  for (const s of v_entry?.subs || []) v_select.add(new Option(`${s.name} (${s.count})`, s.name));
  v_el('focus-sub-box').hidden = !v_entry?.subs.length;
  v_select.value = v_focus.sub;
}

function setFocus(p_genre, p_sub) {
  v_focus = { genre: p_genre, sub: p_sub };
  try { localStorage.setItem('radar-focus', JSON.stringify(v_focus)); } catch { /* no storage */ }
  fillSubgenres();
  loadNext();
}

function renderFocus(p_stats) {
  const v_name = [p_stats.genre, p_stats.sub].filter(Boolean).join(' · ');
  v_el('focus-more').hidden = !p_stats.genre;
  if (!p_stats.genre) {
    v_el('focus-progress').textContent = '';
    v_el('focus-reco').hidden = true;
    return;
  }
  v_el('focus-progress').textContent = p_stats.ready
    ? `${v_name}: ${p_stats.rated} marcações, recomendações liberadas`
    : `${v_name}: ${p_stats.rated} de ${p_stats.needed} marcações para liberar as recomendações` +
      (p_stats.rated >= p_stats.needed ? ' (precisa de pelo menos 3 "gostei" e 3 "não")' : '') +
      ` · ${p_stats.available} títulos para marcar`;
  v_el('focus-reco').hidden = !p_stats.ready;
  v_el('focus-reco').textContent = `Ver recomendações de ${v_name}`;
  v_el('focus-reco').href = `radar.html?${focusQuery()}`;
}

v_el('focus-genre').onchange = () => setFocus(v_el('focus-genre').value, '');
v_el('focus-sub').onchange = () => setFocus(v_focus.genre, v_el('focus-sub').value);
v_el('focus-more').onclick = async () => {
  await fetch('/api/fetch-more', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v_focus) });
  watchFetch();
};

// "Onde assistir" in Brazil for a list item (streaming first, then rent/buy)
async function fillProviders(p_box, p_id) {
  const v_res = await fetch(`/api/providers?id=${encodeURIComponent(p_id)}`);
  if (!v_res.ok) return;
  const v_p = await v_res.json();
  const v_parts = [];
  if (v_p.stream.length) v_parts.push(`Streaming: ${v_p.stream.join(', ')}`);
  if (v_p.rent.length) v_parts.push(`Aluguel: ${v_p.rent.slice(0, 3).join(', ')}`);
  if (!v_p.stream.length && !v_p.rent.length && v_p.buy.length) v_parts.push(`Compra: ${v_p.buy.slice(0, 3).join(', ')}`);
  p_box.textContent = v_parts.length ? `Onde assistir: ${v_parts.join(' · ')}` : 'Onde assistir: não disponível no Brasil agora';
}

// Minha lista
async function showList() {
  show('list');
  const v_res = await fetch('/api/list');
  if (!v_res.ok) {
    v_el('list-items').innerHTML = '';
    v_el('list-empty').textContent = 'Não consegui carregar a lista. Feche a janela do Radar e abra de novo pelo iniciar.bat.';
    v_el('list-empty').hidden = false;
    return;
  }
  const { titles } = await v_res.json();
  v_el('list-empty').textContent = 'Sua lista está vazia. Tudo o que você marcar como "Tenho interesse" aparece aqui.';
  v_el('list-empty').hidden = titles.length > 0;
  v_el('list-items').innerHTML = '';
  for (const t of titles) {
    const v_item = document.createElement('article');
    v_item.className = 'list-item';
    v_item.innerHTML = `
      <img alt="">
      <div>
        <p class="meta"></p>
        <h3></h3>
        <p class="overview"></p>
        <p class="where note"></p>
        <div class="list-actions">
          <button type="button" data-act="liked">Assisti e gostei</button>
          <button type="button" data-act="disliked">Assisti e não gostei</button>
          <button type="button" data-act="remove">Remover</button>
        </div>
      </div>`;
    v_item.querySelector('.meta').textContent = [v_typeLabel[t.type], t.year, genresOf(t).join(', ')].filter(Boolean).join(' · ');
    v_item.querySelector('h3').textContent = t.title;
    if (t.poster) v_item.querySelector('img').src = t.poster;
    v_item.querySelector('.overview').textContent = t.overview || '';
    v_item.querySelectorAll('button').forEach((p_btn) => {
      p_btn.onclick = async () => {
        const v_act = p_btn.dataset.act;
        if (v_act === 'remove') {
          await fetch('/api/list/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: t.id }) });
        } else {
          await fetch('/api/rate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: t.id, choice: v_act }) });
        }
        showList();
      };
    });
    v_el('list-items').append(v_item);
    fillProviders(v_item.querySelector('.where'), t.id);
  }
}

function updateListButton(p_stats) {
  v_el('list-btn').textContent = `Minha lista (${p_stats.count.interested || 0})`;
}

// Decides what to show: key setup, download progress or rating
async function boot() {
  const v_status = await (await fetch('/api/status')).json();
  if (!v_status.hasKey) return show('setup');
  if (v_status.fetch.running) return watchFetch();
  if (!v_status.titles) {
    await fetch('/api/fetch-more', { method: 'POST' });
    return watchFetch();
  }
  show('rating');
  await loadGenres();
  loadNext();
}

async function watchFetch() {
  show('loading');
  const v_status = await (await fetch('/api/status')).json();
  const { done, total, running, error } = v_status.fetch;
  v_el('bar').max = total || 1;
  v_el('bar').value = done;
  v_el('loading-text').textContent = error ? `Problema: ${error}` : done ? `${done} de ${total} títulos` : 'Escolhendo os títulos...';
  if (running) return setTimeout(watchFetch, 1500);
  if (!error) boot();
}

v_el('setup-form').onsubmit = async (p_ev) => {
  p_ev.preventDefault();
  v_el('setup-error').hidden = true;
  const v_res = await fetch('/api/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: v_el('key').value }),
  });
  if (!v_res.ok) { v_el('setup-error').hidden = false; return; }
  boot();
};

function render(p_title, p_stats) {
  v_current = p_title;
  if (p_stats) {
    const v_rated = p_stats.seen - (p_stats.count.unknown || 0);
    v_el('progress').textContent = `${v_rated} marcados · ${p_stats.seen} vistos de ${p_stats.total}`;
    updateListButton(p_stats);
  }
  if (!p_title) {
    v_el('title').textContent = v_focus.genre ? 'Acabaram os títulos deste gênero.' : 'Você já viu todos os títulos.';
    v_el('overview').textContent = v_focus.genre
      ? 'Clique em "Buscar mais deste gênero" para trazer um lote novo só dele.'
      : 'Clique em "Buscar mais títulos" para trazer um lote novo.';
    for (const v_id of ['meta', 'original', 'tags']) v_el(v_id).textContent = '';
    v_el('poster').removeAttribute('src');
    return;
  }
  v_el('poster').src = p_title.poster || '';
  v_el('poster').alt = `Capa de ${p_title.title}`;
  const v_length = p_title.type === 'movie'
    ? (p_title.runtime ? `${p_title.runtime} min` : '')
    : (p_title.seasons ? `${p_title.seasons} temporada(s)` : '');
  v_el('meta').textContent = [v_typeLabel[p_title.type], p_title.year, v_length].filter(Boolean).join(' · ');
  v_el('title').textContent = p_title.title;
  v_el('original').textContent = p_title.originalTitle !== p_title.title ? p_title.originalTitle : '';
  v_el('tags').textContent = [
    genresOf(p_title).join(', '),
    p_title.countries.join(', '),
    p_title.directors.length ? `${p_title.type === 'movie' ? 'Direção' : 'Criação'}: ${p_title.directors.join(', ')}` : '',
    p_title.imdbRating
      ? `IMDb ${p_title.imdbRating.toFixed(1)} (${p_title.imdbVotes.toLocaleString('pt-BR')} votos)`
      : `Nota ${p_title.rating.toFixed(1)} (${p_title.votes} votos)`,
  ].filter(Boolean).join(' · ');
  v_el('overview').textContent = p_title.overview || 'Sem sinopse.';
}

function renderChoices() {
  v_el('choices').innerHTML = '';
  v_options.forEach((p_opt, p_i) => {
    const v_btn = document.createElement('button');
    v_btn.type = 'button';
    v_btn.innerHTML = `<kbd>${p_i + 1}</kbd>${p_opt.label}`;
    v_btn.onclick = () => rate(p_opt.key);
    v_el('choices').append(v_btn);
  });
}

async function loadNext() {
  const v_data = await (await fetch(`/api/next?${focusQuery()}`)).json();
  renderFocus(v_data.focus);
  if (!v_options.length) { v_options = v_data.options; renderChoices(); }
  render(v_data.title, v_data.stats);
}

let v_seasonPrompt = false; // true while asking "all seasons or only some?"

async function rate(p_choice, p_detail) {
  if (!v_current) return;
  // Series liked: ask (optionally) if it was all seasons or only some
  if (p_choice === 'liked' && v_current.type === 'series' && p_detail === undefined) return askSeasons();
  await fetch('/api/rate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: v_current.id, choice: p_choice, detail: p_detail || undefined }),
  });
  if (v_seasonPrompt) { v_seasonPrompt = false; renderChoices(); }
  loadNext();
}

function askSeasons() {
  v_seasonPrompt = true;
  v_el('choices').innerHTML = '<p class="season-q">Gostou de todas as temporadas?</p>';
  [['Gostei de tudo', null], ['Só de algumas temporadas', 'partial']].forEach(([p_label, p_detail], p_i) => {
    const v_btn = document.createElement('button');
    v_btn.type = 'button';
    v_btn.innerHTML = `<kbd>${p_i + 1}</kbd>${p_label}`;
    v_btn.onclick = () => rate('liked', p_detail);
    v_el('choices').append(v_btn);
  });
}

async function undo() {
  if (v_seasonPrompt) { v_seasonPrompt = false; renderChoices(); return; } // just cancel the question
  const v_data = await (await fetch('/api/undo', { method: 'POST' })).json();
  if (v_data.title) {
    const v_next = await (await fetch(`/api/next?${focusQuery()}`)).json();
    renderFocus(v_next.focus);
    render(v_data.title, v_next.stats);
  }
}

v_el('undo').onclick = undo;
v_el('list-btn').onclick = showList;
v_el('back').onclick = () => { show('rating'); loadNext(); };
v_el('more').onclick = async () => {
  await fetch('/api/fetch-more', { method: 'POST' });
  watchFetch();
};
document.addEventListener('keydown', (p_ev) => {
  if (v_el('rating').hidden || p_ev.target.tagName === 'INPUT') return;
  const v_n = Number(p_ev.key);
  if (v_seasonPrompt) {
    if (v_n === 1) rate('liked', null);
    if (v_n === 2) rate('liked', 'partial');
    return;
  }
  if (v_n >= 1 && v_n <= v_options.length) rate(v_options[v_n - 1].key);
  if (p_ev.key === 'Backspace') { p_ev.preventDefault(); undo(); }
});

boot();
