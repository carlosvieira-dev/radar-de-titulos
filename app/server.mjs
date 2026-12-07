// Local server for Radar de Títulos. No dependencies.
// Usage: double-click iniciar.bat (Windows) / iniciar.command (Mac), or run: npm start
// First run: the page guides the person to paste a TMDB key and downloads the titles.

import { createServer } from 'node:http';
import { spawn, exec } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const v_config = {
  port: 3000,
  host: '127.0.0.1',                                // only this computer can open the page
  envFile: '.env',
  titlesFile: 'data/titles.json',
  ratingsFile: 'data/ratings.json',
  publicDir: 'app/public',
  firstBatch: 1000,                                 // titles on the first run (a few minutes)
  moreBatch: 1000,                                  // titles per "fetch more" click
  warmup: 30,                                       // first N ratings come only from the anchor layer
  mix: { anchor: 0.5, eras: 0.25, offRadar: 0.25 }, // after warmup
};

// Labels shown on the buttons and the score each one means for training (null = not used for training)
const v_options = [
  { key: 'liked', label: 'Assisti e gostei', score: 1 },
  { key: 'disliked', label: 'Assisti e não gostei', score: 0 },
  { key: 'interested', label: 'Tenho interesse', score: 0.5 },
  { key: 'never', label: 'Nunca assistiria', score: 0 },
  { key: 'unknown', label: 'Não conheço', score: null },
];

const readJson = async (p_file, p_default) => {
  try { return JSON.parse(await readFile(p_file, 'utf8')); } catch { return p_default; }
};

let v_titles = await readJson(v_config.titlesFile, []);
let v_ratings = await readJson(v_config.ratingsFile, []);
const v_fetch = { running: false, done: 0, total: 0, error: null };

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
function startFetch(p_batch) {
  if (v_fetch.running) return;
  Object.assign(v_fetch, { running: true, done: 0, total: p_batch, error: null });
  const v_child = spawn(process.execPath, ['scripts/fetch-titles.mjs'], { env: { ...process.env, BATCH_SIZE: String(p_batch) } });
  v_child.stdout.on('data', (p_chunk) => {
    const v_match = [...String(p_chunk).matchAll(/details: (\d+)\/(\d+)/g)].pop();
    if (v_match) { v_fetch.done = Number(v_match[1]); v_fetch.total = Number(v_match[2]); }
  });
  v_child.stderr.on('data', (p_chunk) => { v_fetch.error = String(p_chunk).split('\n')[0]; });
  v_child.on('close', async (p_code) => {
    v_titles = await readJson(v_config.titlesFile, []);
    v_fetch.running = false;
    if (p_code !== 0 && !v_fetch.error) v_fetch.error = 'A busca parou com erro.';
  });
}

const saveRatings = () => writeFile(v_config.ratingsFile, JSON.stringify(v_ratings, null, 2), 'utf8');

function pickLayer() {
  const v_rated = v_ratings.filter((r) => r.choice !== 'unknown').length;
  if (v_rated < v_config.warmup) return 'anchor';
  let v_roll = Math.random();
  for (const [v_layer, v_share] of Object.entries(v_config.mix)) {
    if ((v_roll -= v_share) < 0) return v_layer;
  }
  return 'anchor';
}

function nextTitle() {
  const v_seen = new Set(v_ratings.map((r) => r.id));
  const v_pending = v_titles.filter((t) => !v_seen.has(t.id));
  if (!v_pending.length) return null;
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
  try {
    if (p_req.url === '/api/status') {
      return json(p_res, { hasKey: await hasKey(), titles: v_titles.length, fetch: v_fetch });
    }

    if (p_req.url === '/api/setup' && p_req.method === 'POST') {
      const { key } = await readBody(p_req);
      const v_key = String(key || '').trim();
      if (!/^\w{20,}$/.test(v_key) || !(await saveKey(v_key))) return json(p_res, { ok: false }, 400);
      if (!v_titles.length) startFetch(v_config.firstBatch);
      return json(p_res, { ok: true });
    }

    if (p_req.url === '/api/fetch-more' && p_req.method === 'POST') {
      if (!(await hasKey())) return json(p_res, { ok: false }, 400);
      startFetch(v_titles.length ? v_config.moreBatch : v_config.firstBatch);
      return json(p_res, { ok: true });
    }

    if (p_req.url === '/api/next') return json(p_res, { title: nextTitle(), options: v_options, stats: stats() });

    if (p_req.url === '/api/rate' && p_req.method === 'POST') {
      const { id, choice } = await readBody(p_req);
      const v_option = v_options.find((o) => o.key === choice);
      if (!v_option || !v_titles.some((t) => t.id === id)) return json(p_res, { error: 'invalid' }, 400);
      v_ratings = v_ratings.filter((r) => r.id !== id);
      v_ratings.push({ id, choice, score: v_option.score, at: new Date().toISOString() });
      await saveRatings();
      return json(p_res, { ok: true });
    }

    if (p_req.url === '/api/undo' && p_req.method === 'POST') {
      const v_last = v_ratings.pop();
      await saveRatings();
      return json(p_res, { title: v_last ? v_titles.find((t) => t.id === v_last.id) : null });
    }

    const v_file = p_req.url === '/' ? 'index.html' : p_req.url.slice(1);
    if (!/^[\w.-]+$/.test(v_file)) return json(p_res, { error: 'not found' }, 404);
    const v_content = await readFile(join(v_config.publicDir, v_file));
    p_res.writeHead(200, { 'Content-Type': `${v_types[extname(v_file)] || 'text/plain'}; charset=utf-8` });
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

v_server.on('error', (p_err) => {
  if (p_err.code === 'EADDRINUSE') { // already running: just open the page
    console.log('O Radar já está aberto. Abrindo o navegador...');
    openBrowser();
    setTimeout(() => process.exit(0), 1000);
  } else throw p_err;
});

v_server.listen(v_config.port, v_config.host, () => {
  console.log(`Radar de Títulos rodando em http://localhost:${v_config.port}`);
  console.log('Deixe esta janela aberta enquanto usa. Para fechar o Radar, feche a janela.');
  openBrowser();
});
