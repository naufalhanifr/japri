# Japri backend (langkah 1 sampai 8: kerangka, auth admin, audit, driver, Divisi, booking, endpoint publik, Telegram)

Python 3.14, FastAPI, SQLite (WAL). Rujukan: System Architecture NVA-202, bagian 2.1 sampai 2.3, 2.10, 4, 5.4 (P1 sampai P5), 5.5 (A1 sampai A3), 9 (D2, D4 sampai D8, D11).

## Menjalankan

```
cd backend
uv venv --python 3.14 .venv && uv pip install --python .venv/bin/python -r requirements.txt
export JAPRI_DB_PATH=data/japri.db
.venv/bin/python -m app.cli migrate
.venv/bin/python -m app.cli create-admin --email admin@contoh.id --display-name "Nama"   # kata sandi lewat prompt
.venv/bin/uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000
```

Aplikasi menolak start bila ada migrasi yang belum diterapkan. Akun admin dibuat lewat CLI dan boleh lebih dari satu. Superadmin ditetapkan dengan `set-superadmin --email ...` (akun harus sudah ada; tanpa sandi, PRD 17 S8).
Daftar Divisi resmi (PKP, Yanfaskes, SDM, Kepesertaan, Pelayanan) dipasang migrasi 0008; Divisi lain dinonaktifkan, tidak dihapus. Perubahan berikutnya lewat CLI: `add-division --name "..." [--sort-order N]` dan `set-division-active --name "..." --active true|false`.
Perintah lain: `migrate --to N`, `migrate-down --steps N`, `reset-password --email ...` (juga mencabut semua sesi). Kata sandi minimal 12 karakter; untuk skrip pakai `--password-stdin`.

## Konfigurasi (environment, awalan `JAPRI_`)

| Variabel | Default | Catatan |
|---|---|---|
| `DB_PATH` | `data/japri.db` | |
| `SESSION_TTL_MINUTES` | 480 | masa berlaku mutlak sesi (SA 2.2, Needs confirmation) |
| `SESSION_IDLE_MINUTES` | 30 | batas tidak aktif (SA 2.2, Needs confirmation) |
| `TELEGRAM_SESSION_DAYS` | 30 | masa berlaku mutlak sesi dari tautan `/booking` Telegram, tanpa batas diam (ARD 37 H5); harus lebih lama dari `SESSION_TTL_MINUTES` |
| `LOGIN_MAX_FAILURES` | 10 | gagal per IP atau per email dalam jendela (SA 4.3, Needs confirmation); kunci per email hanya berlaku untuk IP yang pernah gagal untuk email itu (SEC-1) |
| `LOGIN_WINDOW_MINUTES` | 15 | |
| `COOKIE_SECURE` | true | set false hanya untuk uji lokal tanpa HTTPS |
| `TRUSTED_PROXIES` | `127.0.0.1,::1` | `X-Real-IP` hanya dipercaya dari alamat ini (nginx) |
| `ENABLE_DOCS` | false | `/docs` dan `/openapi.json` ditutup secara default |
| `PUBLIC_CACHE_SECONDS` | 5 | cache dashboard di memori per rentang tanggal (SA 7, Proposed); 0 mematikan cache |
| `PUBLIC_MAX_PAGE_SIZE` | 100 | `page_size` lebih besar ditolak 422 `page_size_too_large` (SA 4.4) |
| `PUBLIC_MAX_RANGE_DAYS` | 366 | rentang tanggal `schedule` dan `history` (hari, inklusif) |
| `PUBLIC_DASHBOARD_MAX_RANGE_DAYS` | 31 | rentang `dashboard`; lebih panjang pakai `schedule` yang berhalaman (Needs confirmation) |

Telegram (SA 6, 8). Secret hanya dari environment, tidak pernah ke repo, log, API, audit, atau pesan galat. Tanpa `TELEGRAM_BOT_TOKEN` aplikasi tetap jalan: booking tersimpan, pesan dicatat Gagal.

| Variabel | Default | Catatan |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | kosong | dari BotFather; tanpa ini tidak ada pengiriman dan worker tidak jalan |
| `TELEGRAM_WEBHOOK_SECRET` | kosong | dicocokkan dengan header `X-Telegram-Bot-Api-Secret-Token` (waktu-konstan); kosong berarti webhook menolak semua |
| `TELEGRAM_BOT_USERNAME` | kosong | tanpa `@`; perintah `/x@bot_lain` diabaikan |
| `GRAB_CONTACT_TELEGRAM` | kosong | username Telegram (tanpa `@`) kontak kode Grab Bisnis; hanya lewat redirect untuk pengguna login |
| `TELEGRAM_GROUP_CHAT_ID` | kosong | satu-satunya grup yang diproses; kosong berarti alur grup mati |
| `PUBLIC_BASE_URL` | kosong | alamat publik `https://...` untuk tombol login `/booking` di bot; kosong: tombol tidak dibuat |
| `LINK_TOKEN_TTL_HOURS` | 72 | masa berlaku tautan driver (SA A7, Needs confirmation) |
| `TELEGRAM_API_BASE` | `https://api.telegram.org` | untuk uji |

CLI Telegram: `set-admin-telegram --email ... --telegram-user-id N` (akun admin yang boleh memberi perintah pesanan di grup; ID dari `from.id`), `set-webhook --url https://domain/api/telegram/webhook` (mendaftarkan webhook dan daftar perintah bot), `set-commands` (menu perintah bot per chat menurut peran, termasuk driver dan admin tertaut; webhook tidak disentuh; ulangi bila ada driver atau admin baru tertaut sebelum fitur ini). Bot Telegram, privacy mode, dan penambahan ke grup dikerjakan manusia atau DevOps (SA 13.4).
Aplikasi harus berjalan sebagai satu proses (`uvicorn` tanpa `--workers`): worker pengiriman hidup di dalam proses itu dan menjaga urutan kirim per driver.
Batas laju akses tanpa login (SA 4.4, D10) dipasang di nginx oleh DevOps (`limit_req` per IP untuk `/api/public/*`, angka awal 10 per detik burst 20, Needs confirmation), bukan di aplikasi. Aplikasi hanya membatasi ukuran halaman, rentang tanggal, dan cache dashboard.

## Endpoint

| | Akses | Hasil |
|---|---|---|
| `POST /api/admin/login` `{email, password}` | tanpa sesi | 200 `{admin, csrf_token}` + cookie `japri_session`; 401 `invalid_credentials`; 429 `too_many_attempts` (+`Retry-After`); 422; 400 |
| `GET /api/admin/me` | sesi | 200 `{admin, csrf_token}`; 401 `unauthenticated` atau `session_expired` |
| `POST /api/admin/logout` | sesi + `X-CSRF-Token` | 204; 403 `csrf_invalid` |

Login baru memakai `POST /api/login` dengan `{identifier, password}`. `identifier` adalah email untuk admin atau NPP untuk pegawai; respons `{role, account, csrf_token}` dan cookie sesi. Route login lama tetap tersedia selama transisi. Pegawai baru tidak mempunyai email login; akun lama masih bisa memakai email melalui `/api/employee/login`. Profil: `PATCH /api/admin/profile`, `POST /api/admin/change-password`, `PATCH /api/employee/profile`, dan `POST /api/employee/change-password`. Semua perubahan bersesi wajib `X-CSRF-Token`.

Semua route berikut juga wajib sesi, dan yang mengubah data wajib CSRF.

Revisi gelombang 2 (PRD 17, JAPRI-161): pesanan lintas hari per_jam memakai `day_slots` `[{date, start_time, end_time}]`, satu entri untuk tiap tanggal dari mulai sampai selesai (422 `day_slots_required`, `day_slots_invalid`, `day_slots_not_allowed` untuk satu hari, `time_per_day` bila jam dikirim di tingkat atas, `full_day_time_fixed` bila Full day memakai `day_slots`). Bentrok dihitung per jam tiap hari (tabel `booking_segment`), jadi pesanan lain di luar jam itu pada hari yang sama tetap bisa masuk; pesanan lama tidak diubah. Migrasi 0017 menurunkan hanya bila `booking_segment` kosong. Superadmin (403 `forbidden` bila bukan superadmin): `GET /api/admin/admins`, `POST /api/admin/admins` (201, `temporary_password` hanya di respons ini), `PATCH /api/admin/admins/{id}` (422 `self_deactivate` atau `self_demote` untuk diri sendiri), `POST /api/admin/admins/{id}/reset-password` (204). Telegram: `/pesan` untuk admin tertaut membuka tautan form pesanan; `/booking` tetap diterima. Revisi 2026-12-07 (PRD 16): booking boleh lebih dari satu hari (Full day: jam mulai kerja hari pertama sampai jam selesai kerja hari terakhir); `GET|POST|PATCH|DELETE /api/admin/divisions` (`?include_inactive=true` menambah `is_active`, `employee_count`); `POST|PATCH|DELETE /api/admin/history` (perjalanan lampau, hapus lunak, tanpa Telegram); `GET /api/admin/history/export?month=YYYY-MM[&driver_id=]` (.xlsx); respons publik memuat `completed_at`.

| | Hasil |
|---|---|
| `GET /api/admin/drivers?is_active=&telegram_linked=` | `{items, summary}`; tiap driver punya `state` (`cuti`, `sedang_jalan`, `standby`; hanya driver aktif), `telegram{linked,...}`, `open_bookings_count` |
| `POST /api/admin/drivers` | 201 AdminDriver + `warnings`; `command_alias` kosong dibuat otomatis dari nama; warning `plate_duplicate` bila plat (huruf besar, tanpa spasi tepi) sudah dipakai driver lain termasuk nonaktif, tetap disimpan (S9); 422 `alias_invalid`, `alias_taken` |
| `PATCH /api/admin/drivers/{id}` | parsial; warning `plate_duplicate` hanya bila plat berubah; `is_active`, `is_on_leave`; menonaktifkan driver yang punya booking aktif menambah warning `has_open_bookings`, booking tidak dibatalkan otomatis; menonaktifkan juga menghapus tautan Telegram dan menghanguskan kode tautan yang belum dipakai (audit `unlink`, SEC-5), dan mengaktifkan kembali tidak memulihkannya; tanpa perubahan nilai tidak ada audit |
| `GET /api/admin/divisions` | Divisi aktif untuk dropdown |
| `GET /api/admin/bookings?date=` atau `from=&to=`, `driver_id`, `status` (berulang), `page`, `page_size`, `order=asc|desc` | daftar jadwal; default hari ini; urut `start_at` naik, atau terbaru di atas dengan `order=desc` (untuk Riwayat); respons memuat `total`; tanggal di luar 2000-01-01 sampai 2100-12-31 ditolak 422 `date_out_of_bounds` (juga di POST/PATCH booking dan overlap-check); booking `menunggu_konfirmasi` tampil dengan `status_label` |
| `GET /api/admin/bookings/overlap-check` | `{count, bookings}` booking `active` dan `pending` yang beririsan, untuk menampilkan bentrok sebelum simpan; 422 `date_out_of_bounds`; `exclude_booking_id` untuk edit |
| `POST /api/admin/bookings` | 201 `{booking, warnings, telegram}` (`warnings` selalu kosong); booking baru selalu `menunggu_konfirmasi` sampai driver `/oke` di chat privat (ADR-010); `end_date` dan `end_time` opsional dan diisi bersama atau dikosongkan bersama (422 `validation_error`, `reason` `end_incomplete`); booking hanya untuk satu hari: `end_date` berbeda dari tanggal mulai ditolak 422 `multi_day_not_allowed` (booking lama yang lintas hari tetap terbaca) dan tidak ada batas durasi atau jumlah selama tidak bentrok; `schedule_type=full_day` memakai jam kerja tetap menurut hari (07:30-16:30 WIB, Jumat 07:30-17:00; Full day hari ini tetap diterima walau 07:30 sudah lewat), jam dari klien ditolak (`reason` `full_day_time_fixed`); 409 `booking_overlap` bila beririsan dengan booking `active` atau `pending` driver yang sama, rentang `[start_at, end_at)`, `details[].booking_id` berisi yang bentrok (FR-4, ADR-001); 422 `start_in_past` (waktu mulai sudah lewat, sampai ke jam), `division_invalid`, `invalid_range`, `range_too_long`, `date_out_of_bounds`, `driver_inactive`, `driver_on_leave` (FR-8), `driver_not_linked`; 404 `driver_not_found`; urutan cek: ada, aktif, tidak Cuti, tertaut, Divisi, bentrok |
| `PATCH /api/admin/bookings/{id}` | parsial; 409 `booking_overlap` hanya bila driver, tanggal, atau jam berubah pada booking `active` atau `pending`; booking selesai ditolak untuk semua field, juga body kosong (409 `booking_completed`, ARD 17 E1); driver hanya divalidasi bila diganti (`driver_inactive`, `driver_on_leave`, `driver_not_linked`), jadi booking milik driver yang kemudian Cuti tetap bisa diedit; mengganti driver mengembalikan booking ke `menunggu_konfirmasi` (`ack_at` kosong); `end_date` dan `end_time` boleh `null` bersama untuk mengosongkan jam selesai; 409 `booking_cancelled`; tanpa perubahan nilai tidak ada audit |
| `POST /api/admin/bookings/{id}/cancel` | booking `pending` atau `active`; `cancelled_by=admin`, tanpa alasan; 409 `booking_completed` atau `booking_not_active` |
| `POST /api/admin/bookings/{id}/complete` | hanya booking berjalan; 409 `booking_not_started` atau `booking_not_active` |

Status booking diturunkan saat dibaca (`terjadwal`, `berjalan`, `selesai`, `dibatalkan`, `menunggu_konfirmasi`), dan `overdue` menandai booking berjalan yang lewat jam selesai (tidak pernah untuk booking tanpa jam selesai). Booking tanpa jam selesai (`end_at` null) dianggap tanpa batas akhir untuk bentrok. Admin melihat juga `cancelled_by` dan `cancel_reason` (alasan driver); API publik tidak. Perubahan status memakai UPDATE bersyarat dalam transaksi `BEGIN IMMEDIATE`, jadi dua permintaan serentak tidak menang bersama.

Pesan Telegram: `app.state.notifier.enqueue(conn, kind=, booking_id=, driver_id=, now=)` dipanggil di dalam transaksi yang sama dengan perubahan booking (`booking_confirm_request`, `booking_updated`, `booking_cancelled`, `booking_completed_by_admin` ke chat privat driver; `booking_confirmed`, `booking_completed_by_driver`, `booking_cancelled_by_driver` ke grup; `booking_created` tidak dipakai lagi untuk pesan baru). `OutboxNotifier` menulis baris `telegram_message`; worker mengirimnya berurutan, satu percobaan per pesan, tanpa coba ulang dan tanpa kirim ulang manual (keputusan PO M4). Respons POST/PATCH booking membawa `telegram: {status, error_code}` (atau `null` bila tidak ada pesan, mis. edit tanpa perubahan). Driver yang belum terhubung tidak bisa dibooking (422 `driver_not_linked`). Permintaan konfirmasi yang bookingnya sudah bukan `pending` saat worker mengirim dicatat `skipped`.

| Telegram | Akses | Hasil |
|---|---|---|
| `POST /api/admin/drivers/{id}/telegram-link` | sesi + CSRF | 201 `{code, deep_link, expires_at}`; kode tampil sekali, di database hanya hash; kode lama driver itu hangus; 422 `driver_inactive` untuk driver nonaktif, dan kode milik driver nonaktif ditolak bot |
| `GET /api/admin/telegram-messages?status=&driver_id=&booking_id=&page=&page_size=` | sesi | log kirim (A15): `{items, page, page_size, total, failed_count}`; `status` `pending`, `sent`, `failed`, `skipped` |
| `POST /api/telegram/webhook` | header secret | 200 kosong untuk update apa pun (juga yang diabaikan); 403 bila secret salah atau tidak diset. `update_id` yang sama diproses sekali |

Bot: `/start <kode>` atau mengetik kode menghubungkan akun (satu akun satu driver, kode sekali pakai); `Selesai` atau `/selesai` menutup booking Berjalan milik driver itu (satu booking langsung, lebih dari satu lewat tombol, maksimal 10); `/oke` di chat privat menerima booking `pending` milik driver itu (balas pesan booking bila ada lebih dari satu), lalu grup menerima "Driver ... sudah konfirmasi"; `/cancel <alasan>` (1 sampai 200 karakter) membatalkan booking `pending` atau Terjadwal miliknya dan grup menerima alasannya; `Selesai` hanya menutup booking Berjalan. Di grup yang diizinkan, admin terdaftar menulis `/<kode-driver> tujuan; tanggal jam[-jam]; pemesan; Divisi; catatan`; bot membalas langsung di grup, tanpa pengumuman, dan permintaan `/oke` dikirim ke chat privat driver. `/oke` di grup dibalas petunjuk, `/cancel` di grup diabaikan. Pesan lain dari akun tak terhubung dan pesan grup tanpa awalan `/` tidak diproses dan tidak disimpan.

Semua route di `routers/admin.py:admin_router` otomatis wajib sesi, dan `POST/PUT/PATCH/DELETE` wajib CSRF. Bentuk galat: `{"error": {"code", "message", "details"}}`.

## Endpoint publik (tanpa login, hanya GET)

Kontrak untuk Frontend: `contracts/public-api.openapi.json` (dibuat dari response model; `tests/test_public_contract.py` gagal bila berkas ini basi, perbarui dengan `UPDATE_CONTRACT=1`). Metode ubah mengembalikan 405 `method_not_allowed`. Tanggal masukan `YYYY-MM-DD` (WIB), batas 2000-01-01 sampai 2100-12-31 (422 `date_out_of_bounds`). Bentuk galat sama dengan admin: `{"error": {"code", "message", "details"}}`; kode: `validation_error`, `invalid_range`, `range_too_long`, `page_size_too_large`, `date_out_of_bounds`, `not_found`.

| | Hasil |
|---|---|
| P1 `GET /api/public/dashboard?date=` atau `from=&to=` | default hari ini WIB. `generated_at`, `range{start_date,end_date,includes_today}`, `summary{running,standby,on_leave,total_trips}`, `drivers[]` (kartu: `driver`, `state`, `open_bookings_count`, `current`, `running_count`, `next`, `trips`, `trip_total`), `timeline{start_date,end_date,items[{driver_id,bookings[]}]}`, `recent_history[]` (5 booking `selesai`, `start_at` menurun) |
| P2 `GET /api/public/schedule?from=&to=&driver_id=&page=&page_size=` | `{items,page,page_size,total}`: booking `terjadwal`, `berjalan`, `selesai` yang beririsan dengan rentang, urut `start_at` |
| P3 `GET /api/public/drivers/{id}/open-bookings` | `{driver, bookings[]}`: semua booking berstatus terjadwal atau berjalan milik driver aktif; 404 bila driver tidak ada atau nonaktif |
| P4 `GET /api/public/history?driver_id=&from=&to=&status=&page=&page_size=` | `{items,...}`: semua booking kecuali `menunggu_konfirmasi`, urut `start_at` menurun lalu `id` menurun; `status=terjadwal`, `berjalan`, `selesai`, atau `dibatalkan` (lainnya 422 `validation_error`); `terjadwal` dan `berjalan` membelah `active` pada `start_at` dan waktu sekarang |
| P5 `GET /api/public/drivers` | `{items[{id,name,vehicle_type,vehicle_plate,is_active}]}`: semua driver termasuk nonaktif, untuk filter Riwayat |

Aturan yang perlu diketahui Frontend:
- `trips` dan `trip_total` (ARD 17, E2 dan E3): semua booking Terjadwal, Berjalan, dan Selesai driver itu yang mulai pada hari WIB ini, urut `start_at` menurun lalu `id` menurun. Dibatalkan dan Menunggu konfirmasi tidak ikut. Booking Selesai tetap ada sampai hari berganti. Booking Berjalan yang mulai sebelum hari ini (tanpa jam selesai atau lewat tengah malam) tetap ikut. `summary.total_trips` untuk rentang hari ini saja = jumlah `trip_total` semua kartu; untuk rentang lain tetap booking yang beririsan dengan rentang. `trip_total` = jumlah `trips`. Booking lintas hari lama dihitung pada hari mulainya. Keduanya `null` bila rentang tidak memuat hari ini.
- Rentang yang **tidak memuat hari ini**: `range.includes_today=false`, `summary.running/standby/on_leave` dan di tiap kartu `state`, `current`, `next`, `running_count` bernilai `null` (status live tidak bermakna). Daftar booking tiap driver pada rentang itu ada di `timeline.items[].bookings`. `total_trips` = booking `terjadwal`, `berjalan`, `selesai` milik driver aktif yang beririsan dengan rentang (untuk hari ini = "Total trip hari ini").
- Driver Cuti tetap punya `current` bila ada booking berjalan. Driver nonaktif tidak ada di kartu, timeline, dan ringkasan, tetapi bookingnya tetap ada di P2 dan P4.
- Booking Menunggu konfirmasi tidak pernah muncul. Booking Dibatalkan hanya muncul di P4.
- Model respons adalah allowlist (`routers/public.py`, SA D11): tanpa nomor kontak, data Telegram, email admin, audit, atau log pesan. `tests/test_public.py` memindai respons semua route publik terhadap nilai dan nama field itu dan menelusuri semua route terdaftar. Koneksi database endpoint publik memakai `PRAGMA query_only=ON`.
- Perbedaan dari SA 5.4: P1 menerima `from` dan `to` (bukan hanya `date`) agar kartu bisa menampilkan rentang, `summary.total_trips_today` bernama `total_trips`, dan `timeline.items` berisi `{driver_id, bookings[]}` per driver.

Ukur waktu respons dengan data contoh: `.venv/bin/python tests/measure_public.py [jumlah_booking]`.

## Skema dan migrasi

`migrations/NNNN_nama.up.sql` dan `.down.sql`. 0001: `admin`, `session`, `login_attempt`. 0002: `audit_log` dengan trigger yang menolak UPDATE dan DELETE. 0003: `driver`, `division`, `driver_telegram_link`. 0004: `booking` (`CHECK end_at > start_at`, waktu disimpan UTC dan ditampilkan WIB). 0005: `telegram_link_token`, `telegram_message` (antrean sekaligus log kirim), `telegram_update` (idempotensi webhook). 0006: `booking.end_at` boleh NULL (tabel dibangun ulang). 0007: `booking.cancelled_by` dan `cancel_reason`, kind pesan `booking_confirm_request`, `booking_cancelled_by_driver`, `booking_completed_by_driver`. Berkas migrasi yang membangun ulang tabel induk FK memuat baris `-- migrate: foreign_keys=off`: runner mematikan foreign_keys di luar transaksi dan menjalankan `foreign_key_check` sebelum COMMIT. Down 0006 dan 0007 ditolak bila data baru masih ada. Penyimpangan kecil dari SA: `audit_log.actor_driver_id` tanpa foreign key karena tabel `driver` belum ada (langkah 4) dan baris audit harus tetap utuh.
`migrate-down` menghapus tabel (termasuk audit dan booking), jadi hanya untuk dev. Jangan dijalankan di production.

## Audit

`app.audit.write(conn, actor=..., entity_type=..., entity_id=..., action=..., now=..., before=..., after=...)` wajib dipanggil di dalam `with transaction(conn):` yang sama dengan perubahan datanya; di luar transaksi ia menolak. Field bernama `password`, `hash`, `token`, `secret`, `csrf`, `cookie` ditolak (galat, bukan disamarkan).

## Tes

```
uv pip install --python .venv/bin/python -r requirements-dev.txt
.venv/bin/python -m pytest -q
```
