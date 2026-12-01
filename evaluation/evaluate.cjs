// Run from any directory: node evaluation/evaluate.cjs
// Requires Node.js 18+; no dependencies or browser feedback.
// Only run against trusted repository source.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Synthetic evaluation examples, deliberately kept outside the training seed.
const examples = [
  ["Calendar date shifts", "Selecting March 1 displays February 28", "bug"],
  ["Pagination skips records", "Moving to page three omits several entries", "bug"],
  ["Search cursor jumps", "Typing in the search field moves the cursor unexpectedly", "bug"],
  ["Add bookmarks", "Let readers bookmark individual articles", "feature"],
  ["Introduce compact layout", "Provide a smaller spacing option for dense tables", "feature"],
  ["Add scheduled publishing", "Let editors choose a future publication date", "feature"],
  ["Document pagination", "Describe page numbering and navigation parameters", "docs"],
  ["Explain keyboard focus", "Describe how focus moves between interactive controls", "docs"],
  ["Write glossary", "Define technical terms used throughout the interface", "docs"],
  ["Is there a trial period", "How long can someone evaluate the service", "question"],
  ["Who owns a workspace", "Can ownership be transferred to another member", "question"],
  ["Are deleted drafts recoverable", "Is there a way to restore a removed draft", "question"]
];

function evaluate(html, rows = examples) {
  // Reuse the actual browser model without executing UI or event handlers.
  // If the inline classifier moves, fail explicitly rather than silently
  // measuring a different implementation.
  const start = html.indexOf("var labels=");
  const end = html.indexOf("function priority(", start);
  if (start < 0 || end <= start) {
    throw new Error("Classifier boundaries changed; update the evaluation runner.");
  }
  const source = html.slice(start, end);
  const api = vm.runInNewContext(
    source + "\n;({labels, seed, model, classify});",
    { localStorage: { getItem: () => "[]" } },
    { timeout: 1000 }
  );

  const labels = Array.from(api.labels);
  if (labels.length !== 4 || !rows.length) {
    throw new Error("Expected four categories and a nonempty evaluation dataset.");
  }
  const normalize = (text) => text.trim().toLowerCase().replace(/\s+/g, " ");
  const key = (title, body) => JSON.stringify([normalize(title), normalize(body)]);
  const training = new Set(api.seed.map(([title, body]) => key(title, body)));
  const seen = new Set();
  const counts = Object.fromEntries(labels.map(label => [label, 0]));
  for (const [title, body, label] of rows) {
    if (!title.trim() || !body.trim() || !labels.includes(label)) {
      throw new Error("Invalid evaluation example: " + title);
    }
    const id = key(title, body);
    if (training.has(id) || seen.has(id)) {
      throw new Error("Duplicate or training overlap: " + title);
    }
    seen.add(id);
    counts[label]++;
  }
  if (Object.values(counts).some(n => n === 0) ||
      new Set(Object.values(counts)).size !== 1) {
    throw new Error("Evaluation examples must be balanced across all categories.");
  }

  const trained = api.model();
  const matrix = Object.fromEntries(labels.map(actual => [
    actual, Object.fromEntries(labels.map(predicted => [predicted, 0]))
  ]));
  const errors = [];
  let correct = 0;
  for (const [title, body, actual] of rows) {
    const predicted = api.classify(title, body, trained).label;
    if (!labels.includes(predicted)) throw new Error("Unexpected prediction");
    matrix[actual][predicted]++;
    if (actual === predicted) correct++;
    else errors.push({ title, actual, predicted });
  }
  const metrics = labels.map(label => {
    const tp = matrix[label][label];
    const predicted = labels.reduce((sum, actual) => sum + matrix[actual][label], 0);
    const precision = predicted ? tp / predicted : 0;
    const recall = tp / counts[label];
    const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0;
    return { label, precision, recall, f1 };
  });
  return {
    training: trained.n, total: rows.length, correct, accuracy: correct / rows.length,
    matrix, errors, metrics,
    macroF1: metrics.reduce((sum, item) => sum + item.f1, 0) / labels.length
  };
}

if (require.main === module) {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const report = evaluate(html);
  const percent = value => (value * 100).toFixed(1) + "%";
  console.log("RepoSense AI - synthetic evaluation (starter model only)");
  console.log("Training examples:", report.training);
  console.log("Correct:", report.correct + "/" + report.total);
  console.log("Accuracy:", percent(report.accuracy));
  console.log("Macro F1:", percent(report.macroF1));
  console.log("Confusion matrix (rows = actual, columns = predicted):");
  console.table(report.matrix);
  console.table(report.metrics.map(item => ({
    label: item.label, precision: percent(item.precision),
    recall: percent(item.recall), f1: percent(item.f1)
  })));
  console.log("Incorrect predictions:");
  console.table(report.errors);
  console.log("Small synthetic dataset; not a real-world accuracy benchmark.");
  console.log("Exact text overlap is checked, not semantic similarity.");
}

module.exports = { evaluate, examples };
