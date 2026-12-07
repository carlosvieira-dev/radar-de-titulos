// Local server for the rating screen (stage 1). No dependencies.
// Usage: npm start  ->  open http://localhost:3000
// Reads data/titles.json and saves ratings to data/ratings.json.

import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const v_config = {
  port: 3000,
  titlesFile: 'data/titles.json',
  ratingsFile: 'data/ratings.json',
  publicDir: 'app/public',
  warmup: 30,                                       // first N titles come only from the anchor layer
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

const v_titles = JSON.parse(await readFile(v_config.titlesFile, 'utf8'));
let v_ratings = [];
try { v_ratings = JSON.parse(await readFile(v_config.ratingsFile, 'utf8')); } catch { /* first run */ }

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

createServer(async (p_req, p_res) => {
  try {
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
}).listen(v_config.port, () => console.log(`Radar de Títulos: http://localhost:${v_config.port}`));
