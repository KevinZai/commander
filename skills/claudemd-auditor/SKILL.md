---
name: claudemd-auditor
description: "Audit your CLAUDE.md against the actual codebase — find stale lines, text Claude can already see in the code, and instructions written for older models. Use when 'audit claude md', 'check claude md', 'is my claude md accurate', 'optimize instructions'."
allowed-tools:
  - Read
  - Bash
  - Glob
  - Grep
  - Edit
  - AskUserQuestion
---

# CLAUDE.md Auditor

Compares your CLAUDE.md instructions against the real state of the codebase and suggests what to remove, move or add. The file loads on every turn, so the usual result is a shorter one.

## What It Checks

### 1. Stale References
- File paths mentioned in CLAUDE.md that no longer exist
- Commands referenced that aren't in package.json scripts
- Dependencies mentioned that aren't in package.json
- Tool/framework references that don't match installed versions

### 2. Visible in the code (remove)
- Directory maps, stack and dependency lists, full script listings, module descriptions
- Duplicate, commented-out or TODO text

### 3. Belongs elsewhere (move)
- A multi-step procedure: move it to a skill
- A rule for one part of the tree: move it to `.claude/rules/` with `paths:`
- A rule that must never be broken: add a deny rule, hook or CI check, and keep one sentence here
- Anything a linter or formatter already checks: remove it

### 4. Written for older models (remove or rewrite)
- `think hard`, `be thorough`, capital-letter emphasis, workarounds for fixed bugs
- "Run the full suite after every change": run the tests for the change once, and the full suite once at the end
- Rules that drop grammar to save words
- Rules with no reason: ask the user for it, or propose removal

### 5. Missing and not visible (add)
- The exact command for one test file and for the full suite, if it is not obvious
- A misleading pattern, a decision with its reason, or a correction the user had to make twice

### 6. Size
- Under 200 lines, with no two lines that contradict each other

## Process

### Step 1: Read CLAUDE.md
Read the project's CLAUDE.md file completely.

### Step 2: Scan Codebase
Use Glob and Bash to check:
```bash
# Files that exist
ls -la package.json tsconfig.json .env* Dockerfile docker-compose.yml
# Package scripts
node -e "console.log(Object.keys(require('./package.json').scripts || {}).join(', '))"
# Key directories
ls -d src/ lib/ tests/ app/ pages/ components/ 2>/dev/null
# Installed deps
node -e "var p=require('./package.json'); console.log(Object.keys({...p.dependencies,...p.devDependencies}).join(', '))"
```

### Step 3: Cross-Reference
For each instruction in CLAUDE.md:
- Does the referenced file/path exist?
- Does the referenced command work?
- Is the information current?
- Would Claude get this wrong without the line? If the code already shows it, propose removing it.

### Step 4: Report
Present findings via AskUserQuestion:

```
CLAUDE.md Audit Results:
━━━━━━━━━━━━━━━━━━━━━━

File: CLAUDE.md (342 lines)

Stale References: 3
  X "src/utils/auth.ts" — file doesn't exist (was it renamed?)
  X "npm run deploy" — no deploy script in package.json
  X "Uses Prisma" — prisma not in dependencies

Visible in the code: 2
  - Remove "Directory structure" (41 lines)
  - Remove "Tech stack" (12 lines, matches package.json)

Belongs elsewhere: 1
  > "Release steps" (30 lines) is a procedure: move it to a skill

Written for older models: 1
  > "ALWAYS run ALL tests after EVERY change": run the tests for the change once

Missing: 1
  + Command for a single test file

Result: 342 -> 168 lines

Apply fixes?
> Show me each fix first
  Yes, fix all
  Export report only
```
