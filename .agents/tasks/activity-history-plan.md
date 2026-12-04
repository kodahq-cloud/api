# Plan: Activity History per Project

Mencatat setiap create/update/delete pada request, folder, dan environment di sebuah project. History disimpan di SQLite (client) dan PostgreSQL (server), dan bisa dilihat semua anggota project.

Repo yang terlibat:

| Repo | Path | Isi perubahan |
|---|---|---|
| Proto | `/home/tss/project/api-proto` | Message dan RPC baru, event type baru |
| Server | `/home/tss/project/koda-api-server` | Tabel PostgreSQL, handler Push/Pull, job purge, event |
| Client | `/home/tss/project/koda-api` | Tabel SQLite, pencatatan, sync, purge, UI |

## 1. Keputusan

| Topik | Keputusan |
|---|---|
| Penyimpanan | SQLite dan PostgreSQL |
| Retensi | Pro 60 hari, Free 7 hari (termasuk mode guest), berlaku di kedua database |
| Downgrade Pro → Free | History di atas 7 hari langsung dihapus permanen |
| Pro expired | Tidak ada downgrade otomatis dan tidak ada member yang dihapus. Workspace menjadi read-only sejak `subscription_end_at` lewat sampai dibayar lagi: tidak bisa edit dan tidak bisa run request. Tipe tetap `pro`, jadi retensi tetap 60 hari. Lihat bagian 12 |
| Reorder (hanya `sort` berubah) | Tidak dicatat. Pindah folder tetap dicatat |
| Update env dari script pre-request/test | Tetap dicatat |
| Detail update | Field yang berubah beserta nilai lama dan nilai baru (lihat bagian 3) |
| Nilai rahasia | Disamarkan sebelum disimpan, misalnya `Bearer ab…yz`. Berlaku untuk header sensitif, isi auth, nilai env, dan param sensitif |
| Batas ukuran detail | Teks di atas 2 KB disimpan sebagai diff, satu entri maksimal 64 KB |
| Saat expired | Chat diblokir. Semua pengaturan project dan workspace diblokir. Downgrade manual ke Free, hapus member, dan cabut undangan tetap boleh |
| Save berulang | Semua dicatat. Save tanpa perubahan dilewati |
| Live update ke anggota tim | Ya, lewat event baru di `EventService` |
| Clear history | Tidak ada. History dipakai bersama tim |

## 2. Alur

Nama, config, dan isi env dienkripsi end-to-end dengan DEK workspace. Server tidak bisa membaca isinya, jadi entri dibuat di client.

1. Client membuat entri saat Save/Delete, lalu menyimpannya ke SQLite dengan `entity_name` dan `details` terenkripsi DEK. `synced_at` dibiarkan kosong.
2. Client mengirim entri yang belum terkirim ke server lewat `PushProjectActivities` secara batch. Kalau offline, entri menunggu di SQLite.
3. Server mengecek akses project, lalu mengisi `workspace_id` dari project dan `actor_id`/`actor_name` dari token. Nilai dari client untuk field ini diabaikan. Server menyimpan entri dengan `ON CONFLICT (id) DO NOTHING`, lalu publish event `EVENT_TYPE_PROJECT_ACTIVITY`.
4. Client lain menerima event itu, menarik history project tersebut lewat `PullProjectActivities`, menyimpannya ke SQLite, lalu memberi tahu frontend.

## 3. Format entri

**`entity_type`**: `request` | `folder` | `environment` | `collection` (untuk import)

**`action`**: `created` | `updated` | `deleted` | `imported`

Rename dan pindah folder adalah `updated`. Bedanya ada di `details.changes`, dan UI memilih kalimat berdasarkan isinya.

**`details`** (JSON, dienkripsi DEK). Untuk `updated`, isinya daftar perubahan beserta nilai lama dan baru:

```json
{
  "changes": [
    { "field": "name",   "old": "Login", "new": "Sign in" },
    { "field": "folder", "old": "Auth", "new": "Users" },
    { "field": "method", "old": "GET", "new": "POST" },
    { "field": "url",    "old": "{{base}}/login", "new": "{{base}}/v2/login" },
    { "field": "headers", "items": [
      { "op": "added",   "key": "X-Trace", "new": "1" },
      { "op": "removed", "key": "X-Old",   "old": "a" },
      { "op": "changed", "key": "Authorization", "old": "Bearer ey…Qk", "new": "Bearer ey…9w" },
      { "op": "changed", "key": "Accept", "old_enabled": true, "new_enabled": false }
    ]},
    { "field": "body", "old_type": "json", "new_type": "json", "diff": "@@ -1,3 +1,3 @@ ..." }
  ]
}
```

**Field dan bentuk nilainya**:

| Entity | Field | Bentuk |
|---|---|---|
| Folder | `name`, `folder` (parent) | `old`/`new`. Folder dicatat dengan namanya |
| Request | `name`, `folder`, `method`, `url`, `protocol` | `old`/`new` |
| Request | `params`, `path_params`, `headers` | `items` per key: `added`/`removed`/`changed`, termasuk perubahan nilai dan `enabled` |
| Request | `auth` | `old_type`/`new_type`, plus `items` per key dari `authData` |
| Request | `body`, `pre_request_script`, `test_script` | Teks pendek: `old`/`new`. Teks panjang: `diff` per baris (unified diff). Body juga mencatat `old_type`/`new_type` |
| Environment | `name`, `color` | `old`/`new` |
| Environment | `variables` | `items` per nama variabel: `added`/`removed`/`changed` dengan nilai lama dan baru |

**Isi untuk action lain**:

| Kasus | Isi |
|---|---|
| Folder dihapus | `deleted_folders`, `deleted_requests` (jumlah isi yang ikut terhapus) |
| Import | `folders`, `requests` (jumlah) |
| Created | Tidak ada detail nilai |

Pemetaan key config request (dari `buildSaveRequestPayload` di `frontend/src/pages/RequestView.tsx:81`):

- `authType` + `authData` + `auth` → `auth`
- `bodyType` + `bodyContent` + `body` → `body`
- `preRequestScript` → `pre_request_script`, `testScript` → `test_script`

Item list dicocokkan per key. Kalau ada key duplikat (misalnya dua header bernama sama), item dicocokkan per key dan urutan.

**Batas ukuran**:

- Teks lebih dari 2 KB disimpan sebagai diff, bukan nilai lama dan baru utuh.
- Satu entri maksimal 64 KB setelah dienkripsi. Kalau lebih, field terbesar diganti `{"field": "body", "truncated": true}`, dan UI hanya menampilkan "berubah".
- Push dikirim per batch dengan batas byte (di bawah batas pesan gRPC 4 MB), tidak hanya batas jumlah entri.

**Penyamaran nilai rahasia**. Penyamaran dilakukan di client setelah diff dihitung dari nilai asli, dan sebelum dienkripsi. Nilai asli tidak pernah masuk ke history.

Yang disamarkan:

- **Nilai env**: semua nilai variabel, apa pun namanya.
- **Auth**: semua nilai di `authData` (password, token, secret, nilai API key). Yang tidak disamarkan: tipe auth, username, nama key, lokasi key (header/query), grant type, dan URL.
- **Header, param, dan path param**: kalau namanya cocok dengan daftar ini (tanpa beda huruf besar/kecil): `authorization`, `proxy-authorization`, `cookie`, `set-cookie`, atau mengandung `token`, `secret`, `password`, `passwd`, `api-key`, `api_key`, `apikey`, `session`, `auth`.
- **Query string di URL**: nilai query yang namanya cocok dengan daftar yang sama.

Cara menyamarkan:

- Referensi variabel `{{...}}` tetap ditampilkan apa adanya.
- Untuk header `Authorization` dan `Proxy-Authorization`, kata skema di depan (`Bearer`, `Basic`, `Token`, dan sejenisnya) tetap ditampilkan.
- Sisa teks yang panjangnya 8 karakter atau lebih: 2 karakter pertama + `…` + 2 karakter terakhir. Contoh: `Bearer eyJhbGciOi...Qk` menjadi `Bearer ey…Qk`.
- Kurang dari 8 karakter menjadi `••••`. Nilai kosong tetap kosong.
- Kalau hasil samaran lama dan baru sama, perubahan tetap dicatat sebagai `changed`.

Body dan script tidak disamarkan.

**Aturan pencatatan**:

- Save dibandingkan dengan baris lama di SQLite. Baris lama tidak ada → `created`.
- Baris lama ada, dan yang berubah hanya `sort` atau tidak ada yang berubah → tidak dicatat.
- Delete: nama dan jumlah isi diambil sebelum dihapus.
- `BatchImportCollection` → satu entri `imported`.
- Duplicate folder tetap tercatat per item (konsekuensi "semua dicatat"): folder berisi 50 request menghasilkan 51 entri `created`.
- Entri hanya dicatat kalau penyimpanan lokal berhasil. Gagal mencatat cukup di-log, operasi utama tetap jalan.

## 4. Retensi

Batas: `pro` = 60 hari. Tipe lain (`free`, guest) = 7 hari. Dihitung dari `occurred_at`, yaitu waktu aksi terjadi di client.

**Server**:

- Pull selalu memfilter `occurred_at >= now() - batas`.
- Push mengubah `occurred_at` yang lebih dari waktu sekarang menjadi `now()`, dan menolak entri yang sudah melewati batas.
- Job purge harian mengikuti pola `StartWorkspaceCleaner` (`internal/service/workspace_cleaner.go`), dengan delete per batch:
  ```sql
  DELETE FROM project_activities pa USING workspaces w
  WHERE pa.workspace_id = w.id
    AND pa.occurred_at < now() - CASE WHEN w.type = 'pro' THEN interval '60 days' ELSE interval '7 days' END;
  ```
- `DowngradeWorkspace` langsung menjalankan purge untuk workspace tersebut setelah tipe berubah menjadi `free`.
- Pro yang expired tetap bertipe `pro`, jadi retensinya tetap 60 hari. Selama read-only tidak ada entri baru, dan entri lama terus terhapus setelah 60 hari.

**Client**:

- Query baca memfilter batas yang sama, memakai `workspaces.type` lokal (join `projects` → `workspaces`).
- Purge dijalankan saat aplikasi start, setelah sync workspace (karena tipe bisa berubah), dan setiap 24 jam.

## 5. Proto (`api-proto/koda-api/v1/`)

`project.proto`:

```proto
message ProjectActivity {
  string id = 1;            // UUID v7 dari client
  string project_id = 2;
  string workspace_id = 3;  // diisi server
  string entity_type = 4;
  string entity_id = 5;
  string action = 6;
  string entity_name = 7;   // terenkripsi DEK
  string details = 8;       // JSON terenkripsi DEK
  string actor_id = 9;      // diisi server
  string actor_name = 10;   // diisi server
  string occurred_at = 11;  // RFC3339
  string created_at = 12;   // diisi server, dipakai sebagai cursor pull
}

message PushProjectActivitiesRequest {
  string project_id = 1;
  repeated ProjectActivity activities = 2;   // maksimal 100 entri dan 2 MB per request
}
message PushProjectActivitiesResponse {
  repeated string accepted_ids = 1;
}

message PullProjectActivitiesRequest {
  string project_id = 1;
  string cursor = 2;   // kosong = dari awal batas retensi
  int32 limit = 3;     // default 200, maksimal 500
}
message PullProjectActivitiesResponse {
  repeated ProjectActivity activities = 1;
  string next_cursor = 2;
  bool has_more = 3;
}

// di service ProjectService
rpc PushProjectActivities(PushProjectActivitiesRequest) returns (PushProjectActivitiesResponse);
rpc PullProjectActivities(PullProjectActivitiesRequest) returns (PullProjectActivitiesResponse);
```

Cursor berisi `(created_at, id)` supaya baris dengan timestamp sama tidak terlewat.

`events.proto`: tambah `EVENT_TYPE_PROJECT_ACTIVITY = 13;`. `payload_json` hanya berisi `{"project_id": "..."}`. Event dikirim ke semua anggota workspace, termasuk yang tidak punya akses ke project itu, jadi isi entri tidak ikut dikirim. Client mengambil isinya lewat Pull, yang mengecek akses.

Setelah diubah: `make proto`, commit, dan push ke GitHub. Lalu `go get github.com/kodahq-cloud/proto@<commit>` di server dan client. Selama development bisa pakai `replace github.com/kodahq-cloud/proto => ../api-proto` di `go.mod`, dan dihapus sebelum commit.

## 6. Server (`koda-api-server`)

**Migration** `database/migration/2026090201_create_project_activities_table.{up,down}.sql`:

```sql
CREATE TABLE IF NOT EXISTS project_activities (
    id          UUID        PRIMARY KEY,
    workspace_id UUID       NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    project_id  UUID        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    entity_type VARCHAR(20) NOT NULL CHECK (entity_type IN ('request','folder','environment','collection')),
    entity_id   UUID,
    action      VARCHAR(20) NOT NULL CHECK (action IN ('created','updated','deleted','imported')),
    entity_name TEXT,
    details     TEXT,
    actor_id    UUID        NOT NULL REFERENCES users(id),
    actor_name  TEXT        NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_project_activities_project_created ON project_activities(project_id, created_at, id);
CREATE INDEX IF NOT EXISTS idx_project_activities_project_occurred ON project_activities(project_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_activities_workspace_occurred ON project_activities(workspace_id, occurred_at);
```

**Kode**:

- `internal/domain/project.go` (atau file baru `activity.go`): struct `ProjectActivity` dan konstanta.
- `internal/ports/project.go`: method baru di repository dan service.
- `internal/adapters/repository/postgres/project.go`:
  - `InsertProjectActivities` dengan `ON CONFLICT (id) DO NOTHING`
  - `ListProjectActivities(projectID, cutoff, cursor, limit)`
  - `PurgeExpiredProjectActivities(workspaceID opsional, batchSize)`
- `internal/service/project.go`:
  - Push dan Pull memakai `verifyProjectAccess`.
  - Validasi enum, `project_id` harus sama dengan request, `workspace_id` diambil dari project, dan aktor diambil dari token.
  - Tolak entri dengan `details` lebih dari 64 KB.
- `internal/service/activity_cleaner.go`: job purge harian. Dijalankan dari `cmd/api/main.go` seperti `StartWorkspaceCleaner`.
- `internal/service/workspace.go` `DowngradeWorkspace`: panggil purge untuk workspace itu setelah update berhasil.
- `internal/adapters/grpc/project_handler.go`: handler `PushProjectActivities` dan `PullProjectActivities`. Setelah push berhasil, publish `EVENT_TYPE_PROJECT_ACTIVITY` ke workspace ID milik project.
- Wire (`cmd/api/wire.go`, `wire_gen.go`) diubah hanya kalau ada dependency baru.

**Test**: repository (sqlmock, sesuai `repository_test.go`), service (akses ditolak, aktor dari token, entri kedaluwarsa ditolak, push ulang tidak duplikat, cursor pull), dan purge per tipe workspace.

## 7. Client backend (`koda-api`)

**Migration** `database/migration/2026090201_create_project_activities_table.{up,down}.sql`:

```sql
CREATE TABLE IF NOT EXISTS project_activities (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    action TEXT NOT NULL,
    entity_name TEXT,
    details TEXT,
    actor_id TEXT,
    actor_name TEXT,
    occurred_at TIMESTAMP NOT NULL,
    synced_at TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_project_activities_project_occurred ON project_activities(project_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_activities_unsynced ON project_activities(synced_at) WHERE synced_at IS NULL;
```

**Domain**: `internal/domain/activity.go` berisi `ProjectActivity`, `ActivityDetails`, dan konstanta.

**Repository**: method baru di `ProjectRepository`, ditulis di file baru `internal/infrastructure/database/activity.go`:

- `SaveProjectActivity`, `UpsertProjectActivities` (hasil pull)
- `GetProjectActivities(projectID, cutoff, limit, cursor)`
- `GetUnsyncedProjectActivities(limit)`, `MarkProjectActivitiesSynced(ids)`
- `PurgeExpiredProjectActivities(now)`
- `GetFolderByID`, `GetRequestByID`, `GetEnvironmentByID`
- `CountFolderDescendants(folderID)`

`DeleteProject` (`project.go:194`) ikut menghapus `project_activities`.

**gRPC client**:

- `internal/ports/auth.go` (`AuthClient`): `PushProjectActivities`, `PullProjectActivities`.
- `internal/infrastructure/server/grpc_client.go`: implementasi dan mapping pb ↔ domain.

**Service**: file baru `internal/service/activity.go`.

- `recordActivity`, dipanggil dari `SaveEnvironment`, `DeleteEnvironment`, `SaveFolder`, `DeleteFolder`, `SaveRequest`, `DeleteRequest`, dan `BatchImportCollection` di `auth.go`.
- Helper diff: `diffFolder`, `diffRequest` (parse config JSON, petakan ke field, diff per item untuk list, diff per baris untuk teks panjang), dan `diffEnvironment`. Data lama didekripsi dulu sebelum dibandingkan. Batas ukuran dan penyamaran di bagian 3 diterapkan di sini, lewat helper `maskSecret` dan `isSensitiveKey`.
- `pushActivities`: kirim entri yang belum terkirim, per batch (maksimal 100 entri dan 2 MB). Dipicu setelah pencatatan (dengan debounce sekitar 2 detik supaya duplicate folder terkirim sekaligus), dan ikut dalam `syncPendingMutations`. Tidak jalan di mode guest.
- `pullActivities(projectID)`: loop pull dengan cursor di `sync_latest` (key `pull_activities:<projectID>`), simpan ke SQLite, lalu emit `project:activity:<projectID>`.
- `GetProjectActivities(projectID, limit, cursor)`: baca dari SQLite, dekripsi, dan picu pull di background.
- Purge lokal saat start, setelah sync workspace, dan setiap 24 jam.
- Setiap entri baru juga emit `project:activity:<projectID>` ke frontend.

**Event stream** (`auth.go` sekitar baris 1640): event `EVENT_TYPE_PROJECT_ACTIVITY` ditangani terpisah. Client cukup menjalankan `pullActivities` untuk project tersebut, dan hanya kalau project itu ada di SQLite lokal. Event ini tidak memicu `syncWorkspace`. Tanpa pemisahan ini, setiap save akan memicu sync workspace penuh di semua client.

**API ke frontend**: `GetProjectActivities` di `ports.Auth`, `internal/adapters/wails/auth_handler.go`, dan `app.go`. Lalu `make bindings`.

**Test**:

- `internal/infrastructure/database/repositories_test.go`: simpan, urutan dan cursor, entri belum terkirim, mark synced, purge per tipe workspace, ikut terhapus saat project dihapus.
- `internal/service/auth_test.go`:
  - created vs updated, rename, pindah folder, sort-only dan no-op tidak dicatat
  - diff nilai lama/baru per field request, diff per item untuk headers/params/auth/variabel env (termasuk key duplikat dan `enabled`), diff per baris untuk body dan script panjang, pemotongan saat melebihi 64 KB
  - penyamaran: nilai env, isi auth, header/param/query sensitif, `{{var}}` dan skema `Bearer` tetap terlihat, nilai pendek menjadi `••••`, nilai asli tidak ada di `details`
  - delete menyimpan nama dan jumlah isi, import jadi satu entri
  - enkripsi `entity_name` dan `details`
  - push gagal tetap tersimpan lokal, mode guest tidak push
- Mock yang mengimplementasikan interface yang berubah perlu ditambah method baru: `mockProjectRepo`, mock `AuthClient`, dan mock `ports.Auth` di `auth_handler_test.go`.

## 8. Client frontend (`koda-api/frontend`)

- `src/types/request.ts`: `RailTabType` ditambah `'activity'`.
- `src/components/request_view/ActivityRail.tsx`: tombol baru (ikon `manage_history`).
- `src/components/request_view/ActivityRailPanel.tsx` baru, mengikuti pola `HistoryRailPanel.tsx`:
  - daftar dikelompokkan per hari, berisi inisial aktor, ikon tipe, dan waktu relatif;
  - kalimat dibentuk dari `action` + `entity_type` + `changes`, misalnya "Budi mengubah URL dan headers request 'Login'";
  - entri `updated` bisa dibuka untuk melihat nilai lama → baru per field, perubahan per item untuk headers/params/auth/variabel, dan tampilan diff untuk body dan script;
  - filter per tipe dan load more dengan cursor;
  - klik entri request/folder untuk membuka item kalau masih ada, entri env membuka modal environment;
  - subscribe `project:activity:<projectID>` lewat `EventsOn`.
- `src/pages/RequestView.tsx`: render panel untuk tab `activity`.
- i18n: `src/utils/i18n/{en,id,ja,zh}.ts` dan `types.ts`.
- Test vitest untuk panel: render kalimat per kasus, filter, dan load more.

## 9. Urutan kerja

1. Perbaikan tambahan (bagian 10). Kecil dan bisa dirilis sendiri.
2. Workspace expired read-only (bagian 12). Tidak butuh perubahan proto dan bisa dirilis sebelum activity history.
3. Proto activity history: ubah, `make proto`, push (butuh persetujuan), bump versi di server dan client.
4. Server activity history: migration, repository, service, handler, purge, test.
5. Client backend activity history: migration, repository, pencatatan, sync, event, purge, test.
6. Client frontend activity history: panel, tampilan diff, i18n, bindings, test.

Langkah 4 dan 5 bisa dikerjakan paralel setelah proto final.

## 10. Perbaikan tambahan (masuk scope)

- **Server, event environment.** `internal/adapters/grpc/project_handler.go` baris 314 (`UpsertEnvironment`), 344 (`DeleteEnvironment`), dan 378 (`SyncEnvironments`) mem-publish event dengan workspace ID kosong. Event masuk ke channel `koda-api:workspace::events` yang tidak pernah di-subscribe. Perbaikannya: pakai workspace ID milik project. Setelah ini, event environment akan sampai ke client dan memicu `syncWorkspace` seperti event lain.
- **Client, hapus project.** `DeleteProject` (`internal/infrastructure/database/project.go:194`) ikut menghapus `request_histories` project tersebut (dan `project_activities` dari bagian 7).
- Test untuk keduanya.

## 11. Pertanyaan terbuka

Tidak ada.

## 12. Workspace expired = read-only

Saat ini Pro yang expired tetap bisa dipakai penuh. `IsExpired()` di server hanya memblokir invite dan penambahan member. Konstanta `WorkspaceStatusExpired` sudah dicek di `internal/service/project.go`, tapi tidak pernah di-set di mana pun.

**Kondisi read-only**: `type = 'pro'` dan `subscription_end_at < now()`, sama dengan `IsExpired()` di server.

- Berlaku sejak `subscription_end_at` lewat, tanpa masa tenggang.
- Berakhir saat invoice dibayar dan `subscription_end_at` diperpanjang (`internal/service/invoice.go`, sekitar baris 274–357), atau saat owner downgrade manual ke Free.
- Status dihitung dari `subscription_end_at`, bukan disimpan di kolom `status`. Jadi tidak perlu job, dan tidak ada risiko bentrok dengan pembayaran.
- Workspace Free tidak pernah expired.
- Tidak ada member yang dihapus dan tidak ada downgrade otomatis.

**Diblokir saat expired** (server dan client):

| Kelompok | Operasi |
|---|---|
| Konten | Create/update/delete/sync request, folder, environment; `BatchImportCollection`; `PushProjectActivities` |
| Run | Send/Run request (REST, GraphQL, gRPC, WebSocket) dan mock server. Hanya di client, karena request dijalankan di client |
| Project | `CreateProject`, `UpdateProject`, `DeleteProject`, `SetUserProjectAccess`, `SetProjectMembers` |
| Workspace | `UpdateWorkspace` (rename), `InviteMember`, `AddWorkspaceUser`, `ResendInvitation` |
| Chat | `SendMessage` |

**Tetap diizinkan**:

- Semua Pull/Get/Stream (melihat data, export, code snippet, history).
- Invoice dan pembayaran.
- `DowngradeWorkspace` manual oleh owner.
- `RemoveWorkspaceUser` dan `RevokeInvitation`, supaya owner bisa mengurangi member sampai syarat downgrade (≤ 2 member aktif).
- `LeaveWorkspace` dan `DeleteWorkspace`.

**Server (penentu akhir untuk semua write)**:

- Helper `ensureWorkspaceWritable(ws)` mengembalikan `domain.ErrWorkspaceExpired`, yang dipetakan ke gRPC `FailedPrecondition` dengan pesan yang jelas.
- Dipanggil di semua operasi pada tabel "Diblokir". Di `CreateProject`/`UpdateProject`/`DeleteProject`, cek `ws.Status == WorkspaceStatusExpired` diganti menjadi `ws.IsExpired()`.
- Chat (`internal/service/chat.go`) mengambil workspace dari project, lalu memanggil helper yang sama.
- Setelah invoice dibayar dan masa langganan diperpanjang, server mem-publish `EVENT_TYPE_SUBSCRIPTION_CHANGED` ke workspace tersebut. Begitu juga setelah `DowngradeWorkspace`. Event ini saat ini tidak pernah di-publish. Invoice service mungkin perlu diberi `EventBus`.
- Test: tiap operasi yang diblokir menolak saat expired; read, pembayaran, downgrade, dan hapus member tetap jalan; setelah dibayar write jalan lagi; Free tidak pernah ditolak.

**Client backend (`koda-api`)**:

- Helper read-only memakai `type` dan `subscription_end_at` dari tabel `workspaces` lokal. Statusnya dikirim ke frontend lewat model workspace atau project.
- Guard di service untuk semua operasi pada tabel "Diblokir": `Save*`, `Delete*`, `BatchImportCollection`, operasi project dan akses, rename workspace, invite, dan `SendChatMessage`. Guard berjalan sebelum menyentuh SQLite.
- Guard untuk run request: `ExecuteHttpRequest`/`SendHttpRequest` (`app.go:494`, `app.go:657`) dan `StartMockServer`, kalau payload-nya bisa dikaitkan ke project. Kalau tidak bisa, cukup diblokir di UI.
- Expiry dicek ulang secara berkala, supaya workspace terkunci tepat waktu tanpa restart aplikasi.
- Event `SUBSCRIPTION_CHANGED` menjalankan `PullWorkspaces`, lalu emit event ke frontend supaya workspace langsung terbuka atau terkunci. Saat ini event dengan `workspace_id` hanya menjalankan `PullProjects` (`syncWorkspace`, `auth.go:1515`).
- Mutasi offline yang dibuat sebelum expired lalu ditolak server tetap disimpan di `sync_pendings`. Mutasi ini tidak ditandai terkirim, tidak memblokir item lain, dan dikirim ulang setelah perpanjangan.
- Keterbatasan: blokir run request hanya ada di client, jadi bisa diakali dengan mengubah jam sistem. Risikonya bisa dikurangi dengan memakai selisih jam server dari sync terakhir.
- Test: guard menolak saat expired, membuka lagi setelah tanggal diperpanjang atau tipe menjadi `free`, dan antrean pending tetap utuh.

**Client frontend**:

- Banner di workspace dan project yang expired: "Langganan berakhir, workspace hanya bisa dibaca". Owner melihat tombol perpanjang (alur pembayaran yang sudah ada) dan tombol downgrade ke Free.
- Yang dinonaktifkan:
  - tombol Send/Run, editor request (URL, params, headers, body, auth, script), dan mock server;
  - create/rename/delete/move/duplicate/import di sidebar, dan edit di modal environment;
  - input chat (`ProjectChatPanel.tsx`);
  - create project (`ProjectsView.tsx`), `EditProjectModal`, `ProjectMembersModal`, `ProjectAccessModal`;
  - rename workspace dan invite member.
- Yang tetap bisa: melihat semua data, export, code snippet, history request, activity history, pembayaran, downgrade, hapus member, keluar workspace, dan hapus workspace.
- i18n untuk banner dan tooltip tombol yang dinonaktifkan.
- Test vitest: tombol nonaktif dan banner muncul saat expired.
