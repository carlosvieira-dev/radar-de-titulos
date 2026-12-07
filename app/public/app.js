// Radar de Títulos page: first-run setup, title download and the rating screen.

const v_el = (p_id) => document.getElementById(p_id);
const v_typeLabel = { movie: 'Filme', series: 'Série' };
let v_current = null;
let v_options = [];

function show(p_section) {
  for (const v_id of ['setup', 'loading', 'rating']) v_el(v_id).hidden = v_id !== p_section;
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
  }
  if (!p_title) {
    v_el('title').textContent = 'Você já viu todos os títulos.';
    v_el('overview').textContent = 'Clique em "Buscar mais títulos" para trazer um lote novo.';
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
    p_title.genres.join(', '),
    p_title.countries.join(', '),
    p_title.directors.length ? `${p_title.type === 'movie' ? 'Direção' : 'Criação'}: ${p_title.directors.join(', ')}` : '',
    `Nota ${p_title.rating.toFixed(1)} (${p_title.votes} votos)`,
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
  const v_data = await (await fetch('/api/next')).json();
  if (!v_options.length) { v_options = v_data.options; renderChoices(); }
  render(v_data.title, v_data.stats);
}

async function rate(p_choice) {
  if (!v_current) return;
  await fetch('/api/rate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: v_current.id, choice: p_choice }),
  });
  loadNext();
}

async function undo() {
  const v_data = await (await fetch('/api/undo', { method: 'POST' })).json();
  if (v_data.title) {
    const v_next = await (await fetch('/api/next')).json();
    render(v_data.title, v_next.stats);
  }
}

v_el('undo').onclick = undo;
v_el('more').onclick = async () => {
  await fetch('/api/fetch-more', { method: 'POST' });
  watchFetch();
};
document.addEventListener('keydown', (p_ev) => {
  if (v_el('rating').hidden || p_ev.target.tagName === 'INPUT') return;
  const v_n = Number(p_ev.key);
  if (v_n >= 1 && v_n <= v_options.length) rate(v_options[v_n - 1].key);
  if (p_ev.key === 'Backspace') { p_ev.preventDefault(); undo(); }
});

boot();
