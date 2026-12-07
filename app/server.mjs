// Local server for Radar de Títulos. No dependencies.
// Usage: double-click iniciar.bat (Windows) / iniciar.command (Mac), or run: npm start
// First run: the page guides the person to paste a TMDB key and downloads the titles.

import { createServer } from 'node:http';
import { spawn, exec } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { genresOf } from './public/features.js';
import { matchesSubgenre, v_subgenres } from './public/subgenres.js';

const v_config = {
  port: Number(process.env.PORT) || 3000,
  host: '127.0.0.1',                                // only this computer can open the page
  envFile: '.env',
  titlesFile: 'data/titles.json',
  ratingsFile: 'data/ratings.json',
  settingsFile: 'data/settings.json',
  uncertainFile: 'data/uncertain.json',
  publicDir: 'app/public',
  uncertainShare: 0.35,                             // after warmup, share of titles taken from the model's doubts
  providersRegion: 'BR',
  firstBatch: 1000,                                 // titles on the first run (a few minutes)
  moreBatch: 1000,                                  // titles per "fetch more" click
  focusBatch: 300,                                  // titles per "fetch more of this genre" click
  focusMinRatings: 20,                              // ratings with opinion inside a genre to unlock its recommendations
  warmup: 30,                                       // first N ratings come from the biggest hits
  warmupPool: 150,                                  // ...drawn at random among the N most-voted unseen titles
  mix: { anchor: 0.5, eras: 0.25, offRadar: 0.25 }, // after warmup
};

// Labels shown on the buttons and the score each one means for training (null = not used for training)
// Order = button order on screen (keys 1 to 6), from most positive to most negative
const v_options = [
  { key: 'liked', label: 'Assisti e gostei', score: 1 },
  { key: 'interested', label: 'Tenho interesse', score: 0.5 },
  { key: 'unknown', label: 'Não conheço', score: null },
  { key: 'forgot', label: 'Assisti, não lembro', score: null }, // seen but no opinion: not used for training
  { key: 'disliked', label: 'Assisti e não gostei', score: 0 },
  { key: 'stopped', label: 'Comecei e parei', score: 0.1 },    // gave it a chance, didn't work
  { key: 'never', label: 'Não tenho interesse', score: 0.2 }, // weaker "no" than disliked
];

// Optional details that adjust the score of a choice
const v_details = {
  partial: { for: 'liked', label: 'Só de algumas temporadas', score: 0.7 }, // series: liked only some seasons
};

const readJson = async (p_file, p_default) => {
  try { return JSON.parse(await readFile(p_file, 'utf8')); } catch { return p_default; }
};

let v_titles = await readJson(v_config.titlesFile, []);
let v_ratings = await readJson(v_config.ratingsFile, []);
// Keep saved scores in line with the current options (e.g. after changing a score above)
for (const r of v_ratings) {
  r.score = (r.detail && v_details[r.detail]?.score) ?? v_options.find((o) => o.key === r.choice)?.score ?? r.score;
}
const v_fetch = { running: false, done: 0, total: 0, error: null };
let v_uncertain = await readJson(v_config.uncertainFile, []);

// Where to watch, cached in memory while the server runs
const v_providersCache = new Map();
async function providers(p_type, p_tmdbId) {
  const v_key = `${p_type}-${p_tmdbId}`;
  if (v_providersCache.has(v_key)) return v_providersCache.get(v_key);
  const v_env = await readFile(v_config.envFile, 'utf8').catch(() => '');
  const v_apiKey = (v_env.match(/^TMDB_API_KEY=(\w+)/m) || [])[1];
  if (!v_apiKey) return { region: v_config.providersRegion, stream: [], rent: [], buy: [] };
  const v_res = await fetch(`https://api.themoviedb.org/3/${p_type}/${p_tmdbId}/watch/providers?api_key=${v_apiKey}`);
  const v_all = v_res.ok ? (await v_res.json()).results?.[v_config.providersRegion] || {} : {};
  const names = (p_list) => (p_list || []).map((p) => p.provider_name);
  const v_result = {
    region: v_config.providersRegion,
    stream: names(v_all.flatrate),
    rent: names(v_all.rent),
    buy: names(v_all.buy),
    link: v_all.link || null,
  };
  v_providersCache.set(v_key, v_result);
  return v_result;
}

async function hasKey() {
  try { return /^TMDB_API_KEY=\w{20,}/m.test(await readFile(v_config.envFile, 'utf8')); } catch { return false; }
}

async function saveKey(p_key) {
  const v_res = await fetch(`https://api.themoviedb.org/3/configuration?api_key=${encodeURIComponent(p_key)}`);
  if (!v_res.ok) return false;
  await writeFile(v_config.envFile, `# TMDB API key (v3 auth). Never commit this file.\nTMDB_API_KEY=${p_key}\n`, 'utf8');
  return true;
}

// Runs the fetch script in the background and tracks its progress
function startFetch(p_batch, p_focus = {}) {
  if (v_fetch.running) return;
  Object.assign(v_fetch, { running: true, done: 0, total: p_batch, error: null });
  const v_env = { ...process.env, BATCH_SIZE: String(p_batch), GENRE: p_focus.genre || '', SUBGENRE: p_focus.sub || '' };
  const v_child = spawn(process.execPath, ['scripts/fetch-titles.mjs'], { env: v_env });
  v_child.stdout.on('data', (p_chunk) => {
    const v_match = [...String(p_chunk).matchAll(/details: (\d+)\/(\d+)/g)].pop();
    if (v_match) { v_fetch.done = Number(v_match[1]); v_fetch.total = Number(v_match[2]); }
  });
  v_child.stderr.on('data', (p_chunk) => { v_fetch.error = String(p_chunk).split('\n')[0]; });
  v_child.on('close', (p_code) => {
    if (p_code !== 0 && !v_fetch.error) v_fetch.error = 'A busca parou com erro.';
    // Then add IMDb ratings to the new titles (a failure here does not block the app)
    const v_imdb = spawn(process.execPath, ['scripts/fetch-imdb.mjs']);
    v_imdb.on('close', async () => {
      v_titles = await readJson(v_config.titlesFile, []);
      v_fetch.running = false;
    });
  });
}

const saveRatings = () => writeFile(v_config.ratingsFile, JSON.stringify(v_ratings, null, 2), 'utf8');

function pickLayer() {
  let v_roll = Math.random();
  for (const [v_layer, v_share] of Object.entries(v_config.mix)) {
    if ((v_roll -= v_share) < 0) return v_layer;
  }
  return 'anchor';
}

// ---------- Focus: rate (and get recommendations for) one genre / subgenre ----------
const inFocus = (p_title, p_focus) =>
  !p_focus.genre || (genresOf(p_title).includes(p_focus.genre) && (!p_focus.sub || matchesSubgenre(p_title, p_focus.genre, p_focus.sub)));

function focusStats(p_focus) {
  const v_byId = new Map(v_titles.map((t) => [t.id, t]));
  const v_seen = new Set(v_ratings.map((r) => r.id));
  const v_opinions = v_ratings.filter((r) => r.score !== null && v_byId.has(r.id) && inFocus(v_byId.get(r.id), p_focus));
  const v_yes = v_opinions.filter((r) => r.score >= 0.5).length;
  const v_no = v_opinions.length - v_yes;
  return {
    ...p_focus,
    available: v_titles.filter((t) => inFocus(t, p_focus) && !v_seen.has(t.id)).length,
    rated: v_opinions.length, yes: v_yes, no: v_no, needed: v_config.focusMinRatings,
    ready: v_opinions.length >= v_config.focusMinRatings && v_yes >= 3 && v_no >= 3,
  };
}

// Genres and subgenres with how many titles each has in the base (for the focus menus)
function genreList() {
  const v_out = new Map();
  for (const t of v_titles) {
    for (const g of genresOf(t)) {
      const v_entry = v_out.get(g) || { genre: g, count: 0, subs: {} };
      v_entry.count++;
      for (const v_sub of Object.keys(v_subgenres[g] || {})) if (matchesSubgenre(t, g, v_sub)) v_entry.subs[v_sub] = (v_entry.subs[v_sub] || 0) + 1;
      v_out.set(g, v_entry);
    }
  }
  return [...v_out.values()]
    .sort((a, b) => a.genre.localeCompare(b.genre, 'pt-BR'))
    .map((e) => ({ ...e, subs: Object.keys(v_subgenres[e.genre] || {}).map((s) => ({ name: s, count: e.subs[s] || 0 })) }));
}

function nextTitle(p_focus = {}) {
  const v_seen = new Set(v_ratings.map((r) => r.id));
  const v_pending = v_titles.filter((t) => !v_seen.has(t.id) && inFocus(t, p_focus));
  if (!v_pending.length) return null;
  if (p_focus.genre) { // focus: biggest hits of the genre first, then random within it
    const v_focusRated = focusStats(p_focus).rated;
    const v_pool = v_focusRated < 10 ? [...v_pending].sort((a, b) => b.votes - a.votes).slice(0, 40) : v_pending;
    return v_pool[Math.floor(Math.random() * v_pool.length)];
  }
  const v_rated = v_ratings.filter((r) => r.score !== null).length; // ratings with an opinion
  if (v_rated < v_config.warmup) { // warmup: biggest hits, easy to rate
    const v_hits = [...v_pending].sort((a, b) => b.votes - a.votes).slice(0, v_config.warmupPool);
    return v_hits[Math.floor(Math.random() * v_hits.length)];
  }
  // Active learning: sometimes show a title the model is unsure about
  if (Math.random() < v_config.uncertainShare) {
    const v_pendingIds = new Set(v_pending.map((t) => t.id));
    const v_doubt = v_uncertain.find((id) => v_pendingIds.has(id));
    if (v_doubt) return v_pending.find((t) => t.id === v_doubt);
  }
  const v_layer = pickLayer();
  const v_pool = v_pending.filter((t) => t.layer === v_layer);
  const v_from = v_pool.length ? v_pool : v_pending;
  return v_from[Math.floor(Math.random() * v_from.length)];
}

function stats() {
  const v_count = {};
  for (const r of v_ratings) v_count[r.choice] = (v_count[r.choice] || 0) + 1;
  return { total: v_titles.length, seen: v_ratings.length, count: v_count };
}

const v_types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const json = (p_res, p_body, p_status = 200) => {
  p_res.writeHead(p_status, { 'Content-Type': 'application/json; charset=utf-8' });
  p_res.end(JSON.stringify(p_body));
};
const readBody = async (p_req) => {
  let v_body = '';
  for await (const v_chunk of p_req) v_body += v_chunk;
  return JSON.parse(v_body || '{}');
};

const v_server = createServer(async (p_req, p_res) => {
  const v_url = new URL(p_req.url, 'http://localhost');
  const v_path = v_url.pathname;
  try {
    // Used by a newer Radar starting up: this one closes so the new one can take the port
    if (v_path === '/api/shutdown' && p_req.method === 'POST') {
      json(p_res, { ok: true });
      console.log('Uma versão nova do Radar foi aberta. Esta janela pode ser fechada.');
      return setTimeout(() => process.exit(0), 300);
    }

    if (v_path === '/api/status') {
      return json(p_res, { hasKey: await hasKey(), titles: v_titles.length, fetch: v_fetch });
    }

    if (v_path === '/api/setup' && p_req.method === 'POST') {
      const { key } = await readBody(p_req);
      const v_key = String(key || '').trim();
      if (!/^\w{20,}$/.test(v_key) || !(await saveKey(v_key))) return json(p_res, { ok: false }, 400);
      if (!v_titles.length) startFetch(v_config.firstBatch);
      return json(p_res, { ok: true });
    }

    if (v_path === '/api/fetch-more' && p_req.method === 'POST') {
      if (!(await hasKey())) return json(p_res, { ok: false }, 400);
      const { genre, sub } = await readBody(p_req);
      const v_focus = { genre: typeof genre === 'string' ? genre : '', sub: typeof sub === 'string' ? sub : '' };
      if (v_focus.genre) startFetch(v_config.focusBatch, v_focus);
      else startFetch(v_titles.length ? v_config.moreBatch : v_config.firstBatch);
      return json(p_res, { ok: true });
    }

    const v_focus = { genre: v_url.searchParams.get('genre') || '', sub: v_url.searchParams.get('sub') || '' };
    if (v_path === '/api/next') {
      return json(p_res, { title: nextTitle(v_focus), options: v_options, stats: stats(), focus: focusStats(v_focus) });
    }
    if (v_path === '/api/genres') return json(p_res, { genres: genreList(), focus: focusStats(v_focus) });

    // Everything the recommendations page needs (titles + ratings), the model runs in the browser
    if (v_path === '/api/data') return json(p_res, { titles: v_titles, ratings: v_ratings });

    // Weights screen settings
    if (v_path === '/api/settings') {
      if (p_req.method === 'POST') {
        await writeFile(v_config.settingsFile, JSON.stringify(await readBody(p_req), null, 2), 'utf8');
        return json(p_res, { ok: true });
      }
      return json(p_res, await readJson(v_config.settingsFile, {}));
    }

    // Active learning: the model sends the titles it is most unsure about; they get shown sooner
    if (v_path === '/api/uncertain' && p_req.method === 'POST') {
      const { ids } = await readBody(p_req);
      v_uncertain = Array.isArray(ids) ? ids.filter((id) => typeof id === 'string').slice(0, 200) : [];
      await writeFile(v_config.uncertainFile, JSON.stringify(v_uncertain), 'utf8');
      return json(p_res, { ok: true, count: v_uncertain.length });
    }

    // Where to watch in Brazil (streaming, rent, buy), from TMDB
    if (v_path === '/api/providers') {
      const v_id = v_url.searchParams.get('id') || '';
      const [, v_type, v_tmdbId] = v_id.match(/^(movie|tv)-(\d+)$/) || [];
      if (!v_type) return json(p_res, { error: 'invalid' }, 400);
      return json(p_res, await providers(v_type, v_tmdbId));
    }

    // "Minha lista": everything marked as "Tenho interesse", newest first
    if (v_path === '/api/list') {
      const v_list = v_ratings
        .filter((r) => r.choice === 'interested')
        .reverse()
        .map((r) => v_titles.find((t) => t.id === r.id))
        .filter(Boolean);
      return json(p_res, { titles: v_list });
    }

    // Remove from the list without a negative signal for training
    if (v_path === '/api/list/remove' && p_req.method === 'POST') {
      const { id } = await readBody(p_req);
      const v_rating = v_ratings.find((r) => r.id === id && r.choice === 'interested');
      if (!v_rating) return json(p_res, { error: 'invalid' }, 400);
      Object.assign(v_rating, { choice: 'dropped', score: null, at: new Date().toISOString() });
      await saveRatings();
      return json(p_res, { ok: true });
    }

    if (v_path === '/api/rate' && p_req.method === 'POST') {
      const { id, choice, detail } = await readBody(p_req);
      const v_option = v_options.find((o) => o.key === choice);
      const v_detail = detail ? v_details[detail] : null;
      if (!v_option || !v_titles.some((t) => t.id === id)) return json(p_res, { error: 'invalid' }, 400);
      if (detail && v_detail?.for !== choice) return json(p_res, { error: 'invalid' }, 400);
      v_ratings = v_ratings.filter((r) => r.id !== id);
      v_ratings.push({ id, choice, ...(detail && { detail }), score: v_detail ? v_detail.score : v_option.score, at: new Date().toISOString() });
      await saveRatings();
      return json(p_res, { ok: true });
    }

    if (v_path === '/api/undo' && p_req.method === 'POST') {
      const v_last = v_ratings.pop();
      await saveRatings();
      return json(p_res, { title: v_last ? v_titles.find((t) => t.id === v_last.id) : null });
    }

    const v_file = v_path === '/' ? 'index.html' : v_path.slice(1);
    if (!/^[\w.-]+$/.test(v_file)) return json(p_res, { error: 'not found' }, 404);
    const v_content = await readFile(join(v_config.publicDir, v_file));
    // no-store: after an update the browser always gets the new page, never an old cached copy
    p_res.writeHead(200, { 'Content-Type': `${v_types[extname(v_file)] || 'text/plain'}; charset=utf-8`, 'Cache-Control': 'no-store' });
    p_res.end(v_content);
  } catch (v_err) {
    json(p_res, { error: v_err.code === 'ENOENT' ? 'not found' : 'server error' }, v_err.code === 'ENOENT' ? 404 : 500);
  }
});

// Opens the page in the default browser (used by the double-click launchers)
function openBrowser() {
  if (process.env.OPEN_BROWSER !== '1') return;
  const v_url = `http://localhost:${v_config.port}`;
  const v_cmd = process.platform === 'win32' ? `start "" ${v_url}` : process.platform === 'darwin' ? `open ${v_url}` : `xdg-open ${v_url}`;
  exec(v_cmd);
}

// If another Radar is already running (maybe an older version), ask it to close and take its place
let v_retried = false;
v_server.on('error', async (p_err) => {
  if (p_err.code !== 'EADDRINUSE') throw p_err;
  if (!v_retried) {
    v_retried = true;
    console.log('Fechando o Radar que já estava aberto...');
    await fetch(`http://${v_config.host}:${v_config.port}/api/shutdown`, { method: 'POST' }).catch(() => {});
    setTimeout(() => v_server.listen(v_config.port, v_config.host), 1500);
    return;
  }
  console.log('Já existe um Radar aberto em outra janela. Feche aquela janela e abra de novo.');
  openBrowser();
  setTimeout(() => process.exit(0), 3000);
});

v_server.listen(v_config.port, v_config.host, () => {
  console.log(`Radar de Títulos rodando em http://localhost:${v_config.port}`);
  console.log('Deixe esta janela aberta enquanto usa. Para fechar o Radar, feche a janela.');
  openBrowser();
});
