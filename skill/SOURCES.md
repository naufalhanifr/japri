# Sumber skill pihak ketiga

Skill bersama Codex dan Claude Code disimpan di folder ini; `.agents/skills/` dan `.claude/skills/` menunjuk ke sini lewat symlink per skill. Skill di folder ini disalin dari repo publik berikut. Untuk memperbarui, perbarui folder terkait di `skill/`, lalu catat commit barunya di tabel ini.

| Repo | URL | Commit | Skill yang disalin |
|---|---|---|---|
| Ponytail | https://github.com/DietrichGebert/ponytail | ebd8654 | `skills/*` (ponytail, ponytail-audit, -debt, -gain, -help, -review) |
| Karpathy | https://github.com/nassimna/karpathy-guidelines | 7d28f03 | `skills/karpathy-guidelines` |
| AntiSlop | https://github.com/miqdadbadjuber/anti-slop | 6437589 | `skills/*` (antislop, -code, -copywriting, -human, -layoutmobile, -pixel, -ui) |
| Caveman | https://github.com/JuliusBrussee/caveman | 41d4d9a | `skills/*` yang berupa folder skill (caveman, ultracave, megacave, caveman-*, cavecrew, lean-build, migration, investigate-first, safe-refactor, surgical-patch, verify-and-stop) |
| UI UX Pro Max | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill | 8dcc92c | `skill/*` (ui-ux-pro-max, design, design-system, ui-styling, brand, banner-design, slides) |
| shadcn | https://github.com/shadcn-ui/ui | c1ead5c | `skills/*` (shadcn, migrate-radix-to-base) |
| Matt Pocock | https://github.com/mattpocock/skills | fe3b143 | `skills/<kategori>/<nama>` (semua folder yang punya `SKILL.md`, diratakan ke satu folder) |
| Taste Skill | https://github.com/Leonxlnx/taste-skill | 952435f | `skills/taste-skill` |
| Graphify | https://github.com/Graphify-Labs/graphify | d249de3 | `skills/graphify` (beserta `references/`) |

## Catatan

- File pendukung caveman seperti `compile.mjs`, `registry.json`, dan folder `generated/` bukan skill. Tidak ikut disalin.
- Folder `ponytail/.openclaw/` dan `caveman/plugins/` juga tidak ikut disalin.
- **caveman-stats** butuh hook dari plugin caveman (`src/hooks/caveman-mode-tracker.js`), yang tidak ikut disalin. Tanpa hook itu `/caveman-stats` tidak akan menampilkan angka.
- **caveman-setup** mengarahkan panggilan LLM aplikasi lewat gateway pihak ketiga (Caveman Cloud) dan butuh `CAVE_API_KEY`. Jalankan hanya kalau memang diminta.
- Skill yang menjalankan skrip Python atau Node (misalnya `ui-ux-pro-max`, `design`) butuh runtime itu di mesin lokal.
- **graphify** butuh CLI `graphifyy` dari PyPI (dua huruf y). Skill ini memasangnya otomatis lewat `uv tool install graphifyy` atau `pip` saat pertama dijalankan. Kalau mau manual: `uv tool install graphifyy`.
- **design** (generator logo) baru bisa membuat gambar kalau `GEMINI_API_KEY` atau key penyedia lain sudah diset. Jangan commit key ke repo.
