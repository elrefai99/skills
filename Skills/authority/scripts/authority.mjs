#!/usr/bin/env node
// Authority enforcement helper. Zero dependencies. Node >= 18.
// Deterministic checks the Manager runs instead of trusting prose:
//   hash, log, seal, head, verify-ledger, issue-tokens, ownership, scope, deps, preflight, tally, override, gate, start-check
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROLES = { architecture: 'ARCH', 'code-quality': 'CODE', security: 'SEC', feasibility: 'FEAS' };
const DECISIONS = ['APPROVE', 'REQUEST_REVISION', 'REJECT'];
const CLASSES = ['VERIFIED_FACT', 'UNVERIFIED_ASSUMPTION', 'TECHNICAL_OPINION', 'RECOMMENDATION', 'RISK'];
const DEADLOCK_STREAK = 3;

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const print = (o) => console.log(JSON.stringify(o, null, 2));
const die = (m, c = 2) => { console.error(m); process.exit(c); };

function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) opt[argv[i].slice(2)] = argv[++i] ?? '';
    else pos.push(argv[i]);
  }
  return { pos, opt };
}

function hashPath(p) {
  if (!fs.existsSync(p)) die(`not found: ${p}`);
  if (fs.statSync(p).isDirectory()) {
    const files = fs.readdirSync(p, { recursive: true }).filter((f) => fs.statSync(path.join(p, f)).isFile()).sort();
    return sha(files.map((f) => f + ':' + sha(fs.readFileSync(path.join(p, f)))).join('\n'));
  }
  return sha(fs.readFileSync(p));
}

// ---------- ledger (hash-chained, tamper-evident, NOT authenticated) ----------
const ledgerFile = (run) => path.join(run, 'ledger.jsonl');
function readLedger(run) {
  if (!fs.existsSync(ledgerFile(run))) return [];
  return fs.readFileSync(ledgerFile(run), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
const body = (r) => ({ ts: r.ts, agent: r.agent, event: r.event, detail: r.detail, extra: r.extra, prev: r.prev });
function append(run, agent, event, detail, extra = {}) {
  fs.mkdirSync(run, { recursive: true });
  const l = readLedger(run);
  const b = { ts: new Date().toISOString(), agent, event, detail, extra, prev: l.length ? l[l.length - 1].hash : 'GENESIS' };
  fs.appendFileSync(ledgerFile(run), JSON.stringify({ ...b, hash: sha(JSON.stringify(b)) }) + '\n');
  fs.appendFileSync(path.join(run, 'events.md'), `${b.ts} | ${agent} | ${event} | ${detail}\n`);
  return b;
}
function verifyLedger(run, anchor) {
  const l = readLedger(run);
  let prev = 'GENESIS';
  for (let i = 0; i < l.length; i++) {
    if (l[i].prev !== prev || sha(JSON.stringify(body(l[i]))) !== l[i].hash) return { ok: false, error: `ledger broken at entry ${i + 1}` };
    prev = l[i].hash;
  }
  if (anchor && !l.some((x) => x.hash === anchor)) return { ok: false, error: 'anchor hash not found in ledger: the ledger was rewritten or truncated since the President recorded it' };
  for (const e of l.filter((x) => x.event === 'seal')) {
    const p = e.extra.path;
    if (!fs.existsSync(p)) return { ok: false, error: `sealed file missing: ${p}` };
    if (hashPath(p) !== e.extra.sha256) return { ok: false, error: `sealed file modified after seal: ${p}` };
  }
  return { ok: true, entries: l.length };
}

// ---------- path rules ----------
// Entry = exact file path, or directory ending in "/". Optional "*suffix" only for QA.
function validEntry(e, allowSuffix) {
  if (!e || e.startsWith('/') || e.includes('..') || e.includes('\\')) return false;
  if (e.startsWith('*')) return allowSuffix && !e.slice(1).includes('*') && e.length > 1;
  return !e.includes('*');
}
const matches = (file, entry) => entry.startsWith('*') ? file.endsWith(entry.slice(1)) : entry.endsWith('/') ? file.startsWith(entry) : file === entry;
const overlap = (a, b) => a === b || (a.endsWith('/') && b.startsWith(a)) || (b.endsWith('/') && a.startsWith(b));

function loadOwnership(run) {
  const f = path.join(run, 'ownership.json');
  if (!fs.existsSync(f)) die(`missing ${f}`);
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

function changedFiles(cwd, base) {
  const git = (...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const set = new Set([...git('diff', '--name-only', base), ...git('ls-files', '--others', '--exclude-standard')]);
  return [...set].filter((f) => !f.startsWith('.authority/')).sort();
}

// ---------- ballots ----------
function parseBallot(text) {
  const get = (k) => (text.match(new RegExp('^' + k + ':[ \\t]*(.*)$', 'mi')) || [, ''])[1].trim();
  const objections = text.split('\n').filter((l) => /^OBJECTION:/i.test(l)).map((l) => {
    const parts = l.replace(/^OBJECTION:\s*/i, '').split('|').map((s) => s.trim());
    const rwIdx = parts.findIndex((p, i) => i >= 4 && /^resolve_when:/i.test(p));
    const rw = rwIdx >= 0 ? parts[rwIdx].replace(/^resolve_when:\s*/i, '') : '';
    const textParts = parts.slice(4, rwIdx >= 0 ? rwIdx : undefined);
    return { id: parts[0], severity: (parts[1] || '').toLowerCase(), type: (parts[2] || '').toLowerCase(), status: (parts[3] || '').toLowerCase(), text: textParts.join(' | '), resolveWhen: rw };
  });
  return {
    role: get('ROLE').toLowerCase(), token: get('ROLE_TOKEN'), failure: get('FAILURE_SCENARIO'), round: Number(get('ROUND')), planSha: get('PLAN_SHA256').toLowerCase(),
    decision: get('DECISION').toUpperCase(), justification: get('JUSTIFICATION'),
    cls: get('EVIDENCE_CLASSIFICATION').toUpperCase(), ref: get('EVIDENCE_REF'),
    quote: get('EVIDENCE_QUOTE').replace(/^["“]|["”]$/g, ''), objections,
  };
}
const tok = (s) => new Set(s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2));
const jaccard = (a, b) => { const x = tok(a), y = tok(b); if (!x.size || !y.size) return 0; let i = 0; for (const w of x) if (y.has(w)) i++; return i / (x.size + y.size - i); };
const norm = (s) => s.replace(/\s+/g, ' ').trim();

function resolveRef(ref, roots) {
  const file = ref.split('#')[0];
  for (const r of roots) { const p = path.resolve(r, file); if (file && fs.existsSync(p) && fs.statSync(p).isFile()) return p; }
  return null;
}

function validateBallot(b, role, round, planSha, roots, sealed, tokenHash) {
  const errs = [];
  if (b.role !== role) errs.push(`ROLE "${b.role}" does not match file name "${role}"`);
  if (b.round !== round) errs.push(`ROUND ${b.round} != ${round}`);
  if (b.planSha !== planSha) errs.push('STALE: PLAN_SHA256 does not match the current plan');
  if (!DECISIONS.includes(b.decision)) errs.push(`DECISION must be one of ${DECISIONS.join(', ')}`);
  if (!tokenHash) errs.push('no role tokens were issued for this round (run issue-tokens before spawning reviewers)');
  else if (!b.token || sha(b.token) !== tokenHash) errs.push('ROLE_TOKEN missing or wrong: ballot not written by the agent that was issued this role');
  if (b.failure.length < 20) errs.push('FAILURE_SCENARIO missing: even an APPROVE must state the strongest way this plan could fail');
  if (!b.justification) errs.push('JUSTIFICATION missing');
  if (!CLASSES.includes(b.cls)) errs.push('EVIDENCE_CLASSIFICATION missing or invalid');
  if (!b.ref || !b.quote) errs.push('EVIDENCE_REF / EVIDENCE_QUOTE missing');
  else {
    const p = resolveRef(b.ref, roots);
    if (!p) errs.push(`EVIDENCE_REF does not resolve to a file: ${b.ref}`);
    else if (!norm(fs.readFileSync(p, 'utf8')).includes(norm(b.quote))) errs.push('EVIDENCE_QUOTE not found verbatim in EVIDENCE_REF file (semantic correctness is still UNVERIFIED)');
  }
  if (!sealed) errs.push('ballot was not sealed (or modified after seal)');
  for (const o of b.objections) {
    if (!o.id.startsWith(ROLES[role] + '-')) errs.push(`objection ${o.id || '?'} must use the ${ROLES[role]}- prefix`);
    if (!['critical', 'major', 'minor'].includes(o.severity)) errs.push(`objection ${o.id}: bad severity`);
    if (!['open', 'resolved'].includes(o.status)) errs.push(`objection ${o.id}: status must be open|resolved`);
    if (o.status === 'open' && !o.resolveWhen) errs.push(`objection ${o.id}: non-actionable (no resolve_when), cannot block`);
  }
  const open = b.objections.filter((o) => o.status === 'open');
  if (b.decision === 'APPROVE' && open.some((o) => o.severity !== 'minor')) errs.push('APPROVE cannot carry open major/critical objections');
  if (['REQUEST_REVISION', 'REJECT'].includes(b.decision) && !open.length) errs.push(`${b.decision} requires at least one open, actionable objection`);
  return errs;
}

function tally(run, round, planFile, root) {
  const planSha = hashPath(planFile);
  const roots = [root, run, path.dirname(path.resolve(planFile))];
  const seals = new Map(readLedger(run).filter((e) => e.event === 'seal').map((e) => [path.resolve(e.extra.path), e.extra.sha256]));
  const lv = verifyLedger(run, opt.anchor);
  if (!lv.ok) return { result: 'INCOMPLETE', reason: lv.error };

  const tokenEv = readLedger(run).filter((e) => e.event === 'tokens-issued' && e.extra.round === round).pop();
  const byRole = {}, problems = {}, history = {}, resolvedTexts = {}; // history[id] = {round: {status, severity, type}}
  for (let r = 1; r <= round; r++) {
    for (const role of Object.keys(ROLES)) {
      const f = path.resolve(run, 'shoura', `round-${r}`, `${role}.md`);
      if (!fs.existsSync(f)) { if (r === round) problems[role] = ['ballot missing']; continue; }
      const b = parseBallot(fs.readFileSync(f, 'utf8'));
      const sealed = seals.get(f) === hashPath(f);
      if (r === round) {
        const errs = validateBallot(b, role, round, planSha, roots, sealed, tokenEv?.extra.hashes[role]);
        for (const o of b.objections) {
          const prior = history[o.id] && Object.entries(history[o.id]).filter(([k]) => Number(k) < r).map(([, v]) => v);
          if (o.status === 'open' && prior?.some((p) => p.status === 'resolved')) errs.push(`objection ${o.id} was resolved earlier and cannot be reopened: raise a new ID with new evidence`);
          if (o.status === 'open' && !history[o.id]) {
            const dup = (resolvedTexts[role] || []).find((t) => jaccard(t, o.text) >= 0.7);
            if (dup) errs.push(`objection ${o.id} re-raises a resolved objection (text similarity >= 0.7): "${dup.slice(0, 60)}"`);
          }
        }
        if (errs.length) problems[role] = errs; else byRole[role] = b;
      }
      for (const o of b.objections) {
        (history[o.id] ||= {})[r] = { status: o.status, severity: o.severity, type: o.type, text: o.text };
        if (o.status === 'resolved') (resolvedTexts[role] ||= []).push(o.text);
      }
    }
  }
  if (Object.keys(problems).length) return { result: 'INCOMPLETE', plan_sha256: planSha, problems, next: 'retry each failing reviewer once, then escalate to the President' };

  // carry objections forward: absent from a later ballot = still open
  const open = [];
  for (const [id, h] of Object.entries(history)) {
    let streak = 0, last = null;
    for (let r = 1; r <= round; r++) { if (h[r]) last = h[r]; if (last && last.status === 'open') streak++; else streak = 0; }
    if (last && last.status === 'open') open.push({ id, severity: last.severity, type: last.type, streak, text: last.text });
  }
  const decisions = Object.fromEntries(Object.entries(byRole).map(([k, v]) => [k, v.decision]));
  const blockers = open.filter((o) => o.severity === 'critical' || (['security', 'data-loss'].includes(o.type) && o.severity !== 'minor'));
  const allApprove = Object.values(decisions).every((d) => d === 'APPROVE');
  let result = allApprove ? 'APPROVED' : Object.values(decisions).includes('REJECT') ? 'REJECTED' : 'REVISION_REQUIRED';
  if (allApprove && blockers.length) result = 'BLOCKED_OPEN_CRITICAL';
  const deadlock = result === 'APPROVED' ? [] : open.filter((o) => o.streak >= DEADLOCK_STREAK).map((o) => o.id);
  const next = result === 'APPROVED' ? 'gate -> President start'
    : deadlock.length ? 'ESCALATE_TO_PRESIDENT: deadlock, same objection open for ' + DEADLOCK_STREAK + '+ rounds'
    : result === 'REJECTED' ? 'STOP: no execution without Presidential Override'
    : 'return plan + open objections to the planning side (Congress), then re-review';
  append(run, 'manager', 'tally', `round ${round}: ${result}`, { plan: planSha, round, result });
  return { result, plan_sha256: planSha, round, decisions, open_objections: open, deadlock, next };
}

// ---------- commands ----------
const { pos, opt } = parseArgs(process.argv.slice(2));
const [cmd, a1, a2] = pos;

switch (cmd) {
  case 'hash': console.log(hashPath(a1)); break;

  case 'log': { append(a1, a2, pos[3], pos.slice(4).join(' ')); console.log('logged'); break; }

  case 'seal': {
    const p = path.resolve(a2);
    if (readLedger(a1).some((e) => e.event === 'seal' && path.resolve(e.extra.path) === p)) die(`already sealed: ${a2} (seals are immutable)`);
    append(a1, 'manager', 'seal', `${a2}`, { path: p, sha256: hashPath(p) });
    console.log('sealed'); break;
  }

  case 'head': { const l = readLedger(a1); console.log(l.length ? l[l.length - 1].hash : 'GENESIS'); break; }

  case 'issue-tokens': { // prints tokens ONCE, never stores plaintext. Manager hands each to its reviewer only.
    const round = Number(opt.round);
    if (readLedger(a1).some((e) => e.event === 'tokens-issued' && e.extra.round === round)) die(`tokens already issued for round ${round}`);
    const tokens = {}, hashes = {};
    for (const r of Object.keys(ROLES)) { tokens[r] = crypto.randomBytes(16).toString('hex'); hashes[r] = sha(tokens[r]); }
    append(a1, 'manager', 'tokens-issued', `round ${round}`, { round, hashes });
    print(tokens); break;
  }

  case 'deps': { // deps <run> --cwd dir [--base ref]: cross-Dev imports must be named in 02-contracts.md
    const o = loadOwnership(a1), cwd = opt.cwd || '.', base = opt.base || 'HEAD';
    const contracts = fs.existsSync(path.join(a1, '02-contracts.md')) ? fs.readFileSync(path.join(a1, '02-contracts.md'), 'utf8') : '';
    const owner = (f) => Object.entries(o.devs).find(([, d]) => d.allow.some((e) => matches(f, e)))?.[0];
    const exts = ['', '.ts', '.tsx', '.js', '.mjs', '.json', '/index.ts', '/index.js'];
    const edges = [], unlisted = [];
    for (const f of changedFiles(cwd, base).filter((x) => /\.(ts|tsx|js|mjs|jsx)$/.test(x))) {
      const me = owner(f); if (!me) continue;
      const src = fs.readFileSync(path.join(cwd, f), 'utf8');
      for (const m of src.matchAll(/(?:from\s+|import\(\s*|require\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const target = exts.map((x) => path.normalize(path.join(path.dirname(f), m[1] + x))).find((t) => fs.existsSync(path.join(cwd, t)) && fs.statSync(path.join(cwd, t)).isFile());
        const them = target && owner(target);
        if (them && them !== me) { const e = { from: f, owner: me, imports: target, ownedBy: them }; edges.push(e); if (!contracts.includes(target)) unlisted.push(e); }
      }
    }
    print({ ok: !unlisted.length, cross_dev_edges: edges, unlisted_in_contracts: unlisted, note: 'heuristic: static relative imports in ts/js only; does not prove logical consistency' });
    process.exit(unlisted.length ? 1 : 0);
  }

  case 'preflight': { // preflight [--cwd dir]: refuse to run if real-looking data credentials are reachable
    const cwd = opt.cwd || '.', findings = [];
    const local = /^(localhost|127\.\d+\.\d+\.\d+|::1|0\.0\.0\.0|host\.docker\.internal|[a-z0-9-]+)$/i; // bare names = compose services
    const check = (src, k, v) => {
      if (/^AWS_(ACCESS_KEY_ID|SECRET_ACCESS_KEY|SESSION_TOKEN)$/.test(k) && v && !/^(test|local|dummy|fake)/i.test(v)) findings.push(`${src}: ${k} looks like a real AWS credential`);
      if (/(DATABASE|DB|MONGO|REDIS|POSTGRES|MYSQL|PG).*(URL|URI|HOST|DSN)/i.test(k) && v) {
        const h = (v.match(/@([^/:?]+)/) || v.match(/\/\/([^/:?]+)/) || [, v])[1];
        if (!local.test(h) || /(prod|production|rds\.amazonaws|atlas|mongodb\.net|azure|supabase|neon\.tech)/i.test(v)) findings.push(`${src}: ${k} points to "${h}", not a local/test database`);
      }
    };
    for (const [k, v] of Object.entries(process.env)) check('process.env', k, v);
    for (const f of fs.readdirSync(cwd).filter((x) => /^\.env/.test(x) && !/example|sample|template/.test(x)))
      for (const l of fs.readFileSync(path.join(cwd, f), 'utf8').split('\n')) { const m = l.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*['"]?([^'"#\s]*)/); if (m) check(f, m[1], m[2]); }
    print({ ok: !findings.length, findings, note: 'heuristic only. It is NOT a sandbox: run agents in a container or VM with no production credentials and no route to production.' });
    process.exit(findings.length ? 1 : 0);
  }

  case 'verify-ledger': { const r = verifyLedger(a1, opt.anchor); print(r); process.exit(r.ok ? 0 : 1); }

  case 'ownership': {
    const o = loadOwnership(a1), errs = [];
    const devs = Object.entries(o.devs || {});
    if (!devs.length || devs.length > 4) errs.push('need 1-4 devs');
    if (devs.length < 4 && !readLedger(a1).some((e) => e.event === 'reduced-team-authorized')) errs.push('fewer than 4 devs requires a logged "reduced-team-authorized" event from the President');
    for (const [n, d] of devs) {
      if (!d.allow?.length) errs.push(`${n}: empty allowlist`);
      for (const e of d.allow || []) if (!validEntry(e, false)) errs.push(`${n}: invalid entry "${e}" (exact file or dir ending in "/", no wildcards, no "..")`);
    }
    for (const e of o.qa?.allow || []) if (!validEntry(e, true)) errs.push(`qa: invalid entry "${e}"`);
    for (let i = 0; i < devs.length; i++) for (let j = i + 1; j < devs.length; j++)
      for (const x of devs[i][1].allow || []) for (const y of devs[j][1].allow || [])
        if (overlap(x, y)) errs.push(`OVERLAP: ${devs[i][0]} "${x}" vs ${devs[j][0]} "${y}"`);
    print({ ok: !errs.length, errors: errs }); process.exit(errs.length ? 1 : 0);
  }

  case 'scope': { // scope <run> --dev <name> | --qa | --only a,b   [--cwd dir] [--base ref]
    const cwd = opt.cwd || '.', base = opt.base || 'HEAD';
    let allow;
    if (opt.dev) { const d = loadOwnership(a1).devs?.[opt.dev]; if (!d) die(`unknown dev ${opt.dev}`); allow = d.allow; }
    else if ('qa' in opt) allow = loadOwnership(a1).qa?.allow || [];
    else if (opt.only) allow = opt.only.split(',');
    else die('need --dev <name>, --qa or --only a,b');
    const changed = changedFiles(cwd, base);
    const violations = changed.filter((f) => !allow.some((e) => matches(f, e)));
    print({ ok: !violations.length, changed, violations }); process.exit(violations.length ? 1 : 0);
  }

  case 'tally': { // tally <run> --round N --plan <file> [--root dir]
    const r = tally(a1, Number(opt.round), opt.plan, opt.root || '.');
    print(r); process.exit(r.result === 'APPROVED' ? 0 : r.result === 'INCOMPLETE' ? 2 : 1);
  }

  case 'override': { // override <run> --plan <file> --statement "<President's words, verbatim>"
    if (!opt.statement) die('--statement (the President\'s verbatim words) is required');
    append(a1, 'president', 'presidential-override', opt.statement, { plan: hashPath(opt.plan) });
    console.log('override recorded'); break;
  }

  case 'gate': { // gate <run> --plan <file> [--anchor <hash>]
    const lv = verifyLedger(a1, opt.anchor);
    if (!lv.ok) { print({ gate: 'BLOCKED', reason: lv.error }); process.exit(1); }
    const sha256 = hashPath(opt.plan), l = readLedger(a1);
    const idx = l.map((e, i) => (e.event === 'tally' && e.extra.plan === sha256 ? i : -1)).filter((i) => i >= 0).pop();
    if (idx === undefined) { print({ gate: 'BLOCKED', reason: 'no tally for the current plan hash (plan changed or never reviewed)' }); process.exit(1); }
    if (l[idx].extra.result === 'APPROVED') { print({ gate: 'PROCEED', via: 'shoura-4/4' }); process.exit(0); }
    if (l.slice(idx + 1).some((e) => e.event === 'presidential-override' && e.extra.plan === sha256)) { print({ gate: 'PROCEED', via: 'presidential-override' }); process.exit(0); }
    print({ gate: 'BLOCKED', reason: `latest tally is ${l[idx].extra.result}` }); process.exit(1);
  }

  case 'start-check': { // start-check <run> <phase>
    const ok = readLedger(a1).some((e) => e.event === 'president-start' && e.detail === a2);
    print({ started: ok, phase: a2 }); process.exit(ok ? 0 : 1);
  }

  default:
    die('usage: authority.mjs hash|log|seal|head|verify-ledger|issue-tokens|ownership|scope|deps|preflight|tally|override|gate|start-check ...');
}
