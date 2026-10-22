# Kiến trúc Localman

Localman là desktop API client chạy hoàn toàn local: không login, không cloud, không telemetry.
Tài liệu này là bản thiết kế tổng thể; chi tiết theo chủ đề nằm ở:
[DATABASE.md](DATABASE.md) · [POSTMAN_COMPATIBILITY.md](POSTMAN_COMPATIBILITY.md) ·
[CODE_GENERATOR.md](CODE_GENERATOR.md) · [SECURITY.md](SECURITY.md) · [DECISIONS.md](DECISIONS.md)

## 1. Phân tích requirement

| Nhóm | Ý nghĩa với kiến trúc |
|---|---|
| Local-only, không telemetry | Không có backend. Main process là "server" duy nhất; renderer không có network ngoài IPC (CSP `connect-src 'self'`). |
| Bảo mật token | Renderer sandbox, `contextIsolation`, IPC typed; secret mask khi log/hiển thị; master key trong OS keychain (`safeStorage`). |
| Postman import/export | Model nội bộ độc lập; Postman chỉ là định dạng ở biên (parser/serializer). |
| Collection lớn (10k request, file 50MB) | Sidebar load `TreeNode` nhẹ (không body), virtualization; import chạy trong `worker_threads` + progress event. |
| Response lớn / binary | Body > ngưỡng ghi ra temp file ở main; renderer chỉ nhận metadata + preview có giới hạn. |
| Script Postman (`pm.*`) | Sandbox QuickJS (WASM) trong worker, không `eval`/`new Function` ở renderer. |
| Đa nền tảng | Không native module: SQLite dùng `node:sqlite` có sẵn trong Electron. |

## 2. Process model

```
┌──────────────────────── Renderer (Chromium, sandbox) ────────────────────────┐
│ React + Zustand stores → features/* → window.api (typed, từ preload)          │
└───────────────────────────────────────▲──────────────────────────────────────┘
                                        │ ipcRenderer.invoke(channel, ...args)
                                        │ envelope { ok, data } | { ok:false, error: AppError }
┌───────────────────────────────────────┴──────────────── Main (Node 24) ──────┐
│ ipc/ (handle<C>) → services/ → repositories → node:sqlite (localman.db)      │
│                     ├─ core/http      (undici, cookies, proxy, TLS, timing)  │
│                     ├─ core/variables (VariableResolver)                     │
│                     ├─ core/importers / exporters / postman / curl           │
│                     ├─ core/codegen                                          │
│                     └─ worker_threads: import lớn, script sandbox (QuickJS)  │
└──────────────────────────────────────────────────────────────────────────────┘
```

- `src/core/*` là thư viện thuần TypeScript, không phụ thuộc Electron → test bằng Vitest dưới Node.
- Renderer **không** import `fs`, `path`, `electron`, `child_process`, `node:*` — ESLint `no-restricted-imports` chặn ở `src/renderer/**`.
- `BrowserWindow`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; chặn navigation và `window.open`; từ chối mọi permission request.

## 3. Folder structure

```
src/
  main/
    index.ts            app lifecycle, BrowserWindow, security flags
    paths.ts            workspace location theo OS
    ipc/                handle.ts (typed registration) + một file per domain
    database/           connection, migrations, schema (drizzle), repositories/
    services/           CollectionService, RequestService, HttpService, ImportService, logger...
    security/           secret-store (safeStorage), redaction
    workers/            import.worker.ts, script.worker.ts
  preload/
    index.ts            contextBridge.exposeInMainWorld('api', api)
  renderer/
    app/                App, providers, shortcuts
    components/         UI primitives (Button, Table, Tabs, Modal, SplitPane...)
    features/           collections/ requests/ environments/ history/ settings/ importer/ codegen/
    stores/             Zustand stores (tabs, workspace, environments, ui)
    hooks/
  core/
    http/               request-builder, http-client, cookie-manager, proxy-manager,
                        certificate-manager, response-parser, request-timing
    variables/          variable-resolver, dynamic-variables
    importers/          Importer interface + registry
    exporters/          Exporter interface + registry
    postman/            postman types (v2.0/2.1), parser, serializer
    curl/               curl tokenizer/parser, curl generator (bash/powershell/cmd)
    codegen/            CodeGenerator interface + một file per language
    scripts/            pm API shim chạy trong sandbox
    types/              type riêng của core (ExecutableRequest...)
  shared/
    types/              domain.ts, errors.ts
    ipc/                contract.ts (IpcContract + ElectronAPI)
    constants/
    utils/              mask-secret, id, url helpers (thuần, dùng được cả 2 phía)
tests/
  unit/  fixtures/postman/  e2e/
```

## 4. TypeScript domain models

Định nghĩa đầy đủ ở [src/shared/types/domain.ts](../src/shared/types/domain.ts). Tóm tắt:

- `HttpRequest` — `name, method, url, params[], headers[], auth, body, scripts, settings, description`.
- `RequestAuth` — `none | inherit | bearer | basic | apikey(header|query)`; OAuth2 phase sau.
- `RequestBody` — `none | raw(json|text|xml|html|javascript) | form-data(text|file) | urlencoded | binary`.
- `Collection`, `Folder` (cây qua `parentFolderId`), `Environment`, `Variable { isSecret }`.
- `TreeNode` — node nhẹ cho sidebar (không body).
- `ResolvedHttpRequest` — đầu vào HTTP engine & code generator.
- `HttpResponse`, `ResponseTimings`, `TestResult`, `ConsoleEntry`, `HistoryEntry`.
- `AppError { code: ErrorCode; message; details? }` với `ErrorCode` = `DNS_ERROR | CONNECTION_REFUSED | CONNECTION_TIMEOUT | REQUEST_TIMEOUT | TLS_ERROR | PROXY_ERROR | INVALID_URL | SCRIPT_ERROR | VARIABLE_ERROR | NOT_FOUND | VALIDATION_ERROR | UNKNOWN_ERROR`.

## 5. IPC contract

Nguồn sự thật duy nhất: [src/shared/ipc/contract.ts](../src/shared/ipc/contract.ts).

```ts
interface IpcContract {
  'app:getInfo': { args: []; result: AppInfo };
  // mỗi step thêm channel ở đây, ví dụ:
  // 'collections:list':   { args: []; result: TreeNode[] };
  // 'requests:get':       { args: [id: Id]; result: HttpRequest };
  // 'http:send':          { args: [req: HttpRequest, sendId: string]; result: HttpResponse };
}
```

- Main: `handle('collections:list', () => service.list())` — type-check tham số/kết quả theo contract.
- Preload: `invoke(channel, ...args)` unwrap envelope; lỗi được ném dưới dạng plain `AppError` (giữ `code` qua context bridge).
- Renderer: chỉ dùng `window.api.<domain>.<method>()`; kiểu `ElectronAPI` khai báo trong contract.
- Event một chiều main → renderer (progress import, request cancel ack) dùng `api.on(event, cb)` với `IpcEvents` map, cũng typed.

Channel dự kiến theo domain (thêm dần theo step):

| Domain | Methods |
|---|---|
| `app` | getInfo |
| `workspace` | tree (flat `TreeNode[]`) |
| `collections` / `folders` | create |
| `requests` | create, get, save |
| `nodes` | rename, duplicate, delete, restore, move — dùng chung cho collection/folder/request qua `NodeRef { kind, id }` |
| `tabs` | load (kèm request đã lưu), save (snapshot toàn bộ tab) |
| `settings` | get/set theo `SettingsMap` có kiểu (`ui.layout`, ...) |
| `dialog` | openFile (trả về path; nội dung file chỉ main đọc khi gửi) |
| `http` | send(request, sendId), cancel(sendId) |
| `responses` | read(tempId, maxBytes), save({tempId}\|{text}, name) |
| `environments` | list, create, update, duplicate, delete, setActive |
| `variables` | globals, saveGlobals, collection, saveCollection |
| `history` | list(query), get, delete, clear |
| `importer` | pickFile (dialog + analyze ở main), analyzeText, run, discard |
| `exporter` | collection(id, {includeSecrets}), environment(id, {includeSecrets}) — hộp thoại Save ở main |
| `codegen` | languages, generate(request, generatorId, {resolveVariables}) |
| `clipboard` | writeText (renderer không có quyền clipboard) |
| `app` | getInfo (phiên bản, dung lượng DB, trạng thái mã hoá secret), openFolder(data/logs/backups), settings, updateSettings |
| `backup` | export({includeSecrets}), pick → `importer.run(importId, 'merge' \| 'replace')` |
| `events.on` | event một chiều main → renderer (`import:progress`), có kiểu theo `IpcEvents` |
| `nodes.getAuth/setAuth` | auth của collection/folder (cho request "inherit") |
| `environments` | list, create, update, delete, setActive, globals |
| `http` | send(request, sendId), cancel(sendId) |
| `history` | list(query), get, clear |
| `importer` | pickFile, analyze(path), run(path), curl(text) |
| `exporter` | collection(id, format), environment(id), backup(opts) |
| `codegen` | languages, generate(request, languageId, options) |
| `tabs` | load, save |
| `settings` | get, set |
| `files` | saveResponse(tempId), pickFile |

## 6. HTTP engine

Thư mục `src/core/http/`. Flow mỗi lần Send (chạy ở main):

```
HttpRequest (UI draft)
 → VariableResolver (local > env > collection > global, + dynamic)
 → pre-request scripts collection → folder → request (QuickJS; set biến, sửa request) → lưu biến đã đổi
 → VariableResolver (gồm biến local do script đặt)
 → request-builder: URL + params, headers, body (multipart stream từ file path), auth (inherit lên folder/collection)
 → cookie-manager: gắn Cookie header theo domain
 → proxy-manager + certificate-manager: chọn undici Dispatcher (Agent | ProxyAgent, TLS options, client cert)
 → http-client: undici.request với AbortSignal (cancel + timeout), redirect thủ công để đếm/ghi lại
 → request-timing: connector bọc net/tls ghi DNS/TCP/TLS; TTFB khi có headers; download khi body xong
 → response-parser: decode, size, nhỏ → text inline, lớn/binary → temp file
 → cookie-manager lưu Set-Cookie → tests script → history → trả HttpResponse
```

```ts
interface ExecutableRequest {
  method: string;
  url: string;
  headers: [string, string][];          // cặp, vì HTTP cho phép header trùng tên
  body?: () => BodySource | Promise<BodySource>;  // factory: redirect 307/308 cần gửi lại body
}
```

Đã cài đặt: `request-builder.ts`, `auth.ts`, `http-client.ts`, `request-timing.ts` (connector net/tls riêng để đo DNS/TCP/TLS), `response-parser.ts` (giải nén gzip/deflate/br, charset, spill ra file tạm), `errors.ts`. `cookie-manager`, `proxy-manager`, `certificate-manager` thuộc Phase 2.

- Dùng `undici.request` thay `fetch`: không bị cấm header (`Host`, `Cookie`...), không tự decompress/follow ẩn, có `dispatcher` cho proxy/TLS.
- Lỗi mạng được map sang `ErrorCode`: `ENOTFOUND/EAI_AGAIN → DNS_ERROR`, `ECONNREFUSED → CONNECTION_REFUSED`, `UND_ERR_CONNECT_TIMEOUT → CONNECTION_TIMEOUT`, abort do timeout → `REQUEST_TIMEOUT`, `CERT_*`/`ERR_TLS_*` → `TLS_ERROR`, lỗi từ proxy → `PROXY_ERROR`.
- Cancel: renderer gọi `http.cancel(sendId)` → main abort `AbortController` tương ứng.

## 7. Variable resolver

`src/core/variables/variable-resolver.ts` — thuần, không I/O.

```ts
interface VariableScopes {
  local?: Record<string, string>;        // set bởi script trong lần chạy
  environment?: Record<string, string>;
  collection?: Record<string, string>;
  global?: Record<string, string>;
}

interface ResolveResult { value: string; unresolved: string[] }

function resolveString(input: string, scopes: VariableScopes, opts?: { maxDepth?: number }): ResolveResult;
function lookup(name: string, scopes: VariableScopes): { value: string; scope: keyof VariableScopes } | undefined;
```

- Cú pháp `{{name}}`; `{{$timestamp}}`, `{{$randomUUID}}`, `{{$randomInt}}`, `{{$randomEmail}}`... do `dynamic-variables.ts` cung cấp; mỗi lần xuất hiện sinh một giá trị mới (giống Postman).
- Recursive: thay thế lặp đến khi không còn `{{...}}` resolve được hoặc đạt `maxDepth` (mặc định 10) → chặn vòng `a → b → a`; biến không giải được giữ nguyên `{{name}}` và trả về trong `unresolved` để UI highlight.
- Chỉ biến `enabled` tham gia. UI dùng `lookup()` cho tooltip hover (hiển thị scope + value đã mask nếu secret).
- Áp dụng cho: URL, params, headers, auth fields, body (raw/form/urlencoded), không áp dụng lên nội dung file.

## 8. Import / Export

```ts
interface Importer {
  id: string;
  canImport(input: unknown): boolean;
  analyze(input: unknown): ImportAnalysis;   // counts + warnings, không ghi DB
  import(input: unknown): Promise<ImportResult>; // trả dữ liệu domain, ImportService ghi DB trong 1 transaction
}

interface Exporter {
  id: string;
  name: string;
  export(data: WorkspaceData): Promise<string | Buffer>;
}
```

Importers: `PostmanCollectionImporter`, `PostmanEnvironmentImporter` (đã cài đặt), `CurlImporter` (Step 13); OpenAPI/Swagger (phase 3) cắm vào `registry.ts`.

Pipeline (`core/importers/parse-source.ts`, chạy trong `main/workers/import.worker.ts`):

```
file (đọc theo chunk, progress "reading") → JSON.parse ("parsing") → detectImporter → importer.import
→ ImportService giữ kết quả theo importId → Preview → run: insert theo lô 500 request/transaction ("importing" n/total)
```
Exporters: `PostmanCollectionExporter`, `PostmanEnvironmentExporter` (đã cài đặt, `core/exporters/postman-exporters.ts` + `core/postman/serializer.ts`), `CurlExporter` (Step 13), `BackupExporter` (Step 16). Dữ liệu dùng chung giữa importer/exporter: `CollectionBundle`/`WorkspaceData` (`core/types/bundle.ts`).
Wizard: Select file → `analyze` (worker) → Preview (counts + warnings) → `import` (worker, progress event) → ghi DB batch.
Chi tiết mapping: [POSTMAN_COMPATIBILITY.md](POSTMAN_COMPATIBILITY.md).

## 9. Code generator

Xem [CODE_GENERATOR.md](CODE_GENERATOR.md). Generator là hàm thuần trong `src/core/codegen/`, đăng ký vào registry; UI chỉ hiển thị danh sách từ `codegen.languages()`.

## 10. Renderer state

- Zustand, mỗi store một mối quan tâm: `tabs` (tab mở, draft, dirty), `workspace` (tree), `environments`, `ui` (kích thước pane, sidebar section).
- Draft của tab giữ trong store; auto-save debounce 500ms gọi `requests.save`; `tabs.save` lưu danh sách tab + layout khi thay đổi (debounce) và trước khi đóng app.
- Không component > 500 dòng; logic nằm ở store/hooks, component chỉ render.

## 11. Roadmap

| Step | Nội dung | Trạng thái |
|---|---|---|
| 1 | Electron + React + TS + Vite + Tailwind, main/preload/renderer, typed IPC, lint/test/e2e | ✅ |
| 2 | SQLite (`node:sqlite`) + Drizzle + migrations | ✅ |
| 3 | Collections / Folders / Requests CRUD (repository + service + IPC), soft delete | ✅ |
| 4 | Sidebar tree (virtualized, context menu, drag & drop) | ✅ |
| 5 | Request tabs (dirty, reorder, persist/restore) | ✅ |
| 6 | Request editor (method, URL↔params, headers, auth, body, Monaco) | ✅ |
| 7 | HTTP engine (undici, timing, cancel, errors, multipart) | ✅ |
| 8 | Response viewer (pretty/raw/preview, headers, large/binary) | ✅ |
| 9 | Environments + VariableResolver (globals, collection vars, highlight) | ✅ |
| 10 | History | ✅ |
| 11 | Postman import (worker + wizard) | ✅ |
| 12 | Postman export | ✅ |
| 13 | cURL import / Copy as cURL | ✅ |
| 14 | Code generator | ✅ |
| 15 | Search (Cmd+K, Cmd+P) | ✅ |
| 16 | Settings (theme, timeout, SSL, history limit, backup/restore, privacy) | ✅ |
| 17 | Test suite hoàn chỉnh (fixtures Postman, curl, snapshot codegen) | ✅ |
| 18 | Packaging (electron-builder mac/win/linux) | |
| Phase 2 | ✅ Scripts/Tests sandbox, ✅ env import/export, ✅ dynamic vars · còn: Runner, Cookies UI, Certificates, Proxy, examples | |
| Phase 3 | OpenAPI/Swagger, GraphQL, WebSocket, SSE, gRPC, mock server | |

Mỗi step kết thúc bằng `npm run check` (typecheck → lint → unit test → build) + `npm run test:e2e`.
