# Chiron Firebase: deploy, redeploy, dan keamanan

Panduan untuk situs yang sudah berjalan di **Firebase Spark**.

- Situs: <https://chironitans.web.app>
- Firebase project: `chironitans`
- Firestore: `(default)`, region `asia-southeast2`
- Authentication: email link (passwordless)
- Billing: tidak terhubung; jangan upgrade ke Blaze jika ingin tetap tanpa billing.

## 1. Tech stack

| Bagian | Teknologi | Fungsi |
| --- | --- | --- |
| Frontend | HTML, CSS, JavaScript ES modules | Halaman login dan reader |
| Build frontend | Node.js, npm, esbuild | Membuat aset produksi di `dist/` |
| Materi | Python 3 + `scripts/build_course_content.py` | Mengumpulkan halaman yang diizinkan ke bundle privat JSONL |
| Login | Firebase Authentication, email link | Memverifikasi kepemilikan email |
| Data privat | Cloud Firestore + `firestore.rules` | Memberi akses baca hanya kepada email yang diizinkan |
| Hosting | Firebase Hosting | Menyajikan shell login dan aset publik |
| Syntax/diagram | Prism.js dan Mermaid | Render lokal kode dan diagram pada reader |
| Deploy/import CLI | `firebase-tools` | Deploy rules/Hosting dan memakai sesi Firebase CLI untuk import Firestore |

Versi paket dikunci di `package-lock.json`. Gunakan Node.js **24 LTS** dan npm. Python 3 diperlukan untuk membuat bundle materi. Java 21 hanya diperlukan untuk menjalankan tes Firestore Emulator.

Importer memakai sesi OAuth Firebase CLI yang sudah login; tidak memerlukan Google Cloud CLI, ADC, atau service-account key. Importer memanggil API internal `firebase-tools/lib/auth.js`, sehingga jalankan tes importer sebelum menaikkan versi `firebase-tools`.

## 2. Prasyarat dan konfigurasi

1. Login ke Firebase CLI menggunakan akun pengelola project `dhikadityre.dev@gmail.com`.
2. Pastikan akun tersebut memiliki permission untuk deploy Hosting, mengubah Firestore Rules, dan menulis dokumen Firestore.
3. Di Firebase Console, pastikan Authentication menggunakan **Email/Password** dengan **Email link (passwordless sign-in)** aktif.
4. Di Authentication → Settings → Authorized domains, pastikan `chironitans.web.app` tersedia. Domain itu sudah terdaftar pada konfigurasi saat panduan ini dibuat.
5. Pertahankan project di Spark dan jangan hubungkan billing account.

Login dan cek akun dari Terminal:

```sh
cd /path/ke/workspace/Chiron/firebase-site
npm ci
npx firebase-tools login:list
```

Jika akun pengelola belum muncul:

```sh
npx firebase-tools login
npx firebase-tools login:list
```

`firebase-config.json` berisi konfigurasi web Firebase yang memang dikirim ke browser. Nilai `apiKey` di file itu **bukan password atau service-account key**. Jangan pernah memasukkan private key/service-account JSON ke frontend, `dist/`, atau repository.

## 3. Deploy pertama atau provisioning ulang

Resource project saat ini sudah dibuat. Jangan membuat project baru untuk deploy rutin.

Repository ini sudah memiliki `firebase.json`, Rules, dan Hosting config. Jangan jalankan `firebase init` untuk deploy rutin karena dapat menimpa konfigurasi yang sudah ada.

Jika harus membangun ulang resource dari nol, gunakan project ID `chironitans`, buat web app Firebase, Firestore database `(default)` di `asia-southeast2`, Hosting site `chironitans`, lalu aktifkan email link di Authentication. Isi `firebase-site/firebase-config.json` hanya dari konfigurasi web app project tersebut; konfigurasi itu publik, bukan secret.

Dari folder `firebase-site/`:

### 3.1 Deploy aturan database dahulu

```sh
npx firebase-tools deploy --only firestore:rules --project chironitans
```

Jangan import materi sebelum Rules produksi terpasang. Rules mencegah klien anonim atau email lain membaca dokumen.

### 3.2 Import materi privat

Jalankan hanya saat materi baru atau berubah. Bundle disimpan sementara di luar `dist/` dan dihapus saat shell selesai:

```sh
tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT
python3 scripts/build_course_content.py --output "$tmpdir/course.jsonl"
FIREBASE_PROJECT_ID=chironitans node scripts/import_firestore.mjs "$tmpdir/course.jsonl"
```

Builder saat ini memilih halaman HTML yang dapat dijangkau dan sumber teks yang tercantum di `source-files.json`. Jangan menyalin bundle JSONL ke `dist/` atau Hosting. Importer memvalidasi seluruh bundle sebelum menulis, membatasi ukuran batch, lalu menerbitkan manifest rute setelah dokumen konten berhasil dikirim.

### 3.3 Build dan deploy Hosting

```sh
npm run build
npx firebase-tools deploy --only hosting --project chironitans
```

Perintah deploy menjalankan `npm run verify:production` otomatis. Pemeriksaan ini menolak build emulator, project demo, atau output tanpa marker produksi.

## 4. Prosedur redeploy

Pilih hanya langkah yang sesuai dengan perubahan:

| Perubahan | Langkah |
| --- | --- |
| HTML/CSS/JavaScript aplikasi atau konfigurasi web | `npm run build`, lalu deploy Hosting |
| Rules Firestore | Jalankan tes Rules, lalu deploy `--only firestore:rules` |
| Daftar email yang boleh masuk | Ubah **keduanya**: `src/auth.js` dan `firestore.rules`; tes, deploy Rules, build, lalu deploy Hosting |
| Konten kursus | Jalankan ulang langkah impor pada §3.2. Konten Firestore tidak memerlukan deploy Hosting jika shell aplikasinya tidak berubah |
| Provider email-link atau authorized domain | Ubah di Firebase Console; bukan di Hosting deploy |
| Firebase project/config | Perbarui konfigurasi web app yang sesuai, build, lalu deploy Hosting dan cek ulang Rules/domain |

Perintah redeploy Hosting:

```sh
npm run build
npx firebase-tools deploy --only hosting --project chironitans
```

Perintah redeploy Rules:

```sh
npx firebase-tools deploy --only firestore:rules --project chironitans
```

Tes yang relevan sebelum deploy:

```sh
npm run test:client
npm run test:importer
npm run test:deploy-guard
```

Tes Rules:

```sh
JAVA_HOME="$(brew --prefix openjdk@21)/libexec/openjdk.jdk/Contents/Home" PATH="$(brew --prefix openjdk@21)/bin:$PATH" npm run test:rules
```

Tes Rules memakai Firestore Emulator dan Java 21. Build emulator menimpa `dist/`; jangan deploy setelah menjalankan `npm run build:emulator`. Jika itu terjadi, pulihkan output produksi dengan `npm run build` terlebih dahulu. Predeploy guard tetap harus berhasil.

### Jika mengubah atau menghapus konten

Importer melakukan `set` untuk dokumen di bundle baru; importer **tidak menghapus** dokumen lama yang tidak lagi tercantum. Jangan menganggap penghapusan file sumber otomatis menghapus salinan Firestore. Untuk penghapusan konten, lakukan pembersihan dokumen Firestore secara terencana dan verifikasi kembali manifest/rute sebelum deploy.

## 5. Model keamanan dan batas akses

### Yang bisa dilihat orang luar

Firebase Hosting adalah hosting statis publik. Siapa pun yang membuka URL dapat menerima HTML halaman login, JavaScript frontend, konfigurasi Firebase web, dan aset publik. URL rute juga akan mengembalikan shell aplikasi karena aturan rewrite Hosting mengarahkannya ke `index.html`.

**Jadi: tanpa login, orang luar tetap dapat membuka halaman login.** Mereka tidak seharusnya dapat membaca materi kursus.

### Yang melindungi materi

Ada dua lapisan aplikasi dan satu batas server-side:

1. `src/auth.js` hanya mengirim link masuk kepada tiga alamat yang disetujui.
2. Login memakai email link; pengguna harus membuktikan akses ke inbox alamat tersebut. Pengguna yang belum pernah memakai Firebase Auth tidak harus dibuat manual terlebih dahulu; akun dapat dibuat saat sign-in pertama yang berhasil.
3. Batas otorisasi sebenarnya adalah Firestore Rules. Rules mensyaratkan sesi Firebase Auth, `email_verified == true`, dan email tepat sama dengan salah satu berikut:
   - `dhikadityre.dev@gmail.com`
   - `dhikaaditya1@gmail.com`
   - `developer@samir.co.id`

Rules hanya mengizinkan `get` dokumen di `courseManifest` dan `courseContent`. `list` dan penulisan dari klien ditolak. Rules tetap berlaku meski seseorang melewati UI atau mengubah JavaScript di browser. Daftar pada frontend bukan secret dan bukan pengganti Rules.

Allowlist pada frontend adalah pemeriksaan UI, bukan pembatasan server-side untuk pembuatan akun Firebase Auth. Seseorang yang sengaja memanggil Firebase Auth API langsung mungkin tetap dapat membuat akun Auth untuk email lain; akun tersebut tetap tidak dapat membaca dokumen kursus karena Firestore Rules. Jaminan di setup ini adalah perlindungan **data kursus**, bukan pencegahan semua akun Auth di project.

Materi berada di Firestore, bukan di folder Hosting `dist/`. Reader HTML ditampilkan di iframe sandbox tanpa `allow-same-origin`; token autentikasi tidak diteruskan ke dokumen kursus. Anotasi/marker disimpan lokal di browser, bukan disinkronkan ke Firestore.

Hosting juga mengirim `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, dan CSP `frame-ancestors 'none'`. Ini mengurangi risiko MIME confusion/referrer leakage/clickjacking; bukan mekanisme login.

Verifikasi produksi terakhir: halaman publik menampilkan shell login; pembacaan Firestore tanpa login mendapat `403 PERMISSION_DENIED`. Tes Emulator juga mencakup email yang diizinkan, email yang tidak diizinkan, pengguna anonim/tidak terverifikasi, list, dan write.

### Batas jaminan

- Ini **bukan** proteksi edge untuk halaman HTML. Jika syaratnya URL harus menolak koneksi sebelum menampilkan halaman login, Firebase Hosting statis saja tidak memenuhi syarat itu; perlu lapisan edge seperti Cloudflare Access atau server yang memvalidasi sesi.
- Keamanan tidak bisa dijamin 100%. Pemilik/editor project tetap dapat mengubah Rules atau membaca data melalui hak IAM. Amankan akun Google pengelola dengan MFA/passkey, jangan berbagi kredensial, dan batasi siapa yang mendapat akses Console.
- Firebase web config dan daftar email di JavaScript dapat dilihat publik. Itu wajar; jangan menyimpan secret di sana. Keamanan konten bergantung pada Authentication dan Firestore Rules.
- Spark tidak memiliki tagihan terhubung pada konfigurasi saat ini, tetapi kuota gratis dapat membatasi layanan. Periksa penggunaan dan jangan memilih upgrade Blaze jika tidak menghendaki billing.

## 6. Pemeriksaan manual setelah deploy

1. Buka `https://chironitans.web.app` di jendela privat. Tanpa sesi, yang terlihat seharusnya hanya halaman login.
2. Masukkan satu email allowlist dan gunakan link yang diterima untuk login.
3. Pastikan materi tampil setelah login.
4. Coba email di luar allowlist; UI harus menolak sebelum mengirim link. Akses langsung ke Firestore tetap harus ditolak Rules.
5. Setelah mengubah allowlist atau Rules, ulangi tes Emulator dan deploy kedua sisi yang berubah.

## Referensi resmi

- [Firebase CLI](https://firebase.google.com/docs/cli)
- [Firebase Hosting](https://firebase.google.com/docs/hosting)
- [Email link authentication](https://firebase.google.com/docs/auth/web/email-link-auth)
- [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/get-started)
- [Firebase pricing plans](https://firebase.google.com/pricing)
