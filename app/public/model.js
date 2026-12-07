// Stage 3: a small neural network (TensorFlow.js) that learns the person's taste from their ratings.
// Input: the title vector (features.js). Output: a number from 0 (won't like) to 1 (will like).
// Uses the global `tf` loaded by the page (<script src=".../tf.min.js">).

import { buildAffinity, encode } from './features.js';

export const v_modelConfig = {
  minRatings: 20,       // below this the model has too little to learn from
  epochs: 60,
  l2: 0.01,
  batchSize: 16,
  learningRate: 0.01,
  holdout: 0.2,         // share of ratings kept aside to measure how well it generalizes
};

// Ratings that teach something (score is null for "Não conheço" and removed items)
export function trainingSet(p_titles, p_ratings) {
  const v_byId = new Map(p_titles.map((t) => [t.id, t]));
  return p_ratings
    .filter((r) => r.score !== null && r.score !== undefined && v_byId.has(r.id))
    .map((r) => ({ title: v_byId.get(r.id), score: r.score }));
}

// Is there enough (and varied enough) data to train?
export function readiness(p_set) {
  const v_yes = p_set.filter((s) => s.score >= 0.5).length;
  const v_no = p_set.length - v_yes;
  return {
    ok: p_set.length >= v_modelConfig.minRatings && v_yes >= 3 && v_no >= 3,
    total: p_set.length, yes: v_yes, no: v_no, min: v_modelConfig.minRatings,
  };
}

function buildModel(p_inputSize) {
  const v_model = tf.sequential();
  // L2 regularization keeps it from being overconfident with few ratings
  const v_l2 = () => tf.regularizers.l2({ l2: v_modelConfig.l2 });
  v_model.add(tf.layers.dense({ inputShape: [p_inputSize], units: 32, activation: 'relu', kernelRegularizer: v_l2() }));
  v_model.add(tf.layers.dropout({ rate: 0.3 }));
  v_model.add(tf.layers.dense({ units: 16, activation: 'relu', kernelRegularizer: v_l2() }));
  v_model.add(tf.layers.dense({ units: 1, activation: 'sigmoid' }));
  v_model.compile({ optimizer: tf.train.adam(v_modelConfig.learningRate), loss: 'binaryCrossentropy' });
  return v_model;
}

function shuffle(p_list) {
  const v_copy = [...p_list];
  for (let i = v_copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [v_copy[i], v_copy[j]] = [v_copy[j], v_copy[i]];
  }
  return v_copy;
}

async function fit(p_set, p_encoder, p_weights, p_affinity, p_onEpoch) {
  const v_model = buildModel(p_encoder.size);
  // s.score is passed so each title's own rating is left out of its people affinity
  const X = tf.tensor2d(p_set.map((s) => encode(p_encoder, s.title, p_weights, p_affinity, s.score)));
  const y = tf.tensor2d(p_set.map((s) => [s.score]));
  await v_model.fit(X, y, {
    epochs: v_modelConfig.epochs,
    batchSize: v_modelConfig.batchSize,
    shuffle: true,
    callbacks: { onEpochEnd: (p_epoch, p_logs) => p_onEpoch?.(p_epoch + 1, v_modelConfig.epochs, p_logs.loss) },
  });
  X.dispose(); y.dispose();
  return v_model;
}

function predict(p_model, p_titles, p_encoder, p_weights, p_affinity) {
  return tf.tidy(() => {
    const X = tf.tensor2d(p_titles.map((t) => encode(p_encoder, t, p_weights, p_affinity)));
    return Array.from(p_model.predict(X).dataSync());
  });
}

// Trains twice: first without the holdout (to measure the hit rate), then with everything (to recommend)
export async function trainModel(p_set, p_encoder, p_weights, p_onEpoch) {
  const v_shuffled = shuffle(p_set);
  const v_cut = Math.max(1, Math.round(v_shuffled.length * v_modelConfig.holdout));
  const v_test = v_shuffled.slice(0, v_cut);
  const v_train = v_shuffled.slice(v_cut);

  // People affinity is learned only from the training part, so the test is honest
  const v_trainAffinity = buildAffinity(v_train);
  const v_check = await fit(v_train, p_encoder, p_weights, v_trainAffinity, (e, n, l) => p_onEpoch?.(e, n * 2, l));
  const v_preds = predict(v_check, v_test.map((s) => s.title), p_encoder, p_weights, v_trainAffinity);
  const v_hits = v_preds.filter((p, i) => (p >= 0.5) === (v_test[i].score >= 0.5)).length;
  v_check.dispose();

  const v_affinity = buildAffinity(p_set);
  const v_model = await fit(p_set, p_encoder, p_weights, v_affinity, (e, n, l) => p_onEpoch?.(n + e, n * 2, l));
  return { model: v_model, hitRate: v_hits / v_test.length, tested: v_test.length, affinity: v_affinity };
}

export function predictAll(p_model, p_titles, p_encoder, p_weights, p_affinity) {
  const v_out = [];
  const v_chunk = 2000; // keeps memory low with big bases
  for (let i = 0; i < p_titles.length; i += v_chunk) {
    v_out.push(...predict(p_model, p_titles.slice(i, i + v_chunk), p_encoder, p_weights, p_affinity));
  }
  return v_out;
}
