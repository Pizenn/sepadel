# Database Architecture

Schema dev saat ini dikelola oleh migration di `supabase/migrations/`. Migration core membangun tabel, relasi, fungsi otorisasi, dan RLS; migration live operations menambahkan session lock, layout videotron, serta pembaruan realtime; migration audit mencatat perubahan tournament, roster, match, dan layout. `supabase/seed.sql` mengaktifkan profil Super Admin yang sudah terhubung ke Supabase Auth tanpa mengubah password.

Migration tambahan `20261211130000_category_rules_group_stages_display_media.sql` menambahkan `matches.category`, `matches.stage`, `matches.group_name`, serta `teams.group_name`; membuat index klasemen; dan mengizinkan MP4 sampai 100 MB pada bucket branding yang sudah ada. Tabel matches sudah masuk publication Realtime pada migrasi live operations. Terapkan migrasi ini pada database dev sebelum deploy kode yang memakai kolom-kolom tersebut.

## Integrasi

`src/lib/supabase/client.ts` membuat browser client; `server.ts` membuat server client dengan cookie. Keduanya memakai `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Aplikasi menggunakan sesi pengguna, bukan service role client.

## Tabel yang dipakai

| Tabel | Kolom yang digunakan source | Tujuan |
| --- | --- | --- |
| `profiles` | `id`, `role`, `is_active` | Profil aplikasi terkait user Auth; pemeriksaan role dan status aktif. |
| `tournaments` | `id`, `name`, `slug`, `location`, `start_date`, `end_date`, `status`, `created_at`, `created_by` | Daftar/detail serta insert turnamen. |
| `tournament_users` | `tournament_id`, `user_id`, `role`, `created_at` | Membership/penugasan role di turnamen. |
| `players` | `id`, `tournament_id`, `full_name`, `created_at` | Pembacaan roster pemain. |
| `teams` | `id`, `tournament_id`, `team_name`, `category` | Pembacaan tim. |
| `matches` | `id`, `tournament_id`, `round_name`, `match_number`, `status`, `court_id`, `winner_team` | Pembacaan pertandingan dan pemenang. Tidak ada field skor yang digunakan source. |
| `courts` | `id`, `tournament_id`, `court_number`, `court_name`, `assigned_referee`, `is_active` | Pembacaan court. |

Kolom di atas adalah apa yang diminta atau dikirim source; beberapa field seperti `created_by` hanya terlihat pada insert. Ini bukan jaminan keseluruhan schema.

## Akses dan RLS

Query berjalan dengan sesi user. Aplikasi memeriksa `profiles` pada server, kemudian membatasi halaman dan akses detail tournament. Untuk operator, daftar tournament difilter lagi berdasarkan membership `tournament_users`. RLS tetap menjadi lapisan otorisasi data; keberhasilan aplikasi tergantung pada kebijakan dan grants yang tersedia. Jangan menganggap pemeriksaan UI/server menggantikan RLS.

Pembuatan tournament mengirim `created_by` dari profil aktif dan hanya mengizinkan `super_admin` pada action. Tidak ada perubahan kebijakan database dilakukan dalam handoff ini.

## Tabel inti dev

Database dev memiliki `profiles`, `tournaments`, `tournament_users`, `players`, `teams`, `courts`, `matches`, `match_events`, `event_branding`, `audit_logs`, `match_sessions`, dan `videotron_layouts`. RLS aktif pada seluruh tabel publik tersebut. Skor tersimpan dalam `matches.score_state`; riwayat poin ada di `match_events`; konfigurasi layar ada di `videotron_layouts` dan `event_branding`.

Migrasi sudah diterapkan pada project `sepadel-dev`. Jangan menjalankan migrasi ini pada project production tanpa meninjau ulang target dan perubahan terlebih dahulu.
