# Project Overview

## Tujuan

SEPADEL Tournament Control adalah dashboard operasi turnamen padel. Source saat ini membangun kerangka aplikasi internal dengan login, pemeriksaan profil/role, daftar turnamen, detail turnamen, eksplorasi beberapa data turnamen, dan konsep visual display.

## Stack dan struktur

- `src/app`: App Router, route publik, area terlindungi, dan server actions.
- `src/components`: shell UI, login, daftar turnamen, workspace turnamen, editor branding dan renderer canvas.
- `src/lib/auth`: pembacaan profil aktif, pembatasan akses halaman dan turnamen.
- `src/lib/supabase`: client browser dan server berbasis cookie.
- `src/proxy.ts`: refresh/validasi claims sesi untuk redirect awal.
- `public`: aset statis.
- `docs`: dokumentasi handoff.

Stack: Next.js 16.5.0, React 19, TypeScript, Supabase Auth/Postgres, dan npm. Versi Node minimum Next yang terpasang adalah 20.9.0.

## Alur aplikasi

Root mengarahkan pengguna ke `/dashboard`. Login menggunakan Supabase Auth password, lalu aplikasi mencari `profiles` untuk memastikan role yang dikenal dan `is_active = true`. Layout protected dan helper server memeriksa identitas serta akses. Data turnamen dimuat dengan Supabase client ber-session; pembuatan turnamen tersedia sebagai server action untuk Super Admin.

## Batasan yang diketahui

Belum ada schema/migration database pada repository. Struktur database yang diharapkan hanya dapat diinferensikan dari query source. Fitur yang belum terhubung ke Supabase mencakup CRUD lapangan/referee, hasil/skor, standings/bracket, live display, dan penyimpanan konfigurasi Branding Studio. Upload gambar/font dan edit canvas Branding Studio bersifat lokal/preview sementara.
