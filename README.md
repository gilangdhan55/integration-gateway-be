# Integration Gateway BE

API Express dan TypeScript untuk pertukaran data produk, outlet, dan dokumen gudang melalui SQL Server dan SFTP. API menangani purchase order (PO), delivery order (DO), stock transfer order (STO), dan advance shipping notice (ASN).

## Menjalankan di komputer lokal

Gunakan Node.js 24 dan pnpm 12.6.0. Siapkan akses ke SQL Server dengan skema aplikasi dan server SFTP untuk pengembangan.

Jalankan di PowerShell dari direktori proyek yang baru dikloning.

```powershell
pnpm install --frozen-lockfile
Copy-Item .env.example .env.development
pnpm generate:crypto
```

Edit `.env.development` sebelum menjalankan server.

- Masukkan hasil `pnpm generate:crypto` ke `JWT_ACCESS_SECRET`.
- Isi `DB_*` sesuai koneksi SQL Server dan database SAP. Periksa nama tabel bawaan di `src/config/env.ts`. Aktifkan dan isi `TB_*` bila nama tabel berbeda.
- Isi `FTP_HOST`, `FTP_PORT`, `FTP_USER`, dan `FTP_PASS`. Aplikasi berhenti jika koneksi SFTP awal gagal.
- Atur `LOCAL_INBOX_*` dan `FTP_INBOX_*` sesuai direktori lokal dan tujuan SFTP untuk setiap jenis data.

Jalankan `pnpm dev`, lalu buka [status API](http://localhost:3212/health) atau [Swagger UI](http://localhost:3212/api/v1/docs/). Sesuaikan port jika nilai `PORT` berubah.

## Frontend

Salin hasil build frontend ke folder `front-end/` di root proyek, sejajar dengan `src/`. Folder ini diabaikan Git dan perlu disediakan saat deployment. Pastikan `front-end/index.html` dan `front-end/assets/` tersedia sebelum server dijalankan. Restart server setelah mengganti build agar kebijakan keamanan mengikuti skrip tema terbaru.

Buka `/` di port server Express. Saat halaman seperti `/dashboard` dimuat ulang, Express mengirim `index.html` agar router frontend dapat menampilkan halaman yang sesuai.

## Rute API

Semua rute berikut menggunakan awalan `/api/v1`.

| Rute | Fungsi |
| --- | --- |
| `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout` | Mengelola sesi pengguna |
| `/documents/:type` | Memuat dokumen berdasarkan jenis |
| `/po`, `/do`, `/sto`, `/asn` | Memproses dokumen per jenis |
| `/combine` | Memproses dokumen gabungan |

## Pemeliharaan dan produksi

- `pnpm type-check` memeriksa tipe TypeScript tanpa menghasilkan JavaScript.
- `pnpm swagger` memperbarui `swagger-output.json`. Sertakan file ini dalam commit karena router mengimpornya langsung. Periksa pengaturan host di `swagger.ts` sebelum mencoba endpoint melalui Swagger.
- Untuk produksi, siapkan `.env` dengan kredensial tersendiri, lalu jalankan `pnpm build` dan `pnpm start`. Jangan masukkan kredensial ke Git.
