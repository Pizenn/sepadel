# Scoring System

## Status sekarang

Sistem pencatatan skor belum diimplementasikan. Source hanya membaca sebagian kolom `matches` seperti round, nomor match, status, court, dan `winner_team`. Tidak ditemukan alur input skor, validasi aturan pertandingan, kalkulasi pemenang, standings, atau real-time score update.

Branding Studio menyediakan elemen visual scoreboard dan angka skor sebagai placeholder desain. Angka tersebut bukan data pertandingan. Live Display juga menyatakan skor dan data court belum tersambung.

## Keputusan yang harus ditetapkan sebelum implementasi

- Format pertandingan dan jumlah set.
- Sistem game (misalnya advantage atau golden point), tie-break, dan kondisi penentuan set/match.
- Format skor yang disimpan serta validasi perubahan dan koreksi.
- Hak input/konfirmasi skor referee dan operator.
- Dampak hasil terhadap standings/bracket dan aturan walkover/retirement.
- Kebutuhan audit trail, sinkronisasi realtime, serta perilaku saat koneksi terputus.

Jangan menyimpulkan aturan olahraga atau membuat perubahan schema dari elemen UI semata. Putuskan kebutuhan dengan pemilik produk/kompetisi lalu dokumentasikan sebelum implementasi.
