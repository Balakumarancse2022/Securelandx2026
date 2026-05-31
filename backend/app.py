import os
import sys
import errno
import re
import uuid
import hashlib
import sqlite3
import csv
import tempfile
import time
import datetime
import shutil
import json
import math
import secrets
import urllib.error
import urllib.request
import pandas as pd
from PIL import Image
from PIL import ImageDraw, ImageFont
from flask import Flask, request, jsonify, send_from_directory, Response
from flask_cors import CORS

import mimetypes

mimetypes.add_type('application/javascript', '.js')
mimetypes.add_type('text/css', '.css')

# Windows consoles often default to cp1252; emoji/log prints then raise UnicodeEncodeError and break API handlers.
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

# Mistral API configuration is handled within the extract_text_from_image function.


def sanitize_for_json(obj, _depth=0, _max_depth=80):
    """Replace NaN/Inf, numpy scalars, dates — ensures json.dumps never raises on API payloads."""
    if _depth > _max_depth:
        return "[truncated]"
    if obj is None:
        return None
    if isinstance(obj, bool):
        return obj
    try:
        import numpy as np

        if isinstance(obj, np.generic):
            return sanitize_for_json(obj.item(), _depth + 1, _max_depth)
    except Exception:
        pass
    if isinstance(obj, float):
        if math.isnan(obj) or math.isinf(obj):
            return None
        return obj
    if isinstance(obj, int):
        return obj
    if isinstance(obj, (datetime.datetime, datetime.date)):
        return obj.isoformat()
    if isinstance(obj, dict):
        return {str(k): sanitize_for_json(v, _depth + 1, _max_depth) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [sanitize_for_json(v, _depth + 1, _max_depth) for v in obj]
    if isinstance(obj, set):
        return [sanitize_for_json(v, _depth + 1, _max_depth) for v in sorted(obj, key=lambda x: str(x))]
    if isinstance(obj, (str, bytes)):
        if isinstance(obj, bytes):
            s = obj.decode("utf-8", errors="replace")
        else:
            s = obj
        # Ensure WSGI / json.dumps never choke on lone surrogates or bad code points
        try:
            return s.encode("utf-8", "replace").decode("utf-8")
        except Exception:
            return str(s)
    try:
        from decimal import Decimal

        if isinstance(obj, Decimal):
            return str(obj)
    except Exception:
        pass
    if isinstance(obj, uuid.UUID):
        return str(obj)
    return str(obj)


def api_json_response(payload, status=200):
    """
    Return JSON using stdlib json.dumps + sanitize — avoids Flask jsonify encoder edge cases (500s).
    """
    try:
        safe = sanitize_for_json(payload)
        last_err = None
        for ensure_ascii in (False, True):
            try:
                body = json.dumps(safe, default=str, ensure_ascii=ensure_ascii, allow_nan=False)
                return Response(body, status=status, mimetype="application/json; charset=utf-8")
            except (TypeError, ValueError) as ve:
                last_err = ve
                continue
        if last_err:
            raise last_err
        body = json.dumps(safe, default=str, ensure_ascii=True, allow_nan=False)
        return Response(body, status=status, mimetype="application/json; charset=utf-8")
    except Exception as e:
        import traceback

        traceback.print_exc()
        try:
            if isinstance(payload, dict) and "data" in payload:
                fb = json.dumps(
                    {"status": str(payload.get("status", "success")), "data": [], "_serialization_note": str(e)[:200]},
                    default=str,
                    ensure_ascii=True,
                )
                return Response(fb, status=status, mimetype="application/json; charset=utf-8")
        except Exception:
            pass
        err_body = json.dumps({"status": "error", "message": str(e), "kind": type(e).__name__}, default=str)
        return Response(err_body, status=500, mimetype="application/json; charset=utf-8")


# IPFS Configuration
# Public gateway for browser links (override with SLX_IPFS_GATEWAY). With Pinata, use
# https://gateway.pinata.cloud/ipfs/ so returned links resolve immediately after pinning.
IPFS_GATEWAY = (os.environ.get("SLX_IPFS_GATEWAY") or "https://ipfs.io/ipfs/").strip()
if not IPFS_GATEWAY.endswith("/"):
    IPFS_GATEWAY = IPFS_GATEWAY + "/"
try:
    import ipfshttpclient

    HAS_IPFS = os.environ.get("SLX_IPFS_DAEMON", "").strip().lower() in ("1", "true", "yes")
except Exception:
    HAS_IPFS = False


def _ipfs_public_url(cid: str) -> str:
    return f"{IPFS_GATEWAY}{cid.lstrip('/')}"


def _pinata_credentials_configured() -> bool:
    if os.environ.get("PINATA_JWT", "").strip():
        return True
    return bool(os.environ.get("PINATA_API_KEY", "").strip() and os.environ.get("PINATA_SECRET_API_KEY", "").strip())


def _pinata_pin_file(path: str):
    """
    Upload file to IPFS via Pinata (cloud). Set PINATA_JWT or PINATA_API_KEY + PINATA_SECRET_API_KEY.
    Returns {"cid", "url", "provider"} or None if not configured / failed.
    """
    jwt = os.environ.get("PINATA_JWT", "").strip()
    pkey = os.environ.get("PINATA_API_KEY", "").strip()
    psec = os.environ.get("PINATA_SECRET_API_KEY", "").strip()
    if not jwt and (not pkey or not psec):
        return None
    fname = os.path.basename(path) or "upload.bin"
    try:
        with open(path, "rb") as f:
            content = f.read()
    except OSError:
        return None
    boundary = secrets.token_hex(24)
    crlf = b"\r\n"
    body = (
        b"--"
        + boundary.encode()
        + crlf
        + f'Content-Disposition: form-data; name="file"; filename="{fname}"'.encode()
        + crlf
        + b"Content-Type: application/octet-stream"
        + crlf
        + crlf
        + content
        + crlf
        + b"--"
        + boundary.encode()
        + b"--"
        + crlf
    )
    headers = {"Content-Type": f"multipart/form-data; boundary={boundary}"}
    if jwt:
        headers["Authorization"] = f"Bearer {jwt}"
    else:
        headers["pinata_api_key"] = pkey
        headers["pinata_secret_api_key"] = psec
    url = "https://api.pinata.cloud/pinning/pinFileToIPFS"
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
        data = json.loads(raw)
    except urllib.error.HTTPError as he:
        try:
            err_body = he.read().decode("utf-8", errors="replace")[:500]
        except Exception:
            err_body = str(he)
        print(f"[IPFS Pinata] HTTP {he.code}: {err_body}", file=sys.stderr)
        return None
    except Exception as e:
        print(f"[IPFS Pinata] {e}", file=sys.stderr)
        return None
    cid = str(data.get("IpfsHash") or data.get("ipfsHash") or "").strip()
    if not cid:
        return None
    return {"cid": cid, "url": _ipfs_public_url(cid), "provider": "pinata-cloud"}


def _store_file_ipfs(path: str) -> dict:
    """
    1) Pinata cloud (env credentials) → real CID + public URL
    2) Else local IPFS daemon if SLX_IPFS_DAEMON=true
    3) Else deterministic pseudo-CID (demo / offline)
    """
    with open(path, "rb") as f:
        content = f.read()
    sha = hashlib.sha256(content).hexdigest()
    pseudo_cid = "bafy" + sha[:52]
    out = {
        "cid": pseudo_cid,
        "url": _ipfs_public_url(pseudo_cid),
        "provider": "local-simulated-ipfs",
    }
    cloud = _pinata_pin_file(path)
    if cloud:
        return cloud
    if HAS_IPFS:
        try:
            client = ipfshttpclient.connect()
            added = client.add(path)
            real_cid = str((added or {}).get("Hash") or "").strip()
            if real_cid:
                out["cid"] = real_cid
                out["url"] = _ipfs_public_url(real_cid)
                out["provider"] = "ipfs-daemon"
        except Exception:
            pass
    return out

# To serve built React files in production without breaking local development
dist_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "dist"))
if os.path.exists(dist_dir):
    app = Flask(__name__, static_folder=dist_dir, static_url_path="")
else:
    app = Flask(__name__)
CORS(app)


# Default Blockchain Explorer node + chain tables (SQLite); safe to import at startup.
try:
    import blockchain_service  # noqa: F401 — runs init_blockchain_tables + seed_default_explorer_admin
except Exception:
    pass


@app.route("/health", methods=["GET"])
def api_health():
    """Quick check that Flask is running (open http://127.0.0.1:5000/health)."""
    return jsonify({"ok": True, "service": "securelandx"})


# Resolve CSV/data paths from this file so the API works no matter which working directory starts the process.
_BACKEND_ROOT = os.path.dirname(os.path.abspath(__file__))

# Buyer-proposed workflow dates (manual 12h), matches frontend AuthorityVerify / OwnerRequests
BUY_DATE_12H_RE = re.compile(
    r"^(0[1-9]|[12][0-9]|3[01])/(0[1-9]|1[0-2])/\d{4}\s(0[1-9]|1[0-2]):[0-5][0-9]\s(AM|PM)$",
    re.I,
)

UPLOAD_FOLDER = os.path.join(_BACKEND_ROOT, "uploads")
os.makedirs(UPLOAD_FOLDER, exist_ok=True)
STATIC_BRAND_DIR = os.path.join(_BACKEND_ROOT, "static")
os.makedirs(STATIC_BRAND_DIR, exist_ok=True)
USER_IDENTITY_DIR = os.path.join(UPLOAD_FOLDER, "user_identity")
os.makedirs(USER_IDENTITY_DIR, exist_ok=True)

DATA_ROOT = os.path.join(_BACKEND_ROOT, "data")
PREDEFINED_DIR = os.path.join(DATA_ROOT, "predefined")
REGISTERED_DIR = os.path.join(DATA_ROOT, "registered")
SYSTEM_DIR = os.path.join(DATA_ROOT, "system")

DATASET_PATH = os.path.join(PREDEFINED_DIR, "land_records.csv")
USERS_DB = os.path.join(REGISTERED_DIR, "users.csv")
USERORG_DB = os.path.join(REGISTERED_DIR, "userorg.csv")
LIVE_LANDS_DB = os.path.join(REGISTERED_DIR, "live_lands.csv")
QR_BLOCKCHAIN_LEDGER = os.path.join(REGISTERED_DIR, "qr_blockchain_ledger.csv")
BUY_REQUESTS_DB = os.path.join(REGISTERED_DIR, "buy_requests.csv")
PATTA_REQUESTS_DB = os.path.join(REGISTERED_DIR, "patta_requests.csv")
AUTHORITY_DB = os.path.join(REGISTERED_DIR, "authority.csv")
AUTHORITY_DATASET = os.path.join(PREDEFINED_DIR, "authority_dataset.csv")
AUTHORITY_LOG = os.path.join(SYSTEM_DIR, "authority_activity.csv")
AUTHORITY_ACCOUNTS_DB = os.path.join(SYSTEM_DIR, "authority_accounts.csv")
PATTA_CANONICAL_COLUMNS = [
    "request_id", "owner_name", "patta_number", "survey_number", "district", "village",
    "total_acres", "requested_acres", "split_direction", "status", "request_date",
    "submitted_at", "under_process_at", "decision_at", "rejection_reason",
    "new_patta_number", "approved_area", "total_market_value", "advance_amount",
    "live_land_id", "live_created_at", "advance_paid_at",
]
LIVE_LANDS_CANONICAL_COLUMNS = [
    "land_id", "survey_no", "patta_no", "owner_name", "village", "taluk", "district",
    "area", "land_type", "market_price", "description", "status", "date_added",
    "source_request_id", "advance_amount", "image_url", "land_record_json"
]

BUY_REQUESTS_CANONICAL_COLUMNS = [
    "req_id", "track_id", "land_id", "survey_no", "buyer_name", "owner_name",
    "requested_acres", "date1", "date2", "date3", "status", "submission_date",
    "land_record_json",
    "owner_selected_date1",
    "owner_selected_date2",
    "owner_visit_location1",
    "owner_visit_location2",
    "visit_authority_direct",
    "authority_locked_date",
    "final_patta",
    # Visit/document workflow (3-2-1)
    "visit_completed_at",
    "owner_docs_submitted_at",
    "patta_doc_url",
    "ec_doc_url",
    "chitta_doc_url",
    "patta_doc_ipfs_cid",
    "ec_doc_ipfs_cid",
    "chitta_doc_ipfs_cid",
    "authority_reviewed_at",
    "authority_rejection_reason",
    "transfer_completed_at",

    # Audit / actors
    "owner_selected_by",
    "owner_selected_at",
    "authority_locked_by",
    "authority_locked_at",
    "visit_done_by",
    "visit_done_at",
    "docs_submitted_by",
    "docs_submitted_at",
    "docs_reviewed_by",
    "docs_review_decision",

    # Advance payment (simulated tx)
    "advance_amount_requested",
    "advance_requested_by",
    "advance_requested_at",
    "advance_paid_amount",
    "advance_tx_hash",
    "advance_paid_by",
    "advance_paid_at",
    "advance_confirmed_by",
    "advance_confirmed_at",
    "buyer_ack_docs_decision",
    "buyer_ack_docs_at",
    "buyer_ack_docs_reason",
    "buyer_docs_path",
    "owner_scale_path_decision",
    "owner_scale_path_at",
    "owner_scale_path_by",
    "owner_scale_path_reason",
    "scale_geotag_image_url",
    "advance_receipt_id",
    "advance_receipt_json",

    # Total payment at registration (after reg date locked by authority — same flow as advance)
    "total_amount_requested",
    "total_requested_by",
    "total_requested_at",
    "total_paid_amount",
    "total_tx_hash",
    "total_paid_by",
    "total_paid_at",
    "total_confirmed_by",
    "total_confirmed_at",
    "total_receipt_id",
    "total_receipt_json",

    # Scale verification scheduling & decision
    "scale_date1",
    "scale_date2",
    "scale_date3",
    "owner_scale_selected_date1",
    "owner_scale_selected_date2",
    "authority_scale_locked_date",
    "scale_locked_by",
    "scale_locked_at",
    "scale_done_by",
    "scale_done_at",
    "scale_decision",
    "scale_rejection_reason",

    # Registration scheduling & decision (buyer proposes 3 → owner picks 2 → authority locks 1)
    "reg_date1",
    "reg_date2",
    "reg_date3",
    "owner_reg_selected_date1",
    "owner_reg_selected_date2",
    "authority_reg_locked_date",
    "reg_locked_by",
    "reg_locked_at",
    "registration_done_by",
    "registration_done_at",
    "registration_decision",
    "registration_rejection_reason",

    # Final certificate
    "certificate_url",
    "certificate_number",
    "digital_sign_ack_at",

    # Owner-initiated reschedule (scale / registration) — JSON array of {at, by, phase, reason}
    "reschedule_log_json",
]

USERS_CANONICAL_COLUMNS = [
    "surveyNo",
    "ownerName",
    "mobile",
    "email",
    "password",
    "landArea",
    "landType",
]

USERORG_CANONICAL_COLUMNS = [
    "full_name",
    "mobile",
    "address",
    "email",
    "password",
    "identity_image",
    "qr_verified",
    "qr_verified_at",
    "qr_verified_snapshot",
]


def _safe_read_csv(path):
    try:
        return pd.read_csv(path, dtype=str, encoding="utf-8")
    except Exception:
        try:
            return pd.read_csv(path, dtype=str, encoding="utf-8-sig")
        except Exception:
            return pd.DataFrame()

def _write_empty_csv(path, fieldnames):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()


def _pad_buy_row(headers, row):
    for h in headers:
        if h not in row:
            row[h] = ""
    return row


def _merge_buy_request_headers(headers_list):
    """Ensure every canonical column (incl. track_id) is present before CSV rewrite — prevents dropped IDs after authority edits."""
    seen = set()
    out = []
    for col in BUY_REQUESTS_CANONICAL_COLUMNS:
        out.append(col)
        seen.add(col)
    for col in headers_list or []:
        if col not in seen:
            out.append(col)
            seen.add(col)
    return out


def _os_err_is_transient_lock(err: BaseException) -> bool:
    """Windows often returns ACCESS_DENIED (5) or SHARING_VIOLATION (32) when another handle holds the CSV open."""
    if isinstance(err, PermissionError):
        return True
    if isinstance(err, OSError):
        if err.errno in (errno.EACCES, errno.EPERM, 13):
            return True
        we = getattr(err, "winerror", None)
        if we in (5, 32):  # ERROR_ACCESS_DENIED, ERROR_SHARING_VIOLATION
            return True
    return False


def _atomic_write_buy_requests(headers, rows):
    """Write buy_requests.csv atomically so a crash mid-write does not corrupt the pipeline.

    On Windows, ``os.replace`` can fail with Access denied if ``buy_requests.csv`` is open elsewhere
    (Excel, antivirus, IDE). We retry with backoff, then fall back to ``shutil.copyfile`` + unlink.
    """
    dest_dir = os.path.dirname(BUY_REQUESTS_DB) or "."
    os.makedirs(dest_dir, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(
        prefix=".buyreq_",
        suffix=".csv",
        dir=dest_dir,
        text=True,
    )
    try:
        with os.fdopen(fd, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=headers)
            w.writeheader()
            w.writerows(rows)
            try:
                f.flush()
                os.fsync(f.fileno())
            except OSError:
                pass

        last_err = None
        for attempt in range(24):
            try:
                os.replace(tmp_path, BUY_REQUESTS_DB)
                tmp_path = None
                return
            except (OSError, PermissionError) as e:
                last_err = e
                if _os_err_is_transient_lock(e):
                    time.sleep(min(0.04 * (attempt + 1), 0.45))
                    continue
                raise

        # Last resort: overwrite destination (sometimes succeeds when replace() does not on Windows).
        try:
            shutil.copyfile(tmp_path, BUY_REQUESTS_DB)
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
            tmp_path = None
            return
        except Exception:
            pass
        if last_err is not None:
            raise last_err
        raise OSError("Failed to write buy_requests.csv")
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def _write_buy_requests_rows(headers, rows):
    """Merge canonical + on-disk columns, pad rows, atomic write — use for every buy_requests.csv mutation."""
    headers = _merge_buy_request_headers(headers)
    for row in rows:
        _pad_buy_row(headers, row)
    _atomic_write_buy_requests(headers, rows)


def _visit_doc_files_exist(row) -> bool:
    """All three visit upload paths exist under UPLOAD_FOLDER."""
    for key in ("patta_doc_url", "ec_doc_url", "chitta_doc_url"):
        rel = str(row.get(key, "") or "").strip()
        if not rel:
            return False
        abs_path = os.path.normpath(os.path.join(UPLOAD_FOLDER, rel.replace("/", os.sep)))
        up_norm = os.path.normpath(UPLOAD_FOLDER)
        if not abs_path.startswith(up_norm):
            return False
        if not os.path.isfile(abs_path):
            return False
    return True


def _repair_broken_doc_submission_rows():
    """
    If status is Documents Submitted but files were deleted (reset, crash, or manual delete),
    revert to Documents Pending so owner can upload again and authority queue stays consistent.
    """
    if not os.path.exists(BUY_REQUESTS_DB):
        return
    try:
        rows = []
        headers = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for row in reader:
                rows.append(dict(row))
        changed = False
        clear_when_broken = [
            "owner_docs_submitted_at",
            "patta_doc_url",
            "ec_doc_url",
            "chitta_doc_url",
            "docs_submitted_by",
            "docs_submitted_at",
        ]
        for row in rows:
            if str(row.get("status", "") or "").strip() != "Documents Submitted":
                continue
            if _visit_doc_files_exist(row):
                continue
            row["status"] = "Documents Pending"
            for c in clear_when_broken:
                row[c] = ""
            changed = True
        if not changed:
            return
        _write_buy_requests_rows(headers, rows)
    except Exception as e:
        print(f"[WARN] Doc submission repair skipped: {e}")


def normalize_users_file():
    """
    Repair common corruption where header and first row got merged.
    Ensures USERS_DB exists with canonical columns.
    """
    os.makedirs(os.path.dirname(USERS_DB), exist_ok=True)
    if not os.path.exists(USERS_DB):
        _write_empty_csv(USERS_DB, USERS_CANONICAL_COLUMNS)
        return

    # Quick header check using raw first line.
    try:
        with open(USERS_DB, "r", encoding="utf-8") as f:
            first_line = f.readline().strip()
        if first_line == ",".join(USERS_CANONICAL_COLUMNS):
            return
    except Exception:
        pass

    df = _safe_read_csv(USERS_DB)
    if df.empty and len(df.columns) == 0:
        _write_empty_csv(USERS_DB, USERS_CANONICAL_COLUMNS)
        return

    # Best-effort: keep only known columns, fill missing.
    df.columns = df.columns.astype(str).str.strip()
    for col in USERS_CANONICAL_COLUMNS:
        if col not in df.columns:
            df[col] = ""
    df = df[USERS_CANONICAL_COLUMNS].fillna("")
    # Drop exact duplicates.
    df = df.drop_duplicates(subset=["surveyNo", "email", "mobile"], keep="first")
    df.to_csv(USERS_DB, index=False, encoding="utf-8")


def normalize_userorg_file():
    """
    Ensure USERORG_DB exists and has identity_image column.
    """
    os.makedirs(os.path.dirname(USERORG_DB), exist_ok=True)
    if not os.path.exists(USERORG_DB):
        _write_empty_csv(USERORG_DB, USERORG_CANONICAL_COLUMNS)
        return

    try:
        with open(USERORG_DB, "r", encoding="utf-8") as f:
            first_line = f.readline().strip()
        if first_line == ",".join(USERORG_CANONICAL_COLUMNS):
            return
    except Exception:
        pass

    df = _safe_read_csv(USERORG_DB)
    if df.empty and len(df.columns) == 0:
        _write_empty_csv(USERORG_DB, USERORG_CANONICAL_COLUMNS)
        return

    df.columns = df.columns.astype(str).str.strip()
    for col in USERORG_CANONICAL_COLUMNS:
        if col not in df.columns:
            df[col] = ""
    df = df[USERORG_CANONICAL_COLUMNS].fillna("")
    # Dedupe by email (case-insensitive)
    try:
        df["email_norm"] = df["email"].astype(str).str.strip().str.lower()
        df = df.drop_duplicates(subset=["email_norm"], keep="first").drop(columns=["email_norm"])
    except Exception:
        pass
    df.to_csv(USERORG_DB, index=False, encoding="utf-8")


def _seed_demo_userorg_if_empty():
    """
    If userorg has no account rows, insert one demo buyer so login → marketplace → buy request works
    after a transactional reset (password is plain, same as /userorg/register).
    """
    normalize_userorg_file()
    try:
        if not os.path.exists(USERORG_DB):
            return
        with open(USERORG_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            rows = [
                r
                for r in reader
                if any(str(r.get(k, "") or "").strip() for k in ("email", "mobile", "full_name"))
            ]
        if rows:
            return
        demo = {
            "full_name": "Demo Buyer",
            "mobile": "9876543210",
            "address": "Demo address, Chennai",
            "email": "buyer.demo@gmail.com",
            "password": "password123",
            "identity_image": "",
            "qr_verified": "no",
            "qr_verified_at": "",
            "qr_verified_snapshot": "",
        }
        with open(USERORG_DB, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=USERORG_CANONICAL_COLUMNS)
            w.writeheader()
            w.writerow({k: str(demo.get(k, "") or "") for k in USERORG_CANONICAL_COLUMNS})
    except Exception as e:
        print(f"[WARN] Demo userorg seed skipped: {e}")


def _load_authority_accounts():
    required_cols = ["full_name", "email", "mobile", "authority_category", "authority_number", "password_hash"]
    frames = []

    # Primary and correct authority account store.
    accounts_df = _safe_read_csv(AUTHORITY_ACCOUNTS_DB)
    if len(accounts_df.columns) > 0:
        accounts_df.columns = accounts_df.columns.str.strip()
        if all(col in accounts_df.columns for col in required_cols):
            frames.append(accounts_df[required_cols].fillna(""))

    # Legacy fallback: old registered authority table (plain password).
    legacy_df = _safe_read_csv(AUTHORITY_DB)
    if len(legacy_df.columns) > 0:
        legacy_df.columns = legacy_df.columns.str.strip()
        legacy_required = ["authorityId", "password", "role", "fullName", "email", "mobile"]
        if all(col in legacy_df.columns for col in legacy_required):
            import hashlib
            mapped = pd.DataFrame({
                "full_name": legacy_df["fullName"].fillna(""),
                "email": legacy_df["email"].fillna(""),
                "mobile": legacy_df["mobile"].fillna(""),
                "authority_category": legacy_df["role"].fillna(""),
                "authority_number": legacy_df["authorityId"].fillna(""),
                "password_hash": legacy_df["password"].fillna("").map(
                    lambda p: hashlib.sha256(str(p).encode()).hexdigest() if str(p).strip() else ""
                ),
            })
            frames.append(mapped)

    # Corrupted mixed file fallback:
    # credentials appended into authority_activity.csv under blockchain headers.
    activity_df = _safe_read_csv(AUTHORITY_LOG)
    if len(activity_df.columns) > 0:
        activity_df.columns = activity_df.columns.str.strip()
        if not all(col in activity_df.columns for col in required_cols):
            mixed_cols = ["blockId", "hash", "timestamp", "type", "landId", "status"]
            if all(col in activity_df.columns for col in mixed_cols):
                inferred = activity_df[
                    activity_df["landId"].astype(str).str.match(r"^AUTH\d+$", na=False)
                ].copy()
                if not inferred.empty:
                    mapped = pd.DataFrame({
                        "full_name": inferred["blockId"].fillna(""),
                        "email": inferred["hash"].fillna(""),
                        "mobile": inferred["timestamp"].fillna(""),
                        "authority_category": inferred["type"].fillna(""),
                        "authority_number": inferred["landId"].fillna(""),
                        "password_hash": inferred["status"].fillna(""),
                    })
                    frames.append(mapped)
        else:
            frames.append(activity_df[required_cols].fillna(""))

    if not frames:
        return pd.DataFrame(columns=required_cols)

    merged = pd.concat(frames, ignore_index=True)
    merged = merged.drop_duplicates(subset=["authority_number"], keep="first")
    return merged[required_cols]


def normalize_patta_requests_file():
    if not os.path.exists(PATTA_REQUESTS_DB):
        return
    try:
        with open(PATTA_REQUESTS_DB, "r", encoding="utf-8") as f:
            rows = list(csv.reader(f))
        if not rows:
            return

        cleaned = []
        for row in rows[1:]:
            if not row or not any(str(x).strip() for x in row):
                continue

            entry = {k: "" for k in PATTA_CANONICAL_COLUMNS}

            # Pad wide legacy rows missing trailing columns (e.g. after schema add)
            if len(row) < len(PATTA_CANONICAL_COLUMNS) and len(row) >= 10:
                row = list(row) + [""] * (len(PATTA_CANONICAL_COLUMNS) - len(row))

            # New format
            if len(row) >= len(PATTA_CANONICAL_COLUMNS):
                for i, k in enumerate(PATTA_CANONICAL_COLUMNS):
                    entry[k] = str(row[i]).strip()
                cleaned.append(entry)
                continue

            # Legacy with split_direction
            if len(row) == 11:
                old_cols = [
                    "request_id", "owner_name", "patta_number", "survey_number", "district",
                    "village", "total_acres", "requested_acres", "split_direction",
                    "status", "request_date"
                ]
                for i, k in enumerate(old_cols):
                    entry[k] = str(row[i]).strip()
                cleaned.append(entry)
                continue

            # Very old format without split_direction
            if len(row) == 10:
                old_cols = [
                    "request_id", "owner_name", "patta_number", "survey_number", "district",
                    "village", "total_acres", "requested_acres", "status", "request_date"
                ]
                for i, k in enumerate(old_cols):
                    entry[k] = str(row[i]).strip()
                cleaned.append(entry)
                continue

        with open(PATTA_REQUESTS_DB, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=PATTA_CANONICAL_COLUMNS)
            writer.writeheader()
            writer.writerows(cleaned)
    except Exception as e:
        print(f"[WARN] Patta request normalization failed: {e}")


def get_land_record_by_survey(survey_number):
    try:
        if not os.path.exists(DATASET_PATH):
            return {}
        with open(DATASET_PATH, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                if str(row.get("Survey Number", "")).strip() == str(survey_number).strip():
                    return row
    except Exception:
        pass
    return {}


def get_live_land_row_by_land_id(land_id):
    if not land_id or not os.path.exists(LIVE_LANDS_DB):
        return {}
    normalize_live_lands_file()
    try:
        with open(LIVE_LANDS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                if str(row.get("land_id", "")).strip() == str(land_id).strip():
                    return row
    except Exception:
        pass
    return {}


def ensure_live_land_active_for_seller(land_id: str, seller_name: str) -> None:
    """
    After advance payment / owner confirmation, keep the listing in live_lands as Active with the
    seller as owner so buyer View Lands and owner My Lands still show the property until registration
    completes and title officially transfers.
    """
    land_id = str(land_id or "").strip()
    seller_name = str(seller_name or "").strip()
    if not land_id or not os.path.exists(LIVE_LANDS_DB):
        return
    normalize_live_lands_file()
    rows_out = []
    headers = None
    found = False
    with open(LIVE_LANDS_DB, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        headers = list(reader.fieldnames or [])
        for col in LIVE_LANDS_CANONICAL_COLUMNS:
            if col not in headers:
                headers.append(col)
        for row in reader:
            if str(row.get("land_id", "")).strip() != land_id:
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows_out.append(row)
                continue
            found = True
            row["status"] = "Active"
            if seller_name:
                row["owner_name"] = seller_name
            for h in headers:
                if h not in row:
                    row[h] = ""
            rows_out.append(row)
    if found:
        with open(LIVE_LANDS_DB, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=headers)
            w.writeheader()
            w.writerows(rows_out)


def normalize_buy_requests_file():
    """
    Strip cell values, ensure canonical columns exist, preserve extra CSV columns, atomic write.
    Previously this rewrote only BUY_REQUESTS_CANONICAL_COLUMNS and dropped any other columns — that could
    erase tracking IDs or future fields whenever any route called normalize().
    """
    if not os.path.exists(BUY_REQUESTS_DB):
        return
    try:
        rows_out = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = _merge_buy_request_headers(list(reader.fieldnames or []))
            for row in reader:
                if not row:
                    continue
                if not str(row.get("req_id", "") or "").strip():
                    continue
                r = dict(row)
                _pad_buy_row(headers, r)
                for h in headers:
                    r[h] = str(r.get(h, "") or "").strip()
                rows_out.append(r)
        if not rows_out:
            return
        _write_buy_requests_rows(headers, rows_out)
    except Exception as e:
        print(f"[WARN] Buy requests normalization failed: {e}")


def apply_pending_advance_from_listing_defaults():
    """
    Rows stuck in Advance Payment Pending with no amount requested, but the live listing (or patta split)
    now has a default advance, are promoted to Advance Payment Requested — same as buyer/owner flows that
    already had a default at transition time.
    """
    if not os.path.exists(BUY_REQUESTS_DB):
        return
    now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
    rows_out = []
    changed = False
    try:
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = _merge_buy_request_headers(list(reader.fieldnames or []))
            for row in reader:
                if not row or not str(row.get("req_id", "") or "").strip():
                    continue
                r = dict(row)
                _pad_buy_row(headers, r)
                st = str(r.get("status", "") or "").strip()
                amt_req = str(r.get("advance_amount_requested", "") or "").strip()
                if st == "Advance Payment Pending" and not amt_req:
                    def_amt = default_advance_amount_for_buy_row(r)
                    if def_amt:
                        r["advance_amount_requested"] = def_amt
                        r["advance_requested_by"] = "System (listing / split patta)"
                        r["advance_requested_at"] = now_ts
                        r["status"] = "Advance Payment Requested"
                        changed = True
                for h in headers:
                    r[h] = str(r.get(h, "") or "").strip()
                rows_out.append(r)
        if changed and rows_out:
            _write_buy_requests_rows(headers, rows_out)
    except Exception as e:
        print(f"[WARN] apply_pending_advance_from_listing_defaults: {e}")


def _patta_commercial_for_land(land_id: str, source_request_id: str) -> tuple:
    """
    (advance_amount, total_market_value) from patta_requests for a live listing.
    Prefer source_request_id match, then live_land_id match (new-patta / split flow).
    """
    pa_out, tm_out = "", ""
    if not os.path.exists(PATTA_REQUESTS_DB):
        return (pa_out, tm_out)
    normalize_patta_requests_file()
    try:
        rows = []
        with open(PATTA_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for pr in reader:
                rows.append(dict(pr))
        src = str(source_request_id or "").strip()
        if src:
            for pr in rows:
                if str(pr.get("request_id", "") or "").strip() == src:
                    pa_out = str(pr.get("advance_amount", "") or "").strip()
                    tm_out = str(pr.get("total_market_value", "") or "").strip()
                    return (pa_out, tm_out)
        lid = str(land_id or "").strip()
        if lid:
            for pr in rows:
                if str(pr.get("live_land_id", "") or "").strip() == lid:
                    pa_out = str(pr.get("advance_amount", "") or "").strip()
                    tm_out = str(pr.get("total_market_value", "") or "").strip()
                    return (pa_out, tm_out)
    except Exception:
        pass
    return (pa_out, tm_out)


def default_advance_amount_for_buy_row(row: dict) -> str:
    """
    Default advance for buyer/owner flows: live listing advance_amount, then patta subdivision advance.
    Do not use full market / total_market_value as advance — that made advance equal to total/remaining incorrectly.
    """
    land_id = str(row.get("land_id", "") or "").strip()
    ll = get_live_land_row_by_land_id(land_id) if land_id else {}
    adv = str(ll.get("advance_amount", "") or "").strip()
    if adv:
        return adv
    src = str(ll.get("source_request_id", "") or "").strip()
    pa, _tm = _patta_commercial_for_land(land_id, src)
    if pa:
        return pa
    return ""


def advance_amount_for_owner_send_request(row: dict) -> str:
    """
    Live listing / patta advance if present; otherwise a small placeholder so the owner can
    still send the request to the buyer without editing My Lands first (localhost / demo).
    """
    a = default_advance_amount_for_buy_row(row)
    if a:
        return a
    return "0.01"


def _fmt_money_amount(val: float) -> str:
    if val <= 0:
        return "0"
    if val == int(val):
        return str(int(val))
    return f"{val:.6f}".rstrip("0").rstrip(".")


def default_total_payment_for_buy_row(row: dict) -> str:
    """
    Registration balance (total payment): full market value minus advance already paid,
    or (before advance is paid) full market minus listing/patta advance portion — i.e. remaining due.
    Full price = live market_price or patta total_market_value; never use the same field as both advance and total.
    """
    land_id = str(row.get("land_id", "") or "").strip()
    ll = get_live_land_row_by_land_id(land_id) if land_id else {}
    src = str(ll.get("source_request_id", "") or "").strip()
    pa, tm = _patta_commercial_for_land(land_id, src)

    # Full sale / list price
    full = str(ll.get("market_price", "") or "").strip()
    if not full:
        full = str(tm or "").strip()
    if not full:
        return ""

    adv_paid = str(row.get("advance_paid_amount", "") or "").strip()

    try:
        m_full = float(str(full).replace(",", "").strip() or "0")
    except ValueError:
        return full

    if adv_paid:
        try:
            a = float(str(adv_paid).replace(",", "").strip() or "0")
            bal = max(0.0, m_full - a)
            return _fmt_money_amount(bal)
        except ValueError:
            return full

    # Not paid yet: remaining = full market − advance portion (live or patta advance only)
    adv_only = str(ll.get("advance_amount", "") or "").strip()
    if not adv_only:
        adv_only = str(pa or "").strip()
    try:
        a_part = float(str(adv_only).replace(",", "").strip() or "0") if adv_only else 0.0
    except ValueError:
        a_part = 0.0
    bal = max(0.0, m_full - a_part)
    return _fmt_money_amount(bal)


def enrich_buy_request_row(row):
    lr = {}
    raw = str(row.get("land_record_json") or "").strip()
    if raw:
        try:
            lr = json.loads(raw)
        except Exception:
            lr = {}
    if not lr:
        lr = get_land_record_by_survey(str(row.get("survey_no") or "").strip())
    row["land_record"] = lr
    row["default_advance_amount"] = default_advance_amount_for_buy_row(row)
    row["default_total_payment_amount"] = default_total_payment_for_buy_row(row)
    row["visit_doc_files_missing"] = (
        str(row.get("status", "") or "").strip() == "Documents Submitted" and not _visit_doc_files_exist(row)
    )
    return row


def get_approved_split_total_for_survey(survey_number):
    total_approved = 0.0
    if not os.path.exists(PATTA_REQUESTS_DB):
        return total_approved
    try:
        with open(PATTA_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                if str(row.get("survey_number") or "").strip() != str(survey_number or "").strip():
                    continue
                if str(row.get("status", "")).strip() not in ["Approved"]:
                    continue
                area_raw = row.get("approved_area", "") or row.get("requested_acres", "") or "0"
                try:
                    total_approved += float(str(area_raw).strip() or "0")
                except ValueError:
                    continue
    except Exception:
        return 0.0
    return total_approved


def _enrich_patta_row_acres(row: dict):
    """Attach survey_original_acres, approved_split_total_acres, remaining_acres (CRT minus)."""
    survey_no = str(row.get("survey_number", "") or "").strip()
    lr = row.get("land_record") or get_land_record_by_survey(survey_no)
    try:
        orig_ac = float(str(lr.get("Land Area (Acres)", "") or "0").strip() or "0")
    except Exception:
        orig_ac = 0.0
    if orig_ac <= 0 and survey_no:
        lr2 = get_land_record_by_survey(survey_no)
        try:
            orig_ac = float(str(lr2.get("Land Area (Acres)", "") or "0").strip() or "0")
        except Exception:
            orig_ac = 0.0
    approved_total = get_approved_split_total_for_survey(survey_no) if survey_no else 0.0
    remaining_acres = max(orig_ac - float(approved_total or 0.0), 0.0)
    row["survey_original_acres"] = str(orig_ac)
    row["approved_split_total_acres"] = str(approved_total)
    row["remaining_acres"] = str(remaining_acres)
    return row


def normalize_live_lands_file():
    if not os.path.exists(LIVE_LANDS_DB):
        return
    try:
        with open(LIVE_LANDS_DB, "r", encoding="utf-8") as f:
            raw = f.read()
        # Repair known malformed line where header and first row are merged.
        if "date_addedLND-" in raw:
            raw = raw.replace("date_addedLND-", "date_added\nLND-")
            with open(LIVE_LANDS_DB, "w", encoding="utf-8", newline="") as f:
                f.write(raw)

        rows_out = []
        with open(LIVE_LANDS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                if not row or not str(row.get("land_id", "")).strip():
                    continue
                clean = {k: str(row.get(k, "") or "").strip() for k in LIVE_LANDS_CANONICAL_COLUMNS}
                # Keep compatibility with older rows missing these.
                if not clean["status"]:
                    clean["status"] = "Active"
                if not clean["land_record_json"]:
                    dataset_row = get_land_record_by_survey(clean.get("survey_no", ""))
                    if dataset_row:
                        clean["land_record_json"] = json.dumps(dataset_row, ensure_ascii=True)
                rows_out.append(clean)

        with open(LIVE_LANDS_DB, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=LIVE_LANDS_CANONICAL_COLUMNS)
            writer.writeheader()
            writer.writerows(rows_out)
    except Exception as e:
        print(f"[WARN] Live lands normalization failed: {e}")


def dedupe_csv_file(path, dedupe_cols):
    if not os.path.exists(path):
        return
    df = _safe_read_csv(path)
    if df.empty:
        return
    keep_cols = [c for c in dedupe_cols if c in df.columns]
    if not keep_cols:
        return
    deduped = df.drop_duplicates(subset=keep_cols, keep="first")
    if len(deduped) != len(df):
        deduped.to_csv(path, index=False, encoding="utf-8")
        print(f"[OK] Deduplicated {path}: removed {len(df) - len(deduped)} rows")


def ensure_data_layout():
    os.makedirs(PREDEFINED_DIR, exist_ok=True)
    os.makedirs(REGISTERED_DIR, exist_ok=True)
    os.makedirs(SYSTEM_DIR, exist_ok=True)

    migrations = [
        ("land_records.csv", DATASET_PATH),
        ("authority_dataset.csv", AUTHORITY_DATASET),
        ("users.csv", USERS_DB),
        ("live_lands.csv", LIVE_LANDS_DB),
        ("buy_requests.csv", BUY_REQUESTS_DB),
        ("patta_requests.csv", PATTA_REQUESTS_DB),
        ("data/authority.csv", AUTHORITY_DB),
        ("data/userorg.csv", USERORG_DB),
        ("authority_log.csv", AUTHORITY_ACCOUNTS_DB),
        ("Authoritylog.csv", AUTHORITY_LOG),
    ]
    for src, dst in migrations:
        if os.path.exists(src) and (not os.path.exists(dst)):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(src, dst)

    # One-time cleanup for common duplicates in project CSV stores.
    dedupe_csv_file(USERS_DB, ["surveyNo", "email", "mobile"])
    dedupe_csv_file(LIVE_LANDS_DB, ["survey_no", "patta_no", "owner_name"])
    dedupe_csv_file(BUY_REQUESTS_DB, ["land_id", "buyer_name", "date1", "date2", "date3"])
    dedupe_csv_file(PATTA_REQUESTS_DB, ["survey_number", "owner_name", "requested_split_area"])
    dedupe_csv_file(AUTHORITY_ACCOUNTS_DB, ["authority_number", "email", "mobile"])
    normalize_patta_requests_file()
    normalize_live_lands_file()
    normalize_buy_requests_file()
    normalize_users_file()
    normalize_userorg_file()

    if os.path.exists(USERORG_DB):
        udf = _safe_read_csv(USERORG_DB)
        if not udf.empty or len(udf.columns) > 0:
            changed = False
            if "identity_image" not in udf.columns:
                udf["identity_image"] = ""
                changed = True
            if "qr_verified" not in udf.columns:
                udf["qr_verified"] = ""
                changed = True
            if "qr_verified_at" not in udf.columns:
                udf["qr_verified_at"] = ""
                changed = True
            if "qr_verified_snapshot" not in udf.columns:
                udf["qr_verified_snapshot"] = ""
                changed = True
            if changed:
                udf.to_csv(USERORG_DB, index=False, encoding="utf-8")


ensure_data_layout()


def _slx_qr_chain_secret():
    return os.environ.get("SLX_QR_CHAIN_SECRET", "slx-qr-chain-v1-dev-do-not-use-prod").strip()


def _qr_expected_payload_from_live_row(row_dict):
    return {
        "LandID": str(row_dict.get("land_id", "") or "").strip(),
        "SurveyNo": str(row_dict.get("survey_no", "") or "").strip(),
        "PattaNo": str(row_dict.get("patta_no", "") or "").strip(),
        "Owner": str(row_dict.get("owner_name", "") or "").strip(),
        "District": str(row_dict.get("district", "") or "").strip(),
        "Village": str(row_dict.get("village", "") or "").strip(),
        "Status": str(row_dict.get("status", "") or "").strip(),
    }


def _qr_submitted_payload(data):
    return {
        "LandID": str(data.get("LandID", "") or "").strip(),
        "SurveyNo": str(data.get("SurveyNo", "") or "").strip(),
        "PattaNo": str(data.get("PattaNo", "") or "").strip(),
        "Owner": str(data.get("Owner", "") or "").strip(),
        "District": str(data.get("District", "") or "").strip(),
        "Village": str(data.get("Village", "") or "").strip(),
        "Status": str(data.get("Status", "") or "").strip(),
    }


def _ledger_status_is_active_for_qr(st):
    """live_lands status values that mean the listing is OK for QR verification."""
    s = str(st or "").strip().lower()
    return s in ("active", "live", "")


def _qr_submitted_status_ok_when_ledger_active(submitted_status):
    """
    QR may show marketing text instead of plain 'Active', e.g.
    'Verified by SecureLandX', 'verfied by securelandx' (typo), etc.
    """
    s = str(submitted_status or "").strip().lower()
    if s in ("active", "live", ""):
        return True
    if "securelandx" in s:
        return True
    # typo: verfied / secureland partial match
    if "verfied" in s and "secureland" in s:
        return True
    return False


def _qr_status_fields_match(expected_status, submitted_status):
    e = str(expected_status or "").strip().lower()
    s = str(submitted_status or "").strip().lower()
    if e == s:
        return True
    if _ledger_status_is_active_for_qr(expected_status):
        return _qr_submitted_status_ok_when_ledger_active(submitted_status)
    return False


def _qr_other_fields_match(expected, submitted):
    for k in ("LandID", "SurveyNo", "PattaNo", "Owner", "District", "Village"):
        if str(expected.get(k, "") or "").strip() != str(submitted.get(k, "") or "").strip():
            return False
    return True


def _qr_full_payload_match(expected, submitted):
    if not _qr_other_fields_match(expected, submitted):
        return False
    return _qr_status_fields_match(expected.get("Status"), submitted.get("Status"))


def _qr_mismatch_fields(expected, submitted):
    mismatch = []
    for k in ("LandID", "SurveyNo", "PattaNo", "Owner", "District", "Village"):
        if str(expected.get(k, "") or "").strip() != str(submitted.get(k, "") or "").strip():
            mismatch.append(k)
    if not _qr_status_fields_match(expected.get("Status"), submitted.get("Status")):
        mismatch.append("Status")
    return mismatch


def _qr_canonical_json(d):
    return json.dumps(d, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _qr_last_block_hash():
    if not os.path.exists(QR_BLOCKCHAIN_LEDGER):
        return "0" * 64
    try:
        tail = _safe_read_csv(QR_BLOCKCHAIN_LEDGER)
        if tail.empty or "block_hash" not in tail.columns:
            return "0" * 64
        h = str(tail.iloc[-1]["block_hash"]).strip()
        return h if h else "0" * 64
    except Exception:
        return "0" * 64


def _live_row_to_qr_land_details(r):
    """Public listing fields returned to QR Verify (same shape for preview + verified)."""
    r = r or {}
    return {
        "land_id": str(r.get("land_id", "") or "").strip(),
        "survey_no": str(r.get("survey_no", "") or "").strip(),
        "patta_no": str(r.get("patta_no", "") or "").strip(),
        "owner_name": str(r.get("owner_name", "") or "").strip(),
        "village": str(r.get("village", "") or "").strip(),
        "taluk": str(r.get("taluk", "") or "").strip(),
        "district": str(r.get("district", "") or "").strip(),
        "area_acres": str(r.get("area", "") or "").strip(),
        "land_type": str(r.get("land_type", "") or "").strip(),
        "market_price": str(r.get("market_price", "") or "").strip(),
        "description": str(r.get("description", "") or "").strip(),
        "date_added": str(r.get("date_added", "") or "").strip(),
        "image_url": str(r.get("image_url", "") or "").strip(),
        "source_request_id": str(r.get("source_request_id", "") or "").strip(),
    }


@app.route("/verify-land-qr-ledger", methods=["POST"])
def verify_land_qr_ledger():
    """
    Compare QR JSON to the immutable live_lands ledger row. Other fields must match; Status on QR
    may be 'Active' or SecureLandX phrases (e.g. 'Verified by SecureLandX'). Append-only ledger
    records verified scans when the listing is Active/Live and payload matches.
    """
    import hashlib as _hash

    normalize_live_lands_file()
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"status": "error", "message": "JSON body required", "ledger_verified": False, "match": False}), 400

    submitted = _qr_submitted_payload(data)
    land_id = submitted["LandID"]
    if not land_id:
        return jsonify({"status": "error", "message": "LandID required", "ledger_verified": False, "match": False}), 400

    if not os.path.exists(LIVE_LANDS_DB):
        return jsonify({"status": "not_found", "message": "No live lands ledger", "ledger_verified": False, "match": False}), 404

    df = pd.read_csv(LIVE_LANDS_DB, dtype=str, encoding="utf-8")
    df.columns = df.columns.str.strip()
    hit = df[df["land_id"].astype(str).str.strip() == land_id]
    if hit.empty:
        return jsonify(
            {
                "status": "not_found",
                "message": "Land not in live ledger",
                "ledger_verified": False,
                "match": False,
                "land_id": land_id,
            }
        )

    row = hit.iloc[0].to_dict()

    expected = _qr_expected_payload_from_live_row(row)
    match = _qr_full_payload_match(expected, submitted)
    mismatch_fields = _qr_mismatch_fields(expected, submitted)

    canon = _qr_canonical_json(expected)
    sec = _slx_qr_chain_secret()
    blockchain_anchor = _hash.sha256((canon + sec).encode("utf-8")).hexdigest()
    submitted_integrity = _hash.sha256(_qr_canonical_json(submitted).encode("utf-8")).hexdigest()

    listing_active = _ledger_status_is_active_for_qr(expected.get("Status"))
    ledger_verified = bool(match and listing_active)

    chain_block_hash = None
    prev_hash = _qr_last_block_hash()
    if ledger_verified:
        ts = datetime.datetime.now().isoformat()
        chain_block_hash = _hash.sha256(
            f"{prev_hash}|{canon}|{ts}|{sec}".encode("utf-8")
        ).hexdigest()
        try:
            os.makedirs(os.path.dirname(QR_BLOCKCHAIN_LEDGER), exist_ok=True)
            file_exists = os.path.isfile(QR_BLOCKCHAIN_LEDGER)
            with open(QR_BLOCKCHAIN_LEDGER, "a", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                if not file_exists:
                    w.writerow(
                        ["prev_hash", "block_hash", "land_id", "verified_at", "ledger_anchor", "canonical_hash"]
                    )
                w.writerow([prev_hash, chain_block_hash, land_id, ts, blockchain_anchor, submitted_integrity])
        except Exception:
            pass

    msg = (
        "Ledger + blockchain verified (listing active, no tampering)"
        if ledger_verified
        else (
            "QR fields do not match live land record — possible tampering or outdated code"
            if not match
            else "Listing is not active on the ledger — QR cannot be verified"
        )
    )

    land_details = _live_row_to_qr_land_details(row) if ledger_verified else None

    return jsonify(
        {
            "status": "success",
            "match": match,
            "ledger_verified": ledger_verified,
            "securelandx_verified": ledger_verified,
            "mismatch_fields": mismatch_fields if not match else [],
            "message": msg,
            "blockchain_anchor": blockchain_anchor if ledger_verified else None,
            "chain_block_hash": chain_block_hash,
            "canonical_integrity_hash": submitted_integrity,
            "land_details": land_details,
        }
    )


# ================= SERVER TEST =================

@app.route("/")
def home():
    if app.static_folder and os.path.exists(os.path.join(app.static_folder, "index.html")):
        return send_from_directory(app.static_folder, "index.html")
    return "🔥 SecureLandX Backend Running Successfully 🔥"


@app.errorhandler(404)
def not_found(e):
    # Check if the request is for an API or non-GET
    if request.method != "GET":
        return jsonify({"status": "error", "message": "Not Found"}), 404
        
    # If the request expects JSON, or doesn't accept HTML, return JSON 404
    accept = request.headers.get("Accept", "")
    if "text/html" not in accept:
        return jsonify({"status": "error", "message": "Not Found"}), 404

    if app.static_folder and os.path.exists(os.path.join(app.static_folder, "index.html")):
        return send_from_directory(app.static_folder, "index.html")
    
    return jsonify({"status": "error", "message": "Not Found"}), 404



@app.route("/uploads/<path:filename>", methods=["GET"])
def uploaded_file(filename):
    # Dev helper to download uploaded documents.
    return send_from_directory(UPLOAD_FOLDER, filename, as_attachment=True)


# ================= OCR FUNCTION =================

def extract_text_from_image(image_path):
    import base64
    import json
    import urllib.request
    import urllib.error

    if isinstance(image_path, str):
        with open(image_path, "rb") as f:
            image_bytes = f.read()
    else:
        image_bytes = image_path.read()
        image_path.seek(0)

    encoded_string = base64.b64encode(image_bytes).decode('utf-8')
    
    api_key = os.environ.get("MISTRAL_API_KEY", "8ghZ4fxnFcGA80jTA5YnqHG37GWwivZt")
    
    url = "https://api.mistral.ai/v1/ocr"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json"
    }
    data = {
        "model": "mistral-ocr-latest",
        "document": {
            "type": "image_url",
            "image_url": f"data:image/jpeg;base64,{encoded_string}"
        }
    }
    
    try:
        req = urllib.request.Request(url, data=json.dumps(data).encode('utf-8'), headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=30) as response:
            result = json.loads(response.read().decode('utf-8'))
        
        text = ""
        for page in result.get("pages", []):
            text += page.get("markdown", "") + "\n"
    except urllib.error.HTTPError as e:
        err_msg = e.read().decode('utf-8')
        print(f"Mistral API HTTP error: {e.code} - {err_msg}")
        raise Exception("OCR failed")
    except Exception as e:
        print("Mistral API error:", str(e))
        raise Exception("OCR failed")

    print("\n========== OCR RAW TEXT ==========")
    print(text)
    print("==================================\n")

    return text


# ================= TEXT CLEAN =================

def clean_text(text):

    text = text.replace("|", " ")
    text = text.replace("—", "-")

    text = re.sub(r"\r", "", text)
    text = re.sub(r"\n+", "\n", text)

    return text.strip()


# ================= FIELD EXTRACTION =================

def normalize_text(value):
    # Keep A-Z, 0-9, /, and - for IDs and Survey numbers. Remove everything else.
    val = str(value or "").strip().upper()
    val = re.sub(r"[^A-Z0-9/-]", "", val)
    return val


def get_label_value(lines, label_regex):
    for i, line in enumerate(lines):
        m = re.search(label_regex, line, flags=re.IGNORECASE)
        if not m:
            continue
        inline = m.group(1).strip() if m.lastindex else ""
        if inline:
            return inline
        if i + 1 < len(lines):
            return lines[i + 1].strip()
    return ""


def extract_fields(text):

    text = clean_text(text)

    data = {
        "record_id": "",
        "district": "",
        "taluk": "",
        "village": "",
        "surveyNo": "",
        "ownerName": "",
        "landArea": "",
        "landType": "",
        "marketValue": ""
    }

    lines = [l.strip() for l in text.split("\n") if l.strip()]

    # Robust ID rule: handle potential OCR noise in TN-LAND-XXXX
    id_pattern = r"(TN)[ \-_]?(LAND)[ \-_]?(\d{4})"
    id_search = re.search(id_pattern, text.upper())
    if id_search:
        data["record_id"] = f"TN-LAND-{id_search.group(3)}"
    
    # Clean survey number extraction
    survey_raw = get_label_value(lines, r"survey\s*(?:no|number)?\s*[:\-]?\s*(.*)")
    if survey_raw:
        data["surveyNo"] = re.sub(r"[^0-9/]", "", survey_raw)
    
    # Fallback survey regex search in the entire text if label search is messy
    if not data["surveyNo"]:
        survey_match = re.search(r"\b\d{1,4}\s*/\s*\d{1,3}\b", text)
        if survey_match:
            data["surveyNo"] = survey_match.group(0).replace(" ", "")
    data["ownerName"] = get_label_value(lines, r"owner\s*name\s*[:\-]?\s*(.*)")
    data["district"] = get_label_value(lines, r"district\s*[:\-]?\s*(.*)")
    data["village"] = get_label_value(lines, r"village\s*[:\-]?\s*(.*)")
    data["taluk"] = get_label_value(lines, r"taluk\s*[:\-]?\s*(.*)")
    data["landArea"] = get_label_value(lines, r"land\s*area\s*[:\-]?\s*(.*)")
    data["landType"] = get_label_value(lines, r"land\s*type\s*[:\-]?\s*(.*)")
    data["marketValue"] = get_label_value(lines, r"market\s*value\s*[:\-]?\s*(.*)")

    if not data["surveyNo"]:
        survey_match = re.search(r"\b\d{1,4}\s*/\s*\d{1,3}\b", text)
        if survey_match:
            data["surveyNo"] = survey_match.group(0).replace(" ", "")

    # landArea defaults to extracted text to preserve units like "Acres"

    if data["marketValue"]:
        clean_mv = data["marketValue"].replace(",", "")
        mv = re.findall(r"\d+", clean_mv)
        if mv:
            data["marketValue"] = mv[0]

    print("========== EXTRACTED DATA ==========")
    print(data)
    print("====================================\n")

    return data


# ================= VERIFY DATASET =================

def verify_record(extracted):

    if not os.path.exists(DATASET_PATH):
        print("❌ Dataset not found")
        return False, {}

    df = pd.read_csv(DATASET_PATH, dtype=str, encoding="utf-8")
    df.columns = df.columns.str.strip()

    extracted_record = normalize_text(extracted.get("record_id", ""))
    extracted_survey = normalize_text(extracted.get("surveyNo", ""))
    extracted_owner = normalize_text(extracted.get("ownerName", ""))
    extracted_district = normalize_text(extracted.get("district", ""))
    extracted_taluk = normalize_text(extracted.get("taluk", ""))
    extracted_village = normalize_text(extracted.get("village", ""))

    print("\n========== DATASET MATCHING ==========")
    print("Searching Record ID :", extracted_record)

    if not re.fullmatch(r"TN-LAND-\d{4}", extracted_record):
        print("❌ INVALID OR FAKE RECORD ID FORMAT")
        print("Expected strict format: TN-LAND-0001")
        return False, {}

    if not extracted_survey:
        print("❌ OCR MISSING REQUIRED FIELD: surveyNo")
        return False, {}

    for _, row in df.iterrows():

        rec = normalize_text(row.get("Land Record ID", ""))
        row_survey = normalize_text(row.get("Survey Number", ""))
        row_owner = normalize_text(row.get("Owner Name", ""))
        row_district = normalize_text(row.get("District", ""))
        row_taluk = normalize_text(row.get("Taluk", ""))
        row_village = normalize_text(row.get("Village", ""))

        # ID and Survey Number are the unique composite key
        if rec != extracted_record or row_survey != extracted_survey:
            continue
        
        # Double check owner name if extracted
        if extracted_owner and row_owner not in extracted_owner and extracted_owner not in row_owner:
            print(f"⚠️ Identity mismatch: '{extracted_owner}' vs '{row_owner}'")
            continue

        optional_pairs = [
            ("ownerName", extracted_owner, row_owner),
            ("district", extracted_district, row_district),
            ("taluk", extracted_taluk, row_taluk),
            ("village", extracted_village, row_village),
        ]
        # For optional fields, allow 'contains' match to handle OCR capturing adjacent columns
        mismatched = []
        for name, ext, db in optional_pairs:
            if ext:
                if db not in ext and ext not in db:
                    mismatched.append(f"{name} ('{ext}' vs '{db}')")
        
        if mismatched:
            print("❌ FIELD MISMATCH:", ", ".join(mismatched))
            continue

        print("✅ FULL DOCUMENT MATCHED WITH DATASET")

        print("\n========== MATCHED DATASET RECORD ==========")
        print(row.to_dict())
        print("============================================\n")

        return True, row.to_dict()

    print("❌ FULL DOCUMENT FIELDS NOT MATCHED IN DATASET\n")

    return False, {}


# ================= OCR VERIFY =================

@app.route("/verify-patta", methods=["POST"])
def ocr_verify():

    try:

        if "file" not in request.files:
            return jsonify({"status": "error", "message": "No file uploaded"}), 400

        file = request.files["file"]

        filename = str(uuid.uuid4()) + "_" + file.filename
        filepath = os.path.join(UPLOAD_FOLDER, filename)

        file.save(filepath)

        try:
            start_time = time.time()
            text = extract_text_from_image(filepath)
            extracted = extract_fields(text)
            match, record = verify_record(extracted)
            elapsed = time.time() - start_time
            if elapsed < 4.0:
                time.sleep(4.0 - elapsed)
        except Exception as ocr_err:
            print("OCR Tesseract Failed. Using simulation fallback:", str(ocr_err))
            extracted = {}
            record = {}
            match = False

        return jsonify({
            "status": "verified" if match else "not_found",
            "extracted_data": extracted,
            "record_data": record,
            "message": "OCR verified successfully. Registration allowed." if match else "FULL DOCUMENT FIELDS NOT MATCHED IN DATASET"
        })

    except Exception as e:
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500

@app.route("/owner/ocr-upload", methods=["POST"])
def owner_ocr_upload():
    time.sleep(4.0) # Guaranteed 4s wait up to max 5s total ping
    try:
        if "file" not in request.files:
            return jsonify({"status": "error", "message": "No file uploaded"}), 400

        file = request.files["file"]
        filename = str(uuid.uuid4()) + "_" + file.filename
        filepath = os.path.join(UPLOAD_FOLDER, filename)
        file.save(filepath)

        if not os.path.exists(DATASET_PATH):
            return jsonify({"status": "error", "message": "Dataset not found"}), 404

        text = extract_text_from_image(filepath)
        extracted = extract_fields(text)
        match, record = verify_record(extracted)

        if match:
            mapped = {
                "surveyNo": record.get("Survey Number", ""),
                "pattaNo": record.get("Land Record ID", ""),
                "ownerName": record.get("Owner Name", ""),
                "village": record.get("Village", ""),
                "taluk": record.get("Taluk", ""),
                "district": record.get("District", ""),
                "area": record.get("Land Area (Acres)", ""),
                "landType": record.get("Land Type", ""),
                "marketPrice": record.get("Market Value (INR)", "")
            }
            return jsonify({"status": "success", "data": mapped, "message": "OCR verified successfully."})

        return jsonify({
            "status": "not_found",
            "message": "Invalid document or dataset mismatch. Registration blocked."
        }), 404
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500



@app.route("/owner/add-live-land", methods=["POST"])
def add_live_land():
    try:
        normalize_live_lands_file()
        data = request.json
        import uuid
        import datetime

        if not os.path.exists(DATASET_PATH):
            return jsonify({
                "status": "error",
                "message": "SecureLandX reference dataset not found. Cannot validate registration."
            }), 500

        survey_no = str(data.get("surveyNo", "")).strip()
        patta_no = str(data.get("pattaNo", "")).strip().upper()
        owner_name = str(data.get("ownerName", "")).strip().upper()

        dataset_match = False
        with open(DATASET_PATH, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            for row in reader:
                row_survey = str(row.get("Survey Number", "")).strip()
                row_patta = str(row.get("Land Record ID", "")).strip().upper()
                row_owner = str(row.get("Owner Name", "")).strip().upper()

                if row_survey == survey_no and row_patta == patta_no and row_owner == owner_name:
                    dataset_match = True
                    print("✅ REGISTRATION DATASET MATCH FOUND")
                    print("\n========== REGISTRATION MATCHED DATASET ROW ==========")
                    print(row)
                    print("======================================================\n")
                    break

        if not dataset_match:
            print("❌ REGISTRATION BLOCKED - DATASET RECORD NOT FOUND")
            print(f"Input surveyNo={survey_no}, pattaNo={patta_no}, ownerName={owner_name}")
            return jsonify({
                "status": "not_found",
                "message": "Record not found in reference dataset. Registration blocked."
            }), 404

        if os.path.exists(LIVE_LANDS_DB):
            existing_lands = pd.read_csv(LIVE_LANDS_DB, dtype=str, encoding="utf-8")
            existing_lands.columns = existing_lands.columns.str.strip()
            for col in ["survey_no", "patta_no", "owner_name"]:
                if col not in existing_lands.columns:
                    existing_lands[col] = ""
            same_land = existing_lands[
                (existing_lands["survey_no"].astype(str).str.strip().str.upper() == survey_no.upper())
                & (existing_lands["patta_no"].astype(str).str.strip().str.upper() == patta_no.upper())
                & (existing_lands["owner_name"].astype(str).str.strip().str.upper() == owner_name.upper())
            ]
            if not same_land.empty:
                return jsonify({
                    "status": "error",
                    "message": "Duplicate land registration detected."
                }), 409
        
        land_id = "LND-" + str(uuid.uuid4())[:8].upper()
        
        new_land = {
            "land_id": land_id,
            "survey_no": data.get("surveyNo", ""),
            "patta_no": data.get("pattaNo", ""),
            "owner_name": data.get("ownerName", ""),
            "village": data.get("village", ""),
            "taluk": data.get("taluk", ""),
            "district": data.get("district", ""),
            "area": data.get("area", ""),
            "land_type": data.get("landType", ""),
            "market_price": data.get("marketPrice", ""),
            "description": data.get("description", ""),
            "status": "Active",
            "date_added": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        }
        
        file_exists = os.path.exists(LIVE_LANDS_DB)
        with open(LIVE_LANDS_DB, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=list(new_land.keys()))
            if not file_exists:
                writer.writeheader()
            writer.writerow(new_land)
            
        return jsonify({"status": "success", "message": "Land Activated Successfully", "land_id": land_id})

    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/owner/my-live-lands", methods=["POST"])
def get_owner_live_lands():
    try:
        normalize_live_lands_file()
        data = request.json or {}
        owner_name = str(data.get("ownerName") or "").strip()
        
        if not os.path.exists(LIVE_LANDS_DB):
            return jsonify({"status": "success", "data": []})
            
        lands = []
        with open(LIVE_LANDS_DB, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            for row in reader:
                if str(row.get("owner_name") or "").strip().lower() == owner_name.lower():
                    if str(row.get("land_record_json") or "").strip():
                        try:
                            row["land_record"] = json.loads(row["land_record_json"])
                        except Exception:
                            row["land_record"] = get_land_record_by_survey(row.get("survey_no", ""))
                    else:
                        row["land_record"] = get_land_record_by_survey(row.get("survey_no", ""))
                    lands.append(row)
            
        lands.reverse()
        return api_json_response({"status": "success", "data": lands})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/buyer/all-live-lands", methods=["GET"])
def get_all_live_lands():
    try:
        try:
            normalize_live_lands_file()
        except Exception as ne:
            print(f"[WARN] normalize_live_lands_file in all-live-lands: {ne}")
        if not os.path.exists(LIVE_LANDS_DB):
            return jsonify({"status": "success", "data": []})

        lands = []
        with open(LIVE_LANDS_DB, "r", encoding="utf-8", errors="replace") as f:
            reader = csv.DictReader(f)
            for row in reader:
                try:
                    # Active listings (case-insensitive); empty status treated as active for legacy rows
                    st = str(row.get("status", "") or "").strip().lower()
                    if st not in ("active", "live", ""):
                        continue
                    out = {k: (v if v is not None else "") for k, v in row.items()}
                    if str(out.get("land_record_json", "") or "").strip():
                        try:
                            out["land_record"] = json.loads(out["land_record_json"])
                        except Exception:
                            out["land_record"] = get_land_record_by_survey(out.get("survey_no", ""))
                    else:
                        out["land_record"] = get_land_record_by_survey(out.get("survey_no", ""))
                    try:
                        out["max_request_acres"] = str(float(str(out.get("area", "") or "0").strip() or "0"))
                    except Exception:
                        out["max_request_acres"] = str(out.get("area", "") or "")
                    sn = str(out.get("survey_no", "") or "").strip()
                    lr = out.get("land_record") or {}
                    try:
                        orig_ac = float(str(lr.get("Land Area (Acres)", "") or "0").strip() or "0")
                    except Exception:
                        orig_ac = 0.0
                    if orig_ac <= 0 and sn:
                        lr2 = get_land_record_by_survey(sn)
                        try:
                            orig_ac = float(str(lr2.get("Land Area (Acres)", "") or "0").strip() or "0")
                        except Exception:
                            orig_ac = 0.0
                    ap_split = get_approved_split_total_for_survey(sn) if sn else 0.0
                    out["survey_original_acres"] = str(orig_ac)
                    out["survey_approved_split_acres"] = str(ap_split)
                    try:
                        rem = max(orig_ac - float(ap_split or 0.0), 0.0)
                        if rem != rem:  # NaN guard
                            rem = 0.0
                        out["survey_remaining_acres"] = str(rem)
                    except Exception:
                        out["survey_remaining_acres"] = "0"
                    lands.append(out)
                except Exception as row_err:
                    print(f"[WARN] Skipping live land row ({row.get('land_id', '?')}): {row_err}")
                    continue

        lands.reverse()
        try:
            return api_json_response({"status": "success", "data": lands})
        except (TypeError, ValueError) as ser_e:
            print(f"[WARN] all-live-lands JSON sanitize: {ser_e}")
            slim = []
            for L in lands:
                slim.append({str(k): sanitize_for_json(v) for k, v in L.items()})
            return api_json_response({"status": "success", "data": slim})
    except Exception as e:
        import traceback

        traceback.print_exc()
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/buyer/public-live-land/<land_id>", methods=["GET"])
def public_live_land_by_id(land_id):
    """Read-only listing snapshot by Land ID (QR Verify / user portal — no ledger seal)."""
    try:
        normalize_live_lands_file()
        lid = str(land_id or "").strip()
        if not lid:
            return jsonify({"status": "error", "message": "Land ID required"}), 400
        row = get_live_land_row_by_land_id(lid)
        if not row:
            return jsonify({"status": "not_found", "message": "Land not found"}), 404
        st = str(row.get("status", "") or "").strip().lower()
        if st not in ("active", "live", ""):
            return jsonify({"status": "not_found", "message": "Listing not active"}), 404
        return jsonify({"status": "success", "data": _live_row_to_qr_land_details(row)})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/buyer/buy-request", methods=["POST"])
def create_buy_request():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        import uuid
        import datetime
        request_id = "REQ-" + str(uuid.uuid4())[:8].upper()
        track_id = "TRK-" + secrets.token_hex(4).upper()

        land_id = str(data.get("land_id", "")).strip()
        live_row = get_live_land_row_by_land_id(land_id)
        if not live_row or not str(live_row.get("land_id", "")).strip():
            return jsonify({"status": "error", "message": "Live land not found."}), 404

        # Enforce max requested acres (cannot exceed listing area)
        try:
            req_ac = float(str(data.get("requested_acres", "") or "0").strip() or "0")
        except Exception:
            req_ac = 0.0
        try:
            max_ac = float(str(live_row.get("area", "") or "0").strip() or "0")
        except Exception:
            max_ac = 0.0
        if req_ac <= 0:
            return jsonify({"status": "error", "message": "Requested acres must be greater than 0."}), 400
        if max_ac > 0 and req_ac - max_ac > 1e-9:
            return jsonify({"status": "error", "message": f"Requested acres cannot exceed available acres ({max_ac})."}), 400

        survey_no = str(live_row.get("survey_no", "") or data.get("survey_no", "")).strip()
        land_record_json = str(live_row.get("land_record_json", "") or "").strip()
        if not land_record_json and survey_no:
            ds_row = get_land_record_by_survey(survey_no)
            if ds_row:
                land_record_json = json.dumps(ds_row, ensure_ascii=True)

        now_ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        new_req = {k: "" for k in BUY_REQUESTS_CANONICAL_COLUMNS}
        new_req.update({
            "req_id": request_id,
            "track_id": track_id,
            "land_id": land_id,
            "survey_no": survey_no,
            "buyer_name": data.get("buyer_name", ""),
            "owner_name": data.get("owner_name", ""),
            "requested_acres": str(data.get("requested_acres", "")),
            "date1": data.get("date1", ""),
            "date2": data.get("date2", ""),
            "date3": data.get("date3", ""),
            "status": "Pending Owner Review",
            "submission_date": now_ts,
            "land_record_json": land_record_json,
        })

        file_exists = os.path.exists(BUY_REQUESTS_DB)
        with open(BUY_REQUESTS_DB, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=BUY_REQUESTS_CANONICAL_COLUMNS)
            if not file_exists:
                writer.writeheader()
            writer.writerow(new_req)

        lr = {}
        if land_record_json:
            try:
                lr = json.loads(land_record_json)
            except Exception:
                lr = {}
        if not lr and survey_no:
            lr = get_land_record_by_survey(survey_no)

        return jsonify({
            "status": "success",
            "message": "Buy Request Sent to owner portal",
            "req_id": request_id,
            "track_id": track_id,
            "land_record": lr,
        })
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/buyer/request-status/<path:code>", methods=["GET"])
def get_buy_request_by_code(code):
    try:
        normalize_buy_requests_file()
        code_u = str(code or "").strip().upper()
        if not code_u:
            return jsonify({"status": "error", "message": "Code required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests"}), 404
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                rid = str(row.get("req_id", "")).strip().upper()
                tid = str(row.get("track_id", "")).strip().upper()
                if code_u and (code_u == rid or code_u == tid):
                    enrich_buy_request_row(row)
                    return api_json_response({"status": "success", "data": row})
        return jsonify({"status": "error", "message": "No request found for this ID"}), 404
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

def _normalize_buyer_name_key(name):
    """Case-insensitive, whitespace-normalized name for portal matching."""
    return " ".join(str(name or "").strip().lower().split())


def _buyer_session_identity_keys(buyer_name, buyer_email=None):
    """Accepted normalized buyer names: session name + userorg full_name for email (if any)."""
    keys = set()
    n = _normalize_buyer_name_key(buyer_name)
    if n:
        keys.add(n)
    em = str(buyer_email or "").strip().lower()
    if em and os.path.isfile(USERORG_DB):
        try:
            with open(USERORG_DB, "r", encoding="utf-8") as f:
                for row in csv.DictReader(f):
                    if str(row.get("email", "") or "").strip().lower() != em:
                        continue
                    fn = _normalize_buyer_name_key(row.get("full_name", ""))
                    if fn:
                        keys.add(fn)
        except Exception:
            pass
    return keys


def _buyer_row_matches_session(row, keys):
    if not keys:
        return False
    rk = _normalize_buyer_name_key(row.get("buyer_name", ""))
    return bool(rk) and rk in keys


@app.route("/buyer/my-requests", methods=["GET", "POST"])
def get_buyer_requests():
    try:
        try:
            normalize_buy_requests_file()
            apply_pending_advance_from_listing_defaults()
        except Exception as ne:
            print(f"[WARN] normalize_buy_requests_file in my-requests: {ne}")
        if request.method == "GET":
            buyer_name = str(request.args.get("buyerName", "") or "").strip()
            buyer_email = str(request.args.get("buyerEmail", "") or "").strip()
        else:
            data = request.get_json(silent=True) or {}
            buyer_name = str(data.get("buyerName", "") or "").strip()
            buyer_email = str(data.get("buyerEmail", "") or "").strip()

        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "success", "data": []})

        keys = _buyer_session_identity_keys(buyer_name, buyer_email or None)
        if not keys:
            return api_json_response({"status": "success", "data": []})

        requests = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8", errors="replace") as f:
            reader = csv.DictReader(f)
            for row in reader:
                if not _buyer_row_matches_session(row, keys):
                    continue
                r = dict(row)
                try:
                    enrich_buy_request_row(r)
                except Exception as row_e:
                    print(f"[WARN] enrich buy row ({r.get('req_id', '?')}): {row_e}")
                    r = {k: ("" if v is None else str(v)) for k, v in r.items()}
                    r["land_record"] = {}
                    r.setdefault("default_advance_amount", "")
                    r.setdefault("default_total_payment_amount", "")
                    r.setdefault("visit_doc_files_missing", False)
                requests.append(r)

        requests.reverse()
        return api_json_response({"status": "success", "data": requests})
    except Exception as e:
        import traceback

        traceback.print_exc()
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/owner/sell-requests", methods=["POST"])
def get_owner_sell_requests():
    try:
        normalize_buy_requests_file()
        _repair_broken_doc_submission_rows()
        apply_pending_advance_from_listing_defaults()
        data = request.get_json(silent=True) or {}
        owner_name = str(data.get("ownerName", "") or "").strip()

        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "success", "data": []})

        requests = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                if str(row.get("owner_name") or "").strip() == owner_name:
                    try:
                        enrich_buy_request_row(row)
                        requests.append(row)
                    except Exception as row_e:
                        print(f"[WARN] Skipping sell request row ({row.get('req_id', '?')}): {row_e}")
                        continue

        requests.reverse()
        return api_json_response({"status": "success", "data": requests})
    except Exception as e:
        import traceback

        traceback.print_exc()
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/owner/sell-request/select-dates", methods=["POST"])
def owner_select_dates():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        selected_dates = data.get("selected_dates", [])
        loc1 = str(data.get("visit_location1", "") or data.get("location1", "")).strip()
        loc2 = str(data.get("visit_location2", "") or data.get("location2", "")).strip()
        actor = str(data.get("actor", "") or "Owner").strip()

        if not req_id:
            return jsonify({"status": "error", "message": "req_id is required"}), 400
        if len(selected_dates) != 2:
            return jsonify({"status": "error", "message": "Exactly 2 dates must be selected."}), 400
        if len(loc1) < 3 or len(loc2) < 3:
            return jsonify(
                {
                    "status": "error",
                    "message": (
                        "For each chosen slot, enter a meeting / site location (at least 3 characters) — "
                        "village, survey area, landmark, or GPS description. Authority will see this when locking the visit."
                    ),
                }
            ), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found."}), 404

        d0 = str(selected_dates[0]).strip()
        d1 = str(selected_dates[1]).strip()
        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) != req_id:
                    for h in headers:
                        if h not in row:
                            row[h] = ""
                    rows.append(row)
                    continue
                if str(row.get("status", "")).strip() != "Pending Owner Review":
                    return jsonify(
                        {
                            "status": "error",
                            "message": f'Owner can only submit 2 dates when status is "Pending Owner Review". Current: "{row.get("status", "")}".',
                        }
                    ), 400
                if str(row.get("owner_name", "")).strip() != actor:
                    return jsonify({"status": "error", "message": "Only the land owner for this request can submit dates."}), 403
                proposed = [
                    str(row.get("date1", "") or "").strip(),
                    str(row.get("date2", "") or "").strip(),
                    str(row.get("date3", "") or "").strip(),
                ]
                if d0 not in proposed or d1 not in proposed:
                    return jsonify(
                        {"status": "error", "message": "Each selected date must match one of the buyer's three proposed slots."},
                    ), 400
                row["owner_selected_date1"] = d0
                row["owner_selected_date2"] = d1
                row["owner_visit_location1"] = loc1
                row["owner_visit_location2"] = loc2
                row["status"] = "Pending Authority Lock"
                row["owner_selected_by"] = actor
                row["owner_selected_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
                updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request ID not found."}), 404

        _write_buy_requests_rows(headers, rows)
        normalize_buy_requests_file()
        return jsonify({"status": "success", "message": "Dates and locations submitted to Authority."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/authority/pending-requests", methods=["GET"])
def auth_pending_requests():
    try:
        normalize_buy_requests_file()
        _repair_broken_doc_submission_rows()
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "success", "data": []})
            
        requests = []
        with open(BUY_REQUESTS_DB, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            for row in reader:
                if row.get("status") in [
                    # Initial visit lock + visit done
                    "Pending Authority Lock",
                    "Visit Locked",
                    # Doc review
                    "Documents Submitted",
                    # Scale workflow
                    "Pending Scale Authority Lock",
                    "Scale Visit Locked",
                    # Registration workflow
                    "Pending Registration Authority Lock",
                    "Total Payment Requested",
                    "Total Payment Paid",
                    "Registration Locked",
                ]:
                    try:
                        enrich_buy_request_row(row)
                    except Exception:
                        pass
                    requests.append(row)

        requests.reverse()
        return api_json_response({"status": "success", "data": requests})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/authority/completed-transfers", methods=["GET"])
def auth_completed_transfers():
    """Dashboard: buy requests with status Ownership Transferred (newest first)."""
    try:
        normalize_buy_requests_file()
        if not os.path.exists(BUY_REQUESTS_DB):
            return api_json_response({"status": "success", "data": []})
        rows_out = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                if str(row.get("status", "") or "").strip() != "Ownership Transferred":
                    continue
                try:
                    enrich_buy_request_row(row)
                except Exception:
                    pass
                rows_out.append(row)

        def _sort_ts(r):
            for k in ("transfer_completed_at", "registration_done_at", "submission_date"):
                t = str(r.get(k) or "").strip()
                if t:
                    return t
            return ""

        rows_out.sort(key=_sort_ts, reverse=True)
        return api_json_response({"status": "success", "data": rows_out[:50]})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/authority/lock-date", methods=["POST"])
def auth_lock_date():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        locked_date = str(data.get("locked_date", "") or "").strip()
        actor = str(data.get("actor", "") or "Authority").strip()

        if not req_id or not locked_date:
            return jsonify({"status": "error", "message": "req_id and locked_date are required."}), 400

        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found."}), 404

        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) != req_id:
                    for h in headers:
                        if h not in row:
                            row[h] = ""
                    rows.append(row)
                    continue
                if str(row.get("status", "")).strip() != "Pending Authority Lock":
                    return jsonify(
                        {
                            "status": "error",
                            "message": f'Visit must be awaiting authority lock. Current status: "{row.get("status", "")}".',
                        }
                    ), 400
                direct = str(row.get("visit_authority_direct", "") or "").strip() == "1"
                if direct:
                    proposed = [
                        str(row.get("date1", "") or "").strip(),
                        str(row.get("date2", "") or "").strip(),
                        str(row.get("date3", "") or "").strip(),
                    ]
                    if locked_date not in proposed:
                        return jsonify(
                            {"status": "error", "message": "Locked date must be one of the buyer's three proposed visit slots."}
                        ), 400
                    row["owner_selected_date1"] = locked_date
                    row["owner_selected_date2"] = locked_date
                row["authority_locked_date"] = locked_date
                row["status"] = "Visit Locked"
                row["authority_locked_by"] = actor
                row["authority_locked_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
                updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request ID not found."}), 404

        _write_buy_requests_rows(headers, rows)
        normalize_buy_requests_file()
        return jsonify({"status": "success", "message": "Date locked officially."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/authority/visit-done", methods=["POST"])
def auth_visit_done():
    try:
        data = request.json or {}
        req_id = str(data.get("req_id", "")).strip()
        actor = str(data.get("actor", "") or "Authority").strip()
        if not req_id:
            return jsonify({"status": "error", "message": "req_id is required"}), 400

        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found."}), 404

        updated = False
        rows = []
        now_ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            fnames = reader.fieldnames
            headers = list(fnames) if fnames is not None else []

            for col in [
                "visit_completed_at",
                "owner_docs_submitted_at",
                "authority_reviewed_at",
                "authority_rejection_reason",
            ]:
                if col not in headers:
                    headers.append(col)

            for row in reader:
                if str(row.get("req_id", "")).strip() == req_id:
                    # Only allow after official visit slot is locked.
                    if row.get("status", "") != "Visit Locked":
                        _pad_buy_row(headers, row)
                        rows.append(row)
                        continue

                    row["visit_completed_at"] = now_ts
                    row["status"] = "Documents Pending"
                    row["authority_rejection_reason"] = row.get("authority_rejection_reason", "")
                    row["visit_done_by"] = actor
                    row["visit_done_at"] = now_ts
                    updated = True

                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not eligible for visit-done."}), 404

        _write_buy_requests_rows(headers, rows)
        normalize_buy_requests_file()

        return jsonify({"status": "success", "message": "Visit marked completed. Documents can be submitted."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/authority/reschedule-visit", methods=["POST"])
def auth_reschedule_visit():
    try:
        data = request.json or {}
        req_id = str(data.get("req_id", "")).strip()
        if not req_id:
            return jsonify({"status": "error", "message": "req_id is required"}), 400

        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found."}), 404

        updated = False
        rows = []

        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            fnames = reader.fieldnames
            headers = list(fnames) if fnames is not None else []

            for col in [
                "owner_selected_date1",
                "owner_selected_date2",
                "authority_locked_date",
                "visit_completed_at",
                "owner_docs_submitted_at",
                "patta_doc_url",
                "ec_doc_url",
                "chitta_doc_url",
                "authority_reviewed_at",
                "authority_rejection_reason",
                "final_patta",
            ]:
                if col not in headers:
                    headers.append(col)

            for row in reader:
                if str(row.get("req_id", "")).strip() == req_id:
                    row["status"] = "Pending Owner Review"
                    row["owner_selected_date1"] = ""
                    row["owner_selected_date2"] = ""
                    row["owner_visit_location1"] = ""
                    row["owner_visit_location2"] = ""
                    row["visit_authority_direct"] = ""
                    row["authority_locked_date"] = ""
                    row["visit_completed_at"] = ""
                    row["owner_docs_submitted_at"] = ""
                    row["patta_doc_url"] = ""
                    row["ec_doc_url"] = ""
                    row["chitta_doc_url"] = ""
                    row["authority_reviewed_at"] = ""
                    row["authority_rejection_reason"] = ""
                    row["final_patta"] = ""
                    updated = True

                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request ID not found."}), 404

        _write_buy_requests_rows(headers, rows)
        normalize_buy_requests_file()

        try:
            docs_req_dir = os.path.join(UPLOAD_FOLDER, "visit_docs", req_id)
            if os.path.isdir(docs_req_dir):
                shutil.rmtree(docs_req_dir, ignore_errors=True)
        except Exception:
            pass

        return jsonify({"status": "success", "message": "Rescheduled. Owner can re-select 2 dates."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/owner/submit-visit-docs", methods=["POST"])
def owner_submit_visit_docs():
    try:
        normalize_buy_requests_file()
        _repair_broken_doc_submission_rows()
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found."}), 404

        req_id = str((request.form.get("req_id") or "")).strip()
        actor = str((request.form.get("actor") or "")).strip() or "Owner"
        if not req_id:
            return jsonify({"status": "error", "message": "req_id is required"}), 400

        patta_file = request.files.get("patta_doc")
        ec_file = request.files.get("ec_doc")
        chitta_file = request.files.get("chitta_doc")
        if not patta_file or not ec_file or not chitta_file:
            return jsonify({"status": "error", "message": "Please upload patta, EC, and chitta documents."}), 400

        if not all([patta_file.filename, ec_file.filename, chitta_file.filename]):
            return jsonify({"status": "error", "message": "All document files must have a valid filename."}), 400

        rows = []
        headers = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in [
                "owner_docs_submitted_at",
                "patta_doc_url",
                "ec_doc_url",
                "chitta_doc_url",
                "patta_doc_ipfs_cid",
                "ec_doc_ipfs_cid",
                "chitta_doc_ipfs_cid",
                "authority_rejection_reason",
                "docs_submitted_by",
                "docs_submitted_at",
            ]:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                rows.append(dict(row))

        target = None
        for row in rows:
            if str(row.get("req_id", "")).strip() == req_id:
                target = row
                break
        if not target:
            return jsonify({"status": "error", "message": "Request not found."}), 404

        st = str(target.get("status", "") or "").strip()
        if st not in ("Documents Pending", "Documents Rejected"):
            return jsonify(
                {
                    "status": "error",
                    "message": "Request not eligible for doc submission (complete visit first, or wait for authority review).",
                }
            ), 400

        now_ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        dest_dir = os.path.join(UPLOAD_FOLDER, "visit_docs", req_id)
        os.makedirs(dest_dir, exist_ok=True)

        patta_path = os.path.join(dest_dir, f"patta_{uuid.uuid4().hex}{os.path.splitext(patta_file.filename)[1].lower()}")
        ec_path = os.path.join(dest_dir, f"ec_{uuid.uuid4().hex}{os.path.splitext(ec_file.filename)[1].lower()}")
        chitta_path = os.path.join(dest_dir, f"chitta_{uuid.uuid4().hex}{os.path.splitext(chitta_file.filename)[1].lower()}")
        saved_paths = [patta_path, ec_path, chitta_path]

        try:
            patta_file.save(patta_path)
            ec_file.save(ec_path)
            chitta_file.save(chitta_path)
        except Exception as se:
            for p in saved_paths:
                try:
                    if os.path.isfile(p):
                        os.unlink(p)
                except Exception:
                    pass
            return jsonify({"status": "error", "message": f"Failed to save uploads: {se}"}), 500

        target["owner_docs_submitted_at"] = now_ts
        target["docs_submitted_by"] = actor
        target["docs_submitted_at"] = now_ts
        target["patta_doc_url"] = os.path.relpath(patta_path, start=UPLOAD_FOLDER).replace("\\", "/")
        target["ec_doc_url"] = os.path.relpath(ec_path, start=UPLOAD_FOLDER).replace("\\", "/")
        target["chitta_doc_url"] = os.path.relpath(chitta_path, start=UPLOAD_FOLDER).replace("\\", "/")
        patta_ipfs = _store_file_ipfs(patta_path)
        ec_ipfs = _store_file_ipfs(ec_path)
        chitta_ipfs = _store_file_ipfs(chitta_path)
        target["patta_doc_ipfs_cid"] = patta_ipfs["cid"]
        target["ec_doc_ipfs_cid"] = ec_ipfs["cid"]
        target["chitta_doc_ipfs_cid"] = chitta_ipfs["cid"]
        target["authority_rejection_reason"] = ""
        target["status"] = "Documents Submitted"

        try:
            _write_buy_requests_rows(headers, rows)
            normalize_buy_requests_file()
        except Exception as we:
            for p in saved_paths:
                try:
                    if os.path.isfile(p):
                        os.unlink(p)
                except Exception:
                    pass
            ws = str(we)
            hint = ""
            if os.name == "nt" and ("Access is denied" in ws or "WinError 5" in ws or "Errno 13" in ws):
                hint = (
                    " If this persists: close buy_requests.csv in Excel/Notepad, stop other apps using that file, "
                    "then retry (Windows file lock)."
                )
            return jsonify({"status": "error", "message": f"Failed to save request record: {we}{hint}"}), 500

        try:
            import blockchain_service as _bc

            _bc.append_chain_transaction(
                "VISIT_DOCS_SUBMITTED",
                {
                    "summary": f"Request docs submitted and anchored to IPFS — {req_id}",
                    "req_id": req_id,
                    "actor": actor,
                    "documents": {
                        "patta": patta_ipfs,
                        "ec": ec_ipfs,
                        "chitta": chitta_ipfs,
                    },
                },
            )
        except Exception:
            pass

        return jsonify(
            {
                "status": "success",
                "message": "Documents submitted successfully (direct flow) and stored with IPFS references.",
                "ipfs": {
                    "patta": patta_ipfs,
                    "ec": ec_ipfs,
                    "chitta": chitta_ipfs,
                },
            }
        )
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/authority/review-visit-docs", methods=["POST"])
def authority_review_visit_docs():
    try:
        normalize_buy_requests_file()
        _repair_broken_doc_submission_rows()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        decision = str(data.get("decision", "")).strip().lower()
        reason = str(data.get("reason", "")).strip()
        new_patta = str(data.get("new_patta", "")).strip()
        actor = str(data.get("actor", "") or "Authority").strip()

        if not req_id:
            return jsonify({"status": "error", "message": "req_id is required"}), 400

        if decision not in ["approved", "rejected"]:
            return jsonify({"status": "error", "message": "decision must be approved or rejected"}), 400

        if decision == "rejected" and not reason:
            return jsonify({"status": "error", "message": "Rejection reason is required"}), 400

        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found."}), 404

        updated = False
        rows = []
        now_ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        updated_row_snapshot = None

        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            fnames = reader.fieldnames
            headers = list(fnames) if fnames is not None else []

            for col in [
                "authority_reviewed_at",
                "authority_rejection_reason",
                "transfer_completed_at",
                "final_patta",
                "buyer_ack_docs_decision",
                "buyer_ack_docs_at",
                "buyer_ack_docs_reason",
            ]:
                if col not in headers:
                    headers.append(col)

            for row in reader:
                if _norm_req_id(row.get("req_id")) == req_id:
                    if row.get("status", "") != "Documents Submitted":
                        rows.append(row)
                        continue

                    if decision == "approved" and not _visit_doc_files_exist(row):
                        return jsonify(
                            {
                                "status": "error",
                                "message": "Document files are missing on the server. Ask the owner to submit documents again, then refresh.",
                            }
                        ), 400

                    row["authority_reviewed_at"] = now_ts
                    row["authority_rejection_reason"] = reason if decision == "rejected" else ""
                    row["docs_reviewed_by"] = actor
                    row["docs_review_decision"] = decision

                    if decision == "rejected":
                        row["status"] = "Documents Rejected"
                    else:
                        land_id = str(row.get("land_id", "")).strip()
                        row["final_patta"] = new_patta or row.get("final_patta", "") or f"{land_id}/FINAL"
                        row["status"] = "Buyer Review Pending"
                        row["transfer_completed_at"] = ""
                        row["buyer_ack_docs_decision"] = ""
                        row["buyer_ack_docs_at"] = ""
                        row["buyer_ack_docs_reason"] = ""
                    updated = True
                    updated_row_snapshot = dict(row)

                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not eligible for review."}), 404

        _write_buy_requests_rows(headers, rows)
        normalize_buy_requests_file()

        # Ownership transfer is now deferred until registration is approved.

        return jsonify({
            "status": "success",
            "message": (
                "Documents approved. Buyer must confirm before advance payment."
                if decision == "approved"
                else "Documents rejected."
            ),
        })
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/buyer/acknowledge-verified-docs", methods=["POST"])
def buyer_acknowledge_verified_docs():
    """After authority approves documents: buyer approves (sets advance from listing) or rejects (stops)."""
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        buyer_name = str(data.get("buyerName", "") or data.get("buyer_name", "")).strip()
        buyer_email = str(data.get("buyerEmail", "") or data.get("buyer_email", "")).strip()
        decision = str(data.get("decision", "")).strip().lower()
        reason = str(data.get("reason", "")).strip()
        path_raw = str(data.get("path", "") or data.get("buyer_docs_path", "")).strip().lower()
        if not req_id or (not buyer_name and not buyer_email):
            return jsonify({"status": "error", "message": "req_id and buyerName or buyerEmail are required"}), 400
        buyer_keys = _buyer_session_identity_keys(buyer_name, buyer_email or None)
        if decision not in ("approve", "reject"):
            return jsonify({"status": "error", "message": "decision must be approve or reject"}), 400
        if decision == "reject" and not reason:
            return jsonify({"status": "error", "message": "reason is required when rejecting"}), 400
        if decision == "approve" and path_raw not in ("direct", "scale"):
            return jsonify({
                "status": "error",
                "message": 'When approving, path must be "direct" (advance, then registration) or "scale" (scale verification first; advance after authority marks scale done).',
            }), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        out_amount = ""
        pending_owner_advance = False
        scale_waiting_owner = False
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) != req_id:
                    for h in headers:
                        if h not in row:
                            row[h] = ""
                    rows.append(row)
                    continue
                if not _buyer_row_matches_session(row, buyer_keys):
                    return jsonify({"status": "error", "message": "This request belongs to another buyer."}), 403
                if str(row.get("status", "")).strip() != "Buyer Review Pending":
                    return jsonify({
                        "status": "error",
                        "message": f"Not awaiting buyer confirmation (status: \"{row.get('status', '')}\").",
                    }), 400

                row["buyer_ack_docs_decision"] = "approved" if decision == "approve" else "rejected"
                row["buyer_ack_docs_at"] = now_ts
                row["buyer_ack_docs_reason"] = reason if decision == "reject" else ""
                row["buyer_docs_path"] = path_raw if decision == "approve" else ""

                if decision == "reject":
                    row["status"] = "Buyer Declined After Verification"
                    updated = True
                elif path_raw == "scale":
                    # Buyer wants scale verification — owner approves first; advance opens only after authority marks scale done.
                    row["status"] = "Owner Scale Approval Pending"
                    row["owner_scale_path_decision"] = ""
                    row["owner_scale_path_at"] = ""
                    row["owner_scale_path_by"] = ""
                    row["owner_scale_path_reason"] = ""
                    scale_waiting_owner = True
                    updated = True
                else:
                    # direct path — advance from live / new-patta defaults immediately
                    amt = default_advance_amount_for_buy_row(row)
                    if not amt:
                        # Listing has no advance/market default — owner sets amount via Request advance (same as legacy path).
                        row["status"] = "Advance Payment Pending"
                        pending_owner_advance = True
                        updated = True
                    else:
                        row["advance_amount_requested"] = amt
                        row["advance_requested_by"] = "System (listing / split patta)"
                        row["advance_requested_at"] = now_ts
                        row["status"] = "Advance Payment Requested"
                        out_amount = amt
                        updated = True

                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found."}), 404

        _write_buy_requests_rows(headers, rows)
        normalize_buy_requests_file()

        if decision == "reject":
            return jsonify({"status": "success", "message": "You declined. This transfer request is stopped."})
        if scale_waiting_owner:
            return jsonify(
                {
                    "status": "success",
                    "message": (
                        "You chose scale verification. The land owner must approve first — then you propose scale dates; "
                        "advance payment opens only after the authority marks scale verification done."
                    ),
                    "pending_owner_scale_approval": True,
                }
            )
        if pending_owner_advance:
            return jsonify({
                "status": "success",
                "message": (
                    "Confirmed. This listing has no default advance/market price — the owner will enter the advance amount. "
                    "Refresh Status tracking in a moment; Pay advance will appear after they send the request."
                ),
                "amount": "",
                "pending_owner_advance": True,
            })
        return jsonify({
            "status": "success",
            "message": "Confirmed. Advance amount is set from your listing. Proceed to Advance Payment.",
            "amount": out_amount,
            "pending_owner_advance": False,
        })
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


# ================= ADVANCE PAYMENT (SIMULATED) =================

def _norm_req_id(rid):
    return str(rid or "").strip().upper()


@app.route("/owner/request-advance", methods=["POST"])
def owner_request_advance():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        amount = str(data.get("amount", "") or "").strip()
        actor = str(data.get("actor", "") or "Owner").strip()
        if not req_id:
            return jsonify({"status": "error", "message": "req_id is required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        found_status = None
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) == req_id:
                    found_status = str(row.get("status", "")).strip()
                    if found_status != "Advance Payment Pending":
                        for h in headers:
                            if h not in row:
                                row[h] = ""
                        rows.append(row)
                        continue
                    if not amount:
                        amount = advance_amount_for_owner_send_request(row)
                    row["advance_amount_requested"] = amount
                    row["advance_requested_by"] = actor
                    row["advance_requested_at"] = now_ts
                    row["status"] = "Advance Payment Requested"
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            msg = "Request id not found."
            if found_status is not None:
                msg = (
                    f"Cannot request advance while status is \"{found_status}\". "
                    "Required: \"Advance Payment Pending\" (after authority approves documents)."
                )
            return jsonify({"status": "error", "message": msg}), 404

        _write_buy_requests_rows(headers, rows)
        return jsonify({"status": "success", "message": "Request sent to buyer."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


def _apply_single_rewind_to_row(row: dict) -> tuple[bool, str]:
    """
    One backward transition for owner testing / reconsideration.
    Returns (applied, short_label).
    """
    st = str(row.get("status", "") or "").strip()
    if st == "Advance Payment Requested":
        row["advance_amount_requested"] = ""
        row["advance_requested_at"] = ""
        row["advance_requested_by"] = ""
        row["status"] = "Advance Payment Pending"
        return True, "→ Advance payment pending (request cleared)"
    if st == "Advance Payment Pending":
        row["advance_amount_requested"] = ""
        row["advance_requested_at"] = ""
        row["advance_requested_by"] = ""
        row["buyer_ack_docs_decision"] = ""
        row["buyer_ack_docs_at"] = ""
        row["buyer_ack_docs_reason"] = ""
        row["buyer_docs_path"] = ""
        row["status"] = "Buyer Review Pending"
        return True, "→ Buyer review (buyer chooses direct vs scale again)"
    if st == "Scale Verification Pending":
        # Legacy: advance was paid before scale scheduling — rewind to paid receipt step.
        if str(row.get("advance_paid_at", "") or "").strip():
            row["advance_confirmed_at"] = ""
            row["advance_confirmed_by"] = ""
            row["status"] = "Advance Payment Paid"
            return True, "→ Advance paid (legacy: before scale)"
        row["owner_scale_path_decision"] = ""
        row["owner_scale_path_at"] = ""
        row["owner_scale_path_by"] = ""
        row["owner_scale_path_reason"] = ""
        row["status"] = "Owner Scale Approval Pending"
        return True, "→ Owner scale path approval"
    return False, ""


@app.route("/owner/sell-request/rewind-step", methods=["POST"])
def owner_rewind_sell_request_step():
    """
    Move a request backward in the pipeline (owner-only). Optional ``steps`` (default 1, max 5):
    - Advance Payment Requested -> Advance Payment Pending (clears requested amount)
    - Advance Payment Pending -> Buyer Review Pending (clears buyer doc-ack)
    - Scale Verification Pending -> Owner Scale Approval Pending (or Advance Payment Paid if legacy advance-before-scale)
    """
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        actor = str(data.get("actor", "") or "").strip()
        try:
            steps = int(data.get("steps", 1) or 1)
        except (TypeError, ValueError):
            steps = 1
        steps = max(1, min(steps, 5))
        if not req_id or not actor:
            return jsonify({"status": "error", "message": "req_id and actor are required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        updated = False
        rows = []
        out_parts = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) != req_id:
                    for h in headers:
                        if h not in row:
                            row[h] = ""
                    rows.append(row)
                    continue
                if str(row.get("owner_name", "") or "").strip() != actor:
                    return jsonify({"status": "error", "message": "Only the land owner for this request can rewind."}), 403
                for i in range(steps):
                    ok, part = _apply_single_rewind_to_row(row)
                    if not ok:
                        if i == 0:
                            st0 = str(row.get("status", "") or "").strip()
                            return jsonify(
                                {
                                    "status": "error",
                                    "message": (
                                        f'Reconsideration from "{st0}" is not supported (or no further step). '
                                        'Supported: Advance Payment Requested, Advance Payment Pending, Scale Verification Pending.'
                                    ),
                                }
                            ), 400
                        break
                    out_parts.append(part)
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found."}), 404

        _write_buy_requests_rows(headers, rows)
        normalize_buy_requests_file()
        out_msg = " ".join(out_parts) if out_parts else "Updated."
        return jsonify({"status": "success", "message": out_msg})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/buyer/pay-advance", methods=["POST"])
def buyer_pay_advance():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        tx_hash = str(data.get("tx_hash", "") or data.get("txHash", "")).strip()
        amount = str(data.get("amount", "")).strip()
        actor = str(data.get("actor", "") or "Buyer").strip()
        if not req_id or not tx_hash or not amount:
            return jsonify({"status": "error", "message": "req_id, amount and tx_hash are required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        found_status = None
        receipt_out = None
        touch_land_id = ""
        touch_seller = ""
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) == req_id:
                    found_status = str(row.get("status", "")).strip()
                    amt_req = str(row.get("advance_amount_requested", "")).strip()
                    can_pay = found_status == "Advance Payment Requested" or (
                        found_status == "Advance Payment Pending" and amt_req
                    )
                    if not can_pay:
                        for h in headers:
                            if h not in row:
                                row[h] = ""
                        rows.append(row)
                        continue
                    rid_receipt = "RCP-" + uuid.uuid4().hex[:12].upper()
                    land_id_r = str(row.get("land_id", "") or "").strip()
                    touch_land_id = land_id_r
                    touch_seller = str(row.get("owner_name", "") or "").strip()
                    survey_r = str(row.get("survey_no", "") or "").strip()
                    track_r = str(row.get("track_id", "") or "").strip()
                    explorer_tx = (
                        f"https://sepolia.etherscan.io/tx/{tx_hash}"
                        if tx_hash.startswith("0x") and len(tx_hash) >= 10
                        else ""
                    )
                    bdp = str(row.get("buyer_docs_path", "") or "").strip().lower()
                    scale_done = str(row.get("scale_done_at", "") or "").strip()
                    if bdp == "direct" or (bdp == "scale" and scale_done):
                        next_step_note = (
                            "Owner confirms advance in Sell Requests → registration scheduling. "
                            "Then open Live lands for split / new patta details on this listing."
                        )
                    elif bdp == "scale" and not scale_done:
                        next_step_note = (
                            "Owner confirms advance in Sell Requests → scale verification scheduling (legacy order). "
                            "Live lands shows split / new patta when the listing is updated."
                        )
                    else:
                        next_step_note = "Owner confirms advance in Sell Requests; follow Status tracking. Check Live lands for listing / split patta info."

                    receipt_obj = {
                        "receipt_id": rid_receipt,
                        "req_id": req_id,
                        "track_id": track_r,
                        "amount": amount,
                        "currency_note": "ETH / Sepolia test workflow (SecureLandX record)",
                        "tx_hash": tx_hash,
                        "explorer_tx_url": explorer_tx,
                        "paid_at": now_ts,
                        "paid_by": actor,
                        "buyer_name": str(row.get("buyer_name", "") or "").strip(),
                        "owner_name": str(row.get("owner_name", "") or "").strip(),
                        "land_id": land_id_r,
                        "survey_no": survey_r,
                        "advance_amount_requested": amt_req,
                        "next_step": next_step_note,
                    }
                    row["advance_receipt_id"] = rid_receipt
                    row["advance_receipt_json"] = json.dumps(receipt_obj, ensure_ascii=False)
                    receipt_out = receipt_obj
                    row["advance_paid_amount"] = amount
                    row["advance_tx_hash"] = tx_hash
                    row["advance_paid_by"] = actor
                    row["advance_paid_at"] = now_ts
                    row["status"] = "Advance Payment Paid"
                    for rej in ("advance_rejection_reason", "advance_rejected_by", "advance_rejected_at"):
                        if rej in row:
                            row[rej] = ""
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            msg = "Request id not found in buy requests."
            if found_status is not None:
                msg = (
                    f"Cannot pay while status is \"{found_status}\". "
                    "Required: \"Advance Payment Requested\", or \"Advance Payment Pending\" with an advance amount set."
                )
            return jsonify({"status": "error", "message": msg}), 404

        _write_buy_requests_rows(headers, rows)
        try:
            ensure_live_land_active_for_seller(touch_land_id, touch_seller)
        except Exception:
            pass
        return jsonify({
            "status": "success",
            "message": (
                "Payment recorded. After the owner confirms advance, open Live lands to view split / new patta details for this land when updated."
            ),
            "receipt": receipt_out,
        })
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/buyer/prepare-advance", methods=["POST"])
@app.route("/buyer/demo-ready-advance", methods=["POST"])  # legacy alias
def buyer_prepare_advance():
    """
    Moves a request from Advance Payment Pending -> Advance Payment Requested with an amount,
    so the buyer can pay without using the owner portal (e.g. local testing).
    """
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        buyer_name = str(data.get("buyerName", "") or data.get("buyer_name", "")).strip()
        buyer_email = str(data.get("buyerEmail", "") or data.get("buyer_email", "")).strip()
        amount = str(data.get("amount", "0.01") or "0.01").strip()
        if not req_id or (not buyer_name and not buyer_email):
            return jsonify({"status": "error", "message": "req_id and buyerName or buyerEmail are required"}), 400
        buyer_keys = _buyer_session_identity_keys(buyer_name, buyer_email or None)
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) == req_id:
                    if not _buyer_row_matches_session(row, buyer_keys):
                        return jsonify({"status": "error", "message": "This request belongs to another buyer."}), 403
                    if str(row.get("status", "")).strip() != "Advance Payment Pending":
                        return jsonify({
                            "status": "error",
                            "message": f"Quick setup only works when status is \"Advance Payment Pending\". Current: \"{row.get('status', '')}\"",
                        }), 400
                    row["advance_amount_requested"] = amount
                    row["advance_requested_by"] = "Buyer (quick setup)"
                    row["advance_requested_at"] = now_ts
                    row["status"] = "Advance Payment Requested"
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found."}), 404

        _write_buy_requests_rows(headers, rows)
        return jsonify({"status": "success", "message": "Advance amount set. You can pay now.", "amount": amount})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/owner/confirm-advance", methods=["POST"])
def owner_confirm_advance():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        actor = str(data.get("actor", "") or "Owner").strip()
        if not req_id:
            return jsonify({"status": "error", "message": "req_id is required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        touch_land_id = ""
        touch_seller = ""
        went_to_scale_scheduling = False
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) == req_id:
                    if str(row.get("status", "")).strip() != "Advance Payment Paid":
                        for h in headers:
                            if h not in row:
                                row[h] = ""
                        rows.append(row)
                        continue
                    touch_land_id = str(row.get("land_id", "") or "").strip()
                    touch_seller = str(row.get("owner_name", "") or "").strip()
                    row["advance_confirmed_by"] = actor
                    row["advance_confirmed_at"] = now_ts
                    bdp = str(row.get("buyer_docs_path", "") or "").strip().lower()
                    scale_done = str(row.get("scale_done_at", "") or "").strip()
                    # Direct path: advance then registration. Scale path: if advance was before scale (legacy), go to scale scheduling; if after scale (new flow), registration.
                    if bdp == "direct":
                        row["status"] = "Registration Scheduling Pending"
                    elif bdp == "scale" and not scale_done:
                        row["status"] = "Scale Verification Pending"
                        went_to_scale_scheduling = True
                    else:
                        row["status"] = "Registration Scheduling Pending"
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not eligible"}), 404

        _write_buy_requests_rows(headers, rows)
        try:
            ensure_live_land_active_for_seller(touch_land_id, touch_seller)
        except Exception:
            pass
        if went_to_scale_scheduling:
            msg = "Advance confirmed. Proceed to scale verification scheduling."
        else:
            msg = "Advance confirmed. Proceed to registration scheduling."
        return jsonify({"status": "success", "message": msg})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/owner/respond-scale-path", methods=["POST"])
def owner_respond_scale_path():
    """Buyer chose scale verification — owner approves first; buyer schedules scale; advance opens after authority marks scale done."""
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        decision = str(data.get("decision", "") or "").strip().lower()
        actor = str(data.get("actor", "") or "Owner").strip()
        reason = str(data.get("reason", "") or "").strip()
        if not req_id:
            return jsonify({"status": "error", "message": "req_id is required"}), 400
        if decision not in ("approve", "reject"):
            return jsonify({"status": "error", "message": "decision must be approve or reject"}), 400
        if decision == "reject" and len(reason) < 2:
            return jsonify({"status": "error", "message": "A short reason is required to reject."}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) != req_id:
                    for h in headers:
                        if h not in row:
                            row[h] = ""
                    rows.append(row)
                    continue
                if str(row.get("status", "")).strip() != "Owner Scale Approval Pending":
                    return jsonify(
                        {
                            "status": "error",
                            "message": f'Not awaiting owner scale decision (status: "{row.get("status", "")}").',
                        }
                    ), 400
                if str(row.get("owner_name", "")).strip() != actor:
                    return jsonify({"status": "error", "message": "Only the land owner for this request can respond."}), 403

                row["owner_scale_path_at"] = now_ts
                row["owner_scale_path_by"] = actor
                if decision == "reject":
                    row["owner_scale_path_decision"] = "rejected"
                    row["owner_scale_path_reason"] = reason
                    row["status"] = "Owner Declined Scale Path"
                    updated = True
                else:
                    row["owner_scale_path_decision"] = "approved"
                    row["owner_scale_path_reason"] = ""
                    # Scale verification runs first; advance payment opens only after authority marks scale verification done.
                    row["status"] = "Scale Verification Pending"
                    updated = True

                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found."}), 404

        _write_buy_requests_rows(headers, rows)
        normalize_buy_requests_file()

        if decision == "reject":
            return jsonify({"status": "success", "message": "Scale verification path declined. The buyer is notified on Status tracking."})
        return jsonify(
            {
                "status": "success",
                "message": (
                    "Approved. Buyer proposes scale dates next; advance payment opens only after scale verification is completed by the authority."
                ),
            }
        )
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


def _float_close(a: str, b: str, tol: float = 0.01) -> bool:
    try:
        fa = float(str(a).replace(",", "").strip() or "0")
        fb = float(str(b).replace(",", "").strip() or "0")
        return abs(fa - fb) <= tol
    except ValueError:
        return False


@app.route("/owner/request-total", methods=["POST"])
def owner_request_total():
    """Registration balance due: must match live listing / new-patta formula (full market − advance paid), unless no formula is available."""
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        actor = str(data.get("actor", "") or "Owner").strip()
        use_listing = data.get("use_listing_balance", False)
        if isinstance(use_listing, str):
            use_listing = use_listing.lower() in ("1", "true", "yes", "on")
        amount_in = str(data.get("amount", "") or "").strip()
        if not req_id:
            return jsonify({"status": "error", "message": "req_id is required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404
        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) == req_id:
                    if str(row.get("status", "")).strip() != "Total Payment Requested":
                        for h in headers:
                            if h not in row:
                                row[h] = ""
                        rows.append(row)
                        continue
                    if str(row.get("owner_name", "")).strip() != actor:
                        return jsonify({"status": "error", "message": "Only the land owner can set the total amount."}), 403
                    exp = default_total_payment_for_buy_row(row)
                    if use_listing:
                        if not str(exp or "").strip():
                            return jsonify(
                                {
                                    "status": "error",
                                    "message": "Cannot derive balance from live listing / patta — check market price and advance on the listing.",
                                }
                            ), 400
                        amount = str(exp).strip()
                    else:
                        if not amount_in:
                            return jsonify(
                                {
                                    "status": "error",
                                    "message": "amount is required, or send use_listing_balance: true to apply full price minus advance (listing formula).",
                                }
                            ), 400
                        amount = amount_in
                        if str(exp or "").strip() and not _float_close(amount, str(exp)):
                            return jsonify(
                                {
                                    "status": "error",
                                    "message": (
                                        "Total payment must be the remaining balance (full market value − advance), "
                                        "same as the live listing / new-patta formula. "
                                        'Use {"use_listing_balance": true} to apply the computed balance automatically.'
                                    ),
                                }
                            ), 400
                    row["total_amount_requested"] = amount
                    row["total_requested_by"] = actor
                    row["total_requested_at"] = now_ts
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)
        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not in Total Payment Requested status"}), 404
        _write_buy_requests_rows(headers, rows)
        return jsonify({"status": "success", "message": "Total amount updated for buyer payment."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/buyer/pay-total", methods=["POST"])
def buyer_pay_total():
    """Buyer pays total due after registration date is locked (mirrors pay-advance)."""
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        tx_hash = str(data.get("tx_hash", "") or data.get("txHash", "")).strip()
        amount = str(data.get("amount", "")).strip()
        actor = str(data.get("actor", "") or "Buyer").strip()
        if not req_id or not tx_hash or not amount:
            return jsonify({"status": "error", "message": "req_id, amount and tx_hash are required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404
        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        found_status = None
        receipt_out = None
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) == req_id:
                    found_status = str(row.get("status", "")).strip()
                    amt_req = str(row.get("total_amount_requested", "")).strip()
                    if found_status != "Total Payment Requested" or not amt_req:
                        for h in headers:
                            if h not in row:
                                row[h] = ""
                        rows.append(row)
                        continue
                    rid_receipt = "RCP-TOT-" + uuid.uuid4().hex[:10].upper()
                    land_id_r = str(row.get("land_id", "") or "").strip()
                    survey_r = str(row.get("survey_no", "") or "").strip()
                    track_r = str(row.get("track_id", "") or "").strip()
                    explorer_tx = (
                        f"https://sepolia.etherscan.io/tx/{tx_hash}"
                        if tx_hash.startswith("0x") and len(tx_hash) >= 10
                        else ""
                    )
                    receipt_obj = {
                        "receipt_kind": "total_payment",
                        "receipt_id": rid_receipt,
                        "req_id": req_id,
                        "track_id": track_r,
                        "amount": amount,
                        "currency_note": "ETH / Sepolia test workflow (SecureLandX total payment)",
                        "tx_hash": tx_hash,
                        "explorer_tx_url": explorer_tx,
                        "paid_at": now_ts,
                        "paid_by": actor,
                        "buyer_name": str(row.get("buyer_name", "") or "").strip(),
                        "owner_name": str(row.get("owner_name", "") or "").strip(),
                        "land_id": land_id_r,
                        "survey_no": survey_r,
                        "total_amount_requested": amt_req,
                        "registration_locked_date": str(row.get("authority_reg_locked_date", "") or "").strip(),
                        "next_step": "Owner confirms total payment in Sell Requests → authority can complete registration.",
                    }
                    row["total_receipt_id"] = rid_receipt
                    row["total_receipt_json"] = json.dumps(receipt_obj, ensure_ascii=False)
                    receipt_out = receipt_obj
                    row["total_paid_amount"] = amount
                    row["total_tx_hash"] = tx_hash
                    row["total_paid_by"] = actor
                    row["total_paid_at"] = now_ts
                    row["status"] = "Total Payment Paid"
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)
        if not updated:
            msg = "Request id not found in buy requests."
            if found_status is not None:
                msg = (
                    f"Cannot pay total while status is \"{found_status}\". "
                    'Required: "Total Payment Requested" with total_amount_requested set.'
                )
            return jsonify({"status": "error", "message": msg}), 404
        _write_buy_requests_rows(headers, rows)
        return jsonify(
            {
                "status": "success",
                "message": "Total payment recorded. Owner must confirm — then authority completes registration.",
                "receipt": receipt_out,
            }
        )
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/owner/confirm-total", methods=["POST"])
def owner_confirm_total():
    """After buyer paid total: owner confirms → Registration Locked (authority can finish registration)."""
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = _norm_req_id(data.get("req_id"))
        actor = str(data.get("actor", "") or "Owner").strip()
        if not req_id:
            return jsonify({"status": "error", "message": "req_id is required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404
        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) == req_id:
                    if str(row.get("status", "")).strip() != "Total Payment Paid":
                        for h in headers:
                            if h not in row:
                                row[h] = ""
                        rows.append(row)
                        continue
                    row["total_confirmed_by"] = actor
                    row["total_confirmed_at"] = now_ts
                    row["status"] = "Registration Locked"
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)
        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not eligible"}), 404
        _write_buy_requests_rows(headers, rows)
        return jsonify(
            {"status": "success", "message": "Total payment confirmed. Authority can complete registration."}
        )
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


def _append_reschedule_log_row(row: dict, entry: dict) -> None:
    raw = str(row.get("reschedule_log_json", "") or "").strip()
    try:
        log = json.loads(raw) if raw else []
    except Exception:
        log = []
    if not isinstance(log, list):
        log = []
    log.append(entry)
    row["reschedule_log_json"] = json.dumps(log, ensure_ascii=False)


SCALE_RESCHEDULE_STATUSES = frozenset(
    {"Scale Dates Proposed", "Pending Scale Authority Lock", "Scale Visit Locked"}
)
REG_RESCHEDULE_STATUSES = frozenset(
    {
        "Registration Dates Proposed",
        "Pending Registration Authority Lock",
        "Registration Locked",
        "Total Payment Requested",
        "Total Payment Paid",
    }
)


@app.route("/owner/reschedule-transfer-step", methods=["POST"])
def owner_reschedule_transfer_step():
    """Owner resets scale or registration scheduling so the buyer can propose new slots. Reason is logged for the buyer."""
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = str(data.get("req_id", "")).strip()
        actor = str(data.get("actor", "") or "").strip()
        phase = str(data.get("phase", "")).strip().lower()
        reason = str(data.get("reason", "") or "").strip()
        if not req_id or not actor:
            return jsonify({"status": "error", "message": "req_id and actor are required"}), 400
        if phase not in ("scale", "registration"):
            return jsonify({"status": "error", "message": "phase must be scale or registration"}), 400
        if len(reason) < 3:
            return jsonify({"status": "error", "message": "Please enter a reason (at least 3 characters) for the buyer."}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if str(row.get("req_id", "")).strip() != req_id:
                    for h in headers:
                        if h not in row:
                            row[h] = ""
                    rows.append(row)
                    continue
                if str(row.get("owner_name", "")).strip() != actor:
                    return jsonify({"status": "error", "message": "Only the land owner for this request can reschedule."}), 403
                st = str(row.get("status", "")).strip()
                if phase == "scale":
                    if st not in SCALE_RESCHEDULE_STATUSES:
                        return jsonify(
                            {"status": "error", "message": f"Cannot reschedule scale while status is \"{st}\"."}
                        ), 400
                    for k in (
                        "scale_date1",
                        "scale_date2",
                        "scale_date3",
                        "owner_scale_selected_date1",
                        "owner_scale_selected_date2",
                        "authority_scale_locked_date",
                        "scale_locked_by",
                        "scale_locked_at",
                        "scale_geotag_image_url",
                        "scale_done_by",
                        "scale_done_at",
                        "scale_decision",
                        "scale_rejection_reason",
                    ):
                        row[k] = ""
                    row["status"] = "Scale Verification Pending"
                else:
                    if st not in REG_RESCHEDULE_STATUSES:
                        return jsonify(
                            {"status": "error", "message": f"Cannot reschedule registration while status is \"{st}\"."}
                        ), 400
                    for k in (
                        "reg_date1",
                        "reg_date2",
                        "reg_date3",
                        "owner_reg_selected_date1",
                        "owner_reg_selected_date2",
                        "authority_reg_locked_date",
                        "reg_locked_by",
                        "reg_locked_at",
                        "total_amount_requested",
                        "total_requested_by",
                        "total_requested_at",
                        "total_paid_amount",
                        "total_tx_hash",
                        "total_paid_by",
                        "total_paid_at",
                        "total_confirmed_by",
                        "total_confirmed_at",
                        "total_receipt_id",
                        "total_receipt_json",
                    ):
                        row[k] = ""
                    row["status"] = "Registration Scheduling Pending"
                _append_reschedule_log_row(
                    row,
                    {"at": now_ts, "by": actor, "phase": phase, "reason": reason},
                )
                updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found"}), 404

        _write_buy_requests_rows(headers, rows)
        return jsonify(
            {
                "status": "success",
                "message": "Rescheduled. The buyer will see your reason on Status Tracking and can propose new dates.",
            }
        )
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


# ================= SCALE VERIFICATION (3-2-1) =================

@app.route("/buyer/scale-propose-dates", methods=["POST"])
def buyer_scale_propose_dates():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = str(data.get("req_id", "")).strip()
        dates = data.get("dates", [])  # list of 3 strings (12-hour format)
        actor = str(data.get("actor", "") or "Buyer").strip()
        if not req_id or not isinstance(dates, list) or len(dates) != 3:
            return jsonify({"status": "error", "message": "req_id and exactly 3 dates are required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        for d in dates:
            ds = str(d).strip()
            if not BUY_DATE_12H_RE.match(ds):
                return jsonify({"status": "error", "message": "Each date must be DD/MM/YYYY hh:mm AM/PM"}), 400

        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if str(row.get("req_id", "")).strip() == req_id:
                    if str(row.get("status", "")).strip() != "Scale Verification Pending":
                        rows.append(row)
                        continue
                    row["scale_date1"] = str(dates[0]).strip()
                    row["scale_date2"] = str(dates[1]).strip()
                    row["scale_date3"] = str(dates[2]).strip()
                    row["status"] = "Scale Dates Proposed"
                    row["advance_paid_by"] = row.get("advance_paid_by", "") or actor
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not eligible"}), 404

        _write_buy_requests_rows(headers, rows)
        return jsonify({"status": "success", "message": "Scale dates proposed to owner."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/owner/scale-select-dates", methods=["POST"])
def owner_scale_select_dates():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = str(data.get("req_id", "")).strip()
        selected_dates = data.get("selected_dates", [])
        actor = str(data.get("actor", "") or "Owner").strip()
        if not req_id or not isinstance(selected_dates, list) or len(selected_dates) != 2:
            return jsonify({"status": "error", "message": "req_id and exactly 2 selected_dates are required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if str(row.get("req_id", "")).strip() == req_id:
                    if str(row.get("status", "")).strip() != "Scale Dates Proposed":
                        rows.append(row)
                        continue
                    proposed = [
                        str(row.get("scale_date1", "")).strip(),
                        str(row.get("scale_date2", "")).strip(),
                        str(row.get("scale_date3", "")).strip(),
                    ]
                    proposed = [p for p in proposed if p]
                    s0, s1 = str(selected_dates[0]).strip(), str(selected_dates[1]).strip()
                    if not s0 or not s1:
                        return jsonify(
                            {
                                "status": "error",
                                "message": "Pick two slots from the buyer's proposals (both values required).",
                            }
                        ), 400
                    if s0 not in proposed or s1 not in proposed:
                        return jsonify(
                            {
                                "status": "error",
                                "message": "Each choice must match one of the buyer's three proposed slots.",
                            }
                        ), 400
                    row["owner_scale_selected_date1"] = s0
                    row["owner_scale_selected_date2"] = s1
                    row["status"] = "Pending Scale Authority Lock"
                    row["owner_selected_by"] = row.get("owner_selected_by", "") or actor
                    row["owner_selected_at"] = row.get("owner_selected_at", "") or now_ts
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not eligible"}), 404

        _write_buy_requests_rows(headers, rows)
        return jsonify({"status": "success", "message": "Scale dates submitted to authority."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/authority/scale-lock-date", methods=["POST"])
def authority_scale_lock_date():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = str(data.get("req_id", "")).strip()
        locked_date = str(data.get("locked_date", "")).strip()
        actor = str(data.get("actor", "") or "Authority").strip()
        if not req_id or not locked_date:
            return jsonify({"status": "error", "message": "req_id and locked_date are required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if str(row.get("req_id", "")).strip() == req_id:
                    if str(row.get("status", "")).strip() != "Pending Scale Authority Lock":
                        rows.append(row)
                        continue
                    row["authority_scale_locked_date"] = locked_date
                    row["scale_locked_by"] = actor
                    row["scale_locked_at"] = now_ts
                    row["status"] = "Scale Visit Locked"
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not eligible"}), 404

        _write_buy_requests_rows(headers, rows)
        return jsonify({"status": "success", "message": "Scale visit date locked."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/authority/upload-scale-geotag", methods=["POST"])
def authority_upload_scale_geotag():
    """Site verification image for scale completion (geotagged photo recommended). Required before approving scale."""
    try:
        normalize_buy_requests_file()
        req_id = _norm_req_id(request.form.get("req_id"))
        actor = str(request.form.get("actor", "") or "Authority").strip()
        up = request.files.get("file")
        if not req_id or not up or not up.filename:
            return jsonify({"status": "error", "message": "req_id and file are required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404
        ext = os.path.splitext(up.filename)[1].lower() or ".jpg"
        if ext not in (".jpg", ".jpeg", ".png", ".webp", ".gif"):
            return jsonify({"status": "error", "message": "Use an image file (jpg, png, webp, gif)."}), 400

        dest_dir = os.path.join(UPLOAD_FOLDER, "scale_geotag", req_id)
        os.makedirs(dest_dir, exist_ok=True)
        fname = f"site_{uuid.uuid4().hex}{ext}"
        abs_path = os.path.join(dest_dir, fname)
        up.save(abs_path)
        rel = os.path.relpath(abs_path, start=UPLOAD_FOLDER).replace("\\", "/")

        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if _norm_req_id(row.get("req_id")) != req_id:
                    for h in headers:
                        if h not in row:
                            row[h] = ""
                    rows.append(row)
                    continue
                if str(row.get("status", "")).strip() != "Scale Visit Locked":
                    return jsonify({"status": "error", "message": "Upload only when status is Scale Visit Locked."}), 400
                row["scale_geotag_image_url"] = rel
                updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found."}), 404
        _write_buy_requests_rows(headers, rows)
        return jsonify({"status": "success", "message": "Site verification image saved.", "url": rel})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/authority/scale-done", methods=["POST"])
def authority_scale_done():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = str(data.get("req_id", "")).strip()
        decision = str(data.get("decision", "")).strip().lower()  # approved/rejected
        reason = str(data.get("reason", "")).strip()
        actor = str(data.get("actor", "") or "Authority").strip()
        if not req_id or decision not in ["approved", "rejected"]:
            return jsonify({"status": "error", "message": "req_id and decision are required"}), 400
        if decision == "rejected" and not reason:
            return jsonify({"status": "error", "message": "reason is required for rejection"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if str(row.get("req_id", "")).strip() == req_id:
                    if str(row.get("status", "")).strip() != "Scale Visit Locked":
                        rows.append(row)
                        continue
                    if decision == "approved" and not str(row.get("scale_geotag_image_url", "") or "").strip():
                        return jsonify(
                            {
                                "status": "error",
                                "message": "Upload a site verification image (geotagged photo recommended) before approving scale verification.",
                            }
                        ), 400
                    row["scale_done_by"] = actor
                    row["scale_done_at"] = now_ts
                    row["scale_decision"] = decision
                    row["scale_rejection_reason"] = reason if decision == "rejected" else ""
                    if decision == "rejected":
                        row["status"] = "Scale Rejected"
                    else:
                        bdp = str(row.get("buyer_docs_path", "") or "").strip().lower()
                        if bdp == "scale":
                            amt = default_advance_amount_for_buy_row(row)
                            if amt:
                                row["advance_amount_requested"] = amt
                                row["advance_requested_by"] = "System (after scale verification)"
                                row["advance_requested_at"] = now_ts
                                row["status"] = "Advance Payment Requested"
                            else:
                                row["status"] = "Advance Payment Pending"
                        else:
                            row["status"] = "Registration Scheduling Pending"
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not eligible"}), 404

        _write_buy_requests_rows(headers, rows)
        return jsonify({"status": "success", "message": "Scale verification updated."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


# ================= REGISTRATION SCHEDULING (3-2-1) =================

@app.route("/buyer/registration-propose-dates", methods=["POST"])
def buyer_registration_propose_dates():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = str(data.get("req_id", "")).strip()
        dates = data.get("dates", [])
        actor = str(data.get("actor", "") or "Buyer").strip()
        if not req_id or not isinstance(dates, list) or len(dates) != 3:
            return jsonify({"status": "error", "message": "req_id and exactly 3 dates are required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        for d in dates:
            ds = str(d).strip()
            if not BUY_DATE_12H_RE.match(ds):
                return jsonify({"status": "error", "message": "Each date must be DD/MM/YYYY hh:mm AM/PM"}), 400

        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if str(row.get("req_id", "")).strip() == req_id:
                    if str(row.get("status", "")).strip() != "Registration Scheduling Pending":
                        rows.append(row)
                        continue
                    row["reg_date1"] = str(dates[0]).strip()
                    row["reg_date2"] = str(dates[1]).strip()
                    row["reg_date3"] = str(dates[2]).strip()
                    row["status"] = "Registration Dates Proposed"
                    row["advance_paid_by"] = row.get("advance_paid_by", "") or actor
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not eligible"}), 404

        _write_buy_requests_rows(headers, rows)
        return jsonify({"status": "success", "message": "Registration dates proposed to owner."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/owner/registration-select-dates", methods=["POST"])
def owner_registration_select_dates():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = str(data.get("req_id", "")).strip()
        selected_dates = data.get("selected_dates", [])
        actor = str(data.get("actor", "") or "Owner").strip()
        if not req_id or not isinstance(selected_dates, list) or len(selected_dates) != 2:
            return jsonify({"status": "error", "message": "req_id and exactly 2 selected_dates are required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if str(row.get("req_id", "")).strip() == req_id:
                    if str(row.get("status", "")).strip() != "Registration Dates Proposed":
                        rows.append(row)
                        continue
                    proposed = [
                        str(row.get("reg_date1", "")).strip(),
                        str(row.get("reg_date2", "")).strip(),
                        str(row.get("reg_date3", "")).strip(),
                    ]
                    proposed = [p for p in proposed if p]
                    r0, r1 = str(selected_dates[0]).strip(), str(selected_dates[1]).strip()
                    if not r0 or not r1:
                        return jsonify(
                            {
                                "status": "error",
                                "message": "Pick two slots from the buyer's proposals (both values required).",
                            }
                        ), 400
                    if r0 not in proposed or r1 not in proposed:
                        return jsonify(
                            {
                                "status": "error",
                                "message": "Each choice must match one of the buyer's three proposed registration slots.",
                            }
                        ), 400
                    row["owner_reg_selected_date1"] = r0
                    row["owner_reg_selected_date2"] = r1
                    row["status"] = "Pending Registration Authority Lock"
                    row["owner_selected_by"] = row.get("owner_selected_by", "") or actor
                    row["owner_selected_at"] = row.get("owner_selected_at", "") or now_ts
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not eligible"}), 404

        _write_buy_requests_rows(headers, rows)
        return jsonify({"status": "success", "message": "Registration dates submitted to authority."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/authority/registration-lock-date", methods=["POST"])
def authority_registration_lock_date():
    try:
        normalize_buy_requests_file()
        data = request.json or {}
        req_id = str(data.get("req_id", "")).strip()
        locked_date = str(data.get("locked_date", "")).strip()
        actor = str(data.get("actor", "") or "Authority").strip()
        if not req_id or not locked_date:
            return jsonify({"status": "error", "message": "req_id and locked_date are required"}), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if str(row.get("req_id", "")).strip() == req_id:
                    if str(row.get("status", "")).strip() != "Pending Registration Authority Lock":
                        rows.append(row)
                        continue
                    row["authority_reg_locked_date"] = locked_date
                    row["reg_locked_by"] = actor
                    row["reg_locked_at"] = now_ts
                    tot = default_total_payment_for_buy_row(row)
                    try:
                        tot_num = float(str(tot).replace(",", "").strip() or "0")
                    except ValueError:
                        tot_num = -1.0
                    if tot and tot_num > 0:
                        row["total_amount_requested"] = str(tot).strip()
                        row["total_requested_by"] = "System (listing balance after advance)"
                        row["total_requested_at"] = now_ts
                        row["status"] = "Total Payment Requested"
                    else:
                        row["status"] = "Registration Locked"
                    updated = True
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated:
            return jsonify({"status": "error", "message": "Request not found or not eligible"}), 404

        _write_buy_requests_rows(headers, rows)
        return jsonify(
            {
                "status": "success",
                "message": "Registration date locked. If a balance remains, the buyer pays total (like advance) and you confirm before final registration.",
            }
        )
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


def _cert_times_font_paths():
    """Resolve Times New Roman (or fallback) regular + bold paths."""
    reg = None
    bold = None
    for p in (
        "C:/Windows/Fonts/times.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
    ):
        if os.path.isfile(p):
            reg = p
            break
    for p in (
        "C:/Windows/Fonts/timesbd.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    ):
        if os.path.isfile(p):
            bold = p
            break
    if not reg:
        reg = bold or "arial.ttf"
    if not bold:
        bold = reg
    return reg, bold


def _cert_pt_to_px(pt, dpi=300):
    """Convert typographic points to pixels at ``dpi`` (print-accurate on 300 DPI canvas)."""
    return max(8, int(round(float(pt) * float(dpi) / 72.0)))


def _cert_normalized_number_from_req_id(req_id: str) -> str:
    """
    Certificate id: exactly **16** mixed alphanumeric + numeric characters.
    Pattern: ``SLX1-TN-{8}`` from ``REQ-XXXXXXXX`` (e.g. ``SLX1-TN-C464C5F0``).
    """
    rid = (req_id or "").strip().upper()
    if rid.startswith("REQ-"):
        token = rid[4:]
    else:
        token = rid.replace("REQ", "")
    token = "".join(c for c in token if c.isalnum())[:8]
    if len(token) < 8:
        token = (token + "0" * 8)[:8]
    s = f"SLX1-TN-{token}"
    return s[:16]


def _cert_fonts_times_new_roman(scale=1.0):
    """Times New Roman (regular + bold) for the full certificate. ``scale`` follows canvas size vs 2650×1900."""
    reg, bold = _cert_times_font_paths()

    def Tr(sz):
        sz = max(8, int(round(float(sz) * scale)))
        return ImageFont.truetype(reg, sz)

    def Tb(sz):
        sz = max(8, int(round(float(sz) * scale)))
        return ImageFont.truetype(bold, sz)

    return {
        "brand": Tb(52),
        "title": Tb(72),
        "sub": Tr(36),
        "body": Tr(34),
        "small": Tr(28),
        "micro": Tr(22),
        "hdr_bold": Tb(32),
        "hdr_cert": Tb(42),
        "hdr_digital": Tb(44),
        "status_hi": Tb(34),
        "sign_bold": Tb(38),
        "foot": Tb(44),
        "note": Tr(28),
    }


def _cert_text_height(draw, text, font):
    try:
        bbox = draw.textbbox((0, 0), text, font=font)
        return max(4, bbox[3] - bbox[1])
    except Exception:
        return 20


def _cert_paste_verified_tick(img, cx, cy, size=64):
    """Optional PNG in static/certificate_verified_tick.png; else draw simple green circle + check."""
    path = os.path.join(STATIC_BRAND_DIR, "certificate_verified_tick.png")
    if os.path.isfile(path):
        try:
            tg = Image.open(path).convert("RGBA")
            tg.thumbnail((size, size), Image.LANCZOS)
            img.paste(tg, (int(cx - tg.size[0] // 2), int(cy)), tg)
            return
        except Exception:
            pass
    dr = ImageDraw.Draw(img)
    r = size // 2 - 2
    x0, y0 = int(cx - r), int(cy)
    dr.ellipse([x0, y0, x0 + 2 * r, y0 + 2 * r], outline=(32, 160, 82), width=4)
    dr.line([x0 + r // 3, y0 + r, x0 + r // 2, y0 + r + r // 2], fill=(32, 160, 82), width=5)
    dr.line([x0 + r // 2, y0 + r + r // 2, x0 + r + r // 2, y0 + r // 2], fill=(32, 160, 82), width=5)


def _cert_try_load_logo(max_height: int):
    """Optional PNG/SVG not supported — PNG/JPG in static/: certificate_logo.png, logo.png, securelandx_logo.png"""
    for name in ("certificate_logo.png", "securelandx_logo.png", "logo.png", "logo.jpg"):
        path = os.path.join(STATIC_BRAND_DIR, name)
        if not os.path.isfile(path):
            continue
        try:
            lg = Image.open(path)
            if lg.mode not in ("RGB", "RGBA"):
                lg = lg.convert("RGBA")
            else:
                lg = lg.convert("RGBA")
            w0, h0 = lg.size
            if h0 > max_height and h0 > 0:
                ratio = max_height / float(h0)
                lg = lg.resize((max(1, int(w0 * ratio)), max_height), Image.LANCZOS)
            return lg
        except Exception:
            continue
    return None


def _text_width(draw, text, font):
    if font is None:
        return len(text) * 7
    try:
        bbox = draw.textbbox((0, 0), text, font=font)
        return bbox[2] - bbox[0]
    except Exception:
        return len(text) * 8


def _draw_centered(draw, y, text, font, fill, page_w):
    tw = _text_width(draw, text, font)
    x = (page_w - tw) // 2
    draw.text((x, y), text, fill=fill, font=font)
    try:
        bbox = draw.textbbox((0, 0), text, font=font)
        return y + (bbox[3] - bbox[1]) + 8
    except Exception:
        return y + 32


def _wrap_lines(text, max_chars=72):
    import textwrap

    return textwrap.wrap(text, width=max_chars) or [""]


def _cert_wrap_by_pixel_width(draw, text, font, max_width):
    words = text.replace("\n", " ").split()
    if not words:
        return [""]
    lines = []
    cur = []
    for w in words:
        if _text_width(draw, w, font) > max_width and not cur:
            lines.append(w)
            continue
        trial = " ".join(cur + [w])
        if _text_width(draw, trial, font) <= max_width:
            cur.append(w)
        else:
            if cur:
                lines.append(" ".join(cur))
            cur = [w]
    if cur:
        lines.append(" ".join(cur))
    return lines or [""]


def _cert_note_lines_limited(draw, text, font, max_width, max_lines=3):
    """Left-bottom disclaimer: at most ``max_lines``, wrapped by pixel width."""
    lines = _cert_wrap_by_pixel_width(draw, text, font, max_width)
    if len(lines) <= max_lines:
        return lines
    import textwrap

    compact = " ".join(text.split())
    for w in range(100, 16, -1):
        cand = textwrap.wrap(compact, width=w)
        if len(cand) > max_lines:
            continue
        ok = all(_text_width(draw, ln, font) <= max_width for ln in cand)
        if ok:
            return cand
    return lines[:max_lines]


def _cert_lerp_rgb(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def _fill_vertical_gradient_rgb(img, top_rgb, bottom_rgb):
    w, h = img.size
    draw = ImageDraw.Draw(img)
    for y in range(h):
        t = y / max(h - 1, 1)
        c = _cert_lerp_rgb(top_rgb, bottom_rgb, t)
        draw.line([(0, y), (w, y)], fill=c)


def _paste_horizontal_gradient_band(img, x0, y0, x1, y1, left_rgb, mid_rgb, right_rgb):
    """Three-stop horizontal gradient for header/footer bands."""
    w = x1 - x0
    h = y1 - y0
    if w <= 0 or h <= 0:
        return
    px = img.load()
    half = w / 2.0
    for xi in range(w):
        if xi <= half:
            t = xi / max(half, 1e-6)
            r, g, b = _cert_lerp_rgb(left_rgb, mid_rgb, t)
        else:
            t = (xi - half) / max(half, 1e-6)
            r, g, b = _cert_lerp_rgb(mid_rgb, right_rgb, min(1.0, t))
        for yi in range(y0, y1):
            px[x0 + xi, yi] = (r, g, b)


def _generate_certificate_png(req_row: dict):
    # Physical size: 33.867 cm (W) × 19.05 cm (H) at 300 DPI → 4000×2250 px; Times New Roman; bold footer + cert line.
    cert_dir = os.path.join(UPLOAD_FOLDER, "certificates")
    os.makedirs(cert_dir, exist_ok=True)
    req_id = str(req_row.get("req_id", "") or "").strip() or uuid.uuid4().hex
    out_path = os.path.join(cert_dir, f"{req_id}.png")

    _CERT_DPI = 300
    _CERT_CM_W = 33.867
    _CERT_CM_H = 19.05
    w = int(round(_CERT_CM_W / 2.54 * _CERT_DPI))
    h = int(round(_CERT_CM_H / 2.54 * _CERT_DPI))
    _BASE_W, _BASE_H = 2650.0, 1900.0
    sx = w / _BASE_W
    sy = h / _BASE_H
    scale_font = (sx + sy) / 2.0

    def sx_(x):
        return int(round(float(x) * sx))

    def sy_(y):
        return int(round(float(y) * sy))

    cream_top = (255, 252, 247)
    mint_bot = (224, 241, 233)
    border_outer = (22, 92, 68)
    border_mid = (212, 165, 55)
    border_inner = (110, 160, 130)
    text_dark = (22, 28, 26)
    text_label = (18, 95, 72)
    text_muted = (72, 76, 74)

    img = Image.new("RGB", (w, h), cream_top)
    _fill_vertical_gradient_rgb(img, cream_top, mint_bot)
    draw = ImageDraw.Draw(img)
    ft = _cert_fonts_times_new_roman(scale=scale_font)
    reg_path, bold_path = _cert_times_font_paths()
    px14 = _cert_pt_to_px(14, _CERT_DPI)
    px15 = _cert_pt_to_px(15, _CERT_DPI)
    px16 = _cert_pt_to_px(16, _CERT_DPI)
    px18 = _cert_pt_to_px(18, _CERT_DPI)
    f_cert_14 = ImageFont.truetype(bold_path, px14)
    f_cert_14_reg = ImageFont.truetype(reg_path, px14)
    f_note_14 = ImageFont.truetype(reg_path, px14)
    f_foot_14 = ImageFont.truetype(bold_path, px14)
    f_sign_14 = ImageFont.truetype(bold_path, px14)
    f_ts_title_15 = ImageFont.truetype(bold_path, px15)
    tick_sig_sz = max(56, int(round((px16 + px18) / 2)))

    margin = sx_(22)
    inner_left = margin + sx_(36)
    inner_right = w - margin - sx_(36)
    mid_x = w // 2
    draw.rectangle([margin, margin, w - margin, h - margin], outline=border_outer, width=max(2, sx_(6)))
    draw.rectangle(
        [margin + sx_(10), margin + sy_(10), w - margin - sx_(10), h - margin - sy_(10)],
        outline=border_mid,
        width=max(2, sx_(3)),
    )
    draw.rectangle(
        [margin + sx_(22), margin + sy_(22), w - margin - sx_(22), h - margin - sy_(22)],
        outline=border_inner,
        width=max(2, sx_(2)),
    )

    hdr_left = (6, 48, 58)
    hdr_mid = (18, 118, 92)
    hdr_right = (42, 88, 108)

    logo = _cert_try_load_logo(sy_(102))
    lx = sx_(40)
    ly = sy_(22)
    if logo:
        lx = lx + logo.size[0] + sx_(22)
    brand_y = sy_(34)
    brand_bottom = brand_y + _cert_text_height(draw, "SECURELANDX", ft["brand"])

    right_pad = sx_(56)
    cert_no = _cert_normalized_number_from_req_id(req_id)
    lab = "Certificate No:"
    tag_bold = "Digital land — verified ownership transfer"
    gap_cert = sy_(12)
    y_r = sy_(18)
    y_r += _cert_text_height(draw, lab, f_cert_14_reg) + gap_cert
    y_r += _cert_text_height(draw, cert_no, f_cert_14_reg) + gap_cert
    y_r += _cert_text_height(draw, tag_bold, f_cert_14) + sy_(10)
    header_h = max(sy_(180), int(brand_bottom + sy_(22)), y_r + sy_(14))

    _paste_horizontal_gradient_band(img, 0, 0, w, header_h, hdr_left, hdr_mid, hdr_right)
    draw.line([(0, header_h), (w, header_h)], fill=(230, 190, 70), width=max(2, sy_(5)))
    draw.line([(0, header_h + sy_(3)), (w, header_h + sy_(3))], fill=(12, 62, 48), width=max(1, sy_(2)))

    lx = sx_(40)
    if logo:
        img.paste(logo, (sx_(40), ly), logo)
        lx = sx_(40) + logo.size[0] + sx_(22)
    draw.text((lx + sx_(2), brand_y + sy_(2)), "SECURELANDX", fill=(4, 28, 22), font=ft["brand"])
    draw.text((lx, brand_y), "SECURELANDX", fill=(255, 250, 220), font=ft["brand"])

    y_line = sy_(18)
    twl = _text_width(draw, lab, f_cert_14_reg)
    draw.text((w - right_pad - twl, y_line), lab, fill=(255, 255, 255), font=f_cert_14_reg)
    y_line += _cert_text_height(draw, lab, f_cert_14_reg) + gap_cert
    twc = _text_width(draw, cert_no, f_cert_14_reg)
    draw.text((w - right_pad - twc, y_line), cert_no, fill=(255, 255, 255), font=f_cert_14_reg)
    y_line += _cert_text_height(draw, cert_no, f_cert_14_reg) + gap_cert
    twt = _text_width(draw, tag_bold, f_cert_14)
    draw.text((w - right_pad - twt, y_line), tag_bold, fill=(255, 252, 210), font=f_cert_14)

    ribbon_top = header_h + sy_(20)
    title_main = "OWNERSHIP TRANSFER CERTIFICATE"
    sub_line = "Official record — registration completed"
    th = _cert_text_height(draw, title_main, ft["title"])
    sh = _cert_text_height(draw, sub_line, ft["sub"])
    ribbon_h = int(sy_(24) + th + int(th * 0.5) + sh + sy_(40))
    rib_fill = (255, 244, 215)
    rib_outline = (210, 165, 55)
    try:
        draw.rounded_rectangle(
            [inner_left, ribbon_top, inner_right, ribbon_top + ribbon_h],
            radius=sx_(16),
            fill=rib_fill,
            outline=rib_outline,
            width=max(2, sx_(3)),
        )
    except Exception:
        draw.rectangle([inner_left, ribbon_top, inner_right, ribbon_top + ribbon_h], fill=rib_fill, outline=rib_outline, width=3)

    old_owner = str(req_row.get("owner_name", "") or "").strip()
    new_owner = str(req_row.get("buyer_name", "") or "").strip()
    land_id = str(req_row.get("land_id", "") or "").strip()
    survey = str(req_row.get("survey_no", "") or "").strip()
    acres = str(req_row.get("requested_acres", "") or "").strip()
    land_as = f"{acres} Acres" if acres else (survey or "—")
    xfer_at = str(req_row.get("transfer_completed_at", "") or "").strip()
    issued_by = str(req_row.get("registration_done_by", "") or "").strip() or "Authority"
    sign_ts = str(
        req_row.get("digital_sign_ack_at")
        or req_row.get("transfer_completed_at")
        or req_row.get("registration_done_at")
        or ""
    ).strip()
    if not sign_ts:
        sign_ts = time.strftime("%Y-%m-%d %H:%M:%S")

    twm = _text_width(draw, title_main, ft["title"])
    draw.text(((w - twm) // 2, ribbon_top + sy_(18)), title_main, fill=(118, 28, 38), font=ft["title"])
    sub_y = ribbon_top + sy_(18) + int(th * 1.5)
    tws = _text_width(draw, sub_line, ft["sub"])
    draw.text(((w - tws) // 2, sub_y), sub_line, fill=(28, 88, 62), font=ft["sub"])

    foot_band_h = header_h
    foot_y0 = h - foot_band_h
    note_text = (
        "Note: This certificate is for reference only and does not replace a registered sale deed. "
        "Verify official patta and revenue records through the Tamil Nadu e-Services portal."
    )
    col_gap = sx_(28)
    note_right_x = mid_x - col_gap
    note_max_w = max(80, note_right_x - inner_left - sx_(20))
    note_lines_fit = _cert_note_lines_limited(draw, note_text, f_note_14, note_max_w, 3)
    note_block_h = 0
    for _ln in note_lines_fit:
        note_block_h += int(_cert_text_height(draw, _ln, f_note_14) * 1.38)

    dsb_pre = "Digitally signed by"
    ia_paren = "(Issuing Authority)"
    sig_stack_h = (
        int(_cert_text_height(draw, dsb_pre, f_sign_14) * 1.05)
        + sy_(8)
        + int(_cert_text_height(draw, issued_by, f_sign_14) * 1.08)
        + sy_(8)
        + int(_cert_text_height(draw, ia_paren, f_note_14) * 1.15)
        + sy_(10)
        + int(_cert_text_height(draw, sign_ts, f_note_14) * 1.2)
        + sy_(10)
        + tick_sig_sz
        + sy_(8)
    )
    note_gap_above_footer = sy_(14)
    content_bottom = foot_y0 - note_gap_above_footer
    note_y_start = content_bottom - note_block_h
    sig_top = content_bottom - sig_stack_h
    band_top = min(note_y_start, sig_top) - sy_(16)
    y_cap = max(ribbon_top + ribbon_h + sy_(32), band_top)

    y = ribbon_top + ribbon_h + sy_(28)
    label_x = inner_left + sx_(12)
    value_x = inner_left + sx_(500)
    max_chars = 88
    row_bg_a = (248, 255, 252)
    row_bg_b = (236, 248, 242)
    line_step = sy_(38)
    row_gap_extra = sy_(22)

    rows = [
        ("Current owner (after transfer)", new_owner or "—"),
        ("Previous owner", old_owner or "—"),
        ("Land area (as in request)", land_as),
        ("Date & time of transfer", xfer_at or "—"),
        ("Land ID", land_id or "—"),
        ("Survey No.", survey or "—"),
        ("Issued by (Authority)", issued_by),
    ]
    block_left = inner_left
    block_right = inner_right
    for ri, (label, val) in enumerate(rows):
        if y > y_cap - sy_(60):
            break
        row_top = y
        lines = _wrap_lines(str(val), max_chars)
        row_h = max(sy_(40), sy_(24) + len(lines) * line_step)
        bgc = row_bg_a if ri % 2 == 0 else row_bg_b
        draw.rectangle(
            [block_left, row_top, block_right, row_top + row_h + sy_(8)],
            fill=bgc,
            outline=(190, 215, 200),
            width=1,
        )
        draw.text((label_x + sx_(10), row_top + sy_(10)), label, fill=text_label, font=ft["small"])
        vy = row_top + sy_(8)
        for line in lines:
            draw.text((value_x, vy), line, fill=text_dark, font=ft["body"])
            vy += line_step
        y = row_top + row_h + sy_(8) + row_gap_extra

    status_line = (
        f"Ownership transfer completed: recorded from {old_owner or '—'} to {new_owner or '—'} "
        f"on the SecureLandX platform."
    )
    if y < y_cap - sy_(24):
        y += sy_(10)
        draw.text((label_x + sx_(10), y), "Transfer status", fill=(12, 110, 68), font=f_ts_title_15)
        y += _cert_text_height(draw, "Transfer status", f_ts_title_15) + sy_(8)
        for line in _wrap_lines(status_line, max_chars + 6):
            if y > y_cap - sy_(12):
                break
            draw.text((label_x + sx_(10), y), line, fill=(8, 95, 55), font=f_note_14)
            y += int(_cert_text_height(draw, line, f_note_14) * 1.22)

    sig_column_left = mid_x + col_gap
    sign_x_right = inner_right - sx_(28)
    y_sig = sig_top
    dsb = dsb_pre
    twd = _text_width(draw, dsb, f_sign_14)
    draw.text((sign_x_right - twd, y_sig), dsb, fill=(28, 48, 38), font=f_sign_14)
    y_sig += int(_cert_text_height(draw, dsb, f_sign_14) * 1.05) + sy_(8)

    twi = _text_width(draw, issued_by, f_sign_14)
    draw.text((sign_x_right - twi, y_sig), issued_by, fill=(12, 48, 36), font=f_sign_14)
    y_sig += int(_cert_text_height(draw, issued_by, f_sign_14) * 1.08) + sy_(8)

    twia = _text_width(draw, ia_paren, f_note_14)
    draw.text((sign_x_right - twia, y_sig), ia_paren, fill=(72, 88, 80), font=f_note_14)
    y_sig += int(_cert_text_height(draw, ia_paren, f_note_14) * 1.15) + sy_(10)

    tw_ts = _text_width(draw, sign_ts, f_note_14)
    draw.text((sign_x_right - tw_ts, y_sig), sign_ts, fill=(22, 48, 36), font=f_note_14)
    y_sig += int(_cert_text_height(draw, sign_ts, f_note_14) * 1.2) + sy_(10)

    tick_cx = max(
        sig_column_left + tick_sig_sz // 2 + sx_(8),
        sign_x_right - max(tw_ts, twd, twi, twia) // 2,
    )
    tick_y = y_sig
    _cert_paste_verified_tick(img, tick_cx, tick_y, size=tick_sig_sz)

    note_red = (190, 32, 38)
    nx = inner_left + sx_(12)
    note_y = note_y_start
    for line in note_lines_fit:
        draw.text((nx, note_y), line, fill=note_red, font=f_note_14)
        note_y += int(_cert_text_height(draw, line, f_note_14) * 1.38)

    _paste_horizontal_gradient_band(img, 0, foot_y0, w, h, (14, 48, 40), (20, 72, 58), (16, 52, 46))
    draw.line([(0, foot_y0), (w, foot_y0)], fill=(230, 195, 80), width=max(2, sy_(4)))
    foot_txt = "SECURELANDX — Verified ownership transfer — Tamil Nadu digital land records"
    twf = _text_width(draw, foot_txt, f_foot_14)
    th_foot = _cert_text_height(draw, foot_txt, f_foot_14)
    foot_ty = foot_y0 + (foot_band_h - th_foot) // 2
    draw.text(((w - twf) // 2, foot_ty), foot_txt, fill=(255, 255, 255), font=f_foot_14)

    img.save(out_path, format="PNG")
    return os.path.relpath(out_path, start=UPLOAD_FOLDER).replace("\\", "/")


@app.route("/authority/registration-done", methods=["POST"])
def authority_registration_done():
    try:
        normalize_buy_requests_file()
        normalize_live_lands_file()
        data = request.json or {}
        req_id = str(data.get("req_id", "")).strip()
        decision = str(data.get("decision", "")).strip().lower()  # approved/rejected
        reason = str(data.get("reason", "")).strip()
        actor = str(data.get("actor", "") or "Authority").strip()
        digital_sign_ack = data.get("digital_sign_ack", False)
        if isinstance(digital_sign_ack, str):
            digital_sign_ack = digital_sign_ack.lower() in ("1", "true", "yes", "on")
        if not req_id or decision not in ["approved", "rejected"]:
            return jsonify({"status": "error", "message": "req_id and decision are required"}), 400
        if decision == "rejected" and not reason:
            return jsonify({"status": "error", "message": "reason is required for rejection"}), 400
        if decision == "approved" and not digital_sign_ack:
            return jsonify(
                {
                    "status": "error",
                    "message": "Digital signature confirmation is required: tick the checkbox, then submit to issue the certificate.",
                }
            ), 400
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found"}), 404

        now_ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated = False
        updated_row = None
        rows = []
        with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in BUY_REQUESTS_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                if str(row.get("req_id", "")).strip() == req_id:
                    if str(row.get("status", "")).strip() != "Registration Locked":
                        rows.append(row)
                        continue
                    row["registration_done_by"] = actor
                    row["registration_done_at"] = now_ts
                    row["registration_decision"] = decision
                    row["registration_rejection_reason"] = reason if decision == "rejected" else ""
                    if decision == "rejected":
                        row["status"] = "Registration Rejected"
                    else:
                        row["status"] = "Ownership Transferred"
                        row["transfer_completed_at"] = now_ts
                        row["digital_sign_ack_at"] = now_ts
                        row["certificate_number"] = _cert_normalized_number_from_req_id(req_id)
                    updated = True
                    updated_row = dict(row)
                for h in headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if not updated or not updated_row:
            return jsonify({"status": "error", "message": "Request not found or not eligible"}), 404

        # If approved: update live land owner -> buyer, and generate certificate
        if decision == "approved":
            try:
                land_id = str(updated_row.get("land_id", "")).strip()
                buyer_name = str(updated_row.get("buyer_name", "")).strip()
                if land_id and buyer_name and os.path.exists(LIVE_LANDS_DB):
                    with open(LIVE_LANDS_DB, "r", encoding="utf-8") as lf:
                        r = csv.DictReader(lf)
                        live_headers = list(r.fieldnames or [])
                        if "owner_name" not in live_headers:
                            live_headers.append("owner_name")
                        if "status" not in live_headers:
                            live_headers.append("status")
                        rows_live = []
                        for lrow in r:
                            if str(lrow.get("land_id", "")).strip() == land_id:
                                lrow["owner_name"] = buyer_name
                                # Remove from public marketplace; row + buy request CSV keep full history.
                                lrow["status"] = "Transferred"
                            for h in live_headers:
                                if h not in lrow:
                                    lrow[h] = ""
                            rows_live.append(lrow)
                    with open(LIVE_LANDS_DB, "w", newline="", encoding="utf-8") as lf:
                        w = csv.DictWriter(lf, fieldnames=live_headers)
                        w.writeheader()
                        w.writerows(rows_live)
            except Exception:
                pass

            cert_rel = _generate_certificate_png(updated_row)
            # persist certificate_url
            for row in rows:
                if str(row.get("req_id", "")).strip() == req_id:
                    row["certificate_url"] = cert_rel
            updated_row["certificate_url"] = cert_rel

        _write_buy_requests_rows(headers, rows)

        try:
            import blockchain_service as _bc

            if decision == "approved":
                _bc.ownership_transfer_event(
                    f"Ownership transfer — req {req_id}",
                    {
                        "req_id": req_id,
                        "land_id": str(updated_row.get("land_id", "") or "").strip(),
                        "buyer_name": str(updated_row.get("buyer_name", "") or "").strip(),
                        "decision": decision,
                        "certificate_number": str(updated_row.get("certificate_number", "") or "").strip(),
                    },
                )
            else:
                _bc.authority_registration_decision_event(
                    req_id,
                    decision,
                    {
                        "reason": reason,
                        "buyer_name": str(updated_row.get("buyer_name", "") or "").strip(),
                        "land_id": str(updated_row.get("land_id", "") or "").strip(),
                    },
                )
        except Exception:
            pass

        return jsonify({
            "status": "success",
            "message": "Registration approved. Ownership transferred and certificate issued." if decision == "approved" else "Registration rejected.",
            "certificate_url": updated_row.get("certificate_url", "") if decision == "approved" else "",
            "certificate_number": updated_row.get("certificate_number", "") if decision == "approved" else "",
        })
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


# ================= TEST RESET =================

@app.route("/api/reset-test-data", methods=["POST"])
def reset_test_data():
    """
    Clears portal transactional data for fresh testing.
    Keeps predefined land dataset, owner users.csv, buyer userorg accounts, and authority accounts.
    """
    try:
        # Transactional only — do not clear USERORG_DB (buyer logins) or USERS_DB (owner parcels).
        _write_empty_csv(LIVE_LANDS_DB, LIVE_LANDS_CANONICAL_COLUMNS)
        _write_empty_csv(BUY_REQUESTS_DB, BUY_REQUESTS_CANONICAL_COLUMNS)
        _write_empty_csv(PATTA_REQUESTS_DB, PATTA_CANONICAL_COLUMNS)

        normalize_buy_requests_file()
        normalize_live_lands_file()
        normalize_patta_requests_file()
        _seed_demo_userorg_if_empty()

        # Clear uploaded docs/certificates
        try:
            docs_dir = os.path.join(UPLOAD_FOLDER, "visit_docs")
            cert_dir = os.path.join(UPLOAD_FOLDER, "certificates")
            if os.path.exists(docs_dir):
                shutil.rmtree(docs_dir, ignore_errors=True)
            if os.path.exists(cert_dir):
                shutil.rmtree(cert_dir, ignore_errors=True)
        except Exception:
            pass

        return jsonify({"status": "success", "message": "Test data reset complete."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/authority/finalize-transfer", methods=["POST"])
def auth_finalize_transfer():
    try:
        data = request.json
        req_id = data.get("req_id", "")
        new_patta = data.get("new_patta", "")
        # Blockchain removed; keep password optional for compatibility.
        _password = data.get("password", "")
            
        if not os.path.exists(BUY_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No requests found."}), 404
            
        updated = False
        updated_row = None
        rows = []
        buy_headers: list = []
        with open(BUY_REQUESTS_DB, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            fnames = reader.fieldnames
            buy_headers = list(fnames) if fnames is not None else []
            if "final_patta" not in buy_headers:
                buy_headers.append("final_patta")

            for row in reader:
                if row.get("req_id") == req_id:
                    row["final_patta"] = new_patta
                    row["status"] = "Ownership Transferred"
                    updated_row = row
                    updated = True

                for h in buy_headers:
                    if h not in row:
                        row[h] = ""
                rows.append(row)

        if updated:
            # Update marketplace ownership for the land (owner_name -> buyer_name).
            try:
                # Reload live lands to ensure consistent header order.
                normalize_live_lands_file()
                # Buyer name might not exist in some legacy rows.
                buyer_name = str((updated_row or {}).get("buyer_name", "")).strip()
                land_id = str((updated_row or {}).get("land_id", "")).strip()
                if buyer_name and land_id and os.path.exists(LIVE_LANDS_DB):
                    with open(LIVE_LANDS_DB, "r", encoding="utf-8") as lf:
                        r = csv.DictReader(lf)
                        fn = r.fieldnames or []
                        live_headers = list(fn)
                        if "owner_name" not in live_headers:
                            live_headers.append("owner_name")
                        if "status" not in live_headers:
                            live_headers.append("status")
                        rows_live = []
                        for lrow in r:
                            if str(lrow.get("land_id", "")).strip() == land_id:
                                lrow["owner_name"] = buyer_name
                                lrow["status"] = "Transferred"
                            for h in live_headers:
                                if h not in lrow:
                                    lrow[h] = ""
                            rows_live.append(lrow)
                    with open(LIVE_LANDS_DB, 'w', newline='', encoding='utf-8') as lf:
                        w = csv.DictWriter(lf, fieldnames=live_headers)
                        w.writeheader()
                        w.writerows(rows_live)
            except Exception:
                pass

            _write_buy_requests_rows(buy_headers, rows)

            try:
                import blockchain_service as _bc

                _bc.ownership_transfer_event(
                    f"Ownership transfer (finalize) — req {req_id}",
                    {
                        "req_id": req_id,
                        "land_id": str((updated_row or {}).get("land_id", "") or "").strip(),
                        "buyer_name": str((updated_row or {}).get("buyer_name", "") or "").strip(),
                        "final_patta": new_patta,
                    },
                )
            except Exception:
                pass

            return jsonify({"status": "success", "message": "Ownership Transferred officially."})
        else:
            return jsonify({"status": "error", "message": "Request ID not found."}), 404
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

# ================= OWNER REGISTER =================

@app.route("/owner/register", methods=["POST"])
def register():

    data = request.json

    survey_no = str(data.get("surveyNo", "")).strip()
    mobile = str(data.get("mobile", "")).strip()
    email = str(data.get("email", "")).strip().lower()

    normalize_users_file()
    if os.path.exists(USERS_DB):
        existing = pd.read_csv(USERS_DB, dtype=str, encoding="utf-8").fillna("")
        existing.columns = existing.columns.str.strip()
        for col in ["surveyNo", "mobile", "email", "password", "ownerName", "landArea", "landType"]:
            if col not in existing.columns:
                existing[col] = ""

        existing["surveyNo_norm"] = existing["surveyNo"].astype(str).str.strip()
        existing["mobile_norm"] = existing["mobile"].astype(str).str.strip()
        existing["email_norm"] = existing["email"].astype(str).str.strip().str.lower()

        match = existing[
            (existing["surveyNo_norm"] == survey_no)
            | (existing["mobile_norm"] == mobile)
            | (existing["email_norm"] == email)
        ]

        # Idempotent behavior for testing: if already registered, return success instead of error.
        if not match.empty:
            row = match.iloc[0].to_dict()
            return jsonify({
                "status": "success",
                "message": "Already registered. You can login using your survey number and password.",
                "ownerName": row.get("ownerName", ""),
                "surveyNo": row.get("surveyNo", survey_no),
                "landArea": row.get("landArea", ""),
                "landType": row.get("landType", ""),
            })

    new_user = {
        "surveyNo": survey_no,
        "ownerName": data.get("ownerName", ""),
        "mobile": mobile,
        "email": email,
        "password": data.get("password", ""),
        "landArea": data.get("landArea", ""),
        "landType": data.get("landType", "")
    }

    df = pd.DataFrame([new_user])

    if os.path.exists(USERS_DB):
        df.to_csv(USERS_DB, mode="a", header=False, index=False, encoding="utf-8")
    else:
        df.to_csv(USERS_DB, index=False, encoding="utf-8")

    try:
        import blockchain_service as _bc

        _bc.portal_registration_event(
            "Land Owner",
            f"Land owner portal registration — survey {survey_no}",
            {
                "portal": "Land Owner",
                "surveyNo": survey_no,
                "ownerName": str(data.get("ownerName", "") or ""),
                "email": email,
                "mobile": mobile,
            },
        )
    except Exception:
        pass

    return jsonify({
        "status": "success",
        "message": "Registration Successful"
    })


# ================= OWNER LOGIN =================

@app.route("/owner/login", methods=["POST"])
def login():

    data = request.json

    if not os.path.exists(USERS_DB):
        return jsonify({"message": "No users found"}), 404

    df = pd.read_csv(USERS_DB, dtype=str, encoding="utf-8")
    df.columns = df.columns.str.strip()

    surveyNo = data.get("surveyNo", "").strip()
    password = data.get("password", "").strip()

    user = df[
        (df["surveyNo"].str.strip() == surveyNo) &
        (df["password"].str.strip() == password)
    ]

    if not user.empty:
        user_data = user.iloc[0].to_dict()
        survey_no = user_data.get("surveyNo", "")
        
        # Look up missing fields from land_records.csv if they are empty
        owner_name = user_data.get("ownerName", "")
        land_area = user_data.get("landArea", "")
        land_type = user_data.get("landType", "")
        
        # Clean values function
        def is_empty(val):
            return val is None or (isinstance(val, float) and math.isnan(val)) or str(val).strip() == "" or str(val).strip().lower() == "nan"

        if is_empty(owner_name) or is_empty(land_area) or is_empty(land_type):
            lr = get_land_record_by_survey(survey_no)
            if lr:
                if is_empty(owner_name):
                    owner_name = lr.get("Owner Name", "")
                if is_empty(land_area):
                    land_area = lr.get("Land Area (Acres)", "")
                if is_empty(land_type):
                    land_type = lr.get("Land Type", "")
                    
        # Final fallback to clean defaults
        if is_empty(owner_name): owner_name = "Owner"
        if is_empty(survey_no): survey_no = ""
        if is_empty(land_area): land_area = ""
        if is_empty(land_type): land_type = ""

        # Make sure "Acres" is appended if not present
        if land_area and "Ac" not in str(land_area):
            land_area = f"{land_area} Acres"

        return jsonify({
            "status": "success",
            "message": "Login Successful",
            "ownerName": owner_name,
            "surveyNo": survey_no,
            "landArea": land_area,
            "landType": land_type
        })

    return jsonify({
        "status": "error",
        "message": "Invalid Credentials"
    }), 401


# ================= PATTA DETAILS =================

@app.route("/owner/patta-details", methods=["POST"])
def get_patta_details():
    try:
        normalize_patta_requests_file()
        data = request.json
        survey_no = data.get("surveyNo", "").strip()

        if not os.path.exists(DATASET_PATH):
            return jsonify({"status": "error", "message": "Dataset not found"}), 404

        with open(DATASET_PATH, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            reader.fieldnames = [str(x).strip() for x in (reader.fieldnames or [])]
            for row in reader:
                if str(row.get("Survey Number", "")).strip() == survey_no:
                    try:
                        original_area = float(str(row.get("Land Area (Acres)", "") or "0").strip() or "0")
                    except ValueError:
                        original_area = 0.0
                    approved_split = get_approved_split_total_for_survey(survey_no)
                    remaining_area = max(original_area - approved_split, 0.0)
                    # Provide all fields
                    return jsonify({
                        "status": "success",
                        "data": {
                            "patta_number": row.get("Land Record ID", ""),
                            "owner_name": row.get("Owner Name", ""),
                            "survey_number": row.get("Survey Number", ""),
                            "sub_division": row.get("Sub Division", ""),
                            "mobile": row.get("Owner Mobile Number", ""),
                            "total_land_area": str(remaining_area),
                            "remaining_acres": str(remaining_area),
                            "original_land_area": str(original_area),
                            "approved_split_area": str(approved_split),
                            "land_type": row.get("Land Type", ""),
                            "irrigation": row.get("Irrigation Source", ""),
                            "soil": row.get("Soil Type", ""),
                            "usage": row.get("Usage Type", ""),
                            "market_value": row.get("Market Value (INR)", ""),
                            "district": row.get("District", ""),
                            "taluk": row.get("Taluk", ""),
                            "village": row.get("Village", ""),
                            "status": row.get("Record Status", "Active"),
                            "vao": row.get("Village Administrative Officer (VAO)", ""),
                            "ri": row.get("Revenue Inspector", ""),
                            "tahsildar": row.get("Tahsildar Approval Status", ""),
                            "last_updated": row.get("Last Updated Date", "")
                        }
                    })

        return jsonify({"status": "error", "message": "Patta details not found"}), 404
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

# ================= PATTA REQUEST =================

@app.route("/owner/patta-request", methods=["POST"])
def submit_patta_request():
    try:
        normalize_patta_requests_file()
        data = request.json
        
        owner_name = data.get("ownerName", "")
        patta_number = data.get("pattaNumber", "")
        survey_number = data.get("surveyNumber", "")
        district = data.get("district", "")
        village = data.get("village", "")
        total_acres = float(data.get("totalAcres", 0))
        requested_acres = float(data.get("requestedAcres", 0))

        password = data.get("password", "")

        land_record = get_land_record_by_survey(survey_number)
        try:
            dataset_total = float(str(land_record.get("Land Area (Acres)", "") or total_acres).strip() or "0")
        except Exception:
            dataset_total = total_acres
        approved_split = get_approved_split_total_for_survey(survey_number)
        remaining_total = max(dataset_total - approved_split, 0.0)
        if requested_acres > remaining_total:
            return jsonify({"status": "error", "message": f"Requested acres cannot exceed remaining acres ({remaining_total})"}), 400

        # Verify Password
        if not os.path.exists(USERS_DB):
            return jsonify({"status": "error", "message": "System users missing"}), 404
            
        is_valid = False
        with open(USERS_DB, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            reader.fieldnames = [str(x).strip() for x in (reader.fieldnames or [])]
            for row in reader:
                if str(row.get("surveyNo", "")).strip() == survey_number and str(row.get("password", "")).strip() == password:
                    is_valid = True
                    break
                    
        if not is_valid:
            return jsonify({"status": "error", "message": "Invalid password"}), 401

        import datetime
        import uuid
        
        request_id = "REQ-" + str(uuid.uuid4())[:8].upper()
        
        now_ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        new_request = {
            "request_id": request_id,
            "owner_name": owner_name,
            "patta_number": patta_number,
            "survey_number": survey_number,
            "district": district,
            "village": village,
            "total_acres": remaining_total,
            "requested_acres": requested_acres,
            "split_direction": data.get("splitDirection", ""),
            "status": "Submitted",
            "request_date": now_ts,
            "submitted_at": now_ts,
            "under_process_at": "",
            "decision_at": "",
            "rejection_reason": "",
            "new_patta_number": "",
            "approved_area": "",
            "total_market_value": "",
            "advance_amount": "",
            "live_land_id": "",
            "live_created_at": ""
        }
        file_exists = os.path.exists(PATTA_REQUESTS_DB)
        with open(PATTA_REQUESTS_DB, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=list(new_request.keys()))
            if not file_exists:
                writer.writeheader()
            writer.writerow(new_request)
            
        return jsonify({"status": "success", "message": "Patta request submitted successfully", "request_id": request_id})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/owner/my-patta-requests", methods=["POST"])
def my_patta_requests():
    try:
        normalize_patta_requests_file()
        data = request.json
        survey_number = str(data.get("surveyNo", "")).strip()
        owner_name = str(data.get("ownerName", "")).strip()

        if not os.path.exists(PATTA_REQUESTS_DB):
            return jsonify({"status": "success", "data": []})

        requestsList = []
        with open(PATTA_REQUESTS_DB, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            for row in reader:
                survey_match = str(row.get("survey_number", "")).strip() == survey_number if survey_number else False
                owner_match = str(row.get("owner_name", "")).strip().lower() == owner_name.lower() if owner_name else False
                if survey_match or owner_match:
                    row["land_record"] = get_land_record_by_survey(row.get("survey_number", ""))
                    try:
                        total_v = float(str(row.get("total_market_value", "0") or "0"))
                        adv_v = float(str(row.get("advance_amount", "0") or "0"))
                        row["remaining_amount"] = str(max(total_v - adv_v, 0))
                    except Exception:
                        row["remaining_amount"] = "0"
                    _enrich_patta_row_acres(row)
                    requestsList.append(row)

        requestsList.reverse()

        return jsonify({"status": "success", "data": requestsList})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/authority/patta-requests", methods=["GET"])
def get_patta_requests():
    try:
        normalize_patta_requests_file()
        if not os.path.exists(PATTA_REQUESTS_DB):
            return jsonify({"status": "success", "data": []})

        requestsList = []
        changed = False
        with open(PATTA_REQUESTS_DB, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            fnames = reader.fieldnames
            fieldnames = list(fnames) if fnames is not None else []
            for col in ["under_process_at", "decision_at", "rejection_reason", "approved_area", "live_land_id", "live_created_at", "total_market_value", "advance_amount"]:
                if col not in fieldnames:
                    fieldnames.append(col)
            for row in reader:
                # Once authority loads requests, submitted ones move to under process.
                if row.get("status", "") == "Submitted":
                    row["status"] = "Under Process"
                    row["under_process_at"] = row.get("under_process_at") or time.strftime("%Y-%m-%d %H:%M:%S")
                    changed = True
                for h in fieldnames:
                    if h not in row:
                        row[h] = ""
                requestsList.append(row)

        if changed:
            rows_to_write = [{k: r.get(k, "") for k in fieldnames} for r in requestsList]
            with open(PATTA_REQUESTS_DB, 'w', newline='', encoding='utf-8') as f:
                writer = csv.DictWriter(f, fieldnames=fieldnames)
                writer.writeheader()
                writer.writerows(rows_to_write)

        # Enrich response only (do not persist these extra keys)
        for row in requestsList:
            row["land_record"] = get_land_record_by_survey(row.get("survey_number", ""))
            try:
                total_v = float(str(row.get("total_market_value", "0") or "0"))
                adv_v = float(str(row.get("advance_amount", "0") or "0"))
                row["remaining_amount"] = str(max(total_v - adv_v, 0))
            except Exception:
                row["remaining_amount"] = "0"
            _enrich_patta_row_acres(row)

        # Reverse so newest is first
        requestsList.reverse()

        return jsonify({"status": "success", "data": requestsList})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/authority/patta-request/approve", methods=["POST"])
def approve_patta_request():
    try:
        normalize_patta_requests_file()
        data = request.json
        req_id = data.get("requestId", "")
        split_patta = data.get("splitPatta", "")
        approved_area = data.get("approvedArea", "")
        authority_password = str(data.get("password", "")).strip()
        if len(authority_password) < 3:
            return jsonify({"status": "error", "message": "Authority password is required"}), 400
        
        if not os.path.exists(PATTA_REQUESTS_DB):
            return jsonify({"status": "error", "message": "DB not found"}), 404

        updated_rows = []
        found = False
        with open(PATTA_REQUESTS_DB, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            fnames = reader.fieldnames
            fieldnames = list(fnames) if fnames is not None else []
            for col in ["new_patta_number", "approved_area", "decision_at", "rejection_reason"]:
                if col not in fieldnames:
                    fieldnames.append(col)

            for row in reader:
                if row.get("request_id") == req_id:
                    row["status"] = "Approved"
                    row["new_patta_number"] = split_patta or row.get("new_patta_number", "") or row.get("patta_number", "")
                    row["approved_area"] = approved_area or row.get("approved_area", "") or row.get("requested_acres", "")
                    row["decision_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
                    row["rejection_reason"] = ""
                    found = True
                
                for h in fieldnames:
                    if h not in row:
                        row[h] = ""
                updated_rows.append(row)
                
        if not found:
            return jsonify({"status": "error", "message": "Request not found"}), 404
            
        with open(PATTA_REQUESTS_DB, 'w', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(updated_rows)

        return jsonify({"status": "success", "message": "Patta request approved successfully"})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/authority/patta-request/reject", methods=["POST"])
def reject_patta_request():
    try:
        normalize_patta_requests_file()
        data = request.json
        req_id = data.get("requestId", "")
        reason = data.get("reason", "Rejected by Authority")
        if not str(reason).strip():
            return jsonify({"status": "error", "message": "Rejection reason is required"}), 400
        
        if not os.path.exists(PATTA_REQUESTS_DB):
            return jsonify({"status": "error", "message": "DB not found"}), 404

        updated_rows = []
        found = False
        with open(PATTA_REQUESTS_DB, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            fnames = reader.fieldnames
            fieldnames = list(fnames) if fnames is not None else []
            for col in ["decision_at", "rejection_reason"]:
                if col not in fieldnames:
                    fieldnames.append(col)
            for row in reader:
                if row.get("request_id") == req_id:
                    row["status"] = "Rejected"
                    row["rejection_reason"] = reason
                    row["decision_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
                    found = True
                for h in fieldnames:
                    if h not in row:
                        row[h] = ""
                updated_rows.append(row)
                
        if not found:
            return jsonify({"status": "error", "message": "Request not found"}), 404
            
        with open(PATTA_REQUESTS_DB, 'w', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(updated_rows)

            return jsonify({"status": "success", "message": "Patta request rejected"})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/owner/patta-request/update-commercial", methods=["POST"])
def update_patta_request_commercial():
    try:
        normalize_patta_requests_file()
        data = request.json or {}
        req_id = str(data.get("requestId", "")).strip()
        total_market_value = str(data.get("totalMarketValue", "")).strip()
        advance_amount = str(data.get("advanceAmount", "")).strip()
        try:
            total_num = float(total_market_value or "0")
            adv_num = float(advance_amount or "0")
            if total_num < 0 or adv_num < 0:
                return jsonify({"status": "error", "message": "Amounts must be positive"}), 400
            if adv_num > total_num:
                return jsonify({"status": "error", "message": "Advance cannot exceed total market value"}), 400
        except ValueError:
            return jsonify({"status": "error", "message": "Invalid number format"}), 400
        if not req_id:
            return jsonify({"status": "error", "message": "Request ID is required"}), 400

        if not os.path.exists(PATTA_REQUESTS_DB):
            return jsonify({"status": "error", "message": "DB not found"}), 404

        updated_rows = []
        found = False
        with open(PATTA_REQUESTS_DB, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            fnames = reader.fieldnames
            fieldnames = list(fnames) if fnames is not None else []
            for col in ["total_market_value", "advance_amount", "advance_paid_at"]:
                if col not in fieldnames:
                    fieldnames.append(col)
            for row in reader:
                if row.get("request_id") == req_id:
                    row["total_market_value"] = total_market_value
                    row["advance_amount"] = advance_amount
                    found = True
                for h in fieldnames:
                    if h not in row:
                        row[h] = ""
                updated_rows.append(row)

        if not found:
            return jsonify({"status": "error", "message": "Request not found"}), 404

        with open(PATTA_REQUESTS_DB, 'w', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(updated_rows)

        return jsonify({"status": "success", "message": "Commercial values updated"})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/owner/patta-request/set-advance-paid", methods=["POST"])
def set_patta_advance_paid():
    """Owner marks advance payment as done (or clears). Persists advance_paid_at on the patta request row."""
    try:
        data = request.json or {}
        req_id = str(data.get("requestId", "")).strip()
        owner_name = str(data.get("ownerName", "")).strip()
        done = bool(data.get("done", True))
        if not req_id or not owner_name:
            return jsonify({"status": "error", "message": "Request ID and owner name are required"}), 400
        if not os.path.exists(PATTA_REQUESTS_DB):
            return jsonify({"status": "error", "message": "DB not found"}), 404

        ts = time.strftime("%Y-%m-%d %H:%M:%S")
        updated_rows = []
        found = False
        with open(PATTA_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            fnames = reader.fieldnames
            fieldnames = list(fnames) if fnames is not None else []
            for col in PATTA_CANONICAL_COLUMNS:
                if col not in fieldnames:
                    fieldnames.append(col)
            for row in reader:
                for h in fieldnames:
                    if h not in row:
                        row[h] = ""
                if str(row.get("request_id", "")).strip() == req_id:
                    if str(row.get("owner_name", "")).strip().lower() != owner_name.lower():
                        return jsonify({"status": "error", "message": "Owner mismatch"}), 403
                    row["advance_paid_at"] = ts if done else ""
                    found = True
                updated_rows.append(row)

        if not found:
            return jsonify({"status": "error", "message": "Request not found"}), 404

        with open(PATTA_REQUESTS_DB, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=fieldnames)
            w.writeheader()
            w.writerows(updated_rows)

        return jsonify({"status": "success", "advance_paid_at": ts if done else ""})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/owner/patta-request/go-live", methods=["POST"])
def go_live_from_patta_request():
    try:
        normalize_patta_requests_file()
        normalize_live_lands_file()
        data = request.json or {}
        req_id = str(data.get("requestId", "")).strip()
        owner_name = str(data.get("ownerName", "")).strip()
        if not req_id or not owner_name:
            return jsonify({"status": "error", "message": "Request ID and owner name are required"}), 400
        if not os.path.exists(PATTA_REQUESTS_DB):
            return jsonify({"status": "error", "message": "Patta requests DB not found"}), 404

        requests_rows = []
        req_row = None
        with open(PATTA_REQUESTS_DB, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            fnames = reader.fieldnames
            fieldnames = list(fnames) if fnames is not None else []
            for col in ["live_land_id", "live_created_at", "approved_area", "new_patta_number", "total_market_value", "advance_amount"]:
                if col not in fieldnames:
                    fieldnames.append(col)
            for row in reader:
                if row.get("request_id") == req_id:
                    req_row = row
                for h in fieldnames:
                    if h not in row:
                        row[h] = ""
                requests_rows.append(row)

        if req_row is None:
            return jsonify({"status": "error", "message": "Request not found"}), 404
        if str(req_row.get("owner_name", "")).strip().lower() != owner_name.lower():
            return jsonify({"status": "error", "message": "Owner mismatch"}), 403
        if req_row.get("status") != "Approved":
            return jsonify({"status": "error", "message": "Only approved requests can go live"}), 400
        if req_row.get("live_land_id"):
            return jsonify({"status": "success", "message": "Already live", "land_id": req_row.get("live_land_id")})

        import uuid
        land_id = "LND-" + str(uuid.uuid4())[:8].upper()
        approved_area = req_row.get("approved_area") or req_row.get("requested_acres", "")
        market_price = str(data.get("totalMarketValue", "")).strip() or req_row.get("total_market_value", "")
        advance_amount = str(data.get("advanceAmount", "")).strip() or req_row.get("advance_amount", "")
        image_url = str(data.get("imageUrl", "")).strip()

        live_row = {
            "land_id": land_id,
            "survey_no": req_row.get("survey_number", ""),
            "patta_no": req_row.get("new_patta_number", "") or req_row.get("patta_number", ""),
            "owner_name": req_row.get("owner_name", ""),
            "village": req_row.get("village", ""),
            "taluk": "",
            "district": req_row.get("district", ""),
            "area": approved_area,
            "land_type": "Subdivision",
            "market_price": market_price,
            "description": f"Patta subdivision approved via {req_id}. Advance: {advance_amount}",
            "status": "Active",
            "date_added": time.strftime("%Y-%m-%d %H:%M:%S"),
            "source_request_id": req_id,
            "advance_amount": advance_amount,
            "image_url": image_url,
            "land_record_json": ""
        }
        dataset_row = get_land_record_by_survey(req_row.get("survey_number", ""))
        if dataset_row:
            live_row["land_record_json"] = json.dumps(dataset_row, ensure_ascii=True)

        live_exists = os.path.exists(LIVE_LANDS_DB)
        live_fields = list(live_row.keys())
        if live_exists:
            with open(LIVE_LANDS_DB, 'r', encoding='utf-8') as rf:
                reader = csv.DictReader(rf)
                if reader.fieldnames:
                    existing_fields = [str(h).strip() for h in reader.fieldnames]
                    for h in existing_fields:
                        if h not in live_fields:
                            live_fields.append(h)
                    for h in live_fields:
                        if h not in live_row:
                            live_row[h] = ""

        with open(LIVE_LANDS_DB, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=live_fields)
            if not live_exists:
                writer.writeheader()
            writer.writerow(live_row)

        for row in requests_rows:
            if row.get("request_id") == req_id:
                row["live_land_id"] = land_id
                row["live_created_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
                row["total_market_value"] = market_price
                row["advance_amount"] = advance_amount

        with open(PATTA_REQUESTS_DB, 'w', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(requests_rows)

        return jsonify({"status": "success", "message": "Subdivision added to live lands", "land_id": land_id})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/owner/patta-request/delete", methods=["POST"])
def delete_owner_patta_request():
    """Remove a patta subdivision request row; optionally remove linked live land if no active buy request."""
    try:
        normalize_patta_requests_file()
        normalize_live_lands_file()
        data = request.json or {}
        req_id = str(data.get("requestId", "") or data.get("request_id", "")).strip()
        owner_name = str(data.get("ownerName", "") or data.get("owner_name", "")).strip()
        if not req_id or not owner_name:
            return jsonify({"status": "error", "message": "Request ID and owner name are required"}), 400
        if not os.path.exists(PATTA_REQUESTS_DB):
            return jsonify({"status": "error", "message": "No patta requests found"}), 404

        rows = []
        headers = []
        target = None
        with open(PATTA_REQUESTS_DB, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            headers = list(reader.fieldnames or [])
            for col in PATTA_CANONICAL_COLUMNS:
                if col not in headers:
                    headers.append(col)
            for row in reader:
                r = dict(row)
                for h in headers:
                    if h not in r:
                        r[h] = ""
                if str(r.get("request_id", "")).strip() == req_id:
                    target = r
                rows.append(r)

        if not target:
            return jsonify({"status": "error", "message": "Request not found"}), 404
        if str(target.get("owner_name", "")).strip().lower() != owner_name.lower():
            return jsonify({"status": "error", "message": "Owner mismatch"}), 403

        live_id = str(target.get("live_land_id", "") or "").strip()
        if live_id and os.path.exists(BUY_REQUESTS_DB):
            terminal = {
                "Ownership Transferred",
                "Buyer Declined After Verification",
                "Registration Rejected",
                "Documents Rejected",
            }
            try:
                with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
                    br = csv.DictReader(f)
                    for brow in br:
                        if str(brow.get("land_id", "") or "").strip() != live_id:
                            continue
                        st = str(brow.get("status", "") or "").strip()
                        if st and st not in terminal:
                            return jsonify(
                                {
                                    "status": "error",
                                    "message": "Cannot delete: an active land transfer is in progress for this listing. Complete or cancel it first.",
                                }
                            ), 400
            except Exception:
                pass

        if live_id and os.path.exists(LIVE_LANDS_DB):
            ll_rows = []
            ll_headers = []
            with open(LIVE_LANDS_DB, "r", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                ll_headers = list(reader.fieldnames or [])
                for row in reader:
                    if str(row.get("land_id", "") or "").strip() == live_id:
                        continue
                    ll_rows.append(row)
            for col in LIVE_LANDS_CANONICAL_COLUMNS:
                if col not in ll_headers:
                    ll_headers.append(col)
            with open(LIVE_LANDS_DB, "w", newline="", encoding="utf-8") as f:
                w = csv.DictWriter(f, fieldnames=ll_headers)
                w.writeheader()
                w.writerows(ll_rows)

        new_patta = [r for r in rows if str(r.get("request_id", "")).strip() != req_id]
        for row in new_patta:
            for h in headers:
                if h not in row:
                    row[h] = ""
        with open(PATTA_REQUESTS_DB, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=headers)
            w.writeheader()
            w.writerows(new_patta)

        return jsonify({"status": "success", "message": "Patta request removed."})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


# ================= USERORG REGISTER =================

@app.route("/userorg/register", methods=["POST"])
def userorg_register():
    os.makedirs(os.path.dirname(USERORG_DB), exist_ok=True)

    data = request.get_json(silent=True) or {}
    full_name = str(data.get("fullName", "")).strip()
    mobile = str(data.get("mobile", "")).strip()
    address = str(data.get("address", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", "")).strip()

    if not all([full_name, mobile, address, email, password]):
        return jsonify({"status": "error", "message": "All fields are required."}), 400

    if os.path.exists(USERORG_DB):
        existing = _safe_read_csv(USERORG_DB)
        if not existing.empty and "email" in existing.columns:
            if email in existing["email"].astype(str).str.strip().str.lower().tolist():
                return jsonify({"status": "error", "message": "This email is already registered."}), 409

    new_user = {
        "full_name": full_name,
        "mobile": mobile,
        "address": address,
        "email": email,
        "password": password,
        "identity_image": "",
        "qr_verified": "no",
        "qr_verified_at": "",
        "qr_verified_snapshot": "",
    }

    df_new = pd.DataFrame([new_user])
    if os.path.exists(USERORG_DB):
        old = _safe_read_csv(USERORG_DB)
        for col in USERORG_CANONICAL_COLUMNS:
            if col not in old.columns:
                old[col] = ""
        df_new = pd.concat([old, df_new], ignore_index=True)
        df_new = df_new[USERORG_CANONICAL_COLUMNS].fillna("")
    else:
        df_new = df_new[USERORG_CANONICAL_COLUMNS].fillna("")
    df_new.to_csv(USERORG_DB, index=False, encoding="utf-8")

    try:
        import blockchain_service as _bc

        _bc.portal_registration_event(
            "User",
            f"Buyer portal registration — {email}",
            {"portal": "User", "email": email, "full_name": full_name, "mobile": mobile},
        )
    except Exception:
        pass

    return jsonify({
        "status": "success",
        "message": "User Registered Successfully"
    })

# ================= USERORG LOGIN =================

@app.route("/userorg/login", methods=["POST"])
def userorg_login():
    normalize_userorg_file()
    data = request.json

    if not os.path.exists(USERORG_DB):
        return jsonify({"status": "error", "message": "No users found"}), 404

    df = pd.read_csv(USERORG_DB, dtype=str, encoding="utf-8")
    df.columns = df.columns.str.strip()
    for col in USERORG_CANONICAL_COLUMNS:
        if col not in df.columns:
            df[col] = ""

    email = str(data.get("email", "") or "").strip().lower()
    password = data.get("password", "").strip()

    user = df[
        (df["email"].astype(str).str.strip().str.lower() == email) &
        (df["password"].astype(str).str.strip() == password)
    ]

    if not user.empty:
        row = user.iloc[0]
        qv = str(row.get("qr_verified", "") or "").strip().lower()
        qr_verified = qv in ("yes", "true", "1", "verified")
        snap = str(row.get("qr_verified_snapshot", "") or "").strip()
        at = str(row.get("qr_verified_at", "") or "").strip()
        return jsonify({
            "status": "success",
            "message": "Login Successful",
            "full_name": row["full_name"],
            "email": str(row.get("email", "") or "").strip(),
            "qr_verified": qr_verified,
            "qr_verified_at": at,
            "qr_verified_snapshot": snap,
        })

    return jsonify({"status": "invalid", "message": "Invalid Credentials"}), 401


@app.route("/userorg/set-qr-verified", methods=["POST"])
def userorg_set_qr_verified():
    """Mark buyer account as QR-verified; optional scanned payload + timestamp stored in CSV."""
    normalize_userorg_file()
    data = request.json or {}
    email = str(data.get("email", "") or "").strip().lower()
    password = str(data.get("password", "") or "").strip()
    if not email or not password:
        return jsonify({"status": "error", "message": "Email and password required"}), 400
    if not os.path.exists(USERORG_DB):
        return jsonify({"status": "error", "message": "No users found"}), 404

    raw_scan = data.get("qrRaw") or data.get("raw") or ""
    kind = str(data.get("qrKind") or data.get("kind") or "").strip().lower()
    if kind not in ("json", "text", ""):
        kind = "text"
    now_ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    snapshot_obj = {
        "verified_at": now_ts,
        "kind": kind or ("json" if raw_scan.strip().startswith("{") else "text"),
        "raw": str(raw_scan)[:12000],
    }
    try:
        snapshot_str = json.dumps(snapshot_obj, ensure_ascii=False)
    except Exception:
        snapshot_str = json.dumps(
            {"verified_at": now_ts, "kind": "text", "raw": str(raw_scan)[:12000]},
            ensure_ascii=False,
        )

    df = pd.read_csv(USERORG_DB, dtype=str, encoding="utf-8")
    df.columns = df.columns.str.strip()
    for col in USERORG_CANONICAL_COLUMNS:
        if col not in df.columns:
            df[col] = ""
    mask = (df["email"].astype(str).str.strip().str.lower() == email) & (
        df["password"].astype(str).str.strip() == password
    )
    if not mask.any():
        return jsonify({"status": "error", "message": "Invalid credentials"}), 401
    df.loc[mask, "qr_verified"] = "yes"
    df.loc[mask, "qr_verified_at"] = now_ts
    df.loc[mask, "qr_verified_snapshot"] = snapshot_str
    df = df[USERORG_CANONICAL_COLUMNS].fillna("")
    df.to_csv(USERORG_DB, index=False, encoding="utf-8")
    return jsonify(
        {
            "status": "success",
            "message": "QR verification saved",
            "qr_verified": True,
            "qr_verified_at": now_ts,
            "qr_verified_snapshot": snapshot_str,
        }
    )


# ================= AUTHORITY LOGIN =================

@app.route("/api/authority/register", methods=["POST"])
def api_authority_register():
    try:
        data = request.json or {}
        
        full_name = data.get("full_name", "").strip()
        email = data.get("email", "").strip()
        mobile = data.get("mobile", "").strip()
        authority_category = data.get("authority_category", "").strip()
        authority_number = data.get("authority_number", "").strip()
        password = data.get("password", "").strip()
        confirm_password = data.get("confirm_password", "").strip()
        
        # Validations
        if not full_name or not email or not mobile or not authority_category or not authority_number or not password:
            return jsonify({"Failure": "Please fill all fields"}), 400

        if password != confirm_password:
            return jsonify({"Failure": "Password mismatch"}), 400
            
        if not re.match(r"[^@]+@[^@]+\.[^@]+", email):
            return jsonify({"Failure": "Invalid email format"}), 400
            
        if not re.match(r"^\d{10}$", mobile):
            return jsonify({"Failure": "Invalid mobile number format"}), 400
            
        # Dataset Verification
        if not os.path.exists(AUTHORITY_DATASET):
            return jsonify({"Failure": "Dataset not found"}), 500
            
        dataset_df = pd.read_csv(AUTHORITY_DATASET, dtype=str, encoding="utf-8")
        dataset_df.columns = dataset_df.columns.str.strip()
        
        valid_auth = dataset_df[
            (dataset_df["authority_number"].str.strip() == authority_number)
            & (dataset_df["authority_category"].str.strip() == authority_category)
        ]
        
        if valid_auth.empty:
            return jsonify({"Failure": "Invalid Authority Number/Category mapping. Registration is not permitted."}), 400
            
        # Duplicate check in authority account store (and legacy fallback tables).
        authority_accounts = _load_authority_accounts()
        if not authority_accounts.empty:
            try:
                duplicate = authority_accounts[
                    authority_accounts["authority_number"].str.strip() == authority_number
                ]
                if not duplicate.empty:
                    return jsonify({"Failure": "Authority Number already registered"}), 400
            except Exception:
                pass
                
        # Hash password using secure hashing
        import hashlib
        password_hash = hashlib.sha256(password.encode()).hexdigest()
        
        # Save to dedicated authority account file.
        new_auth = {
            "full_name": full_name,
            "email": email,
            "mobile": mobile,
            "authority_category": authority_category,
            "authority_number": authority_number,
            "password_hash": password_hash
        }
        
        new_df = pd.DataFrame([new_auth])
        
        if os.path.exists(AUTHORITY_ACCOUNTS_DB):
            # Check if headers exist
            try:
                existing_cols = list(pd.read_csv(AUTHORITY_ACCOUNTS_DB, nrows=0, encoding="utf-8").columns)
                required_cols = list(new_df.columns)
                add_header = not all(col in existing_cols for col in required_cols)
            except Exception:
                add_header = False
            new_df.to_csv(AUTHORITY_ACCOUNTS_DB, mode="a", header=add_header, index=False, encoding="utf-8")
        else:
            new_df.to_csv(AUTHORITY_ACCOUNTS_DB, index=False, encoding="utf-8")

        try:
            import blockchain_service as _bc

            _bc.portal_registration_event(
                "Authority",
                f"Authority portal registration — {authority_number}",
                {
                    "portal": "Authority",
                    "authority_number": authority_number,
                    "authority_category": authority_category,
                    "full_name": full_name,
                    "email": email,
                    "mobile": mobile,
                },
            )
        except Exception:
            pass

        return jsonify({"Success": "Authority registration successful"})
    
    except PermissionError:
        return jsonify({"Failure": "Cannot save: authoritylog.csv is open in Excel or another program. Please close the file and try again!"}), 500
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({"Failure": f"Server Error: {str(e)}"}), 500


@app.route("/authority/login", methods=["POST"])
def authority_login():
    data = request.json
    
    authority_id = data.get("authorityId", "").strip()
    password = data.get("password", "").strip()
    role = data.get("role", "").strip()

    import hashlib
    hashed_password = hashlib.sha256(password.encode()).hexdigest()
    
    user_found = False

    # Check against dedicated accounts file + legacy fallback sources.
    user = pd.DataFrame()
    try:
        df = _load_authority_accounts()
        if not df.empty:
            user = df[
                (df["authority_number"].str.strip() == authority_id) &
                (df["password_hash"].str.strip() == hashed_password) &
                (df["authority_category"].str.strip() == role)
            ]
            if not user.empty:
                user_found = True
    except Exception:
        pass

    # For backward compatibility with root admin 'admin / admin'
    if user_found:
        full_name = user.iloc[0]["full_name"] if not user.empty else "Authority"
        return jsonify({"status": "success", "message": "Authority Login Successful", "full_name": full_name})
    elif (authority_id == "admin" and password == "admin"):
        return jsonify({"status": "success", "message": "Authority Login Successful", "full_name": "Administrator"})
        
    return jsonify({"status": "error", "message": "Invalid Authority Credentials"}), 401


# ================= DASHBOARD STATS =================


@app.route("/owner/stats", methods=["POST"])
def owner_stats():
    try:
        data = request.json or {}
        owner_name = str(data.get("ownerName") or "").strip()
        survey_no = str(data.get("surveyNo") or "").strip()
        
        total_lands = 0
        if os.path.exists(DATASET_PATH):
            df = pd.read_csv(DATASET_PATH, dtype=str, encoding="utf-8")
            df.columns = df.columns.str.strip()
            total_lands = len(df[df["Owner Name"].str.strip() == owner_name])
            
        pending_sell_reqs = 0
        active_sell_pipeline = 0
        transferred_sell_reqs = 0
        if os.path.exists(BUY_REQUESTS_DB):
            with open(BUY_REQUESTS_DB, 'r', encoding='utf-8') as f:
                reader = csv.DictReader(f)
                for row in reader:
                    if str(row.get("owner_name") or "").strip() != owner_name:
                        continue
                    st = str(row.get("status") or "").strip()
                    if st == "Pending Owner Review":
                        pending_sell_reqs += 1
                    if st == "Ownership Transferred":
                        transferred_sell_reqs += 1
                    elif st:
                        active_sell_pipeline += 1
                        
        patta_reqs = 0
        if os.path.exists(PATTA_REQUESTS_DB):
            with open(PATTA_REQUESTS_DB, 'r', encoding='utf-8') as f:
                reader = csv.DictReader(f)
                for row in reader:
                    if str(row.get("survey_number") or "").strip() == survey_no:
                        patta_reqs += 1

        survey_original_acres = ""
        survey_approved_split_acres = ""
        survey_remaining_acres = ""
        if survey_no:
            lr = get_land_record_by_survey(survey_no)
            try:
                orig = float(str(lr.get("Land Area (Acres)", "") or "0").strip() or "0")
            except Exception:
                orig = 0.0
            ap = get_approved_split_total_for_survey(survey_no)
            rem = max(orig - float(ap or 0.0), 0.0)
            survey_original_acres = str(orig)
            survey_approved_split_acres = str(ap)
            survey_remaining_acres = str(rem)
                        
        return jsonify({
            "status": "success",
            "total_lands": total_lands,
            "pending_sell_requests": pending_sell_reqs,
            "active_sell_pipeline": active_sell_pipeline,
            "transferred_sell_requests": transferred_sell_reqs,
            "patta_requests": patta_reqs,
            "survey_original_acres": survey_original_acres,
            "survey_approved_split_acres": survey_approved_split_acres,
            "survey_remaining_acres": survey_remaining_acres,
        })
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/user/stats", methods=["POST"])
def user_stats():
    try:
        data = request.json or {}
        buyer_name = str(data.get("buyerName") or "").strip()
        buyer_email = str(data.get("buyerEmail") or "").strip()
        keys = _buyer_session_identity_keys(buyer_name, buyer_email or None)

        total_live_lands = 0
        if os.path.exists(LIVE_LANDS_DB):
            with open(LIVE_LANDS_DB, 'r', encoding='utf-8') as f:
                reader = csv.DictReader(f)
                for row in reader:
                    if row.get("status") == "Active":
                        total_live_lands += 1
                        
        my_buy_reqs = 0
        if os.path.exists(BUY_REQUESTS_DB) and keys:
            with open(BUY_REQUESTS_DB, 'r', encoding='utf-8') as f:
                reader = csv.DictReader(f)
                for row in reader:
                    if _buyer_row_matches_session(row, keys):
                        my_buy_reqs += 1
                        
        return jsonify({
            "status": "success",
            "total_live_lands": total_live_lands,
            "my_buy_requests": my_buy_reqs
        })
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/authority/stats", methods=["GET"])
def authority_stats():
    """Dashboard: patta queue, verification queue, pipeline transfers, completed, user/owner counts."""
    try:
        pending_patta = 0
        if os.path.exists(PATTA_REQUESTS_DB):
            with open(PATTA_REQUESTS_DB, "r", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    if row.get("status") in ["Submitted", "Under Process"]:
                        pending_patta += 1

        pending_verification_queue = 0
        pending_transfers_pipeline = 0
        ownership_transfers_completed = 0
        terminal_statuses = {
            "Ownership Transferred",
            "Buyer Declined After Verification",
            "Registration Rejected",
            "Documents Rejected",
        }
        not_started_statuses = {"Pending Owner Review"}
        authority_queue_statuses = {
            "Pending Authority Lock",
            "Visit Locked",
            "Documents Submitted",
            "Pending Scale Authority Lock",
            "Scale Visit Locked",
            "Pending Registration Authority Lock",
            "Total Payment Requested",
            "Total Payment Paid",
            "Registration Locked",
        }
        if os.path.exists(BUY_REQUESTS_DB):
            with open(BUY_REQUESTS_DB, "r", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    st = str(row.get("status", "") or "").strip()
                    if st in authority_queue_statuses:
                        pending_verification_queue += 1
                    if st and st not in terminal_statuses and st not in not_started_statuses:
                        pending_transfers_pipeline += 1
                    if st == "Ownership Transferred":
                        ownership_transfers_completed += 1

        # Buyers = user org (buyer portal signups), not owner land dataset rows.
        total_registered_buyers = 0
        if os.path.exists(USERORG_DB):
            try:
                with open(USERORG_DB, "r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        if any(str(row.get(k, "") or "").strip() for k in ("email", "mobile", "full_name")):
                            total_registered_buyers += 1
            except Exception:
                pass

        # Land master dataset (owner parcels in predefined records) — informational only.
        owner_land_dataset_records = 0
        if os.path.exists(USERS_DB):
            try:
                with open(USERS_DB, "r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        if any(str(row.get(k, "") or "").strip() for k in ("email", "mobile", "ownerName")):
                            owner_land_dataset_records += 1
            except Exception:
                pass

        # Unique owners: only names on *active/live* marketplace rows (one account = one count).
        unique_owners_live = set()
        active_live_listings = 0
        if os.path.exists(LIVE_LANDS_DB):
            with open(LIVE_LANDS_DB, "r", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    st = str(row.get("status", "") or "").strip().lower()
                    if st not in ("active", "live", ""):
                        continue
                    active_live_listings += 1
                    on = str(row.get("owner_name", "") or "").strip()
                    if on:
                        unique_owners_live.add(on.lower())

        return jsonify(
            {
                "status": "success",
                "pending_patta": pending_patta,
                "pending_verification_queue": pending_verification_queue,
                "pending_transfers": pending_transfers_pipeline,
                "ownership_transfers_completed": ownership_transfers_completed,
                "total_registered_users": total_registered_buyers,
                "owner_land_dataset_records": owner_land_dataset_records,
                "total_unique_owners": len(unique_owners_live),
                "active_live_listings": active_live_listings,
                "total_logs": 0,
            }
        )
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


# ================= BLOCKCHAIN (permissioned SHA-256 chain) =================


def _authority_chain_auth_ok():
    """Same credential model as `/authority/login` — permissioned admin actions."""
    data = request.get_json(silent=True) or {}
    import hashlib

    authority_id = str(data.get("authorityId") or "").strip()
    password = str(data.get("password") or "").strip()
    role = str(data.get("role") or "").strip()
    if not authority_id or not password:
        return False
    # Legacy root admin (matches `/authority/login` fallback — plain password "admin")
    if authority_id == "admin" and password == "admin":
        return True
    if not role:
        return False
    hashed_password = hashlib.sha256(password.encode()).hexdigest()
    try:
        df = _load_authority_accounts()
        if df.empty:
            return False
        user = df[
            (df["authority_number"].astype(str).str.strip() == authority_id)
            & (df["password_hash"].astype(str).str.strip() == hashed_password)
            & (df["authority_category"].astype(str).str.strip() == role)
        ]
        return not user.empty
    except Exception:
        return False


def _explorer_admin_token_ok() -> bool:
    """Blockchain explorer admin: signed-in network admin session (Bearer), not Authority portal credentials."""
    import blockchain_service as _bc

    tok = _node_token_from_request()
    node_id = _bc.verify_node_token(tok)
    if not node_id:
        return False
    prof = _bc.get_node_profile(node_id)
    email = prof.get("email") or ""
    return _bc.explorer_role_for_node(node_id, email) == "admin"


def _chain_gate_and_mode():
    """
    Ledger visibility:
    - admin_plain: network admin sees exact JSON in explorer.
    - node_sealed: approved replica node sees same chain with sensitive fields sealed (SHA-256 digest only).
    - node_pending: logged-in node not yet approved — cannot pull ledger.
    - public_sealed: no/invalid token — sealed payloads only.
    """
    import blockchain_service as _bc

    tok = _node_token_from_request()
    if not tok:
        return None, "public_sealed"
    node_id = _bc.verify_node_token(tok)
    if not node_id:
        return None, "public_sealed"
    prof = _bc.get_node_profile(node_id)
    email = str(prof.get("email") or "")
    if _bc.explorer_role_for_node(node_id, email) == "admin":
        return node_id, "admin_plain"
    st = _bc.get_node_sync_status(node_id)
    if not st.get("sync_enabled"):
        return node_id, "node_pending"
    return node_id, "node_sealed"


def _node_token_from_request():
    auth = request.headers.get("Authorization", "") or ""
    if auth.startswith("Bearer "):
        return auth[7:].strip()
    body = request.get_json(silent=True) or {}
    return str(body.get("token") or "").strip() or None


@app.route("/api/blockchain/node/register", methods=["POST"])
def api_blockchain_node_register():
    import blockchain_service as _bc

    data = request.get_json(silent=True) or {}
    try:
        out = _bc.register_node(
            portal_access=str(data.get("portal_access", "")).strip(),
            authorized_person_name=str(data.get("authorized_person_name", "")).strip(),
            email=str(data.get("email", "")).strip(),
            mobile=str(data.get("mobile", "")).strip(),
            password=str(data.get("password", "")).strip(),
        )
        return jsonify({"status": "success", "data": out})
    except ValueError as e:
        return jsonify({"status": "error", "message": str(e)}), 400
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/api/blockchain/node/login", methods=["POST"])
def api_blockchain_node_login():
    import blockchain_service as _bc

    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip()
    password = str(data.get("password", "")).strip()
    sess = _bc.login_node(email, password)
    if not sess:
        return jsonify({"status": "error", "message": "Invalid credentials"}), 401
    return jsonify({"status": "success", "data": sess})


@app.route("/api/blockchain/node/access-request", methods=["POST"])
def api_blockchain_node_access_request():
    import blockchain_service as _bc

    node_id = _bc.verify_node_token(_node_token_from_request())
    if not node_id:
        return jsonify({"status": "error", "message": "Unauthorized"}), 401
    return jsonify({"status": "success", "data": _bc.create_access_request(node_id)})


@app.route("/api/blockchain/node/session", methods=["GET"])
def api_blockchain_node_session():
    import blockchain_service as _bc

    node_id = _bc.verify_node_token(_node_token_from_request())
    if not node_id:
        return jsonify({"status": "error", "message": "Unauthorized"}), 401
    st = _bc.get_node_sync_status(node_id)
    prof = _bc.get_node_profile(node_id)
    email = prof["email"]
    out = {
        "node_id": node_id,
        "sync_enabled": st["sync_enabled"],
        "workflow_status": st["workflow_status"],
        "authorized_person_name": prof["authorized_person_name"],
        "email": email,
        "portal_access": prof["portal_access"],
        "explorer_role": _bc.explorer_role_for_node(node_id, email),
    }
    return jsonify({"status": "success", "data": out})


@app.route("/api/blockchain/node/replica-status", methods=["GET"])
def api_blockchain_node_replica_status():
    """
    Approved nodes: confirms replica gate is open and returns same ledger tip as the central chain
    (read-only — proves sync flag is tied to live chain data).
    """
    import blockchain_service as _bc

    node_id = _bc.verify_node_token(_node_token_from_request())
    if not node_id:
        return jsonify({"status": "error", "message": "Unauthorized"}), 401
    st = _bc.get_node_sync_status(node_id)
    if not st.get("sync_enabled"):
        return jsonify(
            {
                "status": "success",
                "data": {
                    "replica_active": False,
                    "workflow_status": st.get("workflow_status") or "",
                    "message": "Replica inactive until explorer admin approves this node.",
                },
            }
        )
    blocks = _bc.get_chain_blocks(1)
    tip = blocks[0] if blocks else None
    txs = _bc.get_recent_chain_transactions(5)
    return jsonify(
        {
            "status": "success",
            "data": {
                "replica_active": True,
                "workflow_status": st.get("workflow_status") or "",
                "chain_tip_index": tip["index"] if tip else None,
                "chain_tip_hash": tip["hash"] if tip else None,
                "recent_tx_sample_count": len(txs),
            },
        }
    )


@app.route("/api/blockchain/node/track/<track_id>", methods=["GET"])
def api_blockchain_node_track(track_id):
    import blockchain_service as _bc

    st = _bc.get_track_status(track_id)
    if not st:
        return jsonify({"status": "error", "message": "Track ID not found"}), 404
    return jsonify({"status": "success", "data": st})


@app.route("/api/blockchain/explorer/blocks", methods=["GET"])
def api_blockchain_explorer_blocks():
    import blockchain_service as _bc

    _nid, mode = _chain_gate_and_mode()
    if mode == "node_pending":
        return (
            jsonify(
                {
                    "status": "error",
                    "message": "Ledger replica requires explorer admin approval.",
                    "payload_mode": "node_pending",
                }
            ),
            403,
        )
    try:
        lim = int(request.args.get("limit", "200"))
    except Exception:
        lim = 200
    lim = max(1, min(lim, 500))
    blocks = _bc.get_chain_blocks(lim)
    if mode != "admin_plain":
        blocks = [_bc.redact_block_dict(b) for b in blocks]
    return jsonify({"status": "success", "data": blocks, "payload_mode": mode})


@app.route("/api/blockchain/explorer/transactions", methods=["GET"])
def api_blockchain_explorer_transactions():
    import blockchain_service as _bc

    _nid, mode = _chain_gate_and_mode()
    if mode == "node_pending":
        return (
            jsonify(
                {
                    "status": "error",
                    "message": "Ledger replica requires explorer admin approval.",
                    "payload_mode": "node_pending",
                }
            ),
            403,
        )
    try:
        lim = int(request.args.get("limit", "80"))
    except Exception:
        lim = 80
    lim = max(1, min(lim, 200))
    txs = _bc.get_recent_chain_transactions(lim)
    if mode != "admin_plain":
        txs = [_bc.redact_transaction_dict(t) for t in txs]
    return jsonify({"status": "success", "data": txs, "payload_mode": mode})


@app.route("/api/blockchain/crypto/prices", methods=["GET"])
def api_blockchain_crypto_prices():
    try:
        url = "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true"
        req = urllib.request.Request(url, headers={"User-Agent": "SecureLandX/1.0"})
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw = resp.read().decode("utf-8")
        return Response(raw, status=200, mimetype="application/json; charset=utf-8")
    except Exception as e:
        return jsonify({"status": "error", "message": str(e), "bitcoin": {}, "ethereum": {}}), 502


@app.route("/api/blockchain/config", methods=["GET"])
def api_blockchain_config():
    """Public: IPFS gateway prefix for viewing content-addressed files (read via browser)."""
    pinata = _pinata_credentials_configured()
    return jsonify(
        {
            "status": "success",
            "data": {
                "ipfs_gateway": IPFS_GATEWAY.rstrip("/") + "/",
                "ipfs_pinata_configured": pinata,
                "ipfs_daemon_enabled": bool(HAS_IPFS),
                "note": (
                    "Upload responses include cid, url, and provider. With Pinata credentials set, url points at this gateway + real CID. "
                    "Without cloud/daemon, url uses a demo pseudo-CID (not retrievable on the public IPFS network)."
                ),
            },
        }
    )


@app.route("/api/blockchain/admin/pending-requests", methods=["POST"])
def api_blockchain_admin_pending():
    import blockchain_service as _bc

    if not _explorer_admin_token_ok():
        return jsonify({"status": "error", "message": "Explorer admin session required"}), 403
    return jsonify({"status": "success", "data": _bc.admin_fetch_pending_access_requests()})


@app.route("/api/blockchain/admin/approve-node", methods=["POST"])
def api_blockchain_admin_approve():
    import blockchain_service as _bc

    if not _explorer_admin_token_ok():
        return jsonify({"status": "error", "message": "Explorer admin session required"}), 403
    data = request.get_json(silent=True) or {}
    track_id = str(data.get("track_id", "")).strip()
    if not track_id:
        return jsonify({"status": "error", "message": "track_id required"}), 400
    if not _bc.admin_approve_track(track_id):
        return jsonify({"status": "error", "message": "Request not found"}), 404
    return jsonify({"status": "success", "message": "Node approved"})


@app.route("/api/blockchain/admin/reject-node", methods=["POST"])
def api_blockchain_admin_reject():
    import blockchain_service as _bc

    if not _explorer_admin_token_ok():
        return jsonify({"status": "error", "message": "Explorer admin session required"}), 403
    data = request.get_json(silent=True) or {}
    track_id = str(data.get("track_id", "")).strip()
    if not track_id:
        return jsonify({"status": "error", "message": "track_id required"}), 400
    if not _bc.admin_reject_track(track_id):
        return jsonify({"status": "error", "message": "Request not found"}), 404
    return jsonify({"status": "success", "message": "Node rejected"})


# ================= MAIN =================

if __name__ == "__main__":
    port_env = os.environ.get("PORT")
    port = int(port_env) if port_env else 5000
    debug_mode = (port_env is None) or (os.environ.get("FLASK_DEBUG", "false").lower() in ("true", "1", "yes"))
    print(f"\nSecureLandX Backend Started on Port {port} (Debug: {debug_mode})\n")
    app.run(debug=debug_mode, host="0.0.0.0", port=port)