# SEPADEL Tournament Control

SEPADEL adalah aplikasi web Next.js untuk menyiapkan operasi turnamen padel: akun dan akses berbasis role, daftar turnamen, serta konsep pengelolaan lapangan, peserta, pertandingan, dan display venue. Aplikasi saat ini masih dalam tahap pengembangan; beberapa layar adalah placeholder dan beberapa fitur belum terhubung ke Supabase.

## Teknologi

- Next.js 16.5.0, React 19, TypeScript
- Supabase Auth dan Postgres melalui `@supabase/ssr` dan `@supabase/supabase-js`
- npm (lockfile tersedia)

## Menjalankan secara lokal

Prasyarat: Node.js 20.9.0 atau lebih baru dan npm.

```bash
git clone <URL_REPOSITORY_PRIVATE>
cd <NAMA_FOLDER_REPOSITORY>
npm ci
```

Salin `.env.example` menjadi `.env.local` dan isi URL project serta publishable key dari project Supabase yang disetujui untuk pengembangan. Jangan masukkan service role key ke aplikasi. `.env.local` masuk `.gitignore`.

```powershell
Copy-Item .env.example .env.local
# Edit .env.local secara lokal
npm run dev
```

Buka `http://localhost:3000`. Aplikasi membutuhkan variabel Supabase saat runtime. Pengguna juga harus mempunyai akun Auth serta profil aktif/role yang cocok dengan skema dan kebijakan akses database.

Perintah yang tersedia: `npm run dev`, `npm run build`, `npm start`, dan `npm run lint`.

## Environment

Lihat [.env.example](.env.example). Variabel yang digunakan: `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Nilai pada file contoh hanya placeholder, bukan credential yang dapat digunakan.

## Deployment

Panduan konfigurasi hosting Vercel, Supabase environment variables, dan URL Auth tersedia di [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md). `vercel.json` di root sudah menetapkan build Next.js dan instalasi reproducible memakai `npm ci`.

## Peta dokumentasi

- [Ikhtisar proyek](docs/PROJECT_OVERVIEW.md)
- [Status fitur](docs/PROJECT_STATUS.md)
- [Arsitektur database](docs/DATABASE_ARCHITECTURE.md)
- [Role pengguna](docs/USER_ROLES.md)
- [Sistem skor](docs/SCORING_SYSTEM.md)
- [Roadmap pengembangan](docs/DEVELOPMENT_ROADMAP.md)
- [Panduan deployment](docs/DEPLOYMENT_GUIDE.md)

## Catatan handoff

Dokumentasi database disusun dari query dan tipe yang terlihat di source code. Tidak ada koneksi atau pemeriksaan langsung ke Supabase, dan tidak ada migration/schema dump dalam repo ini; developer perlu memperoleh akses serta mengonfirmasi schema, RLS, dan environment dengan pemilik proyek sebelum mengembangkan fitur database. Display dan branding studio saat ini belum menyimpan layout ke database, dan skor pertandingan belum diimplementasikan.
