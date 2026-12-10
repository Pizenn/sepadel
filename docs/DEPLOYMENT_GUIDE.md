# Deploy ke Vercel

## Yang sudah disiapkan

- Vercel mendeteksi aplikasi sebagai Next.js melalui `vercel.json`.
- Instalasi memakai `npm ci`, build memakai `npm run build`.
- Versi Node.js minimum disetel di `package.json` ke 20.9.0.
- `.env*` dikecualikan dari Git. Jangan commit kredensial Supabase.

## Hubungkan repository

1. Push repository ke GitHub, GitLab, atau Bitbucket. Folder kerja ini belum memiliki remote Git, jadi repository perlu dibuat atau dihubungkan terlebih dulu.
2. Buka [Vercel New Project](https://vercel.com/new), import repository, lalu biarkan Vercel menggunakan konfigurasi Next.js di root proyek.
3. Pada **Project Settings → Environment Variables**, tambahkan variabel berikut untuk Preview dan Production:

   | Name | Nilai |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | URL project Supabase target |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key project tersebut |
   | `SUPABASE_SERVICE_ROLE_KEY` | Service role key, hanya bila fitur pembuatan akun wasit oleh superadmin digunakan |

   `SUPABASE_SERVICE_ROLE_KEY` hanya dibaca di server. Jangan beri awalan `NEXT_PUBLIC_` dan jangan masukkan ke source control.

4. Pastikan project Supabase yang dipilih sesuai target. Preview dan Production dapat diberi project Supabase berbeda agar pengujian tidak mengubah data resmi.
5. Deploy. Perubahan environment variable baru berlaku setelah deployment berikutnya.
6. Tambahkan domain deployment ke **Supabase Auth → URL Configuration** sebagai Site URL dan redirect URL. Sertakan domain Production serta domain Preview yang dipakai untuk uji login.
7. Uji login, logout, role/operator/wasit, RLS, pembuatan akun wasit (jika memakai service role), penugasan court, skor realtime, dan halaman display tanpa autentikasi pada deployment Preview sebelum mempromosikannya ke Production.

## Deploy dari CLI (opsional)

Pasang Vercel CLI, login, lalu dari root proyek jalankan `vercel` untuk Preview atau `vercel --prod` untuk Production. CLI memerlukan akun Vercel yang sudah login. Environment variable tetap dikelola melalui Vercel Project Settings atau CLI.

## Verifikasi lokal sebelum deploy

```powershell
npm ci
npm run lint
npm run build
```

Vercel memakai build Next.js penuh, sehingga route server, Server Actions, Supabase Auth, dan Realtime tetap berjalan. Jangan mengaktifkan static export untuk aplikasi ini.
