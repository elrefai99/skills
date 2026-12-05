#!/usr/bin/env python3
"""Authority enforcement helper. Zero dependencies. Python >= 3.8.
Deterministic checks the Manager runs instead of trusting anyone's prose.
Run `authority.py help` for the command list.
"""
import base64
import hashlib
import json
import os
import posixpath
import re
import subprocess
import sys
from datetime import datetime, timezone

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except Exception:
        pass

ROLES = {"architecture": "ARCH", "code-quality": "CODE", "security": "SEC", "feasibility": "FEAS"}
STAGES = ["plan", "package"]
DECISIONS = ["APPROVE", "REQUEST_REVISION", "REJECT"]
CLASSES = ["VERIFIED_FACT", "UNVERIFIED_ASSUMPTION", "TECHNICAL_OPINION", "RECOMMENDATION", "RISK"]
DEADLOCK_STREAK = 3
PRES_EVENTS = ["president-start", "presidential-override", "reduced-team-authorized"]
RESERVED = ["seal", "tally", "tokens-issued", "snapshot", "president-key", *PRES_EVENTS]
TOLERATED_IGNORED = ["node_modules/", "dist/", "build/", "coverage/", ".next/", ".turbo/", "__pycache__/", ".git/", ".venv/", "venv/"]

opt = {}


def sha(b):
    if isinstance(b, str):
        b = b.encode("utf-8")
    return hashlib.sha256(b).hexdigest()


def dumps(o):
    return json.dumps(o, separators=(",", ":"), ensure_ascii=False)


def out(o):
    print(json.dumps(o, indent=2, ensure_ascii=False))


def die(m, c=2):
    print(m, file=sys.stderr)
    sys.exit(c)


def run_id(run):
    return os.path.basename(os.path.abspath(run))


def read_text(p):
    with open(p, "r", encoding="utf-8") as f:
        return f.read()


def hash_path(p):
    if not p or not os.path.exists(p):
        die(f"not found: {p}")
    if os.path.isdir(p):
        files = []
        for root, _, names in os.walk(p):
            for n in names:
                files.append(os.path.relpath(os.path.join(root, n), p).replace(os.sep, "/"))
        files.sort()
        parts = []
        for f in files:
            with open(os.path.join(p, f), "rb") as fh:
                parts.append(f + ":" + sha(fh.read()))
        return sha("\n".join(parts))
    with open(p, "rb") as fh:
        return sha(fh.read())


# ---------- Ed25519 (RFC 8032 reference, pure Python, no dependencies) ----------
_P = 2**255 - 19
_Q = 2**252 + 27742317777372353535851937790883648493
_D = -121665 * pow(121666, _P - 2, _P) % _P
_SQRT_M1 = pow(2, (_P - 1) // 4, _P)


def _inv(x):
    return pow(x, _P - 2, _P)


def _recover_x(y, sign):
    if y >= _P:
        return None
    x2 = (y * y - 1) * _inv(_D * y * y + 1) % _P
    if x2 == 0:
        return None if sign else 0
    x = pow(x2, (_P + 3) // 8, _P)
    if (x * x - x2) % _P != 0:
        x = x * _SQRT_M1 % _P
    if (x * x - x2) % _P != 0:
        return None
    if (x & 1) != sign:
        x = _P - x
    return x


_GY = 4 * _inv(5) % _P
_GX = _recover_x(_GY, 0)
_G = (_GX, _GY, 1, _GX * _GY % _P)


def _add(P, Q):
    A = (P[1] - P[0]) * (Q[1] - Q[0]) % _P
    B = (P[1] + P[0]) * (Q[1] + Q[0]) % _P
    C = 2 * P[3] * Q[3] * _D % _P
    D = 2 * P[2] * Q[2] % _P
    E, F, G, H = B - A, D - C, D + C, B + A
    return (E * F % _P, G * H % _P, F * G % _P, E * H % _P)


def _mul(s, P):
    Q = (0, 1, 1, 0)
    while s > 0:
        if s & 1:
            Q = _add(Q, P)
        P = _add(P, P)
        s >>= 1
    return Q


def _eq(P, Q):
    return (P[0] * Q[2] - Q[0] * P[2]) % _P == 0 and (P[1] * Q[2] - Q[1] * P[2]) % _P == 0


def _compress(P):
    zi = _inv(P[2])
    x, y = P[0] * zi % _P, P[1] * zi % _P
    return int.to_bytes(y | ((x & 1) << 255), 32, "little")


def _decompress(s):
    if len(s) != 32:
        return None
    y = int.from_bytes(s, "little")
    sign = y >> 255
    y &= (1 << 255) - 1
    x = _recover_x(y, sign)
    if x is None:
        return None
    return (x, y, 1, x * y % _P)


def _h512q(s):
    return int.from_bytes(hashlib.sha512(s).digest(), "little") % _Q


def _expand(seed):
    h = hashlib.sha512(seed).digest()
    a = int.from_bytes(h[:32], "little")
    a &= (1 << 254) - 8
    a |= 1 << 254
    return a, h[32:]


def ed_public(seed):
    a, _ = _expand(seed)
    return _compress(_mul(a, _G))


def ed_sign(seed, msg):
    a, prefix = _expand(seed)
    A = _compress(_mul(a, _G))
    r = _h512q(prefix + msg)
    Rs = _compress(_mul(r, _G))
    h = _h512q(Rs + A + msg)
    s = (r + h * a) % _Q
    return Rs + int.to_bytes(s, 32, "little")


def ed_verify(pub, msg, sig):
    if len(pub) != 32 or len(sig) != 64:
        return False
    A = _decompress(pub)
    if A is None:
        return False
    Rs = sig[:32]
    R = _decompress(Rs)
    if R is None:
        return False
    s = int.from_bytes(sig[32:], "little")
    if s >= _Q:
        return False
    h = _h512q(Rs + pub + msg)
    return _eq(_mul(s, _G), _add(R, _mul(h, A)))


_PRIV_PREFIX = bytes.fromhex("302e020100300506032b657004220420")
_PUB_PREFIX = bytes.fromhex("302a300506032b6570032100")


def _pem(label, der):
    b64 = base64.b64encode(der).decode()
    lines = [b64[i:i + 64] for i in range(0, len(b64), 64)]
    return f"-----BEGIN {label}-----\n" + "\n".join(lines) + f"\n-----END {label}-----\n"


def _unpem(pem):
    body = "".join(l for l in pem.strip().splitlines() if not l.startswith("-----"))
    return base64.b64decode(body)


def pub_from_pem(pem):
    der = _unpem(pem)
    if not der.startswith(_PUB_PREFIX) or len(der) != len(_PUB_PREFIX) + 32:
        raise ValueError("not an Ed25519 public key (SPKI PEM)")
    return der[len(_PUB_PREFIX):]


def priv_from_pem(pem):
    der = _unpem(pem)
    if not der.startswith(_PRIV_PREFIX) or len(der) != len(_PRIV_PREFIX) + 32:
        raise ValueError("not an Ed25519 private key (PKCS8 PEM)")
    return der[len(_PRIV_PREFIX):]


def fingerprint(pem):
    return sha(_PUB_PREFIX + pub_from_pem(pem))


def verify_sig(pem, msg, sig_b64):
    try:
        return ed_verify(pub_from_pem(pem), msg.encode("utf-8"), base64.b64decode(sig_b64))
    except Exception:
        return False


# ---------- approval subject ----------
def subject_hash(run, plan, stage):
    if stage not in STAGES:
        die(f"--stage must be one of {', '.join(STAGES)}")
    parts = [f"plan:{hash_path(plan)}"]
    if stage == "package":
        wos = sorted(f for f in os.listdir(run) if re.match(r"^wo-.*\.md$", f))
        base = ["01-plan.md", "02-contracts.md", "ownership.json"]
        for f in base:
            if not os.path.exists(os.path.join(run, f)):
                die(f"package stage needs {f} in {run}")
        if not wos:
            die("package stage needs at least one wo-*.md work order")
        for f in base + wos:
            parts.append(f"{f}:{hash_path(os.path.join(run, f))}")
    return sha("\n".join(parts))


# ---------- ledger ----------
def ledger_file(run):
    return os.path.join(run, "ledger.jsonl")


def read_ledger(run):
    if not os.path.exists(ledger_file(run)):
        return []
    return [json.loads(l) for l in read_text(ledger_file(run)).split("\n") if l.strip()]


def body(r):
    return {"ts": r["ts"], "agent": r["agent"], "event": r["event"], "detail": r["detail"], "extra": r["extra"], "prev": r["prev"]}


def append(run, agent, event, detail, extra=None):
    os.makedirs(run, exist_ok=True)
    extra = extra if extra is not None else {}
    l = read_ledger(run)
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{datetime.now(timezone.utc).microsecond // 1000:03d}Z"
    b = {"ts": ts, "agent": agent, "event": event, "detail": detail, "extra": extra, "prev": l[-1]["hash"] if l else "GENESIS"}
    rec = dict(b)
    rec["hash"] = sha(dumps(b))
    with open(ledger_file(run), "a", encoding="utf-8", newline="\n") as f:
        f.write(dumps(rec) + "\n")
    with open(os.path.join(run, "events.md"), "a", encoding="utf-8", newline="\n") as f:
        f.write(f"{ts} | {agent} | {event} | {detail}\n")
    return b


def head_of(run):
    l = read_ledger(run)
    return l[-1]["hash"] if l else "GENESIS"


def expected_message(run, e):
    rid = run_id(run)
    if e["event"] == "president-start":
        return f"start:{rid}:{e['detail']}:{e['extra']['head']}"
    if e["event"] == "presidential-override":
        return f"override:{rid}:{e['extra']['stage']}:{e['extra']['subject']}:{e['detail']}"
    if e["event"] == "reduced-team-authorized":
        return f"reduced-team:{rid}:{e['detail']}"
    return ""


def verify_ledger(run, anchor=None):
    l = read_ledger(run)
    prev = "GENESIS"
    seen = {"GENESIS"}
    pem = None
    for i, e in enumerate(l):
        if e["prev"] != prev or sha(dumps(body(e))) != e["hash"]:
            return {"ok": False, "error": f"ledger broken at entry {i + 1}"}
        if e["event"] == "president-key":
            if pem:
                return {"ok": False, "error": f"second president-key at entry {i + 1}"}
            pem = e["extra"]["pem"]
        if e["event"] in PRES_EVENTS:
            if not pem:
                return {"ok": False, "error": f"entry {i + 1} ({e['event']}) precedes any registered President key"}
            if not verify_sig(pem, expected_message(run, e), e["extra"].get("sig", "")):
                return {"ok": False, "error": f"entry {i + 1} ({e['event']}) has an invalid President signature: forged or edited"}
            if e["event"] == "president-start" and e["extra"]["head"] not in seen:
                return {"ok": False, "error": f"entry {i + 1}: signed head is not an earlier ledger entry: history was rewritten"}
        seen.add(e["hash"])
        prev = e["hash"]
    if anchor and anchor not in seen:
        return {"ok": False, "error": "anchor hash not found in ledger: it was rewritten or truncated since the President recorded it"}
    for e in (x for x in l if x["event"] == "seal"):
        p = e["extra"]["path"]
        if not os.path.exists(p):
            return {"ok": False, "error": f"sealed file missing: {p}"}
        if hash_path(p) != e["extra"]["sha256"]:
            return {"ok": False, "error": f"sealed file modified after seal: {p}"}
    fp = fingerprint(pem) if pem else None
    want = opt.get("president-fp")
    if want and fp != want:
        return {"ok": False, "error": f"registered President key {fp} does not match the fingerprint you supplied: the ledger was rebuilt with another key"}
    return {"ok": True, "entries": len(l), "president_key": fp}


# ---------- path rules ----------
def valid_entry(e, allow_suffix):
    if not e or e.startswith("/") or ".." in e or "\\" in e:
        return False
    if e.startswith("*"):
        return allow_suffix and "*" not in e[1:] and len(e) > 1
    return "*" not in e


def matches(f, entry):
    if entry.startswith("*"):
        return f.endswith(entry[1:])
    if entry.endswith("/"):
        return f.startswith(entry)
    return f == entry


def overlap(a, b):
    return a == b or (a.endswith("/") and b.startswith(a)) or (b.endswith("/") and a.startswith(b))


def load_ownership(run):
    f = os.path.join(run, "ownership.json")
    if not os.path.exists(f):
        die(f"missing {f}")
    return json.loads(read_text(f))


# ---------- change detection ----------
def git_out(cwd, *a):
    r = subprocess.run(["git", "-C", cwd, *a], capture_output=True, text=True, encoding="utf-8", check=True)
    return [l for l in r.stdout.split("\n") if l]


def mtime_ns(p):
    try:
        return os.stat(p).st_mtime_ns
    except OSError:
        return 0


def ignored_entries(cwd, top, extra):
    tol = TOLERATED_IGNORED + list(extra)
    res = {}
    for p in git_out(cwd, "ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "--full-name"):
        if any(p.startswith(t) or ("/" + t) in p for t in tol):
            continue
        res[p] = mtime_ns(os.path.join(top, p))
    return res


def changed_files(cwd, base, snapshot, extra=()):
    top = git_out(cwd, "rev-parse", "--show-toplevel")[0]
    files = set(git_out(cwd, "diff", "--name-only", base)) | set(git_out(cwd, "ls-files", "--others", "--exclude-standard", "--full-name"))
    ign = ignored_entries(cwd, top, extra)
    ignored_changed = []
    for p, m in ign.items():
        if snapshot is None or p not in snapshot or snapshot[p] != m:
            files.add(p)
            ignored_changed.append(p)
    return top, sorted(files), ignored_changed, snapshot is not None


def run_rel(top, run):
    r = os.path.relpath(os.path.abspath(run), top).replace(os.sep, "/")
    return None if r.startswith("..") else r + "/"


# ---------- ballots ----------
def parse_ballot(text):
    def get(k):
        m = re.search(r"^" + k + r":[ \t]*(.*)$", text, re.M | re.I)
        return m.group(1).strip() if m else ""

    objections = []
    for l in text.split("\n"):
        if not re.match(r"^OBJECTION:", l, re.I):
            continue
        parts = [s.strip() for s in re.sub(r"^OBJECTION:\s*", "", l, flags=re.I).split("|")]
        rw_idx = next((i for i, p in enumerate(parts) if i >= 4 and re.match(r"^resolve_when:", p, re.I)), -1)
        rw = re.sub(r"^resolve_when:\s*", "", parts[rw_idx], flags=re.I) if rw_idx >= 0 else ""
        end = rw_idx if rw_idx >= 0 else None
        objections.append({
            "id": parts[0],
            "severity": (parts[1] if len(parts) > 1 else "").lower(),
            "type": (parts[2] if len(parts) > 2 else "").lower(),
            "status": (parts[3] if len(parts) > 3 else "").lower(),
            "text": " | ".join(parts[4:end]),
            "resolveWhen": rw,
        })
    try:
        rnd = int(get("ROUND"))
    except ValueError:
        rnd = -1
    return {
        "role": get("ROLE").lower(), "stage": get("STAGE").lower(), "token": get("ROLE_TOKEN"),
        "failure": get("FAILURE_SCENARIO"), "round": rnd, "subject": get("SUBJECT_SHA256").lower(),
        "decision": get("DECISION").upper(), "justification": get("JUSTIFICATION"),
        "cls": get("EVIDENCE_CLASSIFICATION").upper(), "ref": get("EVIDENCE_REF"),
        "quote": re.sub(r'^["\u201c]|["\u201d]$', "", get("EVIDENCE_QUOTE")), "objections": objections,
    }


def _tok(s):
    return {w for w in re.sub(r"[^\w\s]", " ", s.lower()).split() if len(w) > 2}


def jaccard(a, b):
    x, y = _tok(a), _tok(b)
    if not x or not y:
        return 0
    i = len(x & y)
    return i / (len(x) + len(y) - i)


def norm(s):
    return re.sub(r"\s+", " ", s).strip()


def resolve_ref(ref, roots):
    f = ref.split("#")[0]
    for r in roots:
        p = os.path.abspath(os.path.join(r, f))
        if f and os.path.isfile(p):
            return p
    return None


def validate_ballot(b, role, stage, rnd, subject, roots, sealed, token_hash):
    errs = []
    if b["role"] != role:
        errs.append(f'ROLE "{b["role"]}" does not match file name "{role}"')
    if b["stage"] != stage:
        errs.append(f'STAGE "{b["stage"]}" != "{stage}"')
    if b["round"] != rnd:
        errs.append(f'ROUND {b["round"]} != {rnd}')
    if b["subject"] != subject:
        errs.append("STALE: SUBJECT_SHA256 does not match the current approval subject (a plan or package file changed)")
    if not token_hash:
        errs.append("no role tokens were issued for this stage/round (run issue-tokens before spawning reviewers)")
    elif not b["token"] or sha(b["token"]) != token_hash:
        errs.append("ROLE_TOKEN missing or wrong")
    if len(b["failure"]) < 20:
        errs.append("FAILURE_SCENARIO missing: even an APPROVE must state the strongest way this could fail")
    if b["decision"] not in DECISIONS:
        errs.append(f"DECISION must be one of {', '.join(DECISIONS)}")
    if not b["justification"]:
        errs.append("JUSTIFICATION missing")
    if b["cls"] not in CLASSES:
        errs.append("EVIDENCE_CLASSIFICATION missing or invalid")
    if not b["ref"] or not b["quote"]:
        errs.append("EVIDENCE_REF / EVIDENCE_QUOTE missing")
    else:
        p = resolve_ref(b["ref"], roots)
        if not p:
            errs.append(f"EVIDENCE_REF does not resolve to a file: {b['ref']}")
        elif norm(b["quote"]) not in norm(read_text(p)):
            errs.append("EVIDENCE_QUOTE not found verbatim in EVIDENCE_REF file (semantic correctness is still UNVERIFIED)")
    if not sealed:
        errs.append("ballot was not sealed (or modified after seal)")
    for o in b["objections"]:
        if not o["id"].startswith(ROLES[role] + "-"):
            errs.append(f"objection {o['id'] or '?'} must use the {ROLES[role]}- prefix")
        if o["severity"] not in ("critical", "major", "minor"):
            errs.append(f"objection {o['id']}: bad severity")
        if o["status"] not in ("open", "resolved"):
            errs.append(f"objection {o['id']}: status must be open|resolved")
        if o["status"] == "open" and not o["resolveWhen"]:
            errs.append(f"objection {o['id']}: non-actionable (no resolve_when), cannot block")
    open_ = [o for o in b["objections"] if o["status"] == "open"]
    if b["decision"] == "APPROVE" and any(o["severity"] != "minor" for o in open_):
        errs.append("APPROVE cannot carry open major/critical objections")
    if b["decision"] in ("REQUEST_REVISION", "REJECT") and not open_:
        errs.append(f"{b['decision']} requires at least one open, actionable objection")
    return errs


def tally(run, stage, rnd, plan_file, root, anchor):
    subject = subject_hash(run, plan_file, stage)
    roots = [root, run, os.path.dirname(os.path.abspath(plan_file))]
    ledger = read_ledger(run)
    seals = {os.path.abspath(e["extra"]["path"]): e["extra"]["sha256"] for e in ledger if e["event"] == "seal"}
    lv = verify_ledger(run, anchor)
    if not lv["ok"]:
        return {"result": "INCOMPLETE", "reason": lv["error"]}
    tok_ev = [e for e in ledger if e["event"] == "tokens-issued" and e["extra"]["stage"] == stage and e["extra"]["round"] == rnd]
    tok_ev = tok_ev[-1] if tok_ev else None
    by_role, problems, history, resolved_texts = {}, {}, {}, {}
    for r in range(1, rnd + 1):
        for role in ROLES:
            f = os.path.abspath(os.path.join(run, "shoura", stage, f"round-{r}", f"{role}.md"))
            if not os.path.exists(f):
                if r == rnd:
                    problems[role] = ["ballot missing"]
                continue
            b = parse_ballot(read_text(f))
            if r == rnd:
                th = tok_ev["extra"]["hashes"].get(role) if tok_ev else None
                errs = validate_ballot(b, role, stage, rnd, subject, roots, seals.get(f) == hash_path(f), th)
                for o in b["objections"]:
                    prior = [v for k, v in history.get(o["id"], {}).items() if k < r]
                    if o["status"] == "open" and any(p["status"] == "resolved" for p in prior):
                        errs.append(f"objection {o['id']} was resolved earlier and cannot be reopened: raise a new ID with new evidence")
                    if o["status"] == "open" and o["id"] not in history:
                        dup = next((t for t in resolved_texts.get(role, []) if jaccard(t, o["text"]) >= 0.7), None)
                        if dup:
                            errs.append(f'objection {o["id"]} re-raises a resolved objection (similarity >= 0.7): "{dup[:60]}"')
                if errs:
                    problems[role] = errs
                else:
                    by_role[role] = b
            for o in b["objections"]:
                history.setdefault(o["id"], {})[r] = {"status": o["status"], "severity": o["severity"], "type": o["type"], "text": o["text"]}
                if o["status"] == "resolved":
                    resolved_texts.setdefault(role, []).append(o["text"])
    if problems:
        return {"result": "INCOMPLETE", "stage": stage, "subject_sha256": subject, "problems": problems,
                "next": "retry each failing reviewer once, then escalate to the President"}
    open_ = []
    for oid, h in history.items():
        streak, last = 0, None
        for r in range(1, rnd + 1):
            if r in h:
                last = h[r]
            if last and last["status"] == "open":
                streak += 1
            else:
                streak = 0
        if last and last["status"] == "open":
            open_.append({"id": oid, "severity": last["severity"], "type": last["type"], "streak": streak, "text": last["text"]})
    decisions = {k: v["decision"] for k, v in by_role.items()}
    blockers = [o for o in open_ if o["severity"] == "critical" or (o["type"] in ("security", "data-loss") and o["severity"] != "minor")]
    all_approve = all(d == "APPROVE" for d in decisions.values())
    if all_approve:
        result = "APPROVED"
    elif "REJECT" in decisions.values():
        result = "REJECTED"
    else:
        result = "REVISION_REQUIRED"
    if all_approve and blockers:
        result = "BLOCKED_OPEN_CRITICAL"
    deadlock = [] if result == "APPROVED" else [o["id"] for o in open_ if o["streak"] >= DEADLOCK_STREAK]
    if result == "APPROVED":
        nxt = "gate -> President signed start"
    elif deadlock:
        nxt = f"ESCALATE_TO_PRESIDENT: deadlock, same objection open for {DEADLOCK_STREAK}+ rounds"
    elif result == "REJECTED":
        nxt = "STOP: no execution without a signed Presidential Override"
    else:
        nxt = "return the plan/package + open objections to the planning side (Congress), then re-review"
    append(run, "manager", "tally", f"{stage} round {rnd}: {result}", {"stage": stage, "subject": subject, "round": rnd, "result": result})
    return {"result": result, "stage": stage, "subject_sha256": subject, "round": rnd, "decisions": decisions,
            "open_objections": open_, "deadlock": deadlock, "next": nxt}


def gate(run, plan, stage, anchor):
    lv = verify_ledger(run, anchor)
    if not lv["ok"]:
        return {"gate": "BLOCKED", "reason": lv["error"]}
    subject = subject_hash(run, plan, stage)
    l = read_ledger(run)
    idxs = [i for i, e in enumerate(l) if e["event"] == "tally" and e["extra"]["stage"] == stage and e["extra"]["subject"] == subject]
    if not idxs:
        return {"gate": "BLOCKED", "reason": f"no tally for the current {stage} subject hash: a plan/package file changed, or it was never reviewed"}
    idx = idxs[-1]
    if l[idx]["extra"]["result"] == "APPROVED":
        return {"gate": "PROCEED", "via": "shoura-4/4", "stage": stage, "subject_sha256": subject}
    if any(e["event"] == "presidential-override" and e["extra"]["stage"] == stage and e["extra"]["subject"] == subject for e in l[idx + 1:]):
        return {"gate": "PROCEED", "via": "signed-presidential-override", "stage": stage, "subject_sha256": subject}
    return {"gate": "BLOCKED", "reason": f"latest {stage} tally is {l[idx]['extra']['result']}"}


# ---------- commands ----------
def parse_args(argv):
    pos, o = [], {}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a.startswith("--"):
            k = a[2:]
            nxt = argv[i + 1] if i + 1 < len(argv) else None
            if nxt is None or nxt.startswith("--"):
                o[k] = True
            else:
                o[k] = nxt
                i += 1
        else:
            pos.append(a)
        i += 1
    return pos, o


def need_key(run):
    e = next((x for x in read_ledger(run) if x["event"] == "president-key"), None)
    if not e:
        die("no President key registered: run president-register first")
    return e["extra"]["pem"]


def split_csv(v):
    return [x for x in (v if isinstance(v, str) else "").split(",") if x]


def main():
    global opt
    pos, opt = parse_args(sys.argv[1:])
    pos += [None] * 4
    cmd, a1, a2, a3 = pos[0], pos[1], pos[2], pos[3]
    n = len([p for p in pos if p is not None])

    if cmd == "hash":
        print(hash_path(a1))

    elif cmd == "subject":
        print(subject_hash(a1, opt.get("plan"), opt.get("stage")))

    elif cmd == "log":
        ev = pos[3]
        if ev in RESERVED:
            die(f'"{ev}" is a reserved event written only by its own command')
        append(a1, a2, ev, " ".join(p for p in pos[4:] if p is not None))
        print("logged")

    elif cmd == "seal":
        p = os.path.abspath(a2)
        if any(e["event"] == "seal" and os.path.abspath(e["extra"]["path"]) == p for e in read_ledger(a1)):
            die(f"already sealed: {a2} (seals are immutable)")
        append(a1, "manager", "seal", a2, {"path": p, "sha256": hash_path(p)})
        print("sealed")

    elif cmd == "head":
        print(head_of(a1))

    elif cmd == "verify-ledger":
        r = verify_ledger(a1, opt.get("anchor"))
        out(r)
        sys.exit(0 if r["ok"] else 1)

    elif cmd == "issue-tokens":
        rnd, stage = int(opt.get("round")), opt.get("stage")
        if stage not in STAGES:
            die("--stage plan|package")
        if any(e["event"] == "tokens-issued" and e["extra"]["stage"] == stage and e["extra"]["round"] == rnd for e in read_ledger(a1)):
            die(f"tokens already issued for {stage} round {rnd}")
        tokens = {r: os.urandom(16).hex() for r in ROLES}
        hashes = {r: sha(t) for r, t in tokens.items()}
        append(a1, "manager", "tokens-issued", f"{stage} round {rnd}", {"stage": stage, "round": rnd, "hashes": hashes})
        out(tokens)

    elif cmd == "president-keygen":
        d = opt.get("out") if isinstance(opt.get("out"), str) else "."
        os.makedirs(d, exist_ok=True)
        seed = os.urandom(32)
        priv_path = os.path.join(d, "president.key.pem")
        fd = os.open(priv_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(_pem("PRIVATE KEY", _PRIV_PREFIX + seed))
        pub_pem = _pem("PUBLIC KEY", _PUB_PREFIX + ed_public(seed))
        with open(os.path.join(d, "president.pub.pem"), "w", encoding="utf-8", newline="\n") as f:
            f.write(pub_pem)
        print("fingerprint " + fingerprint(pub_pem) + "\nKeep president.key.pem private. Never give it to an agent.")

    elif cmd == "president-sign":
        seed = priv_from_pem(read_text(opt["key"]))
        print(base64.b64encode(ed_sign(seed, opt["message"].encode("utf-8"))).decode())

    elif cmd == "president-register":
        if any(e["event"] == "president-key" for e in read_ledger(a1)):
            die("President key already registered for this run")
        pem = read_text(opt["pub"])
        fp = fingerprint(pem)
        append(a1, "manager", "president-key", fp, {"pem": pem})
        print(f"registered, fingerprint {fp} (President: confirm it matches yours)")

    elif cmd == "challenge":
        rid = run_id(a1)
        if a2 == "start":
            print(f"start:{rid}:{a3}:{head_of(a1)}")
        elif a2 == "override":
            print(f"override:{rid}:{opt.get('stage')}:{subject_hash(a1, opt.get('plan'), opt.get('stage'))}:{opt.get('statement')}")
        elif a2 == "reduced-team":
            print(f"reduced-team:{rid}:{a3}")
        else:
            die("challenge <run> start <phase> | override --stage --plan --statement | reduced-team <n>")

    elif cmd == "start":
        e = {"event": "president-start", "detail": a2, "extra": {"head": opt.get("head")}}
        if not verify_sig(need_key(a1), expected_message(a1, e), opt.get("sig") or ""):
            die("invalid President signature")
        if opt.get("head") != "GENESIS" and not any(x["hash"] == opt.get("head") for x in read_ledger(a1)):
            die("signed head is not in the ledger")
        append(a1, "president", "president-start", a2, {"head": opt.get("head"), "sig": opt.get("sig")})
        print("start recorded")

    elif cmd == "override":
        subject = subject_hash(a1, opt.get("plan"), opt.get("stage"))
        e = {"event": "presidential-override", "detail": opt.get("statement"), "extra": {"stage": opt.get("stage"), "subject": subject}}
        if not verify_sig(need_key(a1), expected_message(a1, e), opt.get("sig") or ""):
            die("invalid President signature (the signed message must name the current subject hash and the exact statement)")
        append(a1, "president", "presidential-override", opt.get("statement"), {"stage": opt.get("stage"), "subject": subject, "sig": opt.get("sig")})
        print("override recorded")

    elif cmd == "reduced-team":
        e = {"event": "reduced-team-authorized", "detail": a2, "extra": {}}
        if not verify_sig(need_key(a1), expected_message(a1, e), opt.get("sig") or ""):
            die("invalid President signature")
        append(a1, "president", "reduced-team-authorized", a2, {"sig": opt.get("sig")})
        print("recorded")

    elif cmd == "start-check":
        lv = verify_ledger(a1, opt.get("anchor"))
        ok = lv["ok"] and any(e["event"] == "president-start" and e["detail"] == a2 for e in read_ledger(a1))
        out({"started": ok, "phase": a2, "ledger": "ok" if lv["ok"] else lv["error"]})
        sys.exit(0 if ok else 1)

    elif cmd == "ownership":
        lv = verify_ledger(a1)
        o = load_ownership(a1)
        errs = [] if lv["ok"] else [lv["error"]]
        devs = list((o.get("devs") or {}).items())
        if not devs or len(devs) > 4:
            errs.append("need 1-4 devs")
        if len(devs) < 4 and not any(e["event"] == "reduced-team-authorized" for e in read_ledger(a1)):
            errs.append("fewer than 4 devs requires a signed reduced-team authorization from the President")
        for name, d in devs:
            if not d.get("allow"):
                errs.append(f"{name}: empty allowlist")
            for e in d.get("allow", []):
                if not valid_entry(e, False):
                    errs.append(f'{name}: invalid entry "{e}"')
            if d.get("report") and not valid_entry(d["report"], False):
                errs.append(f"{name}: invalid report path")
        for e in (o.get("qa") or {}).get("allow", []):
            if not valid_entry(e, True):
                errs.append(f'qa: invalid entry "{e}"')
        for i in range(len(devs)):
            for j in range(i + 1, len(devs)):
                for x in devs[i][1].get("allow", []):
                    for y in devs[j][1].get("allow", []):
                        if overlap(x, y):
                            errs.append(f'OVERLAP: {devs[i][0]} "{x}" vs {devs[j][0]} "{y}"')
        out({"ok": not errs, "errors": errs})
        sys.exit(1 if errs else 0)

    elif cmd == "snapshot":
        cwd = opt.get("cwd") or "."
        top = git_out(cwd, "rev-parse", "--show-toplevel")[0]
        ignored = ignored_entries(cwd, top, split_csv(opt.get("tolerate")))
        append(a1, "manager", "snapshot", a2, {"name": a2, "ignored": ignored})
        print(f"snapshot {a2}: {len(ignored)} ignored entries")

    elif cmd == "scope":
        cwd = opt.get("cwd") or "."
        base = opt.get("base") or "HEAD"
        tol = split_csv(opt.get("tolerate"))
        snap = None
        if opt.get("snapshot"):
            evs = [e for e in read_ledger(a1) if e["event"] == "snapshot" and e["extra"]["name"] == opt["snapshot"]]
            if not evs:
                die(f"no snapshot named {opt['snapshot']}")
            snap = evs[-1]["extra"]["ignored"]
        top, files, ignored_changed, baselined = changed_files(cwd, base, snap, tol)
        rr = run_rel(top, a1)
        bookkeeping = [rr + "ledger.jsonl", rr + "events.md"] if rr else []
        if opt.get("dev"):
            d = (load_ownership(a1).get("devs") or {}).get(opt["dev"])
            if not d:
                die(f"unknown dev {opt['dev']}")
            allow = [*d["allow"], *([d["report"]] if d.get("report") and rr else []), *bookkeeping]
        elif "qa" in opt:
            allow = [*((load_ownership(a1).get("qa") or {}).get("allow", [])), *([rr + "qa-report.md", rr + "evidence/"] if rr else []), *bookkeeping]
        elif opt.get("only"):
            allow = [*opt["only"].split(","), *bookkeeping]
        else:
            die("need --dev <name>, --qa or --only a,b")
        violations = [f for f in files if not any(matches(f, e) for e in allow)]
        warnings = []
        if not baselined and ignored_changed:
            warnings.append("git-ignored files were checked WITHOUT a baseline snapshot: pre-existing ignored files count as changes. Run `snapshot` before the agent runs and pass --snapshot.")
        out({"ok": not violations, "changed": files, "violations": violations, "ignored_checked": True, "baselined": baselined, "warnings": warnings})
        sys.exit(1 if violations else 0)

    elif cmd == "deps":
        o = load_ownership(a1)
        cwd = opt.get("cwd") or "."
        base = opt.get("base") or "HEAD"
        cpath = os.path.join(a1, "02-contracts.md")
        contracts = read_text(cpath) if os.path.exists(cpath) else ""

        def owner(f):
            for name, d in o["devs"].items():
                if any(matches(f, e) for e in d["allow"]):
                    return name
            return None

        exts = ["", ".ts", ".tsx", ".js", ".mjs", ".json", "/index.ts", "/index.js"]
        top, files, _, _ = changed_files(cwd, base, None)
        edges, unlisted = [], []
        rx = re.compile(r"""(?:from\s+|import\(\s*|require\(\s*)['"](\.{1,2}/[^'"]+)['"]""")
        for f in (x for x in files if re.search(r"\.(ts|tsx|js|mjs|jsx)$", x) and os.path.exists(os.path.join(top, x))):
            me = owner(f)
            if not me:
                continue
            src = read_text(os.path.join(top, f))
            for m in rx.finditer(src):
                target = next((t for t in (posixpath.normpath(posixpath.join(posixpath.dirname(f), m.group(1) + x)) for x in exts)
                               if os.path.isfile(os.path.join(top, t))), None)
                them = owner(target) if target else None
                if them and them != me:
                    e = {"from": f, "owner": me, "imports": target, "ownedBy": them}
                    edges.append(e)
                    if target not in contracts:
                        unlisted.append(e)
        out({"ok": not unlisted, "cross_dev_edges": edges, "unlisted_in_contracts": unlisted,
             "note": "heuristic: static relative imports in ts/js only; does not prove logical consistency"})
        sys.exit(1 if unlisted else 0)

    elif cmd == "preflight":
        cwd = opt.get("cwd") or "."
        findings = []
        local = re.compile(r"^(localhost|127\.\d+\.\d+\.\d+|::1|0\.0\.0\.0|host\.docker\.internal|[a-z0-9-]+)$", re.I)

        def check(src, k, v):
            if re.match(r"^AWS_(ACCESS_KEY_ID|SECRET_ACCESS_KEY|SESSION_TOKEN)$", k) and v and not re.match(r"^(test|local|dummy|fake)", v, re.I):
                findings.append(f"{src}: {k} looks like a real AWS credential")
            if re.search(r"(DATABASE|DB|MONGO|REDIS|POSTGRES|MYSQL|PG).*(URL|URI|HOST|DSN)", k, re.I) and v:
                m = re.search(r"@([^/:?]+)", v) or re.search(r"//([^/:?]+)", v)
                h = m.group(1) if m else v
                if not local.match(h) or re.search(r"(prod|production|rds\.amazonaws|atlas|mongodb\.net|azure|supabase|neon\.tech)", v, re.I):
                    findings.append(f'{src}: {k} points to "{h}", not a local/test database')

        for k, v in os.environ.items():
            check("process.env", k, v)
        for f in (x for x in os.listdir(cwd) if re.match(r"^\.env", x) and not re.search(r"example|sample|template", x)):
            fp = os.path.join(cwd, f)
            if not os.path.isfile(fp):
                continue
            for l in read_text(fp).split("\n"):
                m = re.match(r"""^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*['"]?([^'"#\s]*)""", l)
                if m:
                    check(f, m.group(1), m.group(2))
        out({"ok": not findings, "findings": findings,
             "note": "heuristic only. NOT a sandbox: run agents in a container or VM with no production credentials and no route to production."})
        sys.exit(1 if findings else 0)

    elif cmd == "tally":
        r = tally(a1, opt.get("stage"), int(opt.get("round")), opt.get("plan"), opt.get("root") if isinstance(opt.get("root"), str) else ".", opt.get("anchor"))
        out(r)
        sys.exit(0 if r["result"] == "APPROVED" else 2 if r["result"] == "INCOMPLETE" else 1)

    elif cmd == "gate":
        r = gate(a1, opt.get("plan"), opt.get("stage"), opt.get("anchor"))
        out(r)
        sys.exit(0 if r["gate"] == "PROCEED" else 1)

    else:
        die("commands: hash subject log seal head verify-ledger issue-tokens president-keygen president-sign president-register "
            "challenge start override reduced-team start-check ownership snapshot scope deps preflight tally gate")


if __name__ == "__main__":
    main()
