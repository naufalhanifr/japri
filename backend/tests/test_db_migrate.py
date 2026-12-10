import shutil

import pytest

from app import migrate
from app.db import connect, transaction


def schema(conn):
    rows = conn.execute("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name")
    return [tuple(r) for r in rows]


def test_connection_pragmas(conn):
    assert conn.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
    assert conn.execute("PRAGMA foreign_keys").fetchone()[0] == 1
    assert conn.execute("PRAGMA recursive_triggers").fetchone()[0] == 1


def test_migrations_discovered_with_down():
    found = migrate.discover()
    assert [m.version for m in found] == [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]
    assert all(m.up_sql.strip() and m.down_sql.strip() for m in found)


def test_up_creates_tables_and_is_idempotent(conn):
    names = {r["name"] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert {"admin", "session", "login_attempt", "audit_log", "driver", "division", "driver_telegram_link", "booking", "telegram_link_token", "telegram_message", "telegram_update", "schema_migration"} <= names
    assert migrate.up(conn) == []
    assert migrate.current_version(conn) == 21


def test_up_down_up_gives_identical_schema(conn):
    first = schema(conn)
    assert migrate.down(conn, steps=21) == [21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
    assert [t for t in schema(conn) if t[1] != "schema_migration"] == []
    migrate.up(conn)
    assert schema(conn) == first


def test_down_one_step_only_removes_latest(conn):
    assert migrate.down(conn, steps=15) == [21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7]
    assert "cancelled_by" not in [r[1] for r in conn.execute("PRAGMA table_info(booking)")]
    assert migrate.current_version(conn) == 6


def test_driver_start_migration_blocks_loss_of_configured_time(conn):
    assert migrate.down(conn, steps=12) == [21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10]
    conn.execute("INSERT INTO driver (name, phone, vehicle_type, vehicle_plate, command_alias, earliest_start_time, created_at, updated_at) "
                 "VALUES ('D', '0812', 'T', 'B 1', 'd', '12:00', 'x', 'x')")
    with pytest.raises(Exception, match="down_ditolak_jam_mulai_driver_terisi"):
        migrate.down(conn)
    assert migrate.current_version(conn) == 9
    conn.execute("UPDATE driver SET earliest_start_time = NULL")
    assert migrate.down(conn) == [9]
    assert "earliest_start_time" not in [r[1] for r in conn.execute("PRAGMA table_info(driver)")]


def test_foreign_keys_enforced(conn):
    with pytest.raises(Exception, match="FOREIGN KEY"):
        conn.execute(
            "INSERT INTO session VALUES ('h', 999, 'c', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', "
            "'2026-01-01T00:00:00Z', NULL, NULL)"
        )


def test_failed_migration_rolls_back(tmp_path):
    shutil.copytree(migrate.MIGRATIONS_DIR, tmp_path / "m")
    (tmp_path / "m" / "0022_bad.up.sql").write_text("CREATE TABLE ok_table (id INTEGER);\nCREATE TABLE ok_table (id INTEGER);")
    (tmp_path / "m" / "0022_bad.down.sql").write_text("DROP TABLE ok_table;")
    c = connect(str(tmp_path / "x.db"))
    with pytest.raises(Exception, match="already exists"):
        migrate.up(c, directory=tmp_path / "m")
    names = {r["name"] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert "ok_table" not in names and "admin" in names
    assert migrate.current_version(c) == 21
    assert not c.in_transaction


def test_missing_down_file_rejected(tmp_path):
    shutil.copytree(migrate.MIGRATIONS_DIR, tmp_path / "m")
    (tmp_path / "m" / "0002_audit_log.down.sql").unlink()
    with pytest.raises(RuntimeError, match="down"):
        migrate.discover(tmp_path / "m")


def test_transaction_rolls_back_on_error(conn):
    with pytest.raises(RuntimeError):
        with transaction(conn):
            conn.execute("INSERT INTO login_attempt (email_norm, ip, attempted_at, success) VALUES ('a','b','c',0)")
            raise RuntimeError("gagal")
    assert conn.execute("SELECT COUNT(*) FROM login_attempt").fetchone()[0] == 0


def _seed_v5(c):
    """DB tingkat 0005 berisi data: setiap status pesanan, pesan Telegram yang mereferensikan pesanan, dan audit."""
    c.execute("INSERT INTO admin (email, password_hash, display_name, created_at) VALUES ('a@x.test', 'h', 'A', '2026-11-01T00:00:00Z')")
    c.execute("INSERT INTO division (name, sort_order) VALUES ('SDM', 1)")
    for i in range(3):
        c.execute(
            "INSERT INTO driver (name, phone, vehicle_type, vehicle_plate, command_alias, created_at, updated_at) "
            "VALUES (?, '0811', 'Innova', ?, ?, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')",
            (f"Driver {i}", f"B {i}", f"d{i}"),
        )
    statuses = ["pending", "active", "completed", "cancelled"]
    for i in range(40):
        status = statuses[i % 4]
        day = 1 + i % 28
        c.execute(
            "INSERT INTO booking (driver_id, requester_name, division_id, destination, notes, schedule_type, start_at, end_at, "
            "status, source, ack_at, completed_at, cancelled_at, created_by_admin_id, created_at, updated_at) "
            "VALUES (?, 'M', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')",
            (
                1 + i % 3, f"Tujuan {i}", "catatan" if i % 5 == 0 else None, "full_day" if i % 7 == 0 else "per_jam",
                f"2026-11-{day:02}T01:00:00Z", f"2026-11-{day:02}T03:00:00Z", status,
                "telegram_group" if i % 6 == 0 else "web", "2026-11-01T00:00:00Z" if status != "pending" else None,
                "2026-11-02T00:00:00Z" if status == "completed" else None,
                "2026-11-02T00:00:00Z" if status == "cancelled" else None,
            ),
        )
        c.execute(
            "INSERT INTO telegram_message (driver_id, booking_id, kind, to_group, chat_id, text, status, created_at) "
            "VALUES (?, ?, 'booking_created', ?, 5, 't', 'sent', '2026-11-01T00:00:00Z')", (1 + i % 3, i + 1, i % 2),
        )
    c.execute(
        "INSERT INTO audit_log (actor_type, actor_admin_id, actor_label, entity_type, entity_id, action, after_json, changed_fields, occurred_at) "
        "VALUES ('admin', 1, 'a@x.test', 'booking', 1, 'create', '{}', '[]', '2026-11-01T00:00:00Z')"
    )


def _dump(c):
    return {
        t: [tuple(r) for r in c.execute(f"SELECT * FROM {t} ORDER BY id")]
        for t in ("admin", "division", "driver", "audit_log")
    } | {
        "booking": [tuple(r) for r in c.execute(
            "SELECT id, driver_id, requester_name, division_id, destination, notes, schedule_type, start_at, end_at, status, "
            "source, ack_at, completed_at, cancelled_at, created_by_admin_id, created_at, updated_at FROM booking ORDER BY id")],
        "message": [tuple(r) for r in c.execute("SELECT * FROM telegram_message ORDER BY id")],
    }


def test_up_and_down_keep_every_row_on_a_database_with_data(tmp_path):
    c = connect(str(tmp_path / "data.db"))
    migrate.up(c, target=5)
    _seed_v5(c)
    before = _dump(c)
    assert len(before["booking"]) == 40 and len(before["message"]) == 40

    assert migrate.up(c, target=7) == [6, 7]
    assert c.execute("PRAGMA foreign_keys").fetchone()[0] == 1
    assert c.execute("PRAGMA foreign_key_check").fetchall() == []
    assert _dump(c) == before
    cancelled = c.execute("SELECT COUNT(*), COUNT(cancelled_by) FROM booking WHERE status = 'cancelled'").fetchone()
    assert tuple(cancelled) == (10, 10)
    assert c.execute("SELECT DISTINCT cancelled_by FROM booking WHERE status = 'cancelled'").fetchone()[0] == "admin"
    assert c.execute("SELECT COUNT(*) FROM booking WHERE cancelled_by IS NOT NULL AND status != 'cancelled'").fetchone()[0] == 0
    c.execute("UPDATE booking SET end_at = NULL WHERE id = 2")
    c.execute("INSERT INTO telegram_message (driver_id, booking_id, kind, to_group, text, status, created_at) "
              "VALUES (1, 2, 'booking_confirm_request', 0, 't', 'pending', '2026-11-01T00:00:00Z')")
    with pytest.raises(Exception, match="FOREIGN KEY"):
        c.execute("DELETE FROM booking WHERE id = 3")
    index_names = {r["name"] for r in c.execute("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='booking'")}
    assert {"booking_driver_status_start", "booking_division", "booking_status_start", "booking_range", "booking_end"} <= index_names

    with pytest.raises(Exception, match="down_ditolak_masih_ada_pesan_dengan_kind_baru"):
        migrate.down(c)
    c.execute("DELETE FROM telegram_message WHERE kind = 'booking_confirm_request'")
    with pytest.raises(Exception, match="down_ditolak_masih_ada_booking_tanpa_jam_selesai"):
        migrate.down(c, steps=2)
    assert migrate.current_version(c) == 6 and not c.in_transaction
    c.execute("UPDATE booking SET end_at = '2026-11-03T03:00:00Z' WHERE id = 2")
    assert migrate.down(c, steps=1) == [6]
    assert c.execute("PRAGMA foreign_key_check").fetchall() == []
    after = _dump(c)
    after["booking"][1] = before["booking"][1]
    assert after == before


def test_up_0007_refuses_when_alias_cancel_is_taken(tmp_path):
    c = connect(str(tmp_path / "alias.db"))
    migrate.up(c, target=6)
    c.execute("INSERT INTO driver (name, phone, vehicle_type, vehicle_plate, command_alias, created_at, updated_at) "
              "VALUES ('X', '0811', 'T', 'B 1', 'cancel', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')")
    with pytest.raises(Exception, match="migrasi_ditolak_alias_cancel_sudah_dipakai_driver"):
        migrate.up(c, target=7)
    assert migrate.current_version(c) == 6 and not c.in_transaction


def test_division_list_migration_keeps_old_divisions_and_is_idempotent(tmp_path):
    c = connect(str(tmp_path / "div.db"))
    migrate.up(c, target=7)
    c.execute("INSERT INTO admin (email, password_hash, display_name, created_at) VALUES ('a@x.test', 'h', 'A', '2026-11-01T00:00:00Z')")
    c.execute("INSERT INTO division (name, is_active, sort_order) VALUES ('Operasional', 1, 1), ('sdm', 0, 9), ('Keuangan', 1, 2)")
    c.execute("INSERT INTO driver (name, phone, vehicle_type, vehicle_plate, command_alias, created_at, updated_at) "
              "VALUES ('D', '0811', 'T', 'B 1', 'd', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')")
    c.execute("INSERT INTO booking (driver_id, requester_name, division_id, destination, schedule_type, start_at, end_at, status, "
              "created_by_admin_id, created_at, updated_at) VALUES (1, 'M', 1, 'T', 'per_jam', '2026-11-01T01:00:00Z', "
              "'2026-11-01T02:00:00Z', 'completed', 1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')")

    def state():
        return [tuple(r) for r in c.execute("SELECT name, is_active, sort_order FROM division ORDER BY id")]

    assert migrate.up(c, target=8) == [8]
    first = state()
    assert [r for r in first if r[1] == 1 and r[0].lower() in ("pkp", "yanfaskes", "sdm", "kepesertaan", "pelayanan")] \
        and sorted((r[2], r[0].lower()) for r in first if r[1] == 1) == [
            (1, "pkp"), (2, "yanfaskes"), (3, "sdm"), (4, "kepesertaan"), (5, "pelayanan")]
    assert ("Operasional", 0, 1) in first and ("Keuangan", 0, 2) in first  # dinonaktifkan, tidak dihapus
    assert len(first) == 7 and c.execute("SELECT name FROM division WHERE id = 1").fetchone()[0] == "Operasional"
    assert c.execute("SELECT division_id FROM booking").fetchone()[0] == 1
    assert migrate.down(c) == [8] and state() == first  # data migrasi satu arah: mundur tidak mengubah apa pun
    assert migrate.up(c, target=8) == [8] and state() == first
