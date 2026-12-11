# Scoring System

Skor disimpan dalam `matches.score_state` sebagai snapshot JSON, sedangkan setiap perubahan poin dicatat pada `match_events`. State skor memuat set, game berjalan, poin game, server, riwayat undo, dan aturan kategori/babak yang dipakai saat match dibuat.

## Aturan Boto Padel Premiere

Semua kategori menggunakan Golden Point pada 40–40. Pengaturan pertandingan disusun oleh `src/lib/padel/categories.ts`:

| Kategori | Group/R16/QF/3rd place | Semifinal | Final |
| --- | --- | --- | --- |
| Lower Bronze Men's/Women's | First to 4 games | First to 5 games | First to 6; tie-break 7 poin pada 6–6 |
| Mixta Men's | First to 6 games | First to 6; tie-break 7 poin pada 6–6 | Best of 3; tie-break 10 poin sebagai set ketiga |
| Mixta Women's | First to 6 games | First to 6; tie-break 7 poin pada 6–6 | First to 8; tie-break 7 poin pada 8–8 |

Di babak yang tidak menetapkan tie-break, skor game dimenangkan ketika tim melewati target dan unggul. Tie-break biasa mensyaratkan unggul dua poin. Match tie-break final Mixta Men's aktif setelah skor set 1–1. Engine juga mencatat urutan server selama tie-break.

## Grup dan bracket

Group Stage membuat round-robin per grup, memilih peserta berdasarkan kategori, menyimpan nama grup pada tim dan match, serta menjadwalkan fixture ke court dengan akun wasit aktif. Klasemen memakai persentase kemenangan, head-to-head jika hanya dua tim memiliki persentase sama, lalu selisih game dan poin kecil. Setelah semua match grup selesai, operator dapat membentuk bracket dengan juara dan runner-up yang dipasangkan silang antarkelompok. Pemenang knockout diteruskan oleh mekanisme advancement match yang sudah ada.

## Batasan yang masih perlu dituntaskan

- Routing semifinal kalah ke match perebutan tempat ketiga belum dibuat otomatis.
- Tombol override cepat untuk nama, kategori, label, dan koreksi skor pada layar publik belum tersedia.
- Penghapusan seluruh jalur demo/mock dan audit akhir atas RLS di project Supabase masih perlu dilakukan sebelum mengklaim sistem production-ready.
- Migrasi `20261211130000_category_rules_group_stages_display_media.sql` harus diterapkan pada project Supabase dev sebelum fitur kolom grup/kategori dan MP4 digunakan.
