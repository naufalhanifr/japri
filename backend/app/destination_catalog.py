import sqlite3

from . import divisions
from .errors import AppError


TABLES = {"category": "destination_category", "location": "destination_location"}


def list_items(conn, kind, division_id):
    divisions.require_active(conn, division_id)
    rows = conn.execute(
        f"SELECT id, name FROM {TABLES[kind]} WHERE division_id = ? ORDER BY name, id", (division_id,)
    ).fetchall()
    return {"items": [{"id": row["id"], "name": row["name"]} for row in rows]}


def create(conn, kind, division_id, name):
    divisions.require_active(conn, division_id)
    name = name.strip()
    limit = 100 if kind == "category" else 200
    if not 1 <= len(name) <= limit:
        raise AppError(422, "destination_option_invalid", f"Nama pilihan tujuan harus 1 sampai {limit} karakter.",
                       [{"field": "name", "reason": "destination_option_invalid"}])
    try:
        cursor = conn.execute(f"INSERT INTO {TABLES[kind]} (division_id, name) VALUES (?, ?)", (division_id, name))
    except sqlite3.IntegrityError:
        raise AppError(409, "destination_option_exists", "Pilihan tujuan sudah ada di divisi ini.") from None
    return {"id": cursor.lastrowid, "name": name, "division_id": division_id}


def require_same_division(conn, kind, option_id, division_id):
    if option_id is None:
        return
    row = conn.execute(f"SELECT name FROM {TABLES[kind]} WHERE id = ? AND division_id = ?", (option_id, division_id)).fetchone()
    if row is None:
        field = f"{kind}_id"
        raise AppError(422, "destination_option_invalid", "Pilihan tujuan tidak tersedia di divisi ini.",
                       [{"field": field, "reason": "destination_option_invalid"}])
    return row["name"]
