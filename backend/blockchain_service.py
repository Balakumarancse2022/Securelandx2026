"""
Private permissioned blockchain — manual SHA-256 chain (no external chain libraries).
Persists to SQLite alongside the existing `instance/securelandx.db` database file.
"""
from __future__ import annotations

import hashlib
import json
import os
import secrets
import sqlite3
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

_BACKEND_ROOT = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(_BACKEND_ROOT, "instance", "securelandx.db")

# Default Node Authentication (Blockchain Explorer) — override via env in production
DEFAULT_EXPLORER_ADMIN_EMAIL = os.environ.get("SLX_EXPLORER_ADMIN_EMAIL", "admin@securelandx.local").strip().lower()
DEFAULT_EXPLORER_ADMIN_PASSWORD = os.environ.get("SLX_EXPLORER_ADMIN_PASSWORD", "admin123")
DEFAULT_EXPLORER_ADMIN_NODE_ID = "ND-SLX-ADMIN-DEFAULT"

# --- hashing (explicit SHA-256) ---


def sha256_hex(data: str) -> str:
    return hashlib.sha256(data.encode("utf-8")).hexdigest()


def _iso_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _conn() -> sqlite3.Connection:
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    return c


def init_blockchain_tables() -> None:
    with _conn() as c:
        c.executescript(
            """
            CREATE TABLE IF NOT EXISTS slx_nodes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                node_id TEXT NOT NULL UNIQUE,
                portal_access TEXT NOT NULL,
                authorized_person_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                mobile TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_slx_nodes_email ON slx_nodes(email);

            CREATE TABLE IF NOT EXISTS slx_node_sessions (
                token TEXT PRIMARY KEY,
                node_id TEXT NOT NULL,
                expires_at REAL NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(node_id) REFERENCES slx_nodes(node_id)
            );

            CREATE TABLE IF NOT EXISTS slx_access_requests (
                track_id TEXT PRIMARY KEY,
                node_id TEXT NOT NULL,
                workflow_status TEXT NOT NULL,
                sync_enabled INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY(node_id) REFERENCES slx_nodes(node_id)
            );

            CREATE TABLE IF NOT EXISTS slx_blocks (
                block_index INTEGER PRIMARY KEY,
                timestamp TEXT NOT NULL,
                data_json TEXT NOT NULL,
                nonce INTEGER NOT NULL,
                previous_hash TEXT NOT NULL,
                block_hash TEXT NOT NULL UNIQUE
            );

            CREATE TABLE IF NOT EXISTS slx_chain_transactions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tx_type TEXT NOT NULL,
                summary TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                block_index INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(block_index) REFERENCES slx_blocks(block_index)
            );

            """
        )
        # genesis block if empty
        cur = c.execute("SELECT COUNT(*) FROM slx_blocks")
        if cur.fetchone()[0] == 0:
            genesis_prev = "0" * 64
            ts = _iso_now()
            data = {"type": "GENESIS", "network": "SecureLandX-Permissioned"}
            payload = json.dumps(data, sort_keys=True, separators=(",", ":"))
            nonce = 0
            block_index = 0
            h = _compute_block_hash(block_index, ts, payload, nonce, genesis_prev)
            c.execute(
                "INSERT INTO slx_blocks (block_index, timestamp, data_json, nonce, previous_hash, block_hash) VALUES (?,?,?,?,?,?)",
                (block_index, ts, payload, nonce, genesis_prev, h),
            )
            c.execute(
                "INSERT INTO slx_chain_transactions (tx_type, summary, payload_json, block_index, created_at) VALUES (?,?,?,?,?)",
                ("GENESIS", "Genesis block — permissioned chain initialized", payload, block_index, ts),
            )


def _compute_block_hash(
    block_index: int, timestamp: str, data_json: str, nonce: int, previous_hash: str
) -> str:
    s = f"{block_index}|{timestamp}|{data_json}|{nonce}|{previous_hash}"
    return sha256_hex(s)


def _next_block_index_and_prev() -> Tuple[int, str]:
    with _conn() as c:
        row = c.execute(
            "SELECT block_index, block_hash FROM slx_blocks ORDER BY block_index DESC LIMIT 1"
        ).fetchone()
        if not row:
            return 0, "0" * 64
        return int(row["block_index"]) + 1, str(row["block_hash"])


def append_chain_transaction(tx_type: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """
    Seal one logical transaction into a new block (permissioned validator model).
    Uses SHA-256 over index|timestamp|canonical_json|nonce|previous_hash.
    """
    init_blockchain_tables()
    payload = dict(payload)
    payload.setdefault("tx_type", tx_type)
    payload.setdefault("sealed_at", _iso_now())
    data_json = json.dumps(payload, sort_keys=True, default=str, separators=(",", ":"))
    summary = str(payload.get("summary") or payload.get("title") or tx_type)[:500]

    idx, prev = _next_block_index_and_prev()
    ts = _iso_now()
    nonce = secrets.randbelow(1_000_000_000)
    block_hash = _compute_block_hash(idx, ts, data_json, nonce, prev)

    with _conn() as c:
        c.execute(
            "INSERT INTO slx_blocks (block_index, timestamp, data_json, nonce, previous_hash, block_hash) VALUES (?,?,?,?,?,?)",
            (idx, ts, data_json, nonce, prev, block_hash),
        )
        c.execute(
            "INSERT INTO slx_chain_transactions (tx_type, summary, payload_json, block_index, created_at) VALUES (?,?,?,?,?)",
            (tx_type, summary, data_json, idx, ts),
        )

    return {
        "block_index": idx,
        "timestamp": ts,
        "nonce": nonce,
        "previous_hash": prev,
        "hash": block_hash,
        "data": payload,
    }


def get_chain_blocks(limit: int = 200) -> List[Dict[str, Any]]:
    init_blockchain_tables()
    with _conn() as c:
        rows = c.execute(
            "SELECT block_index, timestamp, data_json, nonce, previous_hash, block_hash FROM slx_blocks ORDER BY block_index DESC LIMIT ?",
            (limit,),
        ).fetchall()
    out = []
    for r in rows:
        out.append(
            {
                "index": r["block_index"],
                "timestamp": r["timestamp"],
                "data": r["data_json"],
                "nonce": r["nonce"],
                "previous_hash": r["previous_hash"],
                "hash": r["block_hash"],
            }
        )
    return out


def get_recent_chain_transactions(limit: int = 40) -> List[Dict[str, Any]]:
    init_blockchain_tables()
    with _conn() as c:
        rows = c.execute(
            """
            SELECT tx_type, summary, payload_json, block_index, created_at
            FROM slx_chain_transactions
            ORDER BY id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


def _password_hash(pw: str) -> str:
    return hashlib.sha256(pw.encode("utf-8")).hexdigest()


def explorer_role_for_node(node_id: str, email: str) -> str:
    """Network admin: full explorer + approvals. Everyone else: request + track only in the UI."""
    e = (email or "").strip().lower()
    if node_id == DEFAULT_EXPLORER_ADMIN_NODE_ID or e == DEFAULT_EXPLORER_ADMIN_EMAIL:
        return "admin"
    return "node"


def seed_default_explorer_admin() -> None:
    """
    One built-in explorer admin for Node Authentication (email + password).
    Pre-approved for replica sync so the demo admin sees the full flow immediately.
    """
    init_blockchain_tables()
    email = DEFAULT_EXPLORER_ADMIN_EMAIL
    ph = _password_hash(DEFAULT_EXPLORER_ADMIN_PASSWORD)
    node_id = DEFAULT_EXPLORER_ADMIN_NODE_ID
    ts = _iso_now()
    with _conn() as c:
        exists = c.execute("SELECT 1 FROM slx_nodes WHERE email = ? OR node_id = ?", (email, node_id)).fetchone()
        if exists:
            return
        c.execute(
            """INSERT INTO slx_nodes
            (node_id, portal_access, authorized_person_name, email, mobile, password_hash, created_at)
            VALUES (?,?,?,?,?,?,?)""",
            (
                node_id,
                "Authority",
                "SecureLandX Explorer Admin",
                email,
                "0000000000",
                ph,
                ts,
            ),
        )
        track_id = "TRK-SLX-ADMIN-DEFAULT"
        c.execute(
            """INSERT INTO slx_access_requests (track_id, node_id, workflow_status, sync_enabled, created_at, updated_at)
            VALUES (?,?,?,?,?,?)""",
            (track_id, node_id, "approved_success", 1, ts, ts),
        )
    try:
        append_chain_transaction(
            "NODE_REGISTRATION",
            {
                "summary": "Default explorer admin node (seeded)",
                "node_id": node_id,
                "portal_access": "Authority",
                "authorized_person_name": "SecureLandX Explorer Admin",
                "email": email,
                "seeded": True,
            },
        )
    except Exception:
        pass


def _generate_unique_node_id() -> str:
    init_blockchain_tables()
    for _ in range(200):
        nid = "ND-" + secrets.token_hex(8).upper()
        with _conn() as c:
            exists = c.execute("SELECT 1 FROM slx_nodes WHERE node_id = ?", (nid,)).fetchone()
            if not exists:
                return nid
    raise RuntimeError("Could not allocate unique node id")


def _next_authorized_label() -> str:
    init_blockchain_tables()
    with _conn() as c:
        n = c.execute("SELECT COUNT(*) FROM slx_nodes").fetchone()[0]
    return f"User {int(n) + 1}"


def register_node(
    portal_access: str,
    authorized_person_name: str,
    email: str,
    mobile: str,
    password: str,
) -> Dict[str, Any]:
    init_blockchain_tables()
    portal_access = (portal_access or "").strip()
    if portal_access not in ("User", "Land Owner", "Authority"):
        raise ValueError("Invalid portal access")
    email = (email or "").strip().lower()
    apn = (authorized_person_name or "").strip()
    if not apn:
        apn = _next_authorized_label()
    mobile = (mobile or "").strip()
    if not all([email, mobile, password]):
        raise ValueError("Missing required fields")
    ph = _password_hash(password)
    node_id = _generate_unique_node_id()
    ts = _iso_now()
    with _conn() as c:
        try:
            c.execute(
                """INSERT INTO slx_nodes
                (node_id, portal_access, authorized_person_name, email, mobile, password_hash, created_at)
                VALUES (?,?,?,?,?,?,?)""",
                (node_id, portal_access, apn, email, mobile, ph, ts),
            )
        except sqlite3.IntegrityError as e:
            raise ValueError("Email already registered") from e

    append_chain_transaction(
        "NODE_REGISTRATION",
        {
            "summary": f"Node registered — {portal_access}",
            "node_id": node_id,
            "portal_access": portal_access,
            "authorized_person_name": apn,
            "email": email,
        },
    )
    return {"node_id": node_id, "authorized_person_name": apn, "email": email}


def login_node(email: str, password: str) -> Optional[Dict[str, Any]]:
    init_blockchain_tables()
    email = (email or "").strip().lower()
    ph = _password_hash(password or "")
    with _conn() as c:
        row = c.execute(
            "SELECT node_id, email, portal_access, authorized_person_name FROM slx_nodes WHERE email = ? AND password_hash = ?",
            (email, ph),
        ).fetchone()
        if not row:
            return None
        node_id = row["node_id"]
        # sync if approved request exists
        sync_row = c.execute(
            "SELECT workflow_status, sync_enabled FROM slx_access_requests WHERE node_id = ? ORDER BY updated_at DESC LIMIT 1",
            (node_id,),
        ).fetchone()
        sync_enabled = 0
        wf = ""
        if sync_row:
            sync_enabled = int(sync_row["sync_enabled"] or 0)
            wf = str(sync_row["workflow_status"] or "")
        token = secrets.token_hex(32)
        exp = time.time() + 86400 * 7
        c.execute(
            "INSERT INTO slx_node_sessions (token, node_id, expires_at, created_at) VALUES (?,?,?,?)",
            (token, node_id, exp, _iso_now()),
        )
    return {
        "token": token,
        "node_id": node_id,
        "email": email,
        "portal_access": row["portal_access"],
        "authorized_person_name": row["authorized_person_name"],
        "sync_enabled": bool(sync_enabled),
        "workflow_status": wf,
        "explorer_role": explorer_role_for_node(node_id, email),
    }


def get_node_sync_status(node_id: str) -> Dict[str, Any]:
    init_blockchain_tables()
    with _conn() as c:
        row = c.execute(
            "SELECT workflow_status, sync_enabled FROM slx_access_requests WHERE node_id = ? ORDER BY updated_at DESC LIMIT 1",
            (node_id,),
        ).fetchone()
    if not row:
        return {"workflow_status": "", "sync_enabled": False}
    return {
        "workflow_status": str(row["workflow_status"] or ""),
        "sync_enabled": bool(int(row["sync_enabled"] or 0)),
    }


def get_node_profile(node_id: str) -> Dict[str, str]:
    init_blockchain_tables()
    with _conn() as c:
        nrow = c.execute(
            "SELECT authorized_person_name, email, portal_access FROM slx_nodes WHERE node_id = ?",
            (node_id,),
        ).fetchone()
    if not nrow:
        return {"authorized_person_name": "", "email": "", "portal_access": ""}
    return {
        "authorized_person_name": str(nrow["authorized_person_name"] or ""),
        "email": str(nrow["email"] or ""),
        "portal_access": str(nrow["portal_access"] or ""),
    }


def verify_node_token(token: Optional[str]) -> Optional[str]:
    if not token:
        return None
    init_blockchain_tables()
    with _conn() as c:
        row = c.execute(
            "SELECT node_id, expires_at FROM slx_node_sessions WHERE token = ?", (token,)
        ).fetchone()
        if not row:
            return None
        if time.time() > float(row["expires_at"]):
            c.execute("DELETE FROM slx_node_sessions WHERE token = ?", (token,))
            return None
        return str(row["node_id"])


def create_access_request(node_id: str) -> Dict[str, Any]:
    init_blockchain_tables()
    track_id = "TRK-SLX-" + secrets.token_hex(10).upper()
    ts = _iso_now()
    with _conn() as c:
        # one active access row per node — if already approved, reuse it.
        approved = c.execute(
            "SELECT track_id, workflow_status FROM slx_access_requests WHERE node_id = ? AND workflow_status = 'approved_success' ORDER BY updated_at DESC LIMIT 1",
            (node_id,),
        ).fetchone()
        if approved:
            return {"track_id": approved["track_id"], "workflow_status": approved["workflow_status"], "existing": True}

        # one open request per node — reuse track if still pending
        ex = c.execute(
            "SELECT track_id, workflow_status FROM slx_access_requests WHERE node_id = ? AND workflow_status NOT IN ('rejected','approved_success') ORDER BY updated_at DESC LIMIT 1",
            (node_id,),
        ).fetchone()
        if ex:
            return {"track_id": ex["track_id"], "workflow_status": ex["workflow_status"], "existing": True}
        c.execute(
            """INSERT INTO slx_access_requests (track_id, node_id, workflow_status, sync_enabled, created_at, updated_at)
            VALUES (?,?,?,?,?,?)""",
            (track_id, node_id, "submitted", 0, ts, ts),
        )
    append_chain_transaction(
        "NODE_ACCESS_REQUEST",
        {"summary": f"Access request submitted — {track_id}", "track_id": track_id, "node_id": node_id},
    )
    return {"track_id": track_id, "workflow_status": "submitted", "existing": False}


def get_track_status(track_id: str) -> Optional[Dict[str, Any]]:
    init_blockchain_tables()
    with _conn() as c:
        row = c.execute(
            """
            SELECT r.track_id, r.node_id, r.workflow_status, r.sync_enabled, r.created_at, r.updated_at,
                   n.portal_access, n.authorized_person_name, n.email
            FROM slx_access_requests r
            JOIN slx_nodes n ON n.node_id = r.node_id
            WHERE r.track_id = ?
            """,
            (track_id.strip(),),
        ).fetchone()
    if not row:
        return None
    st = str(row["workflow_status"])
    if st == "rejected":
        steps_detailed = [
            {"label": "Submitted", "status": "complete"},
            {"label": "Review", "status": "complete"},
            {"label": "Rejected", "status": "complete", "terminal": True, "variant": "rejected"},
        ]
    elif st == "approved_success":
        steps_detailed = [
            {"label": "Submitted", "status": "complete"},
            {"label": "Review", "status": "complete"},
            {"label": "Approved Success", "status": "complete", "terminal": True, "variant": "approved"},
        ]
    elif st == "review":
        steps_detailed = [
            {"label": "Submitted", "status": "complete"},
            {"label": "Review", "status": "current"},
            {"label": "Approved Success", "status": "pending", "variant": "pending"},
        ]
    else:
        steps_detailed = [
            {"label": "Submitted", "status": "current"},
            {"label": "Review", "status": "pending"},
            {"label": "Approved Success", "status": "pending"},
        ]
    return {
        "track_id": row["track_id"],
        "node_id": row["node_id"],
        "workflow_status": st,
        "sync_enabled": bool(row["sync_enabled"]),
        "portal_access": row["portal_access"],
        "authorized_person_name": row["authorized_person_name"],
        "email": row["email"],
        "steps": steps_detailed,
        "rejected": st == "rejected",
        "approved": st == "approved_success",
    }


def promote_submitted_to_review() -> None:
    """When admin lists pending requests, move submitted -> review."""
    init_blockchain_tables()
    ts = _iso_now()
    with _conn() as c:
        c.execute(
            "UPDATE slx_access_requests SET workflow_status = 'review', updated_at = ? WHERE workflow_status = 'submitted'",
            (ts,),
        )


def list_pending_access_requests() -> List[Dict[str, Any]]:
    init_blockchain_tables()
    with _conn() as c:
        rows = c.execute(
            """
            SELECT r.track_id, r.node_id, r.workflow_status, r.created_at, r.updated_at,
                   n.portal_access, n.authorized_person_name, n.email, n.mobile
            FROM slx_access_requests r
            JOIN slx_nodes n ON n.node_id = r.node_id
            WHERE r.workflow_status IN ('submitted','review')
            ORDER BY r.created_at ASC
            """
        ).fetchall()
    return [dict(x) for x in rows]


def admin_fetch_pending_access_requests() -> List[Dict[str, Any]]:
    """Moves submitted → review when the explorer admin opens the queue."""
    promote_submitted_to_review()
    return list_pending_access_requests()


def admin_approve_track(track_id: str) -> bool:
    init_blockchain_tables()
    ts = _iso_now()
    with _conn() as c:
        row = c.execute(
            "SELECT node_id FROM slx_access_requests WHERE track_id = ?", (track_id.strip(),)
        ).fetchone()
        if not row:
            return False
        node_id = row["node_id"]
        c.execute(
            "UPDATE slx_access_requests SET workflow_status = 'approved_success', sync_enabled = 1, updated_at = ? WHERE track_id = ?",
            (ts, track_id.strip()),
        )
    append_chain_transaction(
        "NODE_ACCESS_APPROVED",
        {"summary": f"Node access approved — {track_id}", "track_id": track_id, "node_id": node_id},
    )
    return True


def admin_reject_track(track_id: str) -> bool:
    init_blockchain_tables()
    ts = _iso_now()
    with _conn() as c:
        row = c.execute(
            "SELECT node_id FROM slx_access_requests WHERE track_id = ?", (track_id.strip(),)
        ).fetchone()
        if not row:
            return False
        node_id = row["node_id"]
        c.execute(
            "UPDATE slx_access_requests SET workflow_status = 'rejected', sync_enabled = 0, updated_at = ? WHERE track_id = ?",
            (ts, track_id.strip()),
        )
    append_chain_transaction(
        "NODE_ACCESS_REJECTED",
        {"summary": f"Node access rejected — {track_id}", "track_id": track_id, "node_id": node_id},
    )
    return True


def portal_registration_event(portal: str, summary: str, payload: Dict[str, Any]) -> None:
    """Called from existing portal registration flows."""
    try:
        init_blockchain_tables()
        p = dict(payload)
        p["summary"] = summary
        p["portal"] = portal
        canon = json.dumps(p, sort_keys=True, default=str, separators=(",", ":"))
        p["ipfs_anchor_cid"] = "bafy" + sha256_hex(canon)[:52]
        append_chain_transaction("PORTAL_REGISTRATION", p)
    except Exception:
        pass


def ownership_transfer_event(summary: str, payload: Dict[str, Any]) -> None:
    try:
        init_blockchain_tables()
        p = dict(payload)
        p["summary"] = summary
        append_chain_transaction("OWNERSHIP_TRANSFER", p)
    except Exception:
        pass


def authority_registration_decision_event(req_id: str, decision: str, extra: Optional[Dict[str, Any]] = None) -> None:
    """Record authority approve/reject on registration (non-transfer terminal states)."""
    try:
        init_blockchain_tables()
        p = dict(extra or {})
        p["req_id"] = req_id
        p["decision"] = decision
        p["summary"] = f"Authority registration decision — {req_id} ({decision})"
        append_chain_transaction("AUTHORITY_REGISTRATION_DECISION", p)
    except Exception:
        pass


# --- Non-admin API responses: seal sensitive JSON fields (SHA-256 digest prefix only) ---

_SENSITIVE_KEY_PARTS: Tuple[str, ...] = (
    "email",
    "password",
    "mobile",
    "phone",
    "full_name",
    "firstname",
    "lastname",
    "address",
    "street",
    "city",
    "zip",
    "postal",
    "aadhaar",
    "aadhar",
    "pan",
    "survey",
    "person",
    "buyer",
    "owner",
    "authorized",
    "credential",
    "token",
    "secret",
    "password_hash",
    "doc_url",
    "document",
    "patta",
    "chitta",
    "ec_doc",
    "image",
    "identity",
    "summary",
    "title",
    "reason",
    "owner_name",
    "buyer_name",
    "ipfs",
    "cid",
    "anchor",
    "wallet",
    "private",
)


def _seal_value(val: Any) -> str:
    if isinstance(val, (dict, list)):
        canon = json.dumps(val, sort_keys=True, default=str, separators=(",", ":"))
    else:
        canon = str(val)
    return "sealed:" + sha256_hex(canon)[:48]


def redact_json_object(obj: Any) -> Any:
    if isinstance(obj, dict):
        out: Dict[str, Any] = {}
        for k, v in obj.items():
            kl = k.lower()
            if any(part in kl for part in _SENSITIVE_KEY_PARTS):
                out[k] = _seal_value(v)
            elif isinstance(v, (dict, list)):
                out[k] = redact_json_object(v)
            else:
                out[k] = v
        return out
    if isinstance(obj, list):
        return [redact_json_object(x) for x in obj]
    return obj


def redact_json_string(raw: str) -> str:
    raw = (raw or "").strip()
    if not raw:
        return "{}"
    try:
        parsed = json.loads(raw)
    except Exception:
        return json.dumps(
            {"_sealed_blob": _seal_value(raw), "_note": "opaque payload"},
            sort_keys=True,
            separators=(",", ":"),
        )
    red = redact_json_object(parsed)
    return json.dumps(red, sort_keys=True, default=str, separators=(",", ":"))


def redact_block_dict(block: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(block)
    out["data"] = redact_json_string(str(out.get("data") or ""))
    return out


def redact_transaction_dict(tx: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(tx)
    out["payload_json"] = redact_json_string(str(out.get("payload_json") or ""))
    tt = str(out.get("tx_type") or "TX")
    out["summary"] = f"{tt} — sealed on-chain (plaintext: network admin only)"
    return out


# Initialize tables on import so first request is fast
try:
    init_blockchain_tables()
    seed_default_explorer_admin()
except Exception:
    pass
