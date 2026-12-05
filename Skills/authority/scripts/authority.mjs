#!/usr/bin/env node
// Authority enforcement helper. Zero dependencies. Node >= 18.
// Deterministic checks the Manager runs instead of trusting anyone's prose.
// Run `authority.mjs help` for the command list.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROLES = { architecture: 'ARCH', 'code-quality': 'CODE', security: 'SEC', feasibility: 'FEAS' };
const STAGES = ['plan', 'package'];
const DECISIONS = ['APPROVE', 'REQUEST_REVISION', 'REJECT'];
const CLASSES = ['VERIFIED_FACT', 'UNVERIFIED_ASSUMPTION', 'TECHNICAL_OPINION', 'RECOMMENDATION', 'RISK'];
const DEADLOCK_STREAK = 3;
const PRES_EVENTS = ['president-start', 'presidential-override', 'reduced-team-authorized'];
const RESERVED = ['seal', 'tally', 'tokens-issued', 'snapshot', 'president-key', ...PRES_EVENTS];
const TOLERATED_IGNORED = ['node_modules/', 'dist/', 'build/', 'coverage/', '.next/', '.turbo/', '__pycache__/', '.git/'];

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const print = (o) => console.log(JSON.stringify(o, null, 2));
const die = (m, c = 2) => { console.error(m); process.exit(c); };
const runId = (run) => path.basename(path.resolve(run));

function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) { const k = argv[i].slice(2); const nxt = argv[i + 1]; if (nxt === undefined || nxt.startsWith('--')) opt[k] = true; else { opt[k] = nxt; i++; } }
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

// ---------- approval subject: what a Shoura approval is bound to ----------
// stage "plan":    the plan file.
// stage "package": plan + 01-plan.md + 02-contracts.md + ownership.json + every wo-*.md.
// Any change to any of them changes the hash and voids the approval.
function subjectHash(run, plan, stage) {
  if (!STAGES.includes(stage)) die(`--stage must be one of ${STAGES.join(', ')}`);
  const parts = [`plan:${hashPath(plan)}`];
  if (stage === 'package') {
    const wos = fs.readdirSync(run).filter((f) => /^wo-.*\.md$/.test(f)).sort();
    const files = ['01-plan.md', '02-contracts.md', 'ownership.json', ...wos];
    for (const f of ['01-plan.md', '02-contracts.md', 'ownership.json']) if (!fs.existsSync(path.join(run, f))) die(`package stage needs ${f} in ${run}`);
    if (!wos.length) die('package stage needs at least one wo-*.md work order');
    for (const f of files) parts.push(`${f}:${hashPath(path.join(run, f))}`);
  }
  return sha(parts.join('\n'));
}

// ---------- ledger: hash-chained; President decisions are Ed25519-signed ----------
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
const headOf = (run) => { const l = readLedger(run); return l.length ? l[l.length - 1].hash : 'GENESIS'; };

const expectedMessage = (run, e) => {
  const id = runId(run);
  if (e.event === 'president-start') return `start:${id}:${e.detail}:${e.extra.head}`;
  if (e.event === 'presidential-override') return `override:${id}:${e.extra.stage}:${e.extra.subject}:${e.detail}`;
  if (e.event === 'reduced-team-authorized') return `reduced-team:${id}:${e.detail}`;
};
const verifySig = (pem, msg, sigB64) => { try { return crypto.verify(null, Buffer.from(msg), crypto.createPublicKey(pem), Buffer.from(sigB64, 'base64')); } catch { return false; } };

function verifyLedger(run, anchor) {
  const l = readLedger(run);
  let prev = 'GENESIS';
  const seen = new Set(['GENESIS']);
  let pem = null;
  for (let i = 0; i < l.length; i++) {
    const e = l[i];
    if (e.prev !== prev || sha(JSON.stringify(body(e))) !== e.hash) return { ok: false, error: `ledger broken at entry ${i + 1}` };
    if (e.event === 'president-key') { if (pem) return { ok: false, error: `second president-key at entry ${i + 1}` }; pem = e.extra.pem; }
    if (PRES_EVENTS.includes(e.event)) {
      if (!pem) return { ok: false, error: `entry ${i + 1} (${e.event}) precedes any registered President key` };
      if (!verifySig(pem, expectedMessage(run, e), e.extra.sig || '')) return { ok: false, error: `entry ${i + 1} (${e.event}) has an invalid President signature: forged or edited` };
      if (e.event === 'president-start' && !seen.has(e.extra.head)) return { ok: false, error: `entry ${i + 1}: signed head is not an earlier ledger entry: history was rewritten` };
    }
    seen.add(e.hash); prev = e.hash;
  }
  if (anchor && !seen.has(anchor)) return { ok: false, error: 'anchor hash not found in ledger: it was rewritten or truncated since the President recorded it' };
  for (const e of l.filter((x) => x.event === 'seal')) {
    if (!fs.existsSync(e.extra.path)) return { ok: false, error: `sealed file missing: ${e.extra.path}` };
    if (hashPath(e.extra.path) !== e.extra.sha256) return { ok: false, error: `sealed file modified after seal: ${e.extra.path}` };
  }
  const fp = pem ? sha(crypto.createPublicKey(pem).export({ type: 'spki', format: 'der' })) : null;
  if (opt['president-fp'] && fp !== opt['president-fp']) return { ok: false, error: `registered President key ${fp} does not match the fingerprint you supplied: the ledger was rebuilt with another key` };
  return { ok: true, entries: l.length, president_key: pem ? sha(crypto.createPublicKey(pem).export({ type: 'spki', format: 'der' })) : null };
}

// ---------- path rules ----------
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

// ---------- change detection: tracked + untracked + git-IGNORED, .authority/ included ----------
const gitOut = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean);
function ignoredEntries(cwd, top, extraTolerated) {
  const tol = [...TOLERATED_IGNORED, ...extraTolerated];
  const out = {};
  for (const p of gitOut(cwd, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '--full-name')) {
    if (tol.some((t) => p.startsWith(t) || p.includes('/' + t))) continue;
    try { out[p] = fs.statSync(path.join(top, p)).mtimeMs; } catch { out[p] = 0; }
  }
  return out;
}
function changedFiles(cwd, base, snapshot, extraTolerated = []) {
  const top = gitOut(cwd, 'rev-parse', '--show-toplevel')[0];
  const files = new Set([...gitOut(cwd, 'diff', '--name-only', base), ...gitOut(cwd, 'ls-files', '--others', '--exclude-standard', '--full-name')]);
  const ign = ignoredEntries(cwd, top, extraTolerated), ignoredChanged = [];
  for (const [p, m] of Object.entries(ign)) if (!snapshot || snapshot[p] === undefined || snapshot[p] !== m) { files.add(p); ignoredChanged.push(p); }
  return { top, files: [...files].sort(), ignoredChanged, baselined: !!snapshot };
}
// bookkeeping files the Manager's own script writes; nothing else under .authority/ is exempt
function runRel(top, run) { const r = path.relative(top, path.resolve(run)); return r.startsWith('..') ? null : r + '/'; }

// ---------- ballots ----------
function parseBallot(text) {
  const get = (k) => (text.match(new RegExp('^' + k + ':[ \\t]*(.*)$', 'mi')) || [, ''])[1].trim();
  const objections = text.split('\n').filter((l) => /^OBJECTION:/i.test(l)).map((l) => {
    const parts = l.replace(/^OBJECTION:\s*/i, '').split('|').map((s) => s.trim());
    const rwIdx = parts.findIndex((p, i) => i >= 4 && /^resolve_when:/i.test(p));
    const rw = rwIdx >= 0 ? parts[rwIdx].replace(/^resolve_when:\s*/i, '') : '';
    return { id: parts[0], severity: (parts[1] || '').toLowerCase(), type: (parts[2] || '').toLowerCase(), status: (parts[3] || '').toLowerCase(), text: parts.slice(4, rwIdx >= 0 ? rwIdx : undefined).join(' | '), resolveWhen: rw };
  });
  return {
    role: get('ROLE').toLowerCase(), stage: get('STAGE').toLowerCase(), token: get('ROLE_TOKEN'), failure: get('FAILURE_SCENARIO'),
    round: Number(get('ROUND')), subject: get('SUBJECT_SHA256').toLowerCase(),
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

function validateBallot(b, role, stage, round, subject, roots, sealed, tokenHash) {
  const errs = [];
  if (b.role !== role) errs.push(`ROLE "${b.role}" does not match file name "${role}"`);
  if (b.stage !== stage) errs.push(`STAGE "${b.stage}" != "${stage}"`);
  if (b.round !== round) errs.push(`ROUND ${b.round} != ${round}`);
  if (b.subject !== subject) errs.push('STALE: SUBJECT_SHA256 does not match the current approval subject (a plan or package file changed)');
  if (!tokenHash) errs.push('no role tokens were issued for this stage/round (run issue-tokens before spawning reviewers)');
  else if (!b.token || sha(b.token) !== tokenHash) errs.push('ROLE_TOKEN missing or wrong');
  if (b.failure.length < 20) errs.push('FAILURE_SCENARIO missing: even an APPROVE must state the strongest way this could fail');
  if (!DECISIONS.includes(b.decision)) errs.push(`DECISION must be one of ${DECISIONS.join(', ')}`);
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

function tally(run, stage, round, planFile, root, anchor) {
  const subject = subjectHash(run, planFile, stage);
  const roots = [root, run, path.dirname(path.resolve(planFile))];
  const ledger = readLedger(run);
  const seals = new Map(ledger.filter((e) => e.event === 'seal').map((e) => [path.resolve(e.extra.path), e.extra.sha256]));
  const lv = verifyLedger(run, anchor);
  if (!lv.ok) return { result: 'INCOMPLETE', reason: lv.error };
  const tokenEv = ledger.filter((e) => e.event === 'tokens-issued' && e.extra.stage === stage && e.extra.round === round).pop();
  const byRole = {}, problems = {}, history = {}, resolvedTexts = {};
  for (let r = 1; r <= round; r++) {
    for (const role of Object.keys(ROLES)) {
      const f = path.resolve(run, 'shoura', stage, `round-${r}`, `${role}.md`);
      if (!fs.existsSync(f)) { if (r === round) problems[role] = ['ballot missing']; continue; }
      const b = parseBallot(fs.readFileSync(f, 'utf8'));
      if (r === round) {
        const errs = validateBallot(b, role, stage, round, subject, roots, seals.get(f) === hashPath(f), tokenEv?.extra.hashes[role]);
        for (const o of b.objections) {
          const prior = history[o.id] && Object.entries(history[o.id]).filter(([k]) => Number(k) < r).map(([, v]) => v);
          if (o.status === 'open' && prior?.some((p) => p.status === 'resolved')) errs.push(`objection ${o.id} was resolved earlier and cannot be reopened: raise a new ID with new evidence`);
          if (o.status === 'open' && !history[o.id]) {
            const dup = (resolvedTexts[role] || []).find((t) => jaccard(t, o.text) >= 0.7);
            if (dup) errs.push(`objection ${o.id} re-raises a resolved objection (similarity >= 0.7): "${dup.slice(0, 60)}"`);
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
  if (Object.keys(problems).length) return { result: 'INCOMPLETE', stage, subject_sha256: subject, problems, next: 'retry each failing reviewer once, then escalate to the President' };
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
  const next = result === 'APPROVED' ? 'gate -> President signed start'
    : deadlock.length ? `ESCALATE_TO_PRESIDENT: deadlock, same objection open for ${DEADLOCK_STREAK}+ rounds`
    : result === 'REJECTED' ? 'STOP: no execution without a signed Presidential Override'
    : 'return the plan/package + open objections to the planning side (Congress), then re-review';
  append(run, 'manager', 'tally', `${stage} round ${round}: ${result}`, { stage, subject, round, result });
  return { result, stage, subject_sha256: subject, round, decisions, open_objections: open, deadlock, next };
}

function gate(run, plan, stage, anchor) {
  const lv = verifyLedger(run, anchor);
  if (!lv.ok) return { gate: 'BLOCKED', reason: lv.error };
  const subject = subjectHash(run, plan, stage), l = readLedger(run);
  const idx = l.map((e, i) => (e.event === 'tally' && e.extra.stage === stage && e.extra.subject === subject ? i : -1)).filter((i) => i >= 0).pop();
  if (idx === undefined) return { gate: 'BLOCKED', reason: `no tally for the current ${stage} subject hash: a plan/package file changed, or it was never reviewed` };
  if (l[idx].extra.result === 'APPROVED') return { gate: 'PROCEED', via: 'shoura-4/4', stage, subject_sha256: subject };
  if (l.slice(idx + 1).some((e) => e.event === 'presidential-override' && e.extra.stage === stage && e.extra.subject === subject)) return { gate: 'PROCEED', via: 'signed-presidential-override', stage, subject_sha256: subject };
  return { gate: 'BLOCKED', reason: `latest ${stage} tally is ${l[idx].extra.result}` };
}

// ---------- commands ----------
const { pos, opt } = parseArgs(process.argv.slice(2));
const [cmd, a1, a2, a3] = pos;
const needKey = (run) => { const e = readLedger(run).find((x) => x.event === 'president-key'); if (!e) die('no President key registered: run president-register first'); return e.extra.pem; };

switch (cmd) {
  case 'hash': console.log(hashPath(a1)); break;
  case 'subject': console.log(subjectHash(a1, opt.plan, opt.stage)); break;

  case 'log': {
    if (RESERVED.includes(pos[3])) die(`"${pos[3]}" is a reserved event written only by its own command`);
    append(a1, a2, pos[3], pos.slice(4).join(' ')); console.log('logged'); break;
  }
  case 'seal': {
    const p = path.resolve(a2);
    if (readLedger(a1).some((e) => e.event === 'seal' && path.resolve(e.extra.path) === p)) die(`already sealed: ${a2} (seals are immutable)`);
    append(a1, 'manager', 'seal', `${a2}`, { path: p, sha256: hashPath(p) });
    console.log('sealed'); break;
  }
  case 'head': console.log(headOf(a1)); break;
  case 'verify-ledger': { const r = verifyLedger(a1, opt.anchor); print(r); process.exit(r.ok ? 0 : 1); }

  case 'issue-tokens': { // issue-tokens <run> --stage plan|package --round N
    const round = Number(opt.round), stage = opt.stage;
    if (!STAGES.includes(stage)) die('--stage plan|package');
    if (readLedger(a1).some((e) => e.event === 'tokens-issued' && e.extra.stage === stage && e.extra.round === round)) die(`tokens already issued for ${stage} round ${round}`);
    const tokens = {}, hashes = {};
    for (const r of Object.keys(ROLES)) { tokens[r] = crypto.randomBytes(16).toString('hex'); hashes[r] = sha(tokens[r]); }
    append(a1, 'manager', 'tokens-issued', `${stage} round ${round}`, { stage, round, hashes });
    print(tokens); break;
  }

  // --- President identity: Ed25519. The private key never touches the agents' machine. ---
  case 'president-keygen': { // run by the PRESIDENT on their own machine: president-keygen --out <dir>
    const dir = opt.out || '.'; fs.mkdirSync(dir, { recursive: true });
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(path.join(dir, 'president.key.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    fs.writeFileSync(path.join(dir, 'president.pub.pem'), publicKey.export({ type: 'spki', format: 'pem' }));
    console.log('fingerprint ' + sha(publicKey.export({ type: 'spki', format: 'der' })) + '\nKeep president.key.pem private. Never give it to an agent.'); break;
  }
  case 'president-sign': { // run by the PRESIDENT: president-sign --key <priv.pem> --message "<exact message>"
    console.log(crypto.sign(null, Buffer.from(opt.message), crypto.createPrivateKey(fs.readFileSync(opt.key))).toString('base64')); break;
  }
  case 'president-register': { // president-register <run> --pub <pub.pem>  (President compares the fingerprint with their own)
    if (readLedger(a1).some((e) => e.event === 'president-key')) die('President key already registered for this run');
    const pem = fs.readFileSync(opt.pub, 'utf8'), fp = sha(crypto.createPublicKey(pem).export({ type: 'spki', format: 'der' }));
    append(a1, 'manager', 'president-key', fp, { pem }); console.log('registered, fingerprint ' + fp + ' (President: confirm it matches yours)'); break;
  }
  case 'challenge': { // prints the exact message the President must sign
    const id = runId(a1);
    if (a2 === 'start') console.log(`start:${id}:${a3}:${headOf(a1)}`);
    else if (a2 === 'override') console.log(`override:${id}:${opt.stage}:${subjectHash(a1, opt.plan, opt.stage)}:${opt.statement}`);
    else if (a2 === 'reduced-team') console.log(`reduced-team:${id}:${a3}`);
    else die('challenge <run> start <phase> | override --stage --plan --statement | reduced-team <n>');
    break;
  }
  case 'start': { // start <run> <phase> --head <hash> --sig <b64>
    const e = { event: 'president-start', detail: a2, extra: { head: opt.head } };
    if (!verifySig(needKey(a1), expectedMessage(a1, e), opt.sig || '')) die('invalid President signature');
    if (opt.head !== 'GENESIS' && !readLedger(a1).some((x) => x.hash === opt.head)) die('signed head is not in the ledger');
    append(a1, 'president', 'president-start', a2, { head: opt.head, sig: opt.sig }); console.log('start recorded'); break;
  }
  case 'override': { // override <run> --stage s --plan f --statement "<words>" --sig <b64>
    const subject = subjectHash(a1, opt.plan, opt.stage);
    const e = { event: 'presidential-override', detail: opt.statement, extra: { stage: opt.stage, subject } };
    if (!verifySig(needKey(a1), expectedMessage(a1, e), opt.sig || '')) die('invalid President signature (the signed message must name the current subject hash and the exact statement)');
    append(a1, 'president', 'presidential-override', opt.statement, { stage: opt.stage, subject, sig: opt.sig }); console.log('override recorded'); break;
  }
  case 'reduced-team': {
    const e = { event: 'reduced-team-authorized', detail: a2, extra: {} };
    if (!verifySig(needKey(a1), expectedMessage(a1, e), opt.sig || '')) die('invalid President signature');
    append(a1, 'president', 'reduced-team-authorized', a2, { sig: opt.sig }); console.log('recorded'); break;
  }
  case 'start-check': {
    const lv = verifyLedger(a1, opt.anchor);
    const ok = lv.ok && readLedger(a1).some((e) => e.event === 'president-start' && e.detail === a2);
    print({ started: ok, phase: a2, ledger: lv.ok ? 'ok' : lv.error }); process.exit(ok ? 0 : 1);
  }

  case 'ownership': {
    const lv = verifyLedger(a1);
    const o = loadOwnership(a1), errs = lv.ok ? [] : [lv.error];
    const devs = Object.entries(o.devs || {});
    if (!devs.length || devs.length > 4) errs.push('need 1-4 devs');
    if (devs.length < 4 && !readLedger(a1).some((e) => e.event === 'reduced-team-authorized')) errs.push('fewer than 4 devs requires a signed reduced-team authorization from the President');
    for (const [n, d] of devs) {
      if (!d.allow?.length) errs.push(`${n}: empty allowlist`);
      for (const e of d.allow || []) if (!validEntry(e, false)) errs.push(`${n}: invalid entry "${e}"`);
      if (d.report && !validEntry(d.report, false)) errs.push(`${n}: invalid report path`);
    }
    for (const e of o.qa?.allow || []) if (!validEntry(e, true)) errs.push(`qa: invalid entry "${e}"`);
    for (let i = 0; i < devs.length; i++) for (let j = i + 1; j < devs.length; j++)
      for (const x of devs[i][1].allow || []) for (const y of devs[j][1].allow || [])
        if (overlap(x, y)) errs.push(`OVERLAP: ${devs[i][0]} "${x}" vs ${devs[j][0]} "${y}"`);
    print({ ok: !errs.length, errors: errs }); process.exit(errs.length ? 1 : 0);
  }

  case 'snapshot': { // snapshot <run> <name> --cwd d : baseline git-ignored files BEFORE an agent runs
    const cwd = opt.cwd || '.', top = gitOut(cwd, 'rev-parse', '--show-toplevel')[0];
    const ignored = ignoredEntries(cwd, top, (opt.tolerate || '').split(',').filter(Boolean));
    append(a1, 'manager', 'snapshot', a2, { name: a2, ignored }); console.log(`snapshot ${a2}: ${Object.keys(ignored).length} ignored entries`); break;
  }

  case 'scope': { // scope <run> --dev n | --qa | --only a,b   [--cwd d] [--base ref] [--snapshot name] [--tolerate dirs]
    const cwd = opt.cwd || '.', base = opt.base || 'HEAD';
    const tol = (opt.tolerate || '').split(',').filter(Boolean);
    const snap = opt.snapshot ? readLedger(a1).filter((e) => e.event === 'snapshot' && e.extra.name === opt.snapshot).pop()?.extra.ignored : null;
    if (opt.snapshot && !snap) die(`no snapshot named ${opt.snapshot}`);
    const { top, files, ignoredChanged, baselined } = changedFiles(cwd, base, snap, tol);
    const rr = runRel(top, a1);
    let allow = [];
    const bookkeeping = rr ? [rr + 'ledger.jsonl', rr + 'events.md'] : [];
    if (opt.dev) {
      const d = loadOwnership(a1).devs?.[opt.dev]; if (!d) die(`unknown dev ${opt.dev}`);
      allow = [...d.allow, ...(d.report && rr ? [d.report] : []), ...bookkeeping];
    } else if ('qa' in opt) allow = [...(loadOwnership(a1).qa?.allow || []), ...(rr ? [rr + 'qa-report.md', rr + 'evidence/'] : []), ...bookkeeping];
    else if (opt.only) allow = [...opt.only.split(','), ...bookkeeping];
    else die('need --dev <name>, --qa or --only a,b');
    const violations = files.filter((f) => !allow.some((e) => matches(f, e)));
    const warnings = baselined ? [] : (ignoredChanged.length ? ['git-ignored files were checked WITHOUT a baseline snapshot: pre-existing ignored files count as changes. Run `snapshot` before the agent runs and pass --snapshot.'] : []);
    print({ ok: !violations.length, changed: files, violations, ignored_checked: true, baselined, warnings }); process.exit(violations.length ? 1 : 0);
  }

  case 'deps': { // deps <run> --cwd dir [--base ref]
    const o = loadOwnership(a1), cwd = opt.cwd || '.', base = opt.base || 'HEAD';
    const contracts = fs.existsSync(path.join(a1, '02-contracts.md')) ? fs.readFileSync(path.join(a1, '02-contracts.md'), 'utf8') : '';
    const owner = (f) => Object.entries(o.devs).find(([, d]) => d.allow.some((e) => matches(f, e)))?.[0];
    const exts = ['', '.ts', '.tsx', '.js', '.mjs', '.json', '/index.ts', '/index.js'];
    const { top, files } = changedFiles(cwd, base, null);
    const edges = [], unlisted = [];
    for (const f of files.filter((x) => /\.(ts|tsx|js|mjs|jsx)$/.test(x) && fs.existsSync(path.join(top, x)))) {
      const me = owner(f); if (!me) continue;
      const src = fs.readFileSync(path.join(top, f), 'utf8');
      for (const m of src.matchAll(/(?:from\s+|import\(\s*|require\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const target = exts.map((x) => path.normalize(path.join(path.dirname(f), m[1] + x))).find((t) => fs.existsSync(path.join(top, t)) && fs.statSync(path.join(top, t)).isFile());
        const them = target && owner(target);
        if (them && them !== me) { const e = { from: f, owner: me, imports: target, ownedBy: them }; edges.push(e); if (!contracts.includes(target)) unlisted.push(e); }
      }
    }
    print({ ok: !unlisted.length, cross_dev_edges: edges, unlisted_in_contracts: unlisted, note: 'heuristic: static relative imports in ts/js only; does not prove logical consistency' });
    process.exit(unlisted.length ? 1 : 0);
  }

  case 'preflight': {
    const cwd = opt.cwd || '.', findings = [];
    const local = /^(localhost|127\.\d+\.\d+\.\d+|::1|0\.0\.0\.0|host\.docker\.internal|[a-z0-9-]+)$/i;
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
    print({ ok: !findings.length, findings, note: 'heuristic only. NOT a sandbox: run agents in a container or VM with no production credentials and no route to production.' });
    process.exit(findings.length ? 1 : 0);
  }

  case 'tally': { // tally <run> --stage plan|package --round N --plan <file> [--root dir] [--anchor h]
    const r = tally(a1, opt.stage, Number(opt.round), opt.plan, opt.root || '.', opt.anchor);
    print(r); process.exit(r.result === 'APPROVED' ? 0 : r.result === 'INCOMPLETE' ? 2 : 1);
  }
  case 'gate': { const r = gate(a1, opt.plan, opt.stage, opt.anchor); print(r); process.exit(r.gate === 'PROCEED' ? 0 : 1); }

  default:
    die('commands: hash subject log seal head verify-ledger issue-tokens president-keygen president-sign president-register challenge start override reduced-team start-check ownership snapshot scope deps preflight tally gate');
}
