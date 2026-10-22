# Database

- Engine: SQLite qua `node:sqlite` (built-in của Electron 45 / Node 24). File: `<workspace>/localman.db`.
- ORM: Drizzle (`drizzle-orm/sqlite-proxy` bọc `DatabaseSync`) cho query typed; migration là SQL thuần trong TS.
- PRAGMA khi mở: `journal_mode = WAL`, `foreign_keys = ON`, `synchronous = NORMAL`, `busy_timeout = 5000`.
- ID: UUID v4 (`crypto.randomUUID()`), dạng `TEXT`. Thời gian: epoch milliseconds (`INTEGER`).
- Cấu trúc phức tạp (auth, body, scripts, settings) lưu JSON `TEXT`; params/headers/variables là bảng riêng để sort/enable từng dòng.

## Migration system

- `src/main/database/migrations.ts` export mảng `{ version, name, sql }` theo thứ tự.
- Phiên bản hiện tại lưu ở `PRAGMA user_version`. Khi khởi động: chạy mọi migration có `version > user_version`, mỗi migration trong một transaction, rồi set `user_version`.
- Migration chỉ thêm, không sửa migration đã phát hành.
- Test: chạy migrations trên DB `:memory:` rồi so `PRAGMA table_info` với schema Drizzle để bắt lệch.

## Schema (migration 001)

```sql
CREATE TABLE collections (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  auth_config TEXT NOT NULL DEFAULT '{"type":"none"}',  -- RequestAuth JSON
  scripts     TEXT NOT NULL DEFAULT '{}',               -- RequestScripts JSON
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER                                   -- soft delete (undo)
);

CREATE TABLE folders (
  id               TEXT PRIMARY KEY,
  collection_id    TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  parent_folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  auth_config      TEXT NOT NULL DEFAULT '{"type":"inherit"}',
  scripts          TEXT NOT NULL DEFAULT '{}',
  sort_order       INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  deleted_at       INTEGER
);
CREATE INDEX idx_folders_collection ON folders(collection_id);
CREATE INDEX idx_folders_parent ON folders(parent_folder_id);

CREATE TABLE requests (
  id            TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  folder_id     TEXT REFERENCES folders(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  method        TEXT NOT NULL,
  url           TEXT NOT NULL DEFAULT '',
  description   TEXT NOT NULL DEFAULT '',
  auth_type     TEXT NOT NULL DEFAULT 'inherit',
  auth_config   TEXT NOT NULL DEFAULT '{"type":"inherit"}',
  body_type     TEXT NOT NULL DEFAULT 'none',
  body          TEXT NOT NULL DEFAULT '{"type":"none"}',
  scripts       TEXT NOT NULL DEFAULT '{}',
  settings      TEXT NOT NULL DEFAULT '{}',
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  deleted_at    INTEGER
);
CREATE INDEX idx_requests_tree ON requests(collection_id, folder_id, sort_order);
CREATE INDEX idx_requests_name ON requests(name);
CREATE INDEX idx_requests_url ON requests(url);

CREATE TABLE request_headers (
  id          TEXT PRIMARY KEY,
  request_id  TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,
  value       TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  enabled     INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_request_headers_request ON request_headers(request_id);

CREATE TABLE request_params (            -- cùng cấu trúc request_headers
  id          TEXT PRIMARY KEY,
  request_id  TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,
  value       TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  enabled     INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_request_params_request ON request_params(request_id);

CREATE TABLE environments (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  is_active  INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE environment_variables (
  id             TEXT PRIMARY KEY,
  environment_id TEXT NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  key            TEXT NOT NULL,
  value          TEXT NOT NULL DEFAULT '',  -- secret: ciphertext base64 (safeStorage)
  enabled        INTEGER NOT NULL DEFAULT 1,
  is_secret      INTEGER NOT NULL DEFAULT 0,
  sort_order     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_env_vars_env ON environment_variables(environment_id);

CREATE TABLE collection_variables (
  id            TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  key           TEXT NOT NULL,
  value         TEXT NOT NULL DEFAULT '',
  enabled       INTEGER NOT NULL DEFAULT 1,
  is_secret     INTEGER NOT NULL DEFAULT 0,
  sort_order    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_collection_vars_collection ON collection_variables(collection_id);

CREATE TABLE global_variables (
  id         TEXT PRIMARY KEY,
  key        TEXT NOT NULL,
  value      TEXT NOT NULL DEFAULT '',
  enabled    INTEGER NOT NULL DEFAULT 1,
  is_secret  INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE history (
  id                TEXT PRIMARY KEY,
  method            TEXT NOT NULL,
  url               TEXT NOT NULL,          -- URL đã resolve, query secret đã mask
  status_code       INTEGER,                -- NULL nếu lỗi mạng
  duration_ms       INTEGER,
  request_snapshot  TEXT NOT NULL,          -- HttpRequest JSON (chưa resolve, giữ {{var}})
  response_metadata TEXT,                   -- { sizeBytes, headers, error? } JSON; không lưu body
  created_at        INTEGER NOT NULL
);
CREATE INDEX idx_history_created ON history(created_at);

CREATE TABLE tabs (
  id         TEXT PRIMARY KEY,
  request_id TEXT REFERENCES requests(id) ON DELETE SET NULL,
  draft      TEXT,                          -- HttpRequest JSON khi có thay đổi chưa save / request mới
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL                        -- JSON
);
```

Phase 2 thêm (migration mới): `cookies (id, domain, path, name, value, expires_at, http_only, secure, same_site)`, `client_certificates (id, host, port, crt_path, key_path, pfx_path, passphrase_enc)`, `request_examples`.

## Quy tắc truy vấn

- Mọi query đọc lọc `deleted_at IS NULL`. Delete = set `deleted_at` cho node và toàn bộ con; Undo = set về `NULL`. Bản ghi soft-deleted bị xoá vĩnh viễn khi app khởi động lần sau.
- Sidebar chỉ select cột cây (`id, collection_id, folder_id, name, method, url, sort_order`), không đọc body.
- History: sau mỗi insert, xoá các bản ghi cũ vượt `historyLimit` (`DELETE ... WHERE id NOT IN (SELECT id ... ORDER BY created_at DESC LIMIT ?)`).
- Search (⌘K/⌘P) chạy trên cây đã nạp sẵn trong renderer, không truy vấn DB (10k request < 50ms, có test). History search dùng `LIKE` trên `url`.
- Import lớn: insert theo batch trong một transaction.
