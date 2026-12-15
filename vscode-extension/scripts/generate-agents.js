#!/usr/bin/env node
'use strict';

// Like the skill catalog, this uses the root devDependency js-yaml only at
// generation time. The extension bundles the committed JSON.
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const AGENTS_DIR = path.resolve(__dirname, '../../commander/cowork-plugin/agents');
const OUT_FILE = path.resolve(__dirname, '../src/data/agents.generated.json');

function displayName(id) {
  const spelling = { csharp: 'C#', typescript: 'TypeScript', devops: 'DevOps', qa: 'QA' };
  return id.split('-').map(word => Object.hasOwn(spelling, word)
    ? spelling[word] : word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

function readAgent(file) {
  const text = fs.readFileSync(path.join(AGENTS_DIR, file), 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) throw new Error(file + ': no frontmatter');
  const { name: id, description, model, effort } = yaml.load(match[1]) || {};
  if (id !== path.basename(file, '.md')) throw new Error(file + ': agent name must match filename');
  for (const [key, value] of Object.entries({ description, model, effort })) {
    if (typeof value !== 'string' || !value.trim()) throw new Error(file + ': invalid ' + key);
  }
  return { id, name: displayName(id), description: description.replace(/\s+/g, ' ').trim(), model, effort };
}

const agents = fs.readdirSync(AGENTS_DIR).filter(file => file.endsWith('.md')).sort().map(readAgent);
if (!agents.length) throw new Error('No agents found in ' + AGENTS_DIR);
const next = JSON.stringify(agents, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (!fs.existsSync(OUT_FILE) || fs.readFileSync(OUT_FILE, 'utf8') !== next) {
    console.error('agents.generated.json is stale; run `npm run gen:agents` in vscode-extension/');
    process.exit(1);
  }
  console.log('agents.generated.json is up to date');
} else {
  fs.writeFileSync(OUT_FILE, next);
  console.log('wrote src/data/agents.generated.json (' + agents.length + ' agents)');
}
