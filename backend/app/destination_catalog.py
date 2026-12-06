import sqlite3

from . import divisions
from .errors import AppError


TABLES = {"category": "destination_category", "location": "destination_location"}


def list_items(conn, kind, division_id, include_inactive=False):
    divisions.require_active(conn, division_id)
    rows = conn.execute(
        f"SELECT id, name, is_active FROM {TABLES[kind]} WHERE division_id = ? AND (is_active = 1 OR ?) ORDER BY name, id",
        (division_id, int(include_inactive))
    ).fetchall()
    return {"items": [{"id": row["id"], "name": row["name"], "is_active": bool(row["is_active"])} for row in rows]}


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


def create_category_once(conn, division_id, name):
    """Kategori dari pegawai: nama yang sama (tanpa beda huruf) di divisi itu mengembalikan yang sudah ada."""
    name = name.strip()
    row = conn.execute("SELECT id, name FROM destination_category WHERE division_id = ? AND name = ? AND is_active = 1",
                       (division_id, name)).fetchone()
    if row:
        return {"id": row["id"], "name": row["name"], "division_id": division_id}, False
    return create(conn, "category", division_id, name), True


def update(conn, kind, option_id, changes):
    table = TABLES[kind]
    row = conn.execute(f"SELECT * FROM {table} WHERE id = ?", (option_id,)).fetchone()
    if row is None:
        raise AppError(404, "not_found", "Pilihan tujuan tidak ditemukan.")
    name = changes.get("name", row["name"])
    name = name.strip()
    if not 1 <= len(name) <= (100 if kind == "category" else 200):
        raise AppError(422, "destination_option_invalid", "Nama pilihan tujuan tidak valid.")
    active = changes.get("is_active", bool(row["is_active"]))
    try:
        conn.execute(f"UPDATE {table} SET name = ?, is_active = ? WHERE id = ?", (name, int(active), option_id))
    except sqlite3.IntegrityError:
        raise AppError(409, "destination_option_exists", "Pilihan tujuan sudah ada di divisi ini.") from None
    return {"id": option_id, "name": name, "division_id": row["division_id"], "is_active": active}


def delete_category(conn, option_id):
    row = conn.execute("SELECT id FROM destination_category WHERE id = ?", (option_id,)).fetchone()
    if row is None:
        raise AppError(404, "not_found", "Kategori tujuan tidak ditemukan.")
    conn.execute("UPDATE destination_category SET is_active = 0 WHERE id = ?", (option_id,))


def require_same_division(conn, kind, option_id, division_id, *, allow_inactive=False):
    if option_id is None:
        return
    row = conn.execute(f"SELECT name FROM {TABLES[kind]} WHERE id = ? AND division_id = ? AND (is_active = 1 OR ?)",
                       (option_id, division_id, allow_inactive)).fetchone()
    if row is None:
        field = f"{kind}_id"
        raise AppError(422, "destination_option_invalid", "Pilihan tujuan tidak tersedia di divisi ini.",
                       [{"field": field, "reason": "destination_option_invalid"}])
    return row["name"]
