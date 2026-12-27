# Deploy produksi Japri

Panduan singkat agar pegawai bisa membuka dashboard dan riwayat tanpa login, dan admin bisa login, dengan aman. Laporan keamanan acuannya: vault `02. ARD.md` bagian Security Review Implementasi 2026-12-02.

## 0. Asumsi

Server tujuan belum ditentukan. Panduan ini memakai asumsi ARD:

- Satu server Linux dengan systemd (Debian 12 atau Ubuntu 22.04/24.04), punya IP publik dan nama domain. Webhook Telegram wajib bisa dijangkau dari internet lewat HTTPS.
- nginx 1.18 atau lebih baru di depan, sertifikat dari Let's Encrypt (certbot).
- Satu proses uvicorn di `127.0.0.1:8010`, tanpa `--workers`.
- SQLite di `/var/lib/japri/japri.db`, backup di `/var/backups/japri` pada disk yang sama (lihat bagian 7 untuk salinan di luar server).
- Kode di `/srv/japri`, dikirim dari komputer pengembang dengan `git archive`. Server tidak butuh akses GitHub atau Node. Python 3.12 atau lebih baru, user sistem `japri`.
- Server boleh dipakai bersama aplikasi lain, seperti server produksi saat ini. Karena itu Japri memakai port 8010, file nginx `zz-japri`, dan tanpa `http2` (lihat komentar di `nginx/japri.conf`).

## 1. Isi folder

| File | Pasang di | Isi |
|---|---|---|
| `nginx/japri.conf` | `/etc/nginx/sites-available/zz-japri` (symlink ke `sites-enabled/`) | HTTPS, HSTS, CSP dan header lain, `limit_req` publik (10/detik, burst 20) dan login (5/menit, burst 5), body maksimal 64 KB (impor pegawai 2.000.000 byte), frontend statis, proksi `/api` |
| `nginx/japri-office.conf` | `/etc/nginx/japri-office.conf` | Daftar IP kantor dan VPN, hanya untuk opsi B atau C di bagian 6 |
| `japri.env.example` | `/etc/japri/japri.env` (root, 0600) | Environment produksi tanpa rahasia |
| `systemd/japri.service` | `/etc/systemd/system/` | Proses aplikasi dengan hak minimal |
| `systemd/japri-backup.service`, `.timer` | `/etc/systemd/system/` | Backup setiap 6 jam, disimpan 30 hari |
| `backup.sh` | dipakai dari `/srv/japri/deploy/` | Backup online SQLite + `integrity_check` |
| `japri-cli` | dipakai dari `/srv/japri/deploy/` | Menjalankan CLI sebagai user `japri` dengan environment produksi |

## 2. Pasang aplikasi

Di server:

```sh
sudo apt install nginx certbot python3-venv sqlite3 rsync
sudo useradd --system --home /nonexistent --shell /usr/sbin/nologin japri
sudo install -d -m 0755 /srv/japri
```

Di komputer pengembang (macOS, Linux, atau Windows lewat Git Bash; butuh Node), dari clone repo ini. Blok yang sama dipakai untuk rilis berikutnya (bagian 8):

```sh
srv() { ssh -i ~/.ssh/<kunci> -o IdentitiesOnly=yes <user>@<server> "$@"; }
git fetch origin && REV=$(git rev-parse --short origin/main)
rm -rf /tmp/japri-rel && mkdir -p /tmp/japri-rel && # core.autocrlf=false: di Windows berkas tetap LF; tanpa ini backup.sh dan japri-cli gagal di server.
git -c core.autocrlf=false archive "$REV" | tar -x -C /tmp/japri-rel
(cd /tmp/japri-rel/frontend && npm ci && npm run build)
echo "$REV" > /tmp/japri-rel/REVISION
# --no-xattrs: atribut file macOS tidak ikut. rsync --delete membuang file yang sudah dihapus dari repo, kecuali venv.
COPYFILE_DISABLE=1 tar --no-xattrs -C /tmp/japri-rel --exclude ./frontend/node_modules -cf - . \
  | srv 'set -e; rm -rf /tmp/japri-rel; mkdir /tmp/japri-rel; tar -x -C /tmp/japri-rel
         sudo rsync -a --delete --chown=root:root --chmod=go-w --exclude /backend/.venv /tmp/japri-rel/ /srv/japri/
         sudo chmod 755 /srv/japri   # rsync menyalin mode 0700 dari staging mktemp; user japri harus bisa membaca
         rm -rf /tmp/japri-rel; cat /srv/japri/REVISION'
```

Venv cukup dibuat sekali di server:

```sh
cd /srv/japri/backend
sudo python3 -m venv .venv && sudo .venv/bin/pip install -r requirements.txt
```

Kode di `/srv/japri` milik root; user `japri` hanya bisa membacanya. Dengan begitu, aplikasi yang disusupi tidak bisa mengubah kodenya sendiri.

## 3. Environment dan rahasia

```sh
sudo install -d -m 0755 /etc/japri
sudo install -m 0600 -o root -g root /srv/japri/deploy/japri.env.example /etc/japri/japri.env
sudo editor /etc/japri/japri.env
```

- Rahasia hanya ada di `/etc/japri/japri.env` (root, 0600), tidak pernah di repo, log, atau tiket. systemd membaca file ini sebagai root, lalu menjalankan aplikasi sebagai `japri`.
- `JAPRI_TELEGRAM_WEBHOOK_SECRET`: buat dengan `openssl rand -hex 32`.
- Jangan menempel token di perintah shell (masuk riwayat shell). Edit file env langsung.
- Izin file lain: `/var/lib/japri` dan `/var/backups/japri` milik `japri`, mode 0700. Database dan backup 0600, diatur oleh `UMask=0077`.

## 4. Bot Telegram

1. Di Telegram, buka **@BotFather**, kirim `/newbot`, lalu pilih nama dan username. Simpan token ke `JAPRI_TELEGRAM_BOT_TOKEN` dan username (tanpa `@`) ke `JAPRI_TELEGRAM_BOT_USERNAME`.
2. Biarkan **privacy mode** aktif (bawaan BotFather), supaya bot hanya menerima perintah, bukan semua obrolan grup. Jika grup berisi bot lain dan perintah tidak terbaca, admin menulis `/<kode-driver>@<username_bot> ...`.
3. Tambahkan bot ke grup kantor.
4. Ambil ID grup **sebelum** webhook dipasang. Kirim pesan `/oke@<username_bot>` di grup, lalu jalankan di server:
   ```sh
   sudo sh -c '. /etc/japri/japri.env; curl -s "https://api.telegram.org/bot$JAPRI_TELEGRAM_BOT_TOKEN/getUpdates"' | grep -o '"chat":{"id":-[0-9]*'
   ```
   Isi angka negatif itu ke `JAPRI_TELEGRAM_GROUP_CHAT_ID`.
5. Daftarkan akun Telegram admin yang boleh membuat booking dari grup. ID-nya ada di `"from":{"id":...` hasil `getUpdates` yang sama:
   `sudo /srv/japri/deploy/japri-cli set-admin-telegram --email <email-admin> --telegram-user-id <id>`
6. Setelah nginx dan HTTPS jalan (bagian 5), pasang webhook:
   `sudo /srv/japri/deploy/japri-cli set-webhook --url https://<domain>/api/telegram/webhook`
   Menu perintah bot per chat (driver: `/oke`, `/selesai`, `/cancel`; admin: tiga itu plus `/booking`; grup lengkap), tanpa menyentuh webhook:
   `sudo /srv/japri/deploy/japri-cli set-commands`
7. Jika token bocor: kirim `/revoke` di BotFather, isi token baru, `systemctl restart japri`, lalu ulangi langkah 6.

## 5. Jalankan

Semua perintah CLI dijalankan lewat `deploy/japri-cli`. Jika dijalankan sebagai root, file `-wal`/`-shm` menjadi milik root dan aplikasi tidak bisa menulis database.

```sh
sudo install -d -o japri -g japri -m 0700 /var/lib/japri /var/backups/japri
sudo /srv/japri/deploy/japri-cli migrate
sudo /srv/japri/deploy/japri-cli create-admin --email <email> --display-name "<nama>"   # kata sandi lewat prompt (atau --password-stdin), minimal 8 karakter; boleh lebih dari satu admin
sudo /srv/japri/deploy/japri-cli add-division --name "<Divisi>"
sudo /srv/japri/deploy/japri-cli set-superadmin --email <email>   # akun harus sudah ada (create-admin); tanpa sandi

sudo cp /srv/japri/deploy/systemd/* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now japri japri-backup.timer
```

nginx dan sertifikat. Blok HTTPS butuh sertifikat yang sudah ada, jadi sertifikat pertama diambil dengan file sementara yang hanya berisi port 80. Jangan memakai `certbot --nginx`, karena perintah itu bisa mengubah file situs lain di server bersama. Pakai `reload`, bukan `restart`. Jika `nginx -t` gagal, hapus file `zz-japri` dan berhenti.

```sh
sudo install -d -m 0755 /var/www/letsencrypt
printf '%s\n' 'server {' '    listen 80;' '    listen [::]:80;' '    server_name <domain>;' \
  '    location /.well-known/acme-challenge/ { root /var/www/letsencrypt; }' \
  '    location / { return 301 https://$host$request_uri; }' '}' | sudo tee /etc/nginx/sites-available/zz-japri >/dev/null
sudo ln -s /etc/nginx/sites-available/zz-japri /etc/nginx/sites-enabled/zz-japri
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/letsencrypt -d <domain> --deploy-hook "systemctl reload nginx"

sed 's/japri\.example\.id/<domain>/g' /srv/japri/deploy/nginx/japri.conf | sudo tee /etc/nginx/sites-available/zz-japri >/dev/null
sudo nginx -t && sudo systemctl reload nginx
```

`--deploy-hook` membuat nginx memuat sertifikat baru setiap kali `certbot.timer` memperpanjangnya.

Cek setelah deploy:

```sh
curl -sI https://<domain>/ | grep -iE 'strict-transport|content-security|x-frame'   # header ada
curl -s https://<domain>/api/public/drivers                                          # 200 JSON
curl -s -o /dev/null -w '%{http_code}\n' https://<domain>/docs                       # 404
curl -s -o /dev/null -w '%{http_code}\n' http://<ip-server>:8010/                    # gagal terhubung (hanya localhost)
sudo ss -ltnp | grep 8010                                                            # 127.0.0.1:8010 saja
```

## 6. Opsi pembatasan akses kantor (perlu keputusan pengguna)

Apa pun pilihannya, `/api/telegram/webhook` tetap terbuka ke internet, karena Telegram yang memanggilnya. Pengamannya secret header.

Sejak login gabungan `/api/login`, nginx tidak dapat mengetahui peran dari URL sebelum autentikasi. Opsi B tetap membatasi route admin lama, tetapi `/api/login` terbuka dengan batas 5 percobaan per menit per IP. Jika pembatasan IP untuk login admin wajib, gunakan opsi C; opsi B tidak memberi pembatasan itu pada login gabungan.

| Opsi | Yang dibatasi ke IP kantor/VPN | Untung | Rugi |
|---|---|---|---|
| **A. Terbuka** | Tidak ada | Pegawai dan admin bisa akses dari mana saja, termasuk HP dengan data seluler. Tanpa setup tambahan | Halaman login admin bisa dicoba dari internet (dibatasi rate limit, kunci login, dan password ≥ 12 karakter). Nama pemesan, divisi, tujuan, dan catatan bisa dibaca siapa saja yang tahu alamatnya (`noindex` hanya mencegah mesin pencari) |
| **B. Admin saja** | `/login`, `/admin/*`, `/api/admin/*` | Login admin tidak bisa dicoba dari luar, dan penguncian login oleh orang luar (SEC-1) tidak mungkin. Dashboard tetap bisa dibuka dari mana saja | Admin di luar kantor perlu VPN. Kantor perlu IP publik tetap |
| **C. Seluruh situs** | Semua kecuali webhook | Data booking tidak terlihat dari internet sama sekali | Pegawai di luar kantor atau di jaringan seluler tidak bisa melihat dashboard tanpa VPN. Kantor perlu IP tetap dan VPN untuk yang bekerja di luar |
| **D. Server hanya di jaringan internal** | Server tidak punya alamat publik | Paling tertutup | Webhook Telegram tidak bisa masuk. Perlu ganti ke mode polling `getUpdates` (perubahan kode backend, task BE terpisah) atau tunnel. Tidak disarankan untuk MVP |

Dengan login gabungan, **B tidak lagi membatasi percobaan login admin berdasarkan IP**. Pilih A bila akses seluler pegawai diperlukan, atau C bila semua login harus lewat kantor/VPN. Keputusan akses produksi harus ditetapkan sebelum rilis; batas laju dan penguncian login aplikasi tetap berlaku pada keduanya.

Cara menerapkan B atau C: isi `/etc/nginx/japri-office.conf` dari `nginx/japri-office.conf`, lalu hapus tanda `#` di baris `include /etc/nginx/japri-office.conf;` pada location yang ditandai "pilihan B" atau "pilihan C" di `japri.conf`. Setelah itu jalankan `nginx -t && systemctl reload nginx`.

## 7. Backup dan pemulihan

- `japri-backup.timer` menjalankan `backup.sh` setiap 6 jam (00:15, 06:15, 12:15, 18:15 waktu server). Backup memakai `.backup` SQLite, jadi aman saat aplikasi jalan. Hasilnya dicek `integrity_check`, dikompres, dan disimpan 30 hari. Kehilangan data terburuk: 6 jam.
- Backup manual, misalnya sebelum migrasi: `sudo systemctl start japri-backup` lalu `ls -l /var/backups/japri`.
- **Salinan di luar server belum diatur.** Backup di disk yang sama tidak menolong bila disk atau server hilang. Salin `/var/backups/japri` setiap hari ke tempat lain (server kedua, NAS kantor, atau penyimpanan cloud) dengan `rsync` atau `rclone`. Pilihan tujuannya perlu diputuskan pengguna atau DevOps. Backup tidak dienkripsi (risiko diterima 2026-12-02), jadi tujuan salinan harus sama terbatasnya dengan server.

Pemulihan:

```sh
sudo systemctl stop japri
sudo -u japri sh -c 'cd /var/lib/japri && mkdir -p rusak && mv japri.db* rusak/'   # simpan yang lama, jangan dihapus
sudo -u japri sh -c 'gunzip -c /var/backups/japri/japri-<waktu>.db.gz > /var/lib/japri/japri.db'
sudo -u japri sqlite3 /var/lib/japri/japri.db 'PRAGMA integrity_check'             # harus: ok
sudo /srv/japri/deploy/japri-cli migrate                                       # bila backup dari skema lama
sudo systemctl start japri
```

Uji pemulihan ini sekali setelah deploy pertama, lalu setiap beberapa bulan.

## 8. Rilis berikutnya

```sh
srv 'sudo systemctl start japri-backup'
# lalu jalankan blok "Di komputer pengembang" di bagian 2: git archive, build, kirim
srv 'set -e; sudo /srv/japri/backend/.venv/bin/pip install -q -r /srv/japri/backend/requirements.txt
     sudo /srv/japri/deploy/japri-cli migrate; sudo systemctl restart japri; systemctl is-active japri
     # migrasi 0017 (gelombang 2): bila akun superadmin belum ada, buat dulu lewat create-admin, lalu set-superadmin --email <email>
     sudo /srv/japri/deploy/japri-cli set-commands'   # menu perintah bot; tidak menyentuh webhook
```

Bila `deploy/systemd/` atau `deploy/nginx/japri.conf` ikut berubah, salin ulang file itu, lalu jalankan `systemctl daemon-reload` atau `nginx -t && systemctl reload nginx`. Versi yang sedang berjalan tercatat di `/srv/japri/REVISION`.

Jangan menjalankan `migrate-down` di produksi, karena perintah itu menghapus tabel.
