'use strict';

// Resolve the shipped catalog beside this file, independently of the caller's project.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const agentsDir = path.join(root, 'agents');
// A missing or damaged manifest should not hide the agents in an installed host.
const codex = fs.existsSync(path.join(root, '.codex-plugin'));
const extension = codex ? '.toml' : '.md';

function readPluginVersion() {
  try {
    const file = path.join(root, codex ? '.codex-plugin' : '.claude-plugin', 'plugin.json');
    const version = JSON.parse(fs.readFileSync(file, 'utf8'))?.version;
    return typeof version === 'string' && version.trim() ? version.trim() : 'unknown';
  } catch {
    return 'unknown';
  }
}

function parseScalar(rawValue) {
  const value = rawValue.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

function parseFrontmatter(markdown) {
  const normalized = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return {};
  const end = normalized.indexOf('\n---', 4);
  if (end === -1) return {};
  const lines = normalized.slice(4, end).split('\n');
  const values = {};

  for (let index = 0; index < lines.length; index += 1) {
    const match = /^([A-Za-z0-9_-]+):(?:\s*(.*))?$/.exec(lines[index]);
    if (!match) continue;
    const [, key, rawValue = ''] = match;
    if (rawValue !== '|' && rawValue !== '>') {
      values[key] = parseScalar(rawValue);
      continue;
    }

    const block = [];
    while (index + 1 < lines.length && /^\s+/.test(lines[index + 1])) {
      index += 1;
      block.push(lines[index].trim());
    }
    values[key] = block.filter(Boolean).join(rawValue === '>' ? ' ' : '\n');
  }

  return values;
}

function firstHeading(markdown) {
  const match = /^#{1,6}\s+(.+)$/m.exec(markdown);
  return match ? match[1].trim() : '';
}

function readSkill(filePath, fallbackId) {
  const markdown = fs.readFileSync(filePath, 'utf8');
  const frontmatter = parseFrontmatter(markdown);
  const name = String(frontmatter.name || fallbackId).trim();
  const desc = String(frontmatter.description || firstHeading(markdown) || name).trim();
  return { name, desc };
}

// agents-toml.js emits JSON-compatible, single-line basic strings before
// developer_instructions. Text in that multiline body is never metadata.
function codexMetadata(source, file) {
  const fields = {};
  for (const line of source.split(/\r?\n/)) {
    if (/^\s*developer_instructions\s*=/.test(line)) break;
    const match = /^\s*(name|description|model)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, key, raw] = match;
    try {
      fields[key] = JSON.parse(raw);
    } catch {
      throw new Error(`Invalid ${key} in ${file}`);
    }
    if (typeof fields[key] !== 'string') throw new Error(`Invalid ${key} in ${file}`);
  }
  if (!fields.name || !fields.description) throw new Error(`Missing name or description in ${file}`);
  return fields;
}

function agentFiles() {
  return fs.readdirSync(agentsDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(extension))
    .map(entry => entry.name);
}

function readAgents() {
  return agentFiles().map(file => {
    const id = path.basename(file, extension);
    const source = fs.readFileSync(path.join(agentsDir, file), 'utf8');
    const fields = codex ? codexMetadata(source, file) : parseFrontmatter(source);
    return {
      file, id,
      name: String(fields.name || id).trim(),
      desc: String(fields.description || firstHeading(source) || id).trim().slice(0, 200),
      model: String(fields.model || '').trim(),
    };
  }).sort((left, right) => left.id.localeCompare(right.id));
}

module.exports = { readAgents, readPluginVersion, readSkill };

// Browse and guided setup need only the inventory, without Cockpit analytics.
if (require.main === module) {
  if (process.argv.length > 3 || (process.argv[2] && process.argv[2] !== '--agents')) {
    console.error('Usage: node plugin-catalog.js [--agents]');
    process.exitCode = 1;
  } else if (process.argv[2] === '--agents') {
    console.log(JSON.stringify(readAgents()));
  } else {
    const skills = path.join(root, 'skills');
    const count = fs.readdirSync(skills, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && fs.existsSync(path.join(skills, entry.name, 'SKILL.md'))).length;
    console.log(`version=${readPluginVersion()}\nskills=${count}\nagents=${agentFiles().length}`);
  }
}
