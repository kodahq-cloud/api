# Panduan Rebranding & Desain: Koda API

Dokumen spesifikasi teknis dan visual untuk implementasi desain **Koda API** (sebelumnya *pihub*) di bawah ekosistem payung **Koda** (`kodahq.cloud`).

---

## 1. Ringkasan Rebranding

| Atribut | Sebelum (Legacy) | Sesudah (Rebranded) |
| :--- | :--- | :--- |
| **Nama Produk** | pihub | **Koda API** |
| **Entitas Induk** | - | **Koda** (`kodahq.cloud`) |
| **Posisi Produk** | API Testing Client (ala Postman) | *Unified API Development, Mocking & Testing Suite* |
| **Domain Akses** | `pihub.local` / `pihub.dev` | `api.kodahq.cloud` |
| **CLI Command** | `pihub run ...` | `koda api test ...` / `koda api send ...` |
| **Tone of Voice** | Eksploratif, kasual | Cepat, tangguh, presisi, ramah otomasi (*CI/CD ready*) |

---

## 2. Palet Warna (Color System)

Koda API mengadopsi tema gelap (*dark theme*) khas ekosistem Koda dengan aksen **Vibrant Violet / Neon Purple** yang melambangkan kecepatan request/response, pertukaran payload data, dan orkestrasi integrasi sistem.

### 2.1 Warna Utama (Brand & Accent)
* **Primary Accent (API Violet):** `#A855F7`
  * Digunakan untuk: Tombol aksi utama (Send Request), tab aktif, icon merek, outline interaktif, dan status header.
* **Accent Hover:** `#9333EA`
* **Accent Subtle / Tint:** `rgba(168, 85, 247, 0.12)`
* **Accent Border Ring:** `rgba(168, 85, 247, 0.35)`

### 2.2 Skema Netral (Background, Panels & Borders)
* **Canvas Base (Window Background):** `#0A0F1D`
* **Surface Elevation 1 (Sidebar Collections & Top Bar):** `#111827`
* **Surface Elevation 2 (Request Builder, Response Panel, Modals):** `#1A2234`
* **Border Default:** `#242E42`
* **Border Focus / Tab Active Border:** `#374151`

### 2.3 Tipografi & Teks
* **Text Primary (High Contrast):** `#F9FAFB`
* **Text Secondary (Headers, Keys, Env Variables):** `#9CA3AF`
* **Text Muted (Placeholders, Helper Notes):** `#6B7280`

### 2.4 Token HTTP Method & Status Badges
Warna indikator method HTTP distandarkan secara kontras agar mudah dibedakan saat skimming daftar endpoint:

| HTTP Method | Hex Color | Background Tint |
| :--- | :--- | :--- |
| **GET** | `#10B981` (Emerald) | `rgba(16, 185, 129, 0.15)` |
| **POST** | `#F59E0B` (Amber) | `rgba(245, 158, 11, 0.15)` |
| **PUT** | `#3B82F6` (Blue) | `rgba(59, 130, 246, 0.15)` |
| **PATCH** | `#8B5CF6` (Purple) | `rgba(139, 92, 246, 0.15)` |
| **DELETE** | `#EF4444` (Red) | `rgba(239, 68, 68, 0.15)` |
| **OPTIONS / HEAD** | `#6B7280` (Gray) | `rgba(107, 114, 128, 0.15)` |

**Status Response Code:**
* **$2\text{xx}$ Success:** `#10B981`
* **$3\text{xx}$ Redirection:** `#38BDF8`
* **$4\text{xx}$ Client Error:** `#F59E0B`
* **$5\text{xx}$ Server Error:** `#EF4444`

---

## 3. Tipografi (Typography)

Mengikuti panduan master Koda, terdapat pembagian fungsi yang tegas antara font tampilan antarmuka dan font data kode.

### 3.1 Font Family
```css
/* UI, Navigasi, Form Inputs, Koleksi Tree */
--font-ui: "Inter", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;

/* JSON/XML Body Editor, Headers Table, Auth Tokens, Script Sandbox */
--font-mono: "JetBrains Mono", "Fira Code", monospace;
```

### 3.2 Penerapan Font & Ukuran

| Elemen UI | Font Family | Size | Weight | Tracking |
| :--- | :--- | :--- | :--- | :--- |
| **URL Input Bar** | `--font-mono` | `14px` | `500` (Medium) | Normal |
| **HTTP Method Badge** | `--font-ui` | `12px` | `700` (Bold) | `+0.04em` |
| **Collection Folder Item**| `--font-ui` | `13px` | `500` (Medium) | Normal |
| **JSON Payload Editor** | `--font-mono` | `13px` | `400` / `500` | Normal |
| **Response Time & Size** | `--font-mono` | `12px` | `500` (Medium) | Normal |
| **Tab Titles (Params, Auth, Body)** | `--font-ui` | `13px` | `600` (SemiBold) | Normal |

---

## 4. Logo & Aset Grafis (Visual Assets)

### 4.1 Konstruksi Simbol Logo
* **Simbol Utama:** Dua panah transfer melengkung bolak-balik (`⇄` atau alur node siklus) yang membentuk pola request dan response yang terhubung dengan dua endpoint node.
* **Bentuk Bingkai:** *Squircle* (kotak sudut tumpul radius 22%) dengan latar `#0A0F1D` dan garis batas tipis `#242E42`.
* **Aksen Warna:** Gradasi halus dari `#A855F7` (Vibrant Purple) ke `#C084FC` (Light Lilac).
* **Clear Space:** Jarak aman minimal di sekeliling logo setara dengan $0.5 \times$ tinggi logo.

### 4.2 Wordmark Format
```text
[ ⇄ Icon ]  Koda API
```
* **"Koda"**: Warna `#FFFFFF`, Font Inter SemiBold (`600`).
* **"API"**: Warna `#A855F7`, Font Inter Bold (`700`).

---

## 5. Komponen UI & Styling Spesifik

### 5.1 Tombol Eksekusi (Send Request CTA)
```css
.btn-send-request {
  background-color: #A855F7;
  color: #FFFFFF;
  font-family: var(--font-ui);
  font-size: 13px;
  font-weight: 600;
  border-radius: 6px;
  padding: 8px 20px;
  border: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.btn-send-request:hover {
  background-color: #9333EA;
  box-shadow: 0 0 14px rgba(168, 85, 247, 0.4);
}
```

### 5.2 HTTP Method Badge Component
```html
<span class="method-badge method-post">POST</span>
<span class="method-badge method-get">GET</span>
```

```css
.method-badge {
  font-family: var(--font-ui);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
  padding: 2px 6px;
  border-radius: 4px;
}

.method-badge.method-post {
  color: #F59E0B;
  background-color: rgba(245, 158, 11, 0.15);
}

.method-badge.method-get {
  color: #10B981;
  background-color: rgba(16, 185, 129, 0.15);
}
```

### 5.3 URL Address Bar Container
```css
.koda-api-url-bar {
  display: flex;
  align-items: center;
  background-color: #111827;
  border: 1px solid #242E42;
  border-radius: 8px;
  padding: 4px 6px;
  gap: 8px;
}

.koda-api-url-bar:focus-within {
  border-color: #A855F7;
  box-shadow: 0 0 0 1px #A855F7;
}
```

---

## 6. Checklist Migrasi dari `pihub` ke `Koda API`

- [ ] Ganti seluruh nama produk dari `"pihub"` ke `"Koda API"` pada `package.json`, binary builds, title bar, dan tab browser.
- [ ] Arahkan endpoint sync/cloud runner dari `pihub.*` ke `api.kodahq.cloud`.
- [ ] Ganti file aset (`favicon.ico`, `logo.svg`, installer banners, collection template badge).
- [ ] Terapkan aksen warna ungu `#A855F7` untuk tombol **Send**, tab aktif, dan status runner.
- [ ] Update integrasi CLI dari `pihub run <collection>` menjadi `koda api test <collection>`.
- [ ] Perbarui dokumentasi ekspor/impor (Postman collection, OpenAPI/Swagger) di portal `docs.kodahq.cloud`.