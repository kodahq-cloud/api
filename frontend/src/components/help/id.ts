import { HelpLocaleFactory } from './types';

export const id: HelpLocaleFactory = (mod) => ({
  ui: {
    title: 'Dokumentasi & Bantuan Koda API',
    subtitle: 'Panduan, shortcut, dan tips untuk pengujian API di Koda API',
    searchPlaceholder: 'Cari topik bantuan...',
    escToClose: 'ESC untuk menutup',
    fullscreen: 'Layar Penuh',
    exitFullscreen: 'Keluar Layar Penuh',
    close: 'Tutup Bantuan (Esc)',
    clearSearch: 'Hapus pencarian bantuan',
    results: (n) => `Menampilkan ${n} hasil untuk`,
    noResults: 'Tidak ada topik bantuan yang cocok',
    noResultsHint: 'Coba kata kunci lain seperti REST, GraphQL, environment, cURL, atau shortcut.',
  },
  tabs: {
    quickstart: 'Mulai Cepat',
    protocols: 'Protokol & Request',
    environments: 'Environment & Variabel',
    scripting: 'Pre-test & Tests',
    mock: 'Mock Server',
    importexport: 'Import & Export',
    shortcuts: 'Shortcut Keyboard',
    faq: 'FAQ & Tips',
  },
  topics: {
    'qs-overview': {
      title: 'Memulai dengan Koda API',
      summary:
        'Koda API adalah aplikasi untuk mengembangkan, membuat mock, dan menguji API REST, GraphQL, gRPC, dan WebSocket dalam satu tempat.',
      bullets: [
        'Buat atau pilih Project dari Projects Overview untuk membuka API Request Workspace.',
        'Gunakan ikon di top bar untuk membuka Project Activity, Import & Export, dan Cookies. Request History, Save, dan Code Snippet ada di samping nama request.',
        `Tekan ${mod}+P kapan saja untuk membuka Command Palette dan langsung menuju request atau project mana pun.`,
      ],
    },
    'qs-guest': {
      title: 'Guest Mode vs Akun Login',
      summary:
        'Koda API bisa langsung dipakai dalam Guest Mode tanpa akun. Semua collection, request, environment, dan history disimpan secara lokal di SQLite.',
      bullets: [
        'Guest Mode berjalan sepenuhnya offline dan mendukung REST, GraphQL, gRPC, WebSocket, Environment, Cookies, dan Import/Export.',
        'Login dengan akun untuk mengaktifkan Cloud Sync, Team Workspace, Project Chat, dan undangan anggota.',
      ],
    },
    'qs-organize': {
      title: 'Mengatur Folder & Request',
      summary: 'Jaga collection API tetap rapi dengan folder bertingkat, urutan drag-and-drop, dan aksi multi-select.',
      bullets: [
        'Klik tombol + di sidebar atau klik kanan folder untuk membuat request REST, GraphQL, gRPC, atau WebSocket.',
        'Drag and drop request atau folder untuk mengubah urutan atau memindahkannya ke folder lain.',
        `Tahan ${mod} (atau Shift) untuk memilih beberapa item, lalu klik kanan untuk memindahkan atau menghapus sekaligus.`,
        `Perubahan yang belum disimpan ditandai titik kuning di tab. Tekan ${mod}+S untuk menyimpan.`,
      ],
    },
    'proto-rest': {
      title: 'Request REST / HTTP',
      summary:
        'Kirim request GET, POST, PUT, PATCH, DELETE, HEAD, dan OPTIONS dengan kontrol penuh atas query params, header, auth, dan body.',
      bullets: [
        'Params: Tambahkan query parameter URL secara interaktif; selalu sinkron dengan URL bar.',
        'Authorization: Mendukung Bearer Token, Basic Auth, API Key, dan OAuth/header kustom.',
        'Body: Mendukung JSON (dengan syntax highlighting & format otomatis), Form Data, URL-Encoded, XML, dan Raw text.',
        'Pre-test & Tests: Tulis JavaScript yang berjalan sebelum request dikirim dan assertion yang berjalan setelah response diterima.',
      ],
    },
    'proto-graphql': {
      title: 'Request GraphQL',
      summary: 'Tulis query dan mutation GraphQL beserta variabel JSON.',
      bullets: [
        'Buat request GraphQL dari menu + atau pemilih protokol di tab baru.',
        'Isi URL endpoint GraphQL, tulis query di editor Query, dan isi variabel di panel Variables (JSON).',
      ],
    },
    'proto-grpc': {
      title: 'Request gRPC',
      summary: 'Panggil layanan gRPC unary dengan payload JSON dan header metadata.',
      bullets: [
        'Atur host/port server gRPC (misalnya localhost:50051), lalu pilih atau muat service & method dari file .proto.',
        'Kirim pesan request dalam JSON dan periksa response serta status code gRPC.',
      ],
    },
    'proto-ws': {
      title: 'Koneksi WebSocket',
      summary: 'Hubungkan ke endpoint ws:// atau wss:// dan bertukar pesan secara real-time.',
      bullets: [
        'Klik Connect untuk membuka sesi WebSocket.',
        'Kirim pesan teks atau JSON dan pantau log pesan masuk/keluar secara real-time.',
      ],
    },
    'env-vars': {
      title: 'Menggunakan Environment & {{variabel}}',
      summary:
        'Buat variabel yang bisa dipakai ulang (seperti base_url, token, api_key) per environment, misalnya local, staging, atau production.',
      bullets: [
        'Pilih environment aktif dari dropdown di bagian atas Request Sidebar.',
        'Klik ikon tune di samping dropdown untuk membuat, mengubah, atau menghapus environment dan variabelnya.',
        'Gunakan variabel dengan kurung kurawal ganda: {{base_url}}/users.',
        'Arahkan kursor ke {{variabel}} di URL bar untuk melihat nilainya dari environment aktif.',
      ],
    },
    'env-cookies': {
      title: 'Manajemen Cookie Jar',
      summary: 'Lihat, tambah, ubah, atau hapus cookie yang tersimpan untuk request API Anda di berbagai domain.',
      bullets: [
        'Klik ikon Cookie di top bar untuk membuka Cookies Management.',
        'Cookie dari header Set-Cookie pada response otomatis disimpan dan dikirim pada request berikutnya yang cocok.',
      ],
    },
    'script-pretest': {
      title: 'Script Pre-test (sebelum request)',
      summary:
        'Pre-test menjalankan JavaScript tepat SEBELUM request dikirim. Gunakan untuk menyiapkan header, URL, body, dan variabel.',
      bullets: [
        'ka.request.url, ka.request.method, ka.request.body (membaca nilai saat ini)',
        'ka.request.setHeader(key, value) dan ka.request.headers.add / upsert / remove / get',
        'ka.request.setUrl(url) dan ka.request.setBody(stringAtauObject)',
        'ka.environment.get / set / has / unset / clear / toObject (ka.variables bekerja dengan cara yang sama)',
        'ka.sendRequest(...) untuk memanggil endpoint lain lebih dulu, misalnya untuk mengambil token (lihat "Memanggil endpoint lain").',
        'Output console.log / warn / error muncul di log script.',
        'setTimeout / setInterval / clearTimeout / clearInterval bisa dipakai. Script menunggu timer yang masih berjalan; interval yang tidak pernah di-clear berhenti di batas 30 detik.',
      ],
    },
    'script-tests': {
      title: 'Script Tests (setelah response)',
      summary:
        'Tests menjalankan JavaScript SETELAH response diterima. Gunakan untuk memeriksa response dan menyimpan nilai untuk request berikutnya.',
      bullets: [
        'ka.test("nama", function () { ... }) mendaftarkan satu pengecekan. Hasilnya muncul di panel Tests pada response.',
        'ka.response.code / status / statusText / responseTime / responseSize / headers',
        'ka.response.json() dan ka.response.text()',
        'ka.response.to.have.status(200) / header(nama, nilai?) / body(teks?) / jsonBody(key?)',
        'ka.environment.set("token", nilai) menyimpan nilai ke environment aktif untuk request berikutnya.',
        'ka.sendRequest(...) juga bisa dipakai di sini.',
      ],
    },
    'script-expect': {
      title: 'Assertion dengan ka.expect',
      summary: 'ka.expect(nilai) memeriksa nilai di dalam ka.test. Tambahkan .not untuk membalik pengecekan apa pun.',
      bullets: [
        'Kesamaan: .to.equal(x), .to.eql(x) (deep equal)',
        'Angka: .to.be.above(n) / below(n) / at.least(n) / at.most(n)',
        'Tipe: .to.be.a("string") / an("array"), .to.be.true / false / null / undefined / empty',
        'Isi: .to.include(x), .to.match(/regex/), .to.have.property(nama, nilai?), .to.have.nested.property("a.b", nilai?), .to.have.keys(...), .to.have.lengthOf(n)',
        'Tambahan: .to.be.ok, .to.be.oneOf([...]), .to.matchSchema(jsonSchema)',
        'Shortcut response: ka.expect(ka.response).to.have.status(200) / header(nama, nilai?)',
      ],
    },
    'script-sendrequest': {
      title: 'Memanggil endpoint lain (ka.sendRequest)',
      summary:
        'ka.sendRequest mengirim request HTTP lain dari script Pre-test atau Tests, lewat HTTP client native yang sama dengan request biasa.',
      bullets: [
        'Berikan string URL untuk GET, atau object: { url, method, header, body }.',
        'header bisa berupa object { "Key": "value" } atau list [{ key, value }].',
        'body bisa berupa string, { mode: "raw", raw: "..." }, atau { mode: "urlencoded", urlencoded: [{ key, value }] }.',
        '{{variabel}} di URL, header, dan body diisi dari environment aktif.',
        'Gunakan await untuk mendapatkan response, atau berikan fungsi callback (err, res) seperti di Postman.',
        'Response berisi code, status, statusText, headers, responseTime, responseSize, json(), dan text().',
        'Batas: 20 panggilan sendRequest per script, dan 30 detik per script termasuk request-nya.',
        'Script berjalan di sandbox terisolasi (QuickJS). Script tidak bisa mengakses aplikasi, file, localStorage, fetch, atau DOM. Batas: 30 detik dan memori 32 MB per script.',
      ],
    },
    'script-utils': {
      title: 'Helper crypto & kompatibilitas Postman',
      summary: 'Helper bawaan untuk signature dan ID, serta cara script Postman ditangani.',
      bullets: [
        'ka.crypto.uuid(), ka.crypto.sha256(teks), ka.crypto.hmacSha256(pesan, key), ka.crypto.md5(teks)',
        'ka.crypto.base64Encode(teks) / base64Decode(teks)',
        'CryptoJS.SHA256 / HmacSHA256 / MD5 (panggil .toString()), CryptoJS.enc.Base64.stringify / parse',
        'Script hanya memakai prefix ka. Script Postman (pm.) diubah menjadi ka. saat import, dan kembali menjadi pm. saat export ke Postman.',
        'Mendukung ka.globals & ka.collectionVariables (get/set/has/unset/clear/toObject), ka.response.cookies (get/has/toObject), dan ka.execution.setNextRequest(nama).',
        'Belum tersedia: require() / library eksternal.',
      ],
    },
    'mock-setup': {
      title: 'Mengatur mock response per request',
      summary: 'Setiap request bisa punya beberapa mock response, misalnya 200, 400, dan 500. Mock server hanya melayani request yang punya minimal satu.',
      bullets: [
        'Klik kanan request REST atau GraphQL di sidebar, lalu pilih "Atur Mock Response".',
        'Tambahkan response dari preset (200, 201, 400, 401, 404, 500, ...), lalu atur status code, header, body, dan delay jika perlu.',
        'Urutan daftar adalah prioritas. Gunakan tombol panah untuk menaikkan atau menurunkan; response aktif paling atas yang dikirim.',
        'Nonaktifkan response untuk menyimpannya tanpa dikirim. Mock disimpan bersama request dan ikut tersinkron seperti data request lain.',
      ],
    },
    'mock-server': {
      title: 'Menjalankan mock server lokal',
      summary: 'Buka Mock Server dari ikon dns di top bar, pilih port, lalu tekan Start Server.',
      bullets: [
        'Daftar berisi semua request yang punya mock response. Klik salah satu baris untuk langsung mengedit mock-nya.',
        'Path dicocokkan tanpa {{variabel}} seperti {{base_url}}, query string, dan host. Segmen :id cocok dengan nilai apa pun.',
        'Kirim X-Koda-Mock-Status: 400 atau X-Koda-Mock-Name: <nama> untuk mendapatkan response tertentu, bukan yang prioritas tertinggi.',
        'Perubahan langsung berlaku saat server berjalan. Request tanpa mock mengembalikan 404.',
      ],
    },
    'ie-import': {
      title: 'Import Collection Postman & cURL',
      summary: 'Pindahkan collection atau perintah yang sudah ada ke Koda API dalam hitungan detik.',
      bullets: [
        'Klik ikon Import & Export di top bar.',
        'Import Postman Collection (JSON v2.1) untuk membawa folder, request, header, body, dan script.',
        'Tempel perintah cURL di Import cURL untuk otomatis mengubahnya menjadi request Koda API.',
      ],
    },
    'ie-export': {
      title: 'Export & Generate Code',
      summary: 'Bagikan collection atau buat snippet kode client siap pakai dari request mana pun.',
      bullets: [
        'Gunakan Export Collection di panel Import & Export untuk mengekspor collection project.',
        'Di dalam request, klik ikon code di samping nama request untuk menyalin snippet cURL, Go, JavaScript (Fetch/Axios), Python, dan lainnya.',
      ],
    },
    'faq-shortcuts': {
      title: 'Shortcut Keyboard Penting',
      summary: 'Percepat alur kerja pengujian API harian Anda dengan shortcut bawaan.',
    },
    'faq-local-api': {
      title: 'Menguji Localhost & API Privat',
      summary:
        'Koda API menjalankan request langsung dari runtime desktop native, sehingga tidak ada batasan CORS seperti di browser.',
      bullets: [
        'Anda bisa memanggil http://localhost:8080, IP LAN internal, atau layanan self-hosted tanpa error CORS.',
        'Jika request gagal terhubung, pastikan server tujuan sedang berjalan dan periksa {{base_url}} di environment aktif.',
      ],
    },
    'faq-layout': {
      title: 'Mengatur Layout & Tema Workspace',
      summary: 'Sesuaikan panel, lebar sidebar, dan tema warna dengan layar Anda.',
      bullets: [
        'Klik ikon Splitscreen di rail kiri untuk beralih antara panel request/response berdampingan atau atas/bawah.',
        'Geser pembatas antara panel Request dan Response (klik dua kali untuk reset).',
        'Klik ikon Collapse Sidebar di rail kiri untuk memperluas area editor.',
        `Tekan ${mod}+Shift+L kapan saja untuk beralih tema Gelap / Terang.`,
      ],
    },
  },
  shortcuts: {
    send: 'Kirim / jalankan request aktif',
    save: 'Simpan perubahan request aktif',
    palette: 'Buka Command Palette (cari project & request)',
    duplicate: 'Duplikat request atau folder yang dipilih',
    rename: 'Ganti nama request atau folder yang dipilih',
    delete: 'Hapus request atau folder yang dipilih',
    theme: 'Ganti tema Gelap / Terang',
    escape: 'Tutup modal, dropdown, atau rename yang sedang aktif',
  },
});
