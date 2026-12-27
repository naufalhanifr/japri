# Panduan untuk Claude di repo japri

## Commit dan push otomatis

Setiap session yang mengubah file di repo ini wajib menyelesaikan pekerjaannya dengan commit dan push. Aturan berikut berlaku untuk semua branch kecuali `main`:

1. **Jangan pernah commit atau push langsung ke `main`.** Semua session, sekarang maupun yang akan datang, boleh push ke branch fitur dan merge branch fitur ke `main` dengan aturan yang sama: setiap merge ke `main` harus didahului konfirmasi eksplisit dari pengguna untuk merge itu. Tanpa konfirmasi, jangan merge otomatis, termasuk setelah tes lulus atau setelah PR siap. Tanpa force push. Jika session berjalan di `main` atau dalam keadaan detached HEAD, buat branch baru dari posisi saat ini lalu kerjakan di sana.
   - **Satu branch per fitur**, bukan per agent. Nama branch: `<tipe>/<scope>-<topik-singkat>`, misalnya `feat/booking-tolak-bentrok` atau `fix/telegram-pembatalan`. Tipe dan scope mengikuti `templates/commit.md`. Pekerjaan dokumen atau template memakai `docs/templates-<topik>`.
   - Commit per perubahan logis di dalam branch fitur yang sama. Agent yang mengerjakan tercermin dari `Co-Authored-By` atau isi pesan, bukan dari nama branch.
2. **Hanya commit perubahan nyata.** Jangan commit file yang tidak relevan, file sementara, rahasia (token, password, API key), atau hasil build.
3. **Format pesan commit** mengikuti `templates/commit.md` (Conventional Commits dengan scope dari PRD di vault Obsidian). Tambahkan baris attribution yang diberikan oleh system prompt.
4. **Push** dengan `git push -u origin <nama-branch>`. Jika gagal karena masalah jaringan, coba ulang dengan backoff 2s, 4s, 8s, 16s.
5. **Jangan force push** dan jangan rewrite history branch yang sudah dipush.
   - `Design.figcraft` adalah file biner yang tidak bisa di-merge otomatis. Hanya boleh ada satu branch berisi perubahan `Design.figcraft` yang belum di-merge pada satu waktu. Session UI Designer membuat branch baru dari branch UI terakhir yang belum di-merge, atau dari `main` jika tidak ada. PO memprioritaskan merge branch UI.
6. **Jangan buat pull request** kecuali pengguna memintanya secara eksplisit. PR hanya boleh dibuat untuk keperluan merge ke `main` setelah pengguna mengonfirmasi merge itu.
7. Jika ada perubahan yang belum jelas atau pengujian lokal gagal, jangan commit dan push diam-diam. Laporkan kepada pengguna apa yang belum selesai.

## Acuan dokumen

- Semua dokumen proyek ada di vault Obsidian, bukan di repo: `G:\Obisidan\Projects\Japri\` di PC Windows (nama folder memang `Obisidan`), atau MCP `t3-obsidian` jika tersedia. Jangan membuat folder `docs/` atau dokumen proyek baru di repo. Indeksnya `00. Japri.md`.
- Hanya session Product Owner (PO) yang menulis dan mengubah dokumen di vault, termasuk design system (`05`). Session lain (UI Designer, frontend, backend, dan agent lain) bekerja berdasarkan dokumen PO. Jika butuh perubahan dokumen, mereka menyerahkan draf atau temuan ke PO, tidak mengedit vault sendiri.
- Mulai dari indeks `00. Japri.md` di vault untuk menemukan dokumen yang relevan. Baca hanya dokumen dan bagian yang diperlukan untuk tugas, lalu cocokkan dengan implementasi saat mengubah kode. Jangan membaca seluruh vault. Jika ada konflik, laporkan dan minta konfirmasi pengguna sebelum mengubah dokumen.
- `01. PRD.md` adalah dokumen sumber. Istilah peran, ID G, FR, dan NFR di dokumen lain harus sama dengan PRD. `02. ARD.md`, `03. API Documentation.md`, `04. Database Schema.md`, `05. Design System.md` (termasuk token visual), dan `06. Rilis & Deploy.md` mengikuti PRD. Riwayat perubahan dicatat di `09. Revisi.md`; koreksi atas isi yang salah langsung diganti di tempat tanpa dicatat. Hasil pendukung (UX, copy, analisis, security, debug) ditulis sebagai bagian di dokumen `01` sampai `05` yang sesuai, rilis dan deploy di `06`, bukan file baru.
- `templates/` hanya berisi kerangka dokumen. `templates/commit.md` adalah panduan format commit.

## Kendali proyek

Product Owner (PO) mengelola prioritas, ruang lingkup, dependensi, gerbang proyek, dan Jira project JAPRI. PO membagi pekerjaan atau mendelegasikan hanya saat ada hasil independen yang jelas; hindari pemecahan task dan koordinasi rutin. Agent melaporkan blocker dan kebutuhan keputusan produk kepada PO. Persetujuan yang disyaratkan dari pengguna tetap menunggu pengguna.

## Skill per kasus

Sumber skill bersama Codex dan Claude Code ada di `skill/`. `.claude/skills/` dan `.agents/skills/` hanya jalur discovery lewat symlink per skill. Baca sumber dari `skill/`, jangan edit melalui symlink. Sebelum mulai bekerja, muat skill relevan lewat tool Skill. Ikuti permintaan pengguna jika berbeda. Sumber dan prasyarat tiap skill ada di `skill/SOURCES.md`.

### Selalu, untuk setiap tugas kode

- `karpathy-guidelines` dan `ponytail`.
- `antislop-code` saat menulis atau mengubah komentar kode.

### Memahami codebase

- `graphify` jika folder `graphify-out/` ada, atau jika pengguna meminta peta codebase.
- `caveman-explore` untuk orientasi awal atau pencarian lintas banyak file.
- `cavecrew` untuk memutuskan delegasi ke agent `cavecrew-investigator`, `cavecrew-builder`, atau `cavecrew-reviewer`.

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

- `antislop`, `antislop-ui`, dan `ui-ux-pro-max`.
  - `antislop` selalu memakai mode **during** di repo ini, sumbernya aturan di CLAUDE.md ini. Jangan tanya mode lagi.
- `antislop-layoutmobile` untuk layout yang harus responsif dari ponsel ke desktop.
- `antislop-human` untuk kontras, keyboard, fokus, dan state interaksi.
- `ui-styling` untuk styling Tailwind dan komponen.
- `shadcn` jika proyek memakai shadcn/ui (ada `components.json`).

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

Skill berikut tidak bisa dimuat Claude sendiri. Sarankan kepada pengguna jika relevan.

- Mode hemat token: `/caveman`, `/megacave`, `/ultracave`, dan `/caveman-compress` untuk memadatkan file memori.
- Info: `/ponytail-help`, `/ponytail-gain`, `/caveman-help`, `/caveman-stats`.

### Hanya jika repo memakai Caveman Cloud

Repo ini belum memanggil LLM dari kode aplikasi, jadi skill berikut belum dipakai: `caveman-setup`, `caveman-discover`, `caveman-evidence-review`, `caveman-learn`, `caveman-manage`, `caveman-optimize`.
