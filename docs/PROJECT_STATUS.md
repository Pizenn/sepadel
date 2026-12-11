# Project Status

## Update 11 Desember 2026

Implementasi source kini mencakup scoring poin dengan undo dan timer, bracket knockout dengan advancement pemenang, pemilihan jadwal per court, pembaruan display Realtime, serta group-stage round-robin dan klasemen otomatis yang dapat maju ke knockout. Aturan scoring per kategori/babak, pengelompokan kategori resmi, dan upload sponsor MP4 ditambahkan pada perubahan berikutnya. Fitur group stage dan MP4 memerlukan migration `20261211130000_category_rules_group_stages_display_media.sql` di Supabase dev.

Masih ada scope dari spesifikasi yang belum selesai: pembuatan otomatis match perebutan tempat ketiga, panel quick-override untuk koreksi live display, serta penghapusan seluruh jalur demo/mock dan review keamanan database menyeluruh. Karena itu source belum boleh dianggap siap produksi hanya dari build yang sukses.

Status berikut adalah hasil inspeksi source code; tidak didasarkan pada uji runtime atau koneksi ke Supabase.

## DONE (ada dalam source)

- Kerangka Next.js App Router, layout UI, dashboard, halaman login, dan halaman unauthorized.
- Login/logout Supabase Auth, pembacaan profil aktif, pemeriksaan claims sesi, pembatasan akses halaman dan akses ke turnamen.
- Daftar dan detail turnamen dimuat dari Supabase; pembuatan turnamen dasar oleh Super Admin (nama, lokasi, tanggal mulai, status).
- Pembacaan data players, teams, matches, courts, serta keanggotaan referee pada halaman section jika query diizinkan.
- Branding Studio mempunyai editor canvas, layout empat court, kontrol layout, preview, aset lokal, dan ekspor/impor konfigurasi di sisi browser.
- Halaman Live Display berupa mockup/layout preview.

## IN PROGRESS (parsial atau belum tersimpan)

- Dashboard berisi navigasi dan ringkasan statis; belum menampilkan jadwal atau skor langsung.
- Workspace turnamen membaca beberapa kumpulan data, tetapi belum menyediakan CRUD/operasi yang lengkap.
- Branding Studio dapat diedit dan dirender dalam sesi browser, tetapi konfigurasi/aset tidak dipersistenkan ke Supabase; preview tidak memakai skor/data pertandingan aktual.
- Live Display hanya layout placeholder dan belum menerima data aktual.
- Login dan otorisasi memerlukan schema, user, role, serta RLS database yang sesuai.

## NOT IMPLEMENTED

- Form/operasi untuk menambah atau mengelola court dan referee.
- Registrasi/edit pemain dan tim.
- Penjadwalan serta pengelolaan pertandingan.
- Input skor, aturan scoring, penentuan pemenang otomatis, dan sinkronisasi skor real-time.
- Standings/bracket; UI menjelaskan bahwa schema saat ini tidak menyediakan konfigurasi tersebut.
- Persistensi Branding Studio, manajemen aset cloud, dan live display aktual.
- Migration/schema snapshot, seed data, serta automated test suite yang terlihat di repo.

## Catatan validasi

Pembacaan source dan pemindaian pola credential dilakukan. Tidak dijalankan build/lint/test dan tidak ada koneksi ke Supabase. Folder kerja saat audit ini tidak memiliki direktori `.git`, sehingga status perubahan dan kesiapan commit belum dapat diverifikasi melalui Git.
