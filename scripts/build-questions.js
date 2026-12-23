const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = process.cwd();
const questionsPath = path.join(root, "data", "questions.js");
const packsDir = path.join(root, "data", "packs");

const code = fs.readFileSync(questionsPath, "utf8");
const sandbox = { window: {} };
vm.runInNewContext(code, sandbox);

const list = Array.isArray(sandbox.window.QUIZ_QUESTIONS) ? sandbox.window.QUIZ_QUESTIONS : [];
const seen = new Set();
const clean = [];

function addItem(item) {
  if (!item || typeof item.q !== "string" || !Array.isArray(item.a) || item.a.length !== 4) return;
  if (![0, 1, 2, 3].includes(item.c)) return;
  const key = item.q.trim().toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  clean.push({
    q: item.q.trim(),
    a: item.a.map(s => String(s).trim()),
    c: item.c
  });
}

list.forEach(addItem);

if (fs.existsSync(packsDir)) {
  const files = fs.readdirSync(packsDir).filter(f => f.endsWith(".json")).sort();
  for (const file of files) {
    const pack = JSON.parse(fs.readFileSync(path.join(packsDir, file), "utf8"));
    if (Array.isArray(pack)) pack.forEach(addItem);
  }
}

const finalList = clean.slice(0, 500);
const out =
  "window.QUIZ_QUESTIONS = [\n" +
  finalList.map(q => `  { q: ${JSON.stringify(q.q)}, a: ${JSON.stringify(q.a)}, c: ${q.c} }`).join(",\n") +
  "\n];\n";

fs.writeFileSync(questionsPath, out, "utf8");
console.log(`Kész: ${finalList.length} / 500 kérdés a data/questions.js fájlban.`);