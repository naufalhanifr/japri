from .db import transaction
from .errors import AppError


def list_active(conn):
    rows = conn.execute("SELECT id, name FROM division WHERE is_active = 1 ORDER BY sort_order, name").fetchall()
    return [{"id": r["id"], "name": r["name"]} for r in rows]


def add(conn, name, sort_order=None):
    name = name.strip()
    if not 1 <= len(name) <= 100:
        raise ValueError("Nama Divisi harus 1 sampai 100 karakter.")
    if conn.execute("SELECT 1 FROM division WHERE lower(name) = lower(?)", (name,)).fetchone():
        raise ValueError("Divisi sudah ada.")
    if sort_order is None:
        sort_order = conn.execute("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM division").fetchone()[0]
    conn.execute("INSERT INTO division (name, sort_order) VALUES (?, ?)", (name, sort_order))


def set_active(conn, name, active):
    cur = conn.execute("UPDATE division SET is_active = ? WHERE name = ?", (int(active), name.strip()))
    if cur.rowcount == 0:
        raise ValueError("Divisi tidak ditemukan.")


def require_active(conn, division_id):
    row = conn.execute("SELECT is_active FROM division WHERE id = ?", (division_id,)).fetchone()
    if row is None or not row["is_active"]:
        raise AppError(422, "division_invalid", "Divisi tidak valid.", [{"field": "division_id", "reason": "division_invalid"}])


def list_all(conn):
    rows = conn.execute(
        "SELECT d.id, d.name, d.is_active, (SELECT COUNT(*) FROM admin a WHERE a.division_id = d.id AND a.role = 'employee' "
        "AND a.is_active = 1 AND a.deleted_at IS NULL) AS employee_count FROM division d WHERE d.is_active = 1 "
        "ORDER BY d.sort_order, d.name").fetchall()  # is_active = 0 berarti terhapus (PRD 17 S2): tidak tampil
    return [{**dict(r), "is_active": bool(r["is_active"])} for r in rows]


def _one(conn, division_id):
    for item in list_all(conn):
        if item["id"] == division_id:
            return item
    raise AppError(404, "not_found", "Divisi tidak ditemukan.")


def _check_name(conn, name, exclude_id=None):
    name = name.strip()
    if not 1 <= len(name) <= 100:
        raise AppError(422, "validation_error", "Nama Divisi harus 1 sampai 100 karakter.",
                       [{"field": "name", "reason": "validation_error"}])
    if conn.execute("SELECT 1 FROM division WHERE lower(name) = lower(?) AND id IS NOT ?", (name, exclude_id)).fetchone():
        raise AppError(409, "division_exists", "Divisi sudah ada.", [{"field": "name", "reason": "division_exists"}])
    return name


def _reject_with_employees(item):
    if item["employee_count"]:
        raise AppError(409, "division_has_employees", "Divisi masih punya pegawai aktif. Pindahkan pegawainya dulu.")


def create(conn, name):
    with transaction(conn):
        hidden = conn.execute("SELECT id FROM division WHERE lower(name) = lower(?) AND is_active = 0", (name.strip(),)).fetchone()
        if hidden:  # nama divisi terhapus dihidupkan lagi dengan id yang sama, supaya riwayat tetap terhubung
            name = _check_name(conn, name, hidden["id"])
            conn.execute("UPDATE division SET name = ?, is_active = 1 WHERE id = ?", (name, hidden["id"]))
            return _one(conn, hidden["id"])
        add(conn, _check_name(conn, name))
        return _one(conn, conn.execute("SELECT last_insert_rowid()").fetchone()[0])


def update(conn, division_id, changes):
    with transaction(conn):
        item = _one(conn, division_id)
        name = _check_name(conn, changes["name"], division_id) if "name" in changes else item["name"]
        active = changes.get("is_active", item["is_active"])
        if item["is_active"] and not active:
            _reject_with_employees(item)
        conn.execute("UPDATE division SET name = ?, is_active = ? WHERE id = ?", (name, int(active), division_id))
        return _one(conn, division_id)


def delete(conn, division_id):
    """Pegawai aktif: ditolak. Dipakai riwayat, akun, atau katalog: dinonaktifkan. Tidak dipakai: dihapus (PRD 16 R4)."""
    with transaction(conn):
        _reject_with_employees(_one(conn, division_id))
        used = any(conn.execute(f"SELECT 1 FROM {table} WHERE division_id = ? LIMIT 1", (division_id,)).fetchone()
                   for table in ("booking", "admin", "destination_category", "destination_location"))
        if used:
            conn.execute("UPDATE division SET is_active = 0 WHERE id = ?", (division_id,))
        else:
            conn.execute("DELETE FROM division WHERE id = ?", (division_id,))
    return {"result": "deleted"}  # PRD 17 S2: hilang dari daftar dan pilihan; riwayat tetap menampilkan namanya
