# Localman

Desktop API client local-first, tương tự Postman:

- Chạy hoàn toàn trên máy: không đăng nhập, không cloud, không telemetry.
- Collections, Requests, Environments, History lưu trong SQLite local.
- Import/Export Postman Collection v2.0/v2.1, import cURL, Copy as cURL.
- Generate code từ request (cURL, JS Fetch/Axios, Python, PHP, Go, ...).
- Scripts Pre-request / Post-response bằng JavaScript (`pm` API kiểu Postman, chạy trong sandbox QuickJS).

Trạng thái: Step 1–17 xong (khung app, SQLite, CRUD, sidebar tree, tabs, request editor, HTTP engine, response viewer, environments/variables, history, Postman import/export, cURL import / Copy as cURL, Generate Code 19 ngôn ngữ, Search ⌘K / Quick Open ⌘P, Settings, Backup/Restore). Lộ trình: [docs/ARCHITECTURE.md#11-roadmap](docs/ARCHITECTURE.md#11-roadmap).

## Requirements

- Node.js ≥ 22.19 (khuyến nghị 22 LTS hoặc 24)
- npm ≥ 10
- macOS, Windows hoặc Linux. Không cần compiler C++ (không có native module).

## Development setup

```bash
npm install
npm run dev
```

> Nếu npm báo chặn install script, `postinstall` của project vẫn tự tải binary Electron.
> Chạy từ terminal tích hợp của VS Code: nếu Electron khởi động như Node thuần (`does not provide an export named 'BrowserWindow'`), chạy `unset ELECTRON_RUN_AS_NODE` trước.

## Commands

| Lệnh | Mô tả |
|---|---|
| `npm run dev` | Chạy app với HMR cho renderer |
| `npm run typecheck` | `tsc` cho main/preload/core (Node) và renderer (DOM) |
| `npm run lint` | ESLint (gồm rule cấm renderer import Node/Electron API) |
| `npm test` | Unit test (Vitest) |
| `npm run test:e2e` | Build rồi chạy Playwright với Electron thật |
| `npm run test:coverage` | Unit test + coverage (ngưỡng tối thiểu: 85% dòng, 75% nhánh) |
| `npm run check` | typecheck → lint → test → build |
| `npm run build` | Build vào `out/` |
| `npm run icon` | Render `build/icon.svg` → `build/icon.png` (1024px; electron-builder sinh `.icns`/`.ico` từ file này) |

Phím tắt hiện có: `⌘/Ctrl+K` tìm kiếm, `⌘/Ctrl+P` mở nhanh request, `⌘/Ctrl+Enter` gửi request, `⌘/Ctrl+N` request mới, `⌘/Ctrl+S` lưu, `⌘/Ctrl+W` đóng tab, `⌘/Ctrl+Shift+F` format body, `⌘/Ctrl+,` Settings.

## Testing

| Yêu cầu (PROMPT.md) | Test |
|---|---|
| VariableResolver (priority, đệ quy, vòng lặp, dynamic) | `tests/unit/variable-resolver.test.ts`, `request-builder.test.ts` |
| Postman import (v2.0/v2.1, fixtures, dữ liệu lỗi, 10k request) | `tests/unit/postman-import.test.ts`, `tests/fixtures/postman/*` |
| Postman export → import giữ semantics + schema chính thức v2.1 | `tests/unit/postman-export.test.ts`, `tests/e2e/export.spec.ts` |
| cURL parser (GET, POST JSON/Form, headers, Bearer, Basic, query, multipart, file) | `tests/unit/curl.test.ts` |
| cURL generator (bash/PowerShell/CMD, chạy thật bằng `curl`) | `tests/unit/curl.test.ts` |
| Code generators (snapshot + compile/parse thật: JS, Python, PHP, Go, Java, C#, Ruby, Swift) | `tests/unit/codegen.test.ts` |
| HTTP request builder, auth, engine (redirect, gzip, multipart, timeout, cancel, TLS) | `tests/unit/request-builder.test.ts`, `http-engine.test.ts`, `http-tls-errors.test.ts` |
| Collection tree (CRUD, duplicate, move, soft delete/undo) | `tests/unit/workspace-service.test.ts`, `renderer/tree.test.ts` |
| Database, migrations | `tests/unit/database.test.ts` |
| Services (environment, history, settings, import/export, backup/restore, codegen) | `tests/unit/http-service.test.ts`, `import-service.test.ts`, `session.test.ts` |
| Renderer stores & components (React Testing Library) | `tests/unit/renderer/*` |
| Definition of Done (UI thật, Electron) | `tests/e2e/*.spec.ts` |

Test compile code sinh ra tự bỏ qua ngôn ngữ không có toolchain trên máy. e2e chạy app đã build với thư mục dữ liệu tạm và keychain tắt (`LOCALMAN_DISABLE_KEYCHAIN`).

## Build & package

```bash
npm run build           # out/main, out/preload, out/renderer
npm run package         # installer cho OS hiện tại → release/<version>/
npm run package:mac     # dmg + zip
npm run package:win     # nsis
npm run package:linux   # AppImage + deb
```

Build local không ký code (khi Keychain có cert không dùng được để ký): `CSC_IDENTITY_AUTO_DISCOVERY=false npm run package`.
Ký/notarize cho bản phát hành cấu hình ở Step 18.

## Data location

| OS | Thư mục |
|---|---|
| macOS | `~/Library/Application Support/Localman/` |
| Windows | `%APPDATA%/Localman/` |
| Linux | `~/.config/localman/` |

Chứa `localman.db`, `backups/` (mặc định cho Backup Data), `logs/localman.log` (xoay vòng 5 MB), `certificates/` (Phase 2). Settings → Data mở được các thư mục này.

## Project architecture

```
src/main       Electron main: window, IPC handlers, services, SQLite, HTTP engine
src/preload    contextBridge → window.api (typed)
src/renderer   React UI (không truy cập Node/filesystem)
src/core       Logic thuần: http, variables, importers, exporters, postman, curl, codegen, scripts
src/shared     Types dùng chung (domain, errors, IPC contract) + utils thuần
tests          unit/, fixtures/, e2e/
```

Renderer → `window.api` → IPC (envelope typed) → Service → Repository → SQLite.

Tài liệu: [Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [Postman compatibility](docs/POSTMAN_COMPATIBILITY.md) · [Code generator](docs/CODE_GENERATOR.md) · [Security](docs/SECURITY.md) · [Decisions](docs/DECISIONS.md)
