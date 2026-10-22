# Decisions

Các quyết định cho những chi tiết PROMPT.md chưa chốt. Mỗi mục: quyết định — lý do.

## Step 1

1. **Build tool: `electron-vite`** — một config cho main/preload/renderer, HMR renderer, không phải tự viết script ghép Vite + Electron.
2. **SQLite: `node:sqlite` thay vì `better-sqlite3`** — Electron 45 (Node 24) có sẵn; không native module ⇒ không cần `electron-rebuild`, không lệch ABI giữa Vitest (Node) và Electron, packaging 3 OS không cần toolchain C++. Đã kiểm tra chạy được trong Electron 45.
3. **ORM: Drizzle qua `drizzle-orm/sqlite-proxy`** — bản stable 0.45 chưa có driver `node:sqlite`; proxy bọc `DatabaseSync` vẫn cho schema + query typed. Transaction mở bằng `BEGIN/COMMIT` trực tiếp trên connection (single connection, đồng bộ). Chuyển sang driver chính thức khi Drizzle 1.0 stable.
4. **Migration: mảng SQL trong TS + `PRAGMA user_version`** — bundle cùng main, không phải copy file `.sql` khi đóng gói.
5. **TypeScript 6.0, không phải 7.0** — `typescript-eslint` hiện hỗ trợ `<6.1`.
6. **Preload build CJS (`index.cjs`)** — preload trong `sandbox: true` bắt buộc CommonJS.
7. **`sandbox: true`** ngoài `contextIsolation`/`nodeIntegration: false` — preload không cần Node API ngoài `ipcRenderer`/`contextBridge`.
8. **IPC envelope `{ ok, data } | { ok: false, error }`** — `ipcRenderer.invoke` mặc định làm mất `code` của lỗi; envelope giữ `AppError` nguyên vẹn cho UI hiển thị "Request failed / Reason / Technical details".
9. **Workspace path**: tự set `userData` = `appData/Localman` (Linux: `~/.config/localman`) để khớp spec; `LOCALMAN_APPDATA` override cho e2e test.
10. **Theme mặc định Dark** (spec: "dark mode là giao diện ưu tiên"); Light/System chọn ở Settings (Step 16). Token màu là CSS variables, Tailwind v4 map qua `@theme inline`.
11. **e2e bằng Playwright `_electron`** — chạy app build thật, data dir tạm. Test xoá `ELECTRON_RUN_AS_NODE` khỏi env vì terminal VS Code set biến này (làm Electron chạy như Node thuần).
12. **`postinstall` chạy `electron/install.js`** — npm 12 có thể chặn install script của dependency; đảm bảo binary Electron luôn được tải.
13. **Renderer minify bật** — electron-vite mặc định không minify renderer.

## Thiết kế (áp dụng ở các step sau)

14. **Collection/Folder có `auth_config` + `scripts`** (bổ sung so với schema gợi ý) — Postman có auth/event ở collection/folder; thiếu thì round-trip export mất dữ liệu. Request mặc định auth `inherit`.
15. **Soft delete bằng `deleted_at`** — Undo trong toast (10s); purge vĩnh viễn ở lần khởi động sau.
16. **Request chưa save nằm trong `tabs.draft`**, `requests.collection_id` NOT NULL — request luôn thuộc collection khi đã save; "Save" request mới mở dialog chọn collection/folder.
17. **HTTP: `undici.request`** (không dùng `fetch`) — không bị cấm header, kiểm soát redirect, dispatcher cho proxy/TLS/client cert; timing DNS/TCP/TLS qua connector tuỳ biến.
18. **Script sandbox: QuickJS (WASM) trong worker** thay vì `isolated-vm` — `isolated-vm` là native module (cùng vấn đề rebuild như better-sqlite3); `node:vm` không phải ranh giới bảo mật.
19. **Secrets: Electron `safeStorage`** thay vì `keytar` (đã ngừng phát triển, native) — dùng OS keychain tương ứng.
20. **Search: SQL `LIKE` + index** trước; FTS5 khi đo thấy chậm. *(Step 15 thay bằng tìm trong renderer, xem #88.)*
21. **Codegen chạy ở main qua IPC** — resolve biến (gồm secret) chỉ ở main; generator vẫn là hàm thuần trong `core/` nên test độc lập.
22. **Response body > 5MB hoặc binary** ghi temp file ở main, renderer nhận `tempId`; preview ảnh qua `data:`/`blob:` có giới hạn kích thước.
23. **History không lưu response body**, chỉ metadata (size, headers, lỗi).

## Step 2–3

24. **Drizzle cho query theo bảng, `DatabaseSync` thô cho truy vấn cấu trúc cây** (`TreeRepository`: recursive CTE, `IN` list, UNION siblings) — `db.all(sql\`...\`)` qua sqlite-proxy trả mảng giá trị chứ không phải object và không bind mảng. Cùng một connection nên vẫn nằm trong transaction của Drizzle.
25. **Transaction không chứa I/O bất đồng bộ thật** — proxy callback đồng bộ, nên chuỗi microtask của một transaction không bị IPC khác chen vào.
26. **Timestamp soft delete luôn tăng dần (monotonic)** — restore khớp theo đúng `deleted_at`; hai lần delete trong cùng 1ms sẽ bị restore lẫn nhau nếu trùng timestamp.
27. **Id dòng header/param luôn sinh mới khi ghi** — `KeyValue.id` từ renderer chỉ là React key; tránh trùng khoá chính khi duplicate/import.
28. **Folder và request trong cùng parent dùng chung không gian `sort_order`** — cho phép sắp xếp xen kẽ như Postman.
29. **`requests:save` không đổi vị trí trong cây** — đổi collection/folder/thứ tự chỉ qua `nodes:move` để tránh UI ghi đè vị trí do kéo thả.
30. **Mutation trả về id (hoặc rỗng); renderer tải lại `workspace:tree`** — tree chỉ chứa cột nhẹ, 10k node vẫn vài ms; tránh đồng bộ state từng phần dễ lệch.

## Step 4

31. **Virtualization tự viết (`VirtualList`, row cao cố định 26px)** thay vì thêm thư viện — tree phẳng hoá thành danh sách hàng cùng chiều cao nên chỉ cần ~40 dòng code. 10k request: < 100 hàng được mount.
32. **Logic cây thuần trong `features/collections/tree.ts`** (`buildChildren`, `flattenVisible`, `computeMove`) — kéo thả và render chỉ gọi hàm này; có unit test riêng.
33. **Vùng thả**: request chia đôi (trước/sau); folder/collection chia 25% trên / giữa / 25% dưới (trước / vào trong / sau). Thả request/folder lên collection luôn được thêm vào cuối root của collection; collection chỉ sắp xếp được giữa các collection.
34. **Tạo mới → vào chế độ đổi tên ngay** (như Postman); Enter/blur để lưu, Esc để huỷ.
35. **Context menu tự vẽ trong renderer** thay vì `Menu` native — không cần thêm IPC, điều hướng được bằng bàn phím. Các mục của step sau (Open, Export, Copy as cURL, Generate Code) sẽ được thêm khi tính năng đó có.
36. **`nextSortOrder` dùng `MAX()`** thay vì đọc toàn bộ siblings — trước đó tạo 10k request là O(n²).

## Step 5–6

37. **Tab giữ `saved` (bản trong DB) và `draft` (đang sửa)**; dirty = `requestContent(draft) !== requestContent(saved)` — so sánh nội dung, bỏ qua id/vị trí trong cây, nên round-trip qua DB không làm tab "bẩn" giả.
38. **Auto save mặc định BẬT, debounce 500ms**, chỉ cho request đã lưu; request mới (chưa thuộc collection) vẫn hiện `*` cho tới khi Save. Công tắc ở Settings (Step 16).
39. **Tab lưu dạng snapshot toàn bộ** (`tabs:save` thay cả bảng, debounce 300ms) — tối đa 100 tab, đơn giản hơn diff từng dòng.
40. **Request bị xoá trong sidebar**: tab sạch tự đóng; tab đang có chỉnh sửa giữ lại thành draft chưa lưu để không mất dữ liệu.
41. **Layout (sidebar width/section, cây đang mở, node đang chọn, tỉ lệ pane) lưu ở `app_settings['ui.layout']`** qua `settings:get/set` có kiểu.
42. **Menu ứng dụng tự định nghĩa, không gán ⌘W/⌘N/⌘S** — menu mặc định của Electron chiếm ⌘W để đóng cửa sổ.
43. **Đồng bộ URL ↔ Params không decode** — giữ nguyên `%20`, `{{var}}`; sửa URL chỉ parse vào bảng (không viết lại URL), sửa bảng mới dựng lại query string. Param bị tắt không có trong URL nhưng vẫn giữ trong bảng.
44. **Format/Minify/Validate JSON chấp nhận `{{var}}`** cả trong và ngoài chuỗi (`"id": {{user_id}}`) bằng cách thay tạm biến bằng marker.
45. **Monaco tự host (`loader.config({ monaco })` + worker `?worker`)**, lazy-load khi mở body — @monaco-editor/react mặc định tải từ CDN, vi phạm yêu cầu offline/CSP.
46. **Đổi kiểu body không làm mất nội dung** trong lúc tab còn mở (stash theo kiểu); form-data ↔ urlencoded giữ các field.
47. **Content-Type theo body sẽ được HTTP engine tự thêm khi user không đặt** (Step 7), không chèn vào bảng Headers.

## Step 7–10

48. **Connector net/tls tự viết cho undici** để đo DNS / TCP / TLS; mỗi lần Send dùng một `Agent` riêng (đóng sau khi xong) nên timing là của request đó, không bị connection reuse làm sai. Redirect cùng origin vẫn tái dùng kết nối trong một lần Send.
49. **Redirect xử lý thủ công** (không dùng interceptor) để ghi lại từng hop cho Console; 303 (và 301/302 với method khác GET) chuyển sang GET bỏ body; sang origin khác thì bỏ `Authorization`/`Cookie`.
50. **Header dạng mảng cặp** thay vì `Record` — HTTP cho phép trùng tên (`Set-Cookie`).
51. **Mặc định gửi** `User-Agent: Localman/<version>`, `Accept: */*`, `Accept-Encoding: gzip, deflate, br`, `Content-Type` theo kiểu body — chỉ khi user chưa tự đặt. Header Authorization user tự gõ thắng auth tab.
52. **Body form-data dùng `fs.openAsBlob`** (Blob trỏ vào file, đọc dần khi gửi) — file lớn không nằm trong RAM; renderer chỉ giữ path.
53. **Response > 5MB hoặc binary ghi ra file tạm** (`<temp>/localman-<pid>/<uuid>`, xoá khi thoát). Renderer chỉ nhận `tempId`; đọc giới hạn byte qua `responses:read` (View Raw 2MB, preview ảnh 20MB). tempId phải là UUID nên renderer không trỏ được tới file tuỳ ý.
54. **Response viewer dùng Monaco read-only** cho Pretty/Raw (ảo hoá sẵn, fold/unfold, tìm kiếm Ctrl+F). Copy JSON path/Copy Value là action trong context menu + dòng trạng thái hiện path tại con trỏ (`jsonPathAt` quét tuyến tính).
55. **HTML Preview trong `<iframe sandbox="" srcdoc>`** — không chạy script, CSP của app chặn tải tài nguyên ngoài, nên xem trước không gửi dữ liệu ra mạng.
56. **Lỗi có mã riêng `REQUEST_CANCELLED`** (bổ sung danh sách lỗi của spec) để UI hiện "Request cancelled." thay vì lỗi; request bị huỷ không ghi history. Biến chưa định nghĩa ở phần host → `VARIABLE_ERROR` thay vì lỗi DNS khó hiểu.
57. **Resolve biến chỉ ở main** từ DB (không tin giá trị renderer gửi lên); renderer chỉ dùng bản sao biến để tô màu/hover. Dynamic variables (`$timestamp`, `$randomUUID`, `$randomInt`, `$randomEmail`, …) có luôn vì chỉ vài dòng.
58. **Highlight biến bằng lớp mirror sau input chữ trong suốt** — giữ `<input>` gốc (IME, undo, autocomplete) thay vì contenteditable.
59. **Environment editor là modal với bản nháp theo từng environment**, Save lưu tất cả — chuyển qua lại giữa các environment không mất chỉnh sửa.
60. **Auth/Variables của collection, Auth của folder** chỉnh qua context menu ("Variables & Auth…", "Auth…") — cần cho "Inherit from parent".
61. **History mặc định giữ 500 bản ghi** (`app_settings['history.limit']`, `null` = không giới hạn; UI chọn ở Step 16). Không lưu response body. Sidebar tải 1000 bản ghi mới nhất.
62. **Nút Send/Cancel có `key` riêng** — dùng chung DOM node khiến click Cancel submit form ngay sau khi nút đổi thành Send (bug tìm thấy qua e2e).

## Step 11

63. **Parse ở `worker_threads`, ghi DB ở main** — `node:sqlite` một connection ở main; worker trả `ImportResult` (structured clone). Insert theo lô 500 request, mỗi lô một transaction, nhường event loop giữa các lô để progress đi tới UI; lỗi giữa chừng thì xoá collection vừa tạo (FK cascade) → kết quả vẫn "all or nothing".
64. **Renderer không truyền đường dẫn file để import** — `import:pickFile` mở dialog và phân tích ngay ở main, tránh việc renderer đọc file JSON tuỳ ý.
65. **Analyze rồi mới Import, kết quả giữ ở main theo `importId`** — không parse hai lần; `analyze()`/`import()` của importer dùng chung kết quả qua `WeakMap` theo object input.
66. **Cảnh báo được gộp theo tính năng kèm số lần** ("example responses (120)") thay vì một dòng cho mỗi request.
67. **Path variables `:id` giữ nguyên trong URL + cảnh báo** — chưa có UI path variables; thay giá trị vào URL sẽ làm hỏng round-trip export.
68. **Import Postman Environment làm luôn ở Step 11** (spec xếp Phase 2) vì cùng pipeline và chỉ vài dòng; `type: "secret"` → biến secret (mã hoá khi lưu).
69. **Mỗi import tạo collection mới** (không gộp vào collection trùng tên) — giống Postman; người dùng tự xoá bản cũ nếu muốn.

## Step 12

70. **Validate export bằng schema chính thức của Postman v2.1** (draft-04, lưu trong `tests/fixtures/postman/schema/`, `ajv-draft-04` chỉ là devDependency) — cách kiểm tra tự động gần nhất với "import lại được trong Postman".
71. **URL xuất dạng object** (`raw`, `protocol`, `host[]`, `port`, `path[]`, `query[]` gồm cả param bị tắt, `hash`); host là một biến (`{{base_url}}`) giữ nguyên một phần tử như Postman.
72. **Auth `inherit` → không ghi `auth`** (Postman hiểu là kế thừa); `none` → `noauth`.
73. **Hộp thoại Save ở main**, renderer chỉ gửi id + tuỳ chọn; tên file gợi ý `<Tên>.postman_collection.json` / `<Tên>.postman_environment.json`, ký tự không hợp lệ thay bằng `_`.
74. **Export Environment làm luôn ở Step 12** (spec xếp Phase 2), dùng chung serializer biến; giữ `type: "secret"`.
75. **Toolbar "Export" export collection chứa node đang chọn** ở sidebar; chưa chọn thì nhắc chọn.

## Step 13

76. **Tokenizer riêng cho cú pháp shell** (bash quotes/`$'…'`/`\` nối dòng, CMD `^`, PowerShell `` ` `` và `''`) thay vì thư viện — đủ cho mọi định dạng "Copy as cURL" phổ biến (Chrome bash/cmd, Postman, Insomnia), có test cho từng loại.
77. **Import cURL tạo tab request chưa lưu**, không tạo collection (giống Postman); dùng chung wizard Import (Raw text) và `ImportResult.requests`.
78. **Dán lệnh `curl …` vào ô URL tự chuyển thành request** — parser là hàm thuần nên chạy ngay ở renderer, không cần IPC.
79. **`-d 'a=1&b=2'` (không Content-Type hoặc form-urlencoded) → body urlencoded** đã decode; JSON → raw json; còn lại raw text. Header `Authorization: Bearer …` giữ nguyên là header (không đổi sang tab Auth) để giữ đúng lệnh gốc.
80. **"Copy as cURL" resolve biến** (lệnh chạy được ngay, gồm cả secret vì user chủ động copy); hộp thoại Generate Code (Step 14) có công tắc bật/tắt.
81. **Generator cURL là `CodeGenerator` thứ nhất** của kiến trúc codegen (`core/codegen/`), chạy ở main qua `codegen:generate` để biến/secret chỉ đọc ở main. Bỏ `CurlExporter` riêng — trùng chức năng.
82. **Clipboard qua IPC** (`clipboard:writeText` ở main) — renderer bị từ chối mọi permission nên `navigator.clipboard` thất bại.

## Step 14

83. **Làm đủ 17 ngôn ngữ của spec ngay** (19 generator gồm 3 biến thể cURL) thay vì chỉ 6 của MVP — mỗi generator là một hàm thuần nhỏ, và máy dev có sẵn toolchain để kiểm tra phần lớn bằng compile thật.
84. **Generator in `response.text`/body dạng chuỗi**, không gọi `response.json()` như ví dụ trong spec — snippet không bị lỗi với response không phải JSON.
85. **Indent theo quy ước từng ngôn ngữ** (Python/PHP/Java/C# 4 space, Go tab, JS/Ruby/Dart 2 space); `GeneratorOptions.indent` chỉ để ghi đè.
86. **Header `Content-Type` user tự đặt cho body form-data bị bỏ qua — cả khi gửi lẫn khi sinh code** (bug tìm thấy nhờ test codegen: `multipart/form-data` không có boundary làm server không parse được). Giống Postman.
87. **Modal Generate Code: "Resolve environment variables" mặc định tắt** (code an toàn để chia sẻ), khác "Copy as cURL" (mặc định resolve để chạy ngay); lựa chọn được nhớ.

## Step 15

88. **Tìm kiếm chạy trong renderer trên cây đã nạp**, không qua IPC/SQL — sidebar luôn có sẵn toàn bộ `TreeNode` (tên, method, URL); 10.000 request tìm < 50ms (có test). Không cần FTS5.
89. **Xếp hạng**: mọi token phải khớp; điểm cao nhất khi khớp tên (đầu tên > đầu từ > chứa > subsequence kiểu "gtusr" → "Get user"), rồi URL, rồi đường dẫn folder; hoà điểm ưu tiên request, tên ngắn.
90. **Một palette cho hai chế độ**: ⌘K tìm mọi thứ (collection/folder mở rộng trong sidebar, request mở tab), ⌘P chỉ request, query rỗng thì request đang mở tab lên đầu.
91. **Nhãn phím tắt theo nền tảng** (`⌘K` trên macOS, `Ctrl+K` nơi khác) qua `shortcut()`.

## Step 16

92. **Một object `AppSettings` trong `app_settings['app.settings']`**, có default và `sanitizeSettings()` (lọc patch không tin cậy từ renderer hay file backup — chỉ nhận giá trị hợp lệ, bỏ phần còn lại). Main đọc qua `SettingsService` (cache + listener: log level). `history.limit` riêng trước đó gộp vào đây.
93. **Giá trị mặc định toàn cục của request** (timeout, redirect, SSL) lấy từ Settings mỗi lần Send; Settings tab của request vẫn ghi đè được.
94. **Font size phóng to theo rem**: đặt font-size của `<html>` theo tỉ lệ `fontSize / 13`, body = `0.8125rem` → toàn bộ UI Tailwind (rem) và Monaco đổi theo.
95. **Theme System = bỏ `data-theme`** để CSS theo `prefers-color-scheme`; Monaco nghe `matchMedia` để đổi theme khi OS đổi.
96. **Backup là một định dạng import/export (`localman-backup`, version 1)** dùng lại `Exporter`/`Importer` và wizard pipeline; restore sinh id mới cho mọi thứ nên Merge không đụng dữ liệu hiện có. Replace xoá collections/environments/globals rồi chèn, áp settings và environment đang active từ backup; history và tab không bị đụng (tab của request mất được giữ thành draft như #40).
97. **Backup mặc định không kèm secret**; khi restore một backup như vậy, wizard báo trước secret sẽ trống.
98. **Log ghi file `logs/localman.log`** (append đồng bộ — ở mức warn rất ít log), xoay vòng một bản `.1` ở 5 MB.
99. **Proxy và Certificates chưa có mục trong Settings** — thuộc Phase 2; không thêm UI chưa hoạt động.

## Step 17

100. **Coverage đo ở lớp logic** (core, main services/database, shared, renderer stores/features `.ts`) với ngưỡng 85% dòng / 75% nhánh trong `npm run test:coverage`; view React được kiểm bằng e2e và một số component test (React Testing Library + jsdom, bật theo file bằng `// @vitest-environment jsdom`).
101. **HTTPS test bằng cert self-signed sinh bằng `openssl` lúc chạy** (skip nếu không có openssl) — kiểm tra cả SSL verification bật (TLS_ERROR) lẫn tắt (đo thời gian TLS).
102. **Regex tìm kiếm compile một lần mỗi query** — đo coverage làm lộ việc tạo regex cho từng node (chậm với 10k node).

## Scripts (Phase 2)

103. **QuickJS single-file (`@jitl/quickjs-singlefile-cjs-release-sync`)** — WASM nhúng trong JS, không file `.wasm` riêng, không native module; nạp ~25 ms một lần rồi dùng lại.
104. **Sandbox không gọi ngược host**: `prelude.js` (chạy trong VM) cài `pm`, `expect`, `console`, `crypto.randomUUID`, `btoa/atob`; dữ liệu vào/ra là JSON. Đơn giản hơn và an toàn hơn việc expose hàm host vào VM.
105. **Mỗi script một context mới**, biến được nối tiếp giữa các script (collection → folder → request) và từ Pre-request sang Post-response (biến local sống trong một lần Send).
106. **Pre-request lỗi → không gửi request**, trả `SCRIPT_ERROR` (Technical details chứa console của script và số dòng). Postman vẫn gửi; ở đây chặn để không gửi request với biến chưa đúng. **Post-response lỗi → một test thất bại**, response vẫn hiển thị.
107. **Biến do script đặt được lưu vào DB sau mỗi phase**; biến đã có giữ cờ secret, biến mới là thường. Không có environment active thì `pm.environment.set` bị bỏ qua kèm cảnh báo trong Console.
108. **Monaco có khai báo kiểu `pm`** (`addExtraLib`) + danh sách snippet cho các việc phổ biến (UUID, timestamp, random, lưu token từ JSON, kiểm tra status).
109. **Script chạy trên main thread với deadline 5 s / 64 MB** (`ponytail`): đủ cho script ngắn; worker nếu sau này cần script dài.
