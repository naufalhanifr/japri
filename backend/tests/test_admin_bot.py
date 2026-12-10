"""Penautan admin ke bot, tautan login /booking, salinan pesan ke admin, dan format pesan baru (ARD 27)."""

import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

import pytest

from app import migrate
from app.db import connect
from conftest import (
    BOT_TOKEN, BOT_USERNAME, DRIVER_CHAT, GROUP_ID, WEBHOOK_SECRET, booking_body, flush, hdr, link_driver, make_booking,
    make_driver, message_update, post_update,
)
from test_employee_auth import _ready_employee

ADMIN_CHAT = 7001
BASE = "https://japri.test"


@pytest.fixture
def tsettings(settings):
    return replace(settings, telegram_bot_token=BOT_TOKEN, telegram_webhook_secret=WEBHOOK_SECRET,
                   telegram_bot_username=BOT_USERNAME, telegram_group_chat_id=GROUP_ID, public_base_url=BASE)


@pytest.fixture
def setup(tsession, conn, division_id):
    driver = make_driver(tsession)
    link_driver(conn, driver["id"])
    return tsession, driver, division_id


def link_admin(conn, chat=ADMIN_CHAT, admin_id=1):
    conn.execute("UPDATE admin SET telegram_user_id = ?, telegram_chat_id = ?, telegram_linked_at = '2026-11-22T00:00:00Z' WHERE id = ?",
                 (chat, chat, admin_id))


def bot(tclient, text, user=ADMIN_CHAT):
    assert post_update(tclient, message_update(text, user=user)).status_code == 200


def test_link_code_flow_status_unlink_and_audit(tsession, tclient, tg, conn):
    client, csrf = tsession
    assert client.get("/api/admin/telegram").json() == {
        "linked": False, "linked_at": None, "notify_employee_bookings": True, "bot_username": BOT_USERNAME}
    assert client.post("/api/admin/telegram/link-code").status_code == 403
    code = client.post("/api/admin/telegram/link-code", headers=hdr(csrf)).json()
    assert code["deep_link"] == f"https://t.me/{BOT_USERNAME}?start={code['code']}"
    assert conn.execute("SELECT COUNT(*) FROM admin_telegram_code WHERE token_hash = ?", (code["code"],)).fetchone()[0] == 0
    bot(tclient, f"/start {code['code']}")
    assert "terhubung" in tg.to(ADMIN_CHAT)[-1]["text"]
    assert client.get("/api/admin/telegram").json()["linked"] is True
    bot(tclient, f"/start {code['code']}", user=7002)  # kode sekali pakai
    assert "tidak berlaku" in tg.to(7002)[-1]["text"]
    off = client.patch("/api/admin/telegram/settings", headers=hdr(csrf), json={"notify_employee_bookings": False})
    assert off.json()["notify_employee_bookings"] is False
    assert client.patch("/api/admin/telegram/settings", headers=hdr(csrf), json={"x": 1}).status_code == 422
    assert client.delete("/api/admin/telegram/link", headers=hdr(csrf)).status_code == 204
    assert client.get("/api/admin/telegram").json()["linked"] is False
    actions = [r[0] for r in conn.execute("SELECT action FROM audit_log WHERE entity_type = 'account' ORDER BY id")]
    assert actions == ["link", "link", "update", "unlink"]
    assert code["code"] not in str([tuple(r) for r in conn.execute("SELECT * FROM audit_log")])
    assert client.get("/api/admin/telegram").status_code == 200


def test_admin_code_cannot_take_account_linked_to_another_admin(tsession, tclient, tg, conn):
    client, csrf = tsession
    conn.execute("INSERT INTO admin (email, password_hash, display_name, created_at, telegram_user_id, telegram_chat_id) "
                 "VALUES ('b@example.test', 'h', 'Dua', 'x', 7001, 7001)")
    code = client.post("/api/admin/telegram/link-code", headers=hdr(csrf)).json()["code"]
    bot(tclient, f"/start {code}", user=7001)
    assert "sudah terhubung ke driver lain" in tg.to(7001)[-1]["text"]
    assert client.get("/api/admin/telegram").json()["linked"] is False


def token_from(tg, chat=ADMIN_CHAT):
    return re.search(r"telegram-login/(\S+)", tg.to(chat)[-1]["markup"]["inline_keyboard"][0][0]["url"])[1]


NEUTRAL = "/login?tautan=tidak-berlaku"


def fresh(client):
    return type(client)(client.app, base_url="https://testserver")


def test_booking_command_gives_one_time_link_that_get_logs_in_and_redirects(setup, tclient, tg, conn, clock):
    client, csrf = setup[0]
    link_admin(conn)
    bot(tclient, "/booking")
    [reply] = tg.to(ADMIN_CHAT)
    [[button]] = reply["markup"]["inline_keyboard"]
    token = re.fullmatch(re.escape(BASE) + r"/api/admin/telegram-login/([A-Za-z0-9_-]{43,})", button["url"])[1]
    assert token not in str([tuple(r) for r in conn.execute("SELECT * FROM admin_login_token")])
    anonymous = fresh(client)
    r = anonymous.get(f"/api/admin/telegram-login/{token}", follow_redirects=False)
    assert r.status_code == 302 and r.headers["location"] == "/admin/booking" and token not in r.headers["location"]
    assert r.headers["cache-control"] == "no-store" and r.headers["referrer-policy"] == "no-referrer"
    assert "httponly" in r.headers["set-cookie"].lower()
    assert anonymous.get("/api/admin/me").status_code == 200
    assert conn.execute("SELECT used_at FROM admin_login_token").fetchone()[0] is not None
    again = fresh(client).get(f"/api/admin/telegram-login/{token}", follow_redirects=False)  # sekali pakai
    assert again.status_code == 302 and again.headers["location"] == NEUTRAL and "set-cookie" not in again.headers
    assert fresh(client).post(f"/api/admin/telegram-login/{token}").status_code == 405  # POST sudah dihapus
    bot(tclient, "/booking")
    expired = token_from(tg)
    clock.advance(minutes=6)
    for bad in (expired, "x" * 43, "pendek", "a" * 300):
        r = fresh(client).get(f"/api/admin/telegram-login/{bad}", follow_redirects=False)
        assert r.status_code == 302 and r.headers["location"] == NEUTRAL and "set-cookie" not in r.headers


def test_link_session_has_no_idle_limit_but_ends_after_30_days_and_normal_login_is_unchanged(setup, tclient, tg, conn, clock,
                                                                                           settings):
    client, _ = setup[0]
    link_admin(conn)
    bot(tclient, "/booking")
    via_link = fresh(client)
    r = via_link.get(f"/api/admin/telegram-login/{token_from(tg)}", follow_redirects=False)
    assert int(re.search(r"Max-Age=(\d+)", r.headers["set-cookie"])[1]) == 30 * 86400
    normal = fresh(client)
    normal.cookies.update(client.cookies)  # sesi login biasa yang sudah ada di fixture
    clock.advance(minutes=settings.session_idle_minutes + 1)
    assert via_link.get("/api/admin/me").status_code == 200  # tanpa batas diam
    assert normal.get("/api/admin/me").status_code == 401  # login biasa tetap mati setelah 30 menit diam
    for _ in range(29):  # tetap dipakai tiap hari, jadi hanya batas mutlak yang berlaku
        clock.advance(days=1)
        assert via_link.get("/api/admin/me").status_code == 200
    clock.advance(days=1, hours=1)
    assert via_link.get("/api/admin/me").status_code == 401


def test_link_stays_closed_after_five_minutes_even_with_an_open_session(setup, tclient, tg, conn, clock):
    client, _ = setup[0]  # client sudah punya sesi admin (8 jam); tautan tetap harus mati setelah 5 menit
    link_admin(conn)
    bot(tclient, "/booking")
    token = token_from(tg)
    clock.advance(minutes=5, seconds=1)
    assert client.get("/api/admin/me").status_code == 200
    sessions = conn.execute("SELECT COUNT(*) FROM session").fetchone()[0]
    r = client.get(f"/api/admin/telegram-login/{token}", follow_redirects=False)
    assert r.headers["location"] == NEUTRAL and conn.execute("SELECT COUNT(*) FROM session").fetchone()[0] == sessions


def test_two_simultaneous_requests_open_only_one_session(setup, tclient, tg, conn):
    client, _ = setup[0]
    link_admin(conn)
    bot(tclient, "/booking")
    token = token_from(tg)
    sessions = conn.execute("SELECT COUNT(*) FROM session").fetchone()[0]
    with ThreadPoolExecutor(2) as pool:
        got = list(pool.map(lambda c: c.get(f"/api/admin/telegram-login/{token}", follow_redirects=False),
                            [fresh(client), fresh(client)]))
    assert sorted(r.headers["location"] for r in got) == sorted(["/admin/booking", NEUTRAL])
    assert conn.execute("SELECT COUNT(*) FROM session").fetchone()[0] == sessions + 1


def test_booking_command_is_neutral_for_everyone_but_linked_admin_and_unlimited_for_admin(setup, tclient, tg, conn):
    client, _ = setup[0]
    link_admin(conn)
    bot(tclient, "/booking", user=9999)  # tak dikenal
    bot(tclient, "/booking", user=DRIVER_CHAT)  # driver tertaut
    assert tg.to(9999)[-1]["text"] == tg.to(DRIVER_CHAT)[-1]["text"]
    assert tg.to(9999)[-1]["markup"] is None
    conn.execute("UPDATE admin SET is_active = 0 WHERE id = 1")
    bot(tclient, "/booking")
    assert tg.to(ADMIN_CHAT)[-1]["text"] == tg.to(9999)[-1]["text"]
    conn.execute("UPDATE admin SET is_active = 1 WHERE id = 1")
    tokens = []
    for _ in range(8):  # tanpa batas jumlah (ARD 29 L5); tiap token berdiri sendiri
        bot(tclient, "/booking")
        assert tg.to(ADMIN_CHAT)[-1]["markup"]
        tokens.append(token_from(tg))
    assert len(set(tokens)) == 8
    assert conn.execute("SELECT COUNT(*) FROM admin_login_token").fetchone()[0] == 8
    r = fresh(client).get(f"/api/admin/telegram-login/{tokens[0]}", follow_redirects=False)  # token lama tetap berlaku
    assert r.headers["location"] == "/admin/booking"
    assert fresh(client).get(f"/api/admin/telegram-login/{tokens[-1]}", follow_redirects=False).headers["location"] == "/admin/booking"


def test_booking_command_needs_public_https_base_url(tsettings, setup, tclient, tg, conn):
    link_admin(conn)
    tclient.app.state.settings = replace(tsettings, public_base_url="")
    bot(tclient, "/booking")
    assert tg.to(ADMIN_CHAT)[-1]["markup"] is None and conn.execute("SELECT COUNT(*) FROM admin_login_token").fetchone()[0] == 0


def test_unlink_kills_open_login_tokens(setup, tclient, tg, conn):
    client, csrf = setup[0]
    link_admin(conn)
    bot(tclient, "/booking")
    token = token_from(tg)
    assert client.delete("/api/admin/telegram/link", headers=hdr(csrf)).status_code == 204
    r = fresh(client).get(f"/api/admin/telegram-login/{token}", follow_redirects=False)
    assert r.headers["location"] == NEUTRAL


def test_one_account_can_be_driver_and_admin(setup, tclient, tapp, tg, conn):
    (client, csrf), driver, division_id = setup  # driver tertaut ke chat 5001
    code = client.post("/api/admin/telegram/link-code", headers=hdr(csrf)).json()["code"]
    bot(tclient, code, user=DRIVER_CHAT)  # kode mentah dari akun yang sudah driver
    assert "Akun admin Admin Uji terhubung" in tg.to(DRIVER_CHAT)[-1]["text"]
    assert client.get("/api/admin/telegram").json()["linked"] is True
    bot(tclient, "/booking", user=DRIVER_CHAT)
    assert "/api/admin/telegram-login/" in tg.to(DRIVER_CHAT)[-1]["markup"]["inline_keyboard"][0][0]["url"]
    r = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(driver["id"], division_id))
    assert r.status_code == 201
    flush(tapp)
    titles = [re.match(r"<b>(.+?)</b>", m["text"])[1] for m in tg.to(DRIVER_CHAT) if m["text"].startswith("<b>")]
    assert titles[-2:] == ["Konfirmasi Pesanan", "Pesanan Dibuat"]  # pesan driver dan salinan admin, dua pesan berbeda
    bot(tclient, "/oke", user=DRIVER_CHAT)
    assert conn.execute("SELECT status FROM booking").fetchone()[0] == "active"
    other = client.post("/api/admin/telegram/link-code", headers=hdr(csrf)).json()["code"]
    conn.execute("INSERT INTO admin (email, password_hash, display_name, created_at) VALUES ('b@example.test', 'h', 'Dua', 'x')")
    bot(tclient, f"/start {other}", user=DRIVER_CHAT)  # tautan ulang akun sendiri tetap sah
    assert client.get("/api/admin/telegram").json()["linked"] is True


def test_set_commands_registers_menu_without_touching_webhook(settings, conn, capsys):
    import httpx2

    from app import cli
    from app.telegram import COMMANDS

    calls = []

    def handler(request):
        calls.append(request.url.path.rsplit("/", 1)[-1])
        return httpx2.Response(200, json={"ok": True, "result": True})

    s = replace(settings, telegram_bot_token=BOT_TOKEN)
    assert cli._set_commands(s, conn, transport=httpx2.MockTransport(handler)) == 0
    assert set(calls) == {"setMyCommands"}
    assert [c["command"] for c in COMMANDS] == ["pesan", "jadwal", "oke", "tolak", "selesai", "cancel"]
    out = capsys.readouterr()
    assert BOT_TOKEN not in out.out + out.err
    calls.clear()
    assert cli._set_commands(replace(settings, telegram_bot_token=""), conn, transport=httpx2.MockTransport(handler)) == 1
    assert calls == []


def test_menus_are_per_chat_by_role(setup, tclient, tg, conn):
    from app.telegram import apply_menus

    link_admin(conn)  # chat 7001 = admin saja; chat 5001 = driver saja
    both = conn.execute("INSERT INTO admin (email, password_hash, display_name, created_at, telegram_user_id, telegram_chat_id) "
                        "VALUES ('c@example.test', 'h', 'Tiga', 'x', 5001, 5001)").lastrowid
    assert both and apply_menus(conn, tg) == 2
    by_scope = {(s["type"], s.get("chat_id")): cmds for cmds, s in tg.commands}
    assert by_scope[("default", None)] == []
    assert by_scope[("all_group_chats", None)] == ["pesan", "oke", "selesai", "cancel"]
    assert by_scope[("chat", ADMIN_CHAT)] == ["pesan", "oke", "selesai", "cancel"]
    assert by_scope[("chat", DRIVER_CHAT)] == ["pesan", "jadwal", "oke", "tolak", "selesai", "cancel"]  # akun dua peran
    conn.execute("DELETE FROM admin WHERE id = ?", (both,))
    tg.commands.clear()
    apply_menus(conn, tg)
    assert {(s.get("chat_id")): cmds for cmds, s in tg.commands}[DRIVER_CHAT] == ["jadwal", "oke", "tolak", "selesai", "cancel"]


def test_linking_an_account_sets_its_chat_menu(tsession, tclient, tg, conn):
    client, csrf = tsession
    driver = make_driver(tsession)
    code = client.post(f"/api/admin/drivers/{driver['id']}/telegram-link", headers=hdr(csrf)).json()["code"]
    bot(tclient, f"/start {code}", user=6001)
    assert tg.commands[-1] == (["jadwal", "oke", "tolak", "selesai", "cancel"], {"type": "chat", "chat_id": 6001})
    admin_code = client.post("/api/admin/telegram/link-code", headers=hdr(csrf)).json()["code"]
    bot(tclient, f"/start {admin_code}", user=6002)
    assert tg.commands[-1] == (["pesan", "oke", "selesai", "cancel"], {"type": "chat", "chat_id": 6002})


def messages_to_admin(conn):
    return [dict(r) for r in conn.execute("SELECT * FROM telegram_message WHERE admin_id IS NOT NULL ORDER BY id")]


def test_exact_message_format_and_admin_copy_for_admin_booking(setup, tclient, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    link_admin(conn)
    r = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(
        driver["id"], division_id, notes="Bawa <dokumen>", end_date=None, end_time=None))
    assert r.status_code == 201
    flush(tapp)
    category = conn.execute("SELECT name FROM destination_category WHERE id = ?", (division_id.category_id,)).fetchone()[0]
    detail = (f"Driver: Budi Santoso\nHari: Senin, 23 November 2026\nJam: 14:00 - selesai\nPemesan: Maya (Operasional)\n"
              f"Kategori Tujuan: {category}\nTujuan: Bandara Halim\nCatatan: Bawa &lt;dokumen&gt;")
    footer = "\n---\nPembuat: Admin Uji (admin)"
    assert tg.to(DRIVER_CHAT)[0]["text"] == f"<b>Konfirmasi Pesanan</b>\n---\n{detail}{footer}\n\nBalas /oke untuk menerima jadwal ini, atau /tolak dan alasannya untuk menolak."
    assert tg.to(GROUP_ID)[0]["text"] == f"<b>Pesanan Dibuat</b>\n---\n{detail}{footer}"
    assert tg.to(ADMIN_CHAT)[0]["text"] == tg.to(GROUP_ID)[0]["text"]
    assert "Balas /oke" not in tg.to(GROUP_ID)[0]["text"] and "Balas /oke" not in tg.to(ADMIN_CHAT)[0]["text"]
    bot(tclient, "/oke", user=DRIVER_CHAT)
    bot(tclient, "/cancel Mobil rusak", user=DRIVER_CHAT)
    flush(tapp)
    titles = [re.match(r"<b>(.+?)</b>", m["text"])[1] for m in tg.to(ADMIN_CHAT)]
    assert titles == ["Pesanan Dibuat", "Jadwal Diterima", "Pesanan Dibatalkan"]
    assert "Alasan: Mobil rusak\n---\nPembuat" in tg.to(ADMIN_CHAT)[-1]["text"]
    assert [m["kind"] for m in messages_to_admin(conn)] == ["booking_created", "booking_confirmed", "booking_cancelled_by_driver"]


def test_admin_copy_on_driver_completion_and_failures_are_visible(setup, tclient, tapp, tg, conn, clock):
    (client, csrf), driver, division_id = setup
    link_admin(conn)
    tg.fail[ADMIN_CHAT] = __import__("app.telegram", fromlist=["TelegramError"]).TelegramError("forbidden", "blocked")
    made = make_booking(setup[0], driver["id"], division_id)
    clock.advance(days=1, hours=3)
    flush(tapp)
    bot(tclient, "Selesai", user=DRIVER_CHAT)
    flush(tapp)
    kinds = [(m["kind"], m["status"]) for m in messages_to_admin(conn)]
    assert ("booking_completed_by_driver", "failed") in kinds
    failed = conn.execute("SELECT error_code FROM telegram_message WHERE admin_id IS NOT NULL AND status = 'failed'").fetchall()
    assert [r[0] for r in failed] and made["booking"]["id"]
    from app.routers.telegram import list_messages

    listed = list_messages(status="failed", driver_id=None, booking_id=None, page=1, page_size=20, conn=conn)
    assert {i["recipient"] for i in listed["items"]} == {"admin"} and listed["items"][0]["admin"]["id"] == 1


def test_no_recipient_booking_still_succeeds_and_other_admin_gets_nothing(setup, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    r = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(driver["id"], division_id))
    assert r.status_code == 201
    flush(tapp)
    assert messages_to_admin(conn) == []
    conn.execute("INSERT INTO admin (email, password_hash, display_name, created_at, telegram_user_id, telegram_chat_id) "
                 "VALUES ('b@example.test', 'h', 'Admin Dua', 'x', 8002, 8002)")
    client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(driver["id"], division_id, start_time="17:00", end_time="18:00"))
    assert messages_to_admin(conn) == []  # admin lain tidak menerima booking buatan admin


def test_employee_booking_events_are_copied_to_every_linked_admin(setup, tclient, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    link_admin(conn)
    maya, token = _ready_employee(client, csrf, division_id)
    body = booking_body(driver["id"], division_id)
    for field in ("requester_name", "division_id", "requester_employee_id"):
        body.pop(field)
    assert maya.post("/api/employee/bookings", headers=token, json=body).status_code == 201
    flush(tapp)
    [first] = messages_to_admin(conn)  # tanpa sakelar (PRD 16 R2)
    assert first["kind"] == "booking_created"
    conn.execute("DELETE FROM telegram_message WHERE admin_id IS NOT NULL")
    body.update(start_time="17:00", end_time="18:00")
    assert maya.post("/api/employee/bookings", headers=token, json=body).status_code == 201
    flush(tapp)
    [copy] = messages_to_admin(conn)
    assert copy["chat_id"] == ADMIN_CHAT and copy["kind"] == "booking_created"
    assert tg.to(ADMIN_CHAT)[-1]["text"].endswith("Pembuat: Maya (pegawai)")
    assert "Maya (pegawai)" in tg.to(DRIVER_CHAT)[-1]["text"]


def test_muted_admin_skips_r2_but_keeps_own_booking_messages_and_commands(setup, tclient, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    link_admin(conn)
    conn.execute("INSERT INTO admin (email, password_hash, display_name, created_at, telegram_user_id, telegram_chat_id) "
                 "VALUES ('b@example.test', 'h', 'Admin Dua', 'x', 8002, 8002)")
    patch = lambda value: client.patch("/api/admin/telegram/settings", headers=hdr(csrf),
                                       json={"notify_employee_bookings": value})
    assert patch(False).json()["notify_employee_bookings"] is False
    assert patch(False).status_code == 200  # nilai sama: tanpa audit baru
    audits = [tuple(r) for r in conn.execute(
        "SELECT action, before_json, after_json FROM audit_log WHERE entity_type = 'account' AND entity_id = 1")]
    assert len(audits) == 1 and audits[0][0] == "update" and '"notify_employee_bookings": false' in audits[0][2]
    own = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(driver["id"], division_id))
    assert own.status_code == 201
    bot(tclient, "/oke", user=DRIVER_CHAT)
    flush(tapp)
    # Admin pemesan tetap menerima pesan pesanannya sendiri, termasuk aksi driver atasnya.
    assert [(m["chat_id"], m["kind"]) for m in messages_to_admin(conn)] == [
        (ADMIN_CHAT, "booking_created"), (ADMIN_CHAT, "booking_confirmed"), (8002, "booking_confirmed")]
    conn.execute("DELETE FROM telegram_message WHERE admin_id IS NOT NULL")
    maya, token = _ready_employee(client, csrf, division_id)
    body = booking_body(driver["id"], division_id, start_time="17:00", end_time="18:00")
    for field in ("requester_name", "division_id", "requester_employee_id"):
        body.pop(field)
    assert maya.post("/api/employee/bookings", headers=token, json=body).status_code == 201
    flush(tapp)
    assert [m["chat_id"] for m in messages_to_admin(conn)] == [8002]  # pesanan pegawai hanya ke admin yang menyala
    bot(tclient, "/pesan")
    assert "/admin/telegram-login/" in str(tg.to(ADMIN_CHAT)[-1])
    patch(True)
    assert len(conn.execute("SELECT 1 FROM audit_log WHERE entity_type = 'account' AND entity_id = 1").fetchall()) == 2


def test_group_created_booking_names_the_creating_admin(setup, tclient, tapp, tg, conn):
    from conftest import ADMIN_TG, group_update

    (client, csrf), driver, division_id = setup
    conn.execute("UPDATE admin SET telegram_user_id = ? WHERE id = 1", (ADMIN_TG,))
    alias = driver["command_alias"]
    assert post_update(tclient, group_update(f"/{alias} Bandara; 23 Nov 14:00-16:00; Maya; Operasional")).status_code == 200
    flush(tapp)
    assert tg.to(DRIVER_CHAT)[-1]["text"].endswith("Pembuat: Admin Uji (admin)\n\nBalas /oke untuk menerima jadwal ini, atau /tolak dan alasannya untuk menolak.")


def test_admin_telegram_migration_up_down_up_on_synthetic_db(tmp_path):
    conn = connect(str(tmp_path / "adm.db"))
    migrate.up(conn, target=14)
    conn.execute("INSERT INTO admin (email, password_hash, display_name, created_at) VALUES ('a@example.test', 'h', 'A', 'x')")
    before = [tuple(r) for r in conn.execute("SELECT id, email FROM admin")]
    assert migrate.up(conn, target=15) == [15]
    conn.execute("UPDATE admin SET notify_employee_bookings = 1")
    with pytest.raises(Exception, match="down_ditolak_tautan_atau_salinan_admin_tersimpan"):
        migrate.down(conn)
    conn.execute("UPDATE admin SET notify_employee_bookings = 0")
    assert migrate.down(conn) == [15]
    assert [tuple(r) for r in conn.execute("SELECT id, email FROM admin")] == before
    assert "admin_id" not in [r[1] for r in conn.execute("PRAGMA table_info(telegram_message)")]
    assert migrate.up(conn) == [15, 16, 17, 18, 19, 20, 21]
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"


def test_every_change_gets_its_own_berubah_line_and_goes_to_group_and_admin_copy(setup, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    link_admin(conn)
    other = make_driver(setup[0], name="Sari", vehicle_plate="B 9 YY", phone="0899-1111-2222")
    link_driver(conn, other["id"], chat_id=5002)
    b = make_booking(setup[0], driver["id"], division_id)["booking"]
    flush(tapp)
    rani = conn.execute("INSERT INTO admin (email, npp, password_hash, display_name, role, division_id, created_at) "
                        "VALUES ('rani@employee.invalid', 'RANI-1', 'h', 'Rani', 'employee', ?, 'x')", (division_id,)).lastrowid
    new_category = client.post("/api/admin/destination-options/category", headers=hdr(csrf),
                               json={"division_id": division_id, "name": "Kreden"}).json()["id"]
    r = client.patch(f"/api/admin/bookings/{b['id']}", headers=hdr(csrf), json={
        "driver_id": other["id"], "requester_employee_id": rani, "category_id": new_category, "notes": "Bawa <map>",
        "start_time": "15:00", "end_time": "17:00", "destination": "Kantor"})
    assert r.status_code == 200, r.text
    flush(tapp)
    group = tg.to(GROUP_ID)[-1]["text"]
    assert group.startswith("<b>Jadwal Diubah</b>\n---\nDriver: Sari\n")
    for line in ("Berubah: Driver dari Budi Santoso jadi Sari", "Berubah: Pemesan dari Maya jadi Rani",
                 "Berubah: Tujuan dari Bandara Halim jadi Kantor", "Berubah: Kategori dari ", " jadi Kreden",
                 "Berubah: Jadwal dari 23 Nov 2026 14:00 - 16:00 jadi 23 Nov 2026 15:00 - 17:00",
                 "Berubah: Catatan dari - jadi Bawa &lt;map&gt;"):
        assert line in group
    assert group.index("Berubah: Driver") < group.index("Berubah: Pemesan") < group.index("Berubah: Catatan")
    assert tg.to(ADMIN_CHAT)[-1]["text"] == group
    assert tg.to(5002)[-1]["text"].startswith("<b>Konfirmasi Pesanan</b>")  # driver baru tetap diminta /oke
    from app import messages

    before = {"driver_id": 1, "requester_name": "A", "division_id": 1, "destination": "T", "category_id": None,
              "start_at": "2026-11-23T07:00:00Z", "end_at": None, "schedule_type": "per_jam", "notes": None}
    after = {**before, "division_id": 2, "driver_name": "D", "division_name": "Baru", "category_name": None}
    assert messages.change_lines(before, after, {"driver": "D", "division": "Lama", "category": None}) == [
        "Berubah: Divisi dari Lama jadi Baru"]


def test_migration_0021_turns_notifications_on_for_existing_admins_and_guards_down(tmp_path):
    conn = connect(str(tmp_path / "n.db"))
    migrate.up(conn, target=20)
    conn.execute("INSERT INTO admin (email, password_hash, display_name, created_at) VALUES ('a@example.test', 'h', 'A', 'x')")
    assert conn.execute("SELECT notify_employee_bookings FROM admin").fetchone()[0] == 0
    assert migrate.up(conn) == [21]
    assert conn.execute("SELECT notify_employee_bookings FROM admin").fetchone()[0] == 1
    conn.execute("UPDATE admin SET notify_employee_bookings = 0")
    with pytest.raises(Exception, match="down_ditolak_notifikasi_admin_dimatikan"):
        migrate.down(conn)
    conn.execute("UPDATE admin SET notify_employee_bookings = 1")
    assert migrate.down(conn) == [21] and migrate.up(conn) == [21]
