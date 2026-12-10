# Development Roadmap

Urutan berikut adalah rekomendasi handoff berdasarkan gap dalam source. Prioritas dan scope produk perlu dikonfirmasi oleh pemilik proyek.

1. **Bootstrap developer** — siapkan repository Git, tetapkan project Supabase pengembangan yang disetujui, dokumentasikan schema/RLS otoritatif, dan verifikasi login serta query dasar.
2. **Operasi dasar turnamen** — implementasikan CRUD courts, roster/referee, players, teams, serta membership/permission sesuai kebutuhan produk.
3. **Pertandingan dan scoring** — tetapkan aturan pertandingan, skema penyimpanan yang direview, input skor berizin, hasil/audit, lalu standings dan bracket.
4. **Branding Studio** — simpan konfigurasi per tournament, upload aset ke storage, validasi kepemilikan/akses, dan dukung pemuatan konfigurasi lintas sesi.
5. **Live Display** — hubungkan pertandingan/court aktif dan skor, definisikan mode layar publik, dan evaluasi kebutuhan Supabase Realtime.
6. **Rilis** — tambahkan test untuk authorization dan alur kritis, lint/build di CI, serta konfigurasi environment hosting dan prosedur rollback.

Sebelum coding database, developer baru perlu menerima akses aman ke repository dan environment dev secara terpisah, lalu membandingkan kode dengan schema dan RLS sebenarnya. Hindari kredensial melalui chat atau commit.
