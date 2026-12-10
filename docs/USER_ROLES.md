# User Roles & Access Control

Role yang dikenal aplikasi: `super_admin`, `operator`, `tournament_operator`, `organizer`, dan `referee`.

`profiles` harus berisi role yang dikenal dan `is_active = true` untuk mengakses halaman protected. Pengguna perlu terautentikasi melalui Supabase Auth (atau Mode Demo untuk pengetesan).

## Pembagian Tanggung Jawab

1. **`super_admin`** — Hak akses penuh meliputi seluruh kemampuan role lain: buat & hapus turnamen, kelola seluruh settingan turnamen, buat & hapus akun login wasit, akses Branding Studio, Scoring Console, dan Live Display.
2. **`operator` & `tournament_operator`** — Bertanggung jawab atas **settingan turnamen** yang menjadi cakupan tugasnya: mengelola pemain, tim, lapangan (courts), jadwal pertandingan, serta **menentukan/menugaskan wasit untuk setiap court**.
   - `operator`: Operator operasional umum (dapat mengelola turnamen yang ditugaskan).
   - `tournament_operator`: Operator khusus per turnamen berdasarkan membership pada `tournament_users`.
3. **`organizer`** — Bertanggung jawab penuh untuk **menampilkan Live Score pada LED Videotron** (`/live-display`). Tidak mengakses settingan turnamen, court, wasit, atau input skor.
4. **`referee` (Wasit)** — Hanya fokus pada pertandingan yang **ditugaskan oleh Operator** kepadanya (`courts.assigned_referee`). Wasit mencatat skor secara langsung dan menghitung lamanya waktu pertandingan (match timer) yang tampil realtime di LED Videotron.

| Role | Dashboard | Settingan Turnamen (Players/Teams/Courts/Assign Wasit/Matches) | Buat/Hapus Turnamen & Akun Wasit | Scoring Console | Live Display (Videotron) | Branding Studio |
| --- | --- | --- | --- | --- | --- | --- |
| `super_admin` | Ya (Global) | Ya (Semua Turnamen) | Ya | Ya | Ya | Ya |
| `operator` | Ya (Operasional) | Ya (Turnamen Ditugaskan) | Tidak | Ya | Ya | Tidak |
| `tournament_operator` | Ya (Operasional) | Ya (Turnamen Ditugaskan) | Tidak | Ya | Ya | Tidak |
| `organizer` | Ya (Videotron Hub) | Tidak | Tidak | Tidak | Ya (Utama) | Tidak |
| `referee` | Ya (Match Ditugaskan) | Tidak | Tidak | Ya (Hanya Match Ditugaskan) | Ya | Tidak |
