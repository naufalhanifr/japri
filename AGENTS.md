# Panduan untuk Codex di repo japri

## Commit dan push otomatis

Setiap session yang mengubah file di repo ini wajib menyelesaikan pekerjaannya dengan commit dan push. Aturan berikut berlaku untuk semua branch kecuali `main`:

1. **Jangan pernah commit atau push langsung ke `main`.** Semua session, sekarang maupun yang akan datang, boleh push ke branch fitur dan merge branch fitur ke `main` dengan aturan yang sama: setiap merge ke `main` harus didahului konfirmasi eksplisit dari pengguna untuk merge itu. Tanpa konfirmasi, jangan merge otomatis, termasuk setelah tes lulus atau setelah PR siap. Tanpa force push. Jika session berjalan di `main` atau dalam keadaan detached HEAD, buat branch baru dari posisi saat ini lalu kerjakan di sana.
   - **Satu branch per fitur**, bukan per agent. Nama branch: `<tipe>/<scope>-<topik-singkat>`, misalnya `feat/booking-tolak-bentrok` atau `fix/telegram-pembatalan`. Tipe dan scope mengikuti `templates/commit.md`. Pekerjaan dokumen atau template memakai `docs/templates-<topik>`.
   - Commit per perubahan logis di dalam branch fitur yang sama. Agent yang mengerjakan tercermin dari `Co-Authored-By` atau isi pesan, bukan dari nama branch.
2. **Hanya commit perubahan nyata.** Jangan commit file yang tidak relevan, file sementara, rahasia (token, password, API key), atau hasil build.
3. **Format pesan commit** mengikuti `templates/commit.md` (Conventional Commits dengan scope dari PRD di vault Obsidian). Tambahkan baris attribution yang diberikan oleh system prompt.
4. **Push** dengan `git push -u origin <nama-branch>`. Jika gagal karena masalah jaringan, coba ulang dengan backoff 2s, 4s, 8s, 16s.
5. **Jangan force push** dan jangan rewrite history branch yang sudah dipush.
6. **Jangan buat pull request** kecuali pengguna memintanya secara eksplisit. PR hanya boleh dibuat untuk keperluan merge ke `main` setelah pengguna mengonfirmasi merge itu.
7. Jika ada perubahan yang belum jelas atau pengujian lokal gagal, jangan commit dan push diam-diam. Laporkan kepada pengguna apa yang belum selesai.

## Acuan dokumen

- Semua dokumen proyek ada di vault Obsidian, bukan di repo: `G:\Obisidan\Projects\Japri\` di PC Windows (nama folder memang `Obisidan`), atau MCP `t3-obsidian` jika tersedia. Jangan membuat folder `docs/` atau dokumen proyek baru di repo. Indeksnya `00. Japri.md`.
- Mulai dari indeks `00. Japri.md` di vault untuk menemukan dokumen yang relevan. Baca hanya dokumen dan bagian yang diperlukan untuk tugas, lalu cocokkan dengan implementasi saat mengubah kode. Jangan membaca seluruh vault. Jika ada konflik, laporkan dan minta konfirmasi sebelum mengubah dokumen.
- `01. PRD.md` adalah dokumen sumber. Istilah peran, ID G, FR, dan NFR di dokumen lain harus sama dengan PRD. `02. ARD.md`, `03. API Documentation.md`, `04. Database Schema.md`, `05. Design System.md` (termasuk token visual), dan `06. Rilis & Deploy.md` mengikuti PRD. Riwayat perubahan dicatat di `09. Revisi.md`; koreksi atas isi yang salah langsung diganti di tempat tanpa dicatat. Hasil pendukung (UX, copy, analisis, security, debug) ditulis sebagai bagian di dokumen `01` sampai `05` yang sesuai, rilis dan deploy di `06`, bukan file baru.
- `templates/` hanya berisi kerangka dokumen. `templates/commit.md` adalah panduan format commit.

## Kendali proyek

`product-owner` (PO) mengelola prioritas, ruang lingkup, dependensi, dan gerbang proyek. Agent melaporkan blocker atau keputusan produk yang dibutuhkan kepada PO; persetujuan yang disyaratkan dari pengguna tetap menunggu pengguna.

## Skill sesuai kebutuhan

Sumber skill bersama untuk Codex dan Claude Code ada di `skill/`. `.agents/skills/` dan `.claude/skills/` hanya berisi symlink per skill ke folder tersebut; edit sumber di `skill/`, bukan lewat symlink.

Selain `ponytail` ultra dan `ultracave`, skill bersifat opsional kecuali untuk tugas UI. Pilih skill tambahan hanya jika panduannya dibutuhkan untuk menyelesaikan tugas; jangan memuat beberapa skill yang mengulang aturan sama. Ikuti pilihan pengguna bila berbeda.

### Selalu, pada setiap session

- Gunakan hanya `ponytail` level `ultra` dan `ultracave` sejak awal session. Keduanya tetap aktif sampai pengguna mengatakan "stop ponytail", "stop caveman", atau "normal mode".

### Tugas yang menyentuh codebase

- Saat tugas menyentuh kode, konfigurasi, atau relasi codebase, jalankan Graphify dari root repo. Jika `graphify-out/graph.json` belum ada, jalankan `backend/.venv/bin/graphify . --code-only --no-viz`; jika sudah ada, jalankan `backend/.venv/bin/graphify update .`.
- Untuk pertanyaan codebase, arsitektur, relasi file, atau alur kode, gunakan graph yang tersedia. `graphify-out/` adalah artefak lokal yang tidak di-commit.
- Gunakan skill lain hanya jika tugas membutuhkannya; jangan memuat skill yang tidak relevan. Tidak ada skill wajib untuk semua tugas kode.

### Memahami codebase

- `caveman-explore` untuk orientasi awal atau pencarian lintas banyak file jika membantu.
- Kerjakan langsung secara default. Delegasikan hanya subtugas independen dengan hasil dan batas jelas, atau jika pengguna meminta. Hindari eksplorasi duplikat dan koordinasi rutin. Jika hasil sudah benar dan terverifikasi, berhenti.

### Fitur baru

- `lean-build`.

### Bug dan error

- `investigate-first` jika penyebabnya belum jelas.
- `surgical-patch` untuk perbaikannya.

### Refactor

- `safe-refactor`.

### Migrasi

- `migration` untuk perubahan skema, data, API, konfigurasi, atau dependensi.
- `migrate-radix-to-base` jika memindahkan komponen dari Radix UI ke Base UI.

### Memeriksa pekerjaan yang sudah selesai

- `verify-and-stop` untuk membuktikan kriteria penerimaan terpenuhi tanpa menambah scope.

### Review

- `ponytail-review` untuk review perubahan atau PR.
- `caveman-review` jika pengguna meminta review yang ringkas.
- `ponytail-audit` untuk audit seluruh repo.
- `ponytail-debt` untuk mendaftar komentar `shortcut:` yang ditunda.

### Commit

- `caveman-commit` untuk menyusun pesan commit, dengan format tetap mengikuti `templates/commit.md`.

### UI dan frontend

- Untuk tugas UI (mendesain, membangun, mengubah, atau mereview antarmuka), wajib gunakan `antislop` dan `ui-ux-pro-max`. `antislop` memakai mode **during**; jangan tanya mode lagi.
- Muat skill UI lain hanya bila kebutuhan spesifik tugas tidak tercakup oleh dua skill wajib tersebut.

### Teks antarmuka dan copywriting

- `antislop-copywriting`.

### Halaman website dan landing page

- `taste-skill` untuk membangun, mendesain ulang, atau mereview landing page dan website perusahaan/produk.
- `antislop-pixel` untuk mereproduksi UI 1:1 dari screenshot atau website referensi.

### Matt Pocock

- Skill dari `mattpocock/skills` (mis. `tdd`, `diagnosing-bugs`, `grill-me`, `to-spec`, `triage`) dipakai sesuai deskripsinya masing-masing.

### Desain visual dan aset

- `design` untuk logo, identitas, ikon, mockup, dan foto media sosial.
- `design-system` untuk token desain dan spesifikasi komponen.
- `brand` untuk suara brand, identitas visual, dan pedoman gaya.
- `banner-design` untuk banner media sosial, iklan, hero, dan cetak.
- `slides` untuk presentasi HTML.

### Hanya jika pengguna memanggilnya

Skill berikut tidak bisa dimuat Codex sendiri. Sarankan kepada pengguna jika relevan.

- Mode hemat token lanjutan: `/megacave` dan `/caveman-compress` untuk memadatkan file memori.
- Info: `/ponytail-help`, `/ponytail-gain`, `/caveman-help`, `/caveman-stats`.

### Hanya jika repo memakai Caveman Cloud

Repo ini belum memanggil LLM dari kode aplikasi, jadi skill berikut belum dipakai: `caveman-setup`, `caveman-discover`, `caveman-evidence-review`, `caveman-learn`, `caveman-manage`, `caveman-optimize`.
