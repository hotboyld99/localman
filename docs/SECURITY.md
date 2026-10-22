# Security

Localman giữ token, password, certificate của user. Nguyên tắc: dữ liệu không rời máy trừ request user tự gửi; renderer bị coi là không tin cậy.

## Electron hardening (đã áp dụng từ Step 1)

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
- Preload chỉ expose `window.api` (typed) qua `contextBridge`; không expose `ipcRenderer` thô.
- CSP: `default-src 'self'; script-src 'self'; connect-src 'self'` — renderer không tự gọi network.
- Chặn `will-navigate`; `window.open` bị deny, link http(s) mở bằng trình duyệt hệ thống.
- `setPermissionRequestHandler` từ chối mọi quyền (camera, mic, geolocation, notifications...).
- ESLint chặn renderer import `fs`, `path`, `electron`, `child_process`, `os`, `crypto`, `node:*`.

## Không telemetry

Không analytics, crash reporter hay auto-update ping. Request duy nhất ra ngoài là request user bấm Send (và Runner phase 2).

## Secrets

- Secret variable (`is_secret = 1`) và passphrase certificate được mã hoá bằng Electron `safeStorage` (Keychain trên macOS, DPAPI trên Windows, libsecret/kwallet trên Linux) trước khi ghi SQLite.
- Định dạng lưu: `enc:v1:<base64>`; giá trị không có tiền tố được đọc như plaintext (tương thích ngược).
- `LOCALMAN_DISABLE_KEYCHAIN=1` tắt keychain (chỉ dùng cho e2e test, tránh hộp thoại keychain của OS).
- Nếu `safeStorage.isEncryptionAvailable()` là false (Linux không có keyring), lưu plaintext và hiển thị cảnh báo trong Settings → Storage.
- UI: secret hiển thị `••••` với nút reveal; tooltip variable dùng `maskSecret()`.
- Backup: mặc định không export secret (giá trị secret để trống, kể cả biến collection/global); "Include secret values" hiện cảnh báo. Restore Replace hiện cảnh báo xoá dữ liệu.
- Settings → Data cho biết secret có đang được mã hoá bằng OS keychain hay không.

## Logging

- Level: `error | warn | info | debug`; production mặc định `warn`, đổi được ở Settings → History. Ghi ra `logs/localman.log` (xoay vòng `.1` khi quá 5 MB).
- Không log raw `Authorization`, `Cookie`, `Set-Cookie`, `Proxy-Authorization`, API key, password: `redactHeaders()` thay giá trị bằng `maskSecret(value)` trước khi log/Developer Console.
- Giá trị của biến secret xuất hiện ở bất kỳ đâu trong URL/header của Console và History đều bị thay bằng dạng mask (`redactValues`).
- Redirect sang origin khác: bỏ `Authorization` và `Cookie` trước khi gửi tiếp.
- History lưu URL đã mask query param có tên giống secret (`token`, `key`, `api_key`, `password`, `secret`, `signature`).

## Scripts

- Pre-request / Post-response chạy trong **QuickJS (WASM)** (`quickjs-emscripten`, bản single-file, không native module): một context mới cho mỗi script, không có `require`, `process`, `fetch`, filesystem hay network; `pm.sendRequest` bị tắt.
- Giới hạn: 5 giây (interrupt handler) và 64 MB bộ nhớ mỗi script; vòng lặp vô hạn / phình bộ nhớ trả về lỗi thay vì treo app.
- Không `eval` / `new Function` trong renderer (CSP `script-src 'self'` cũng chặn). Sandbox nhận/trả dữ liệu thuần JSON, không gọi ngược vào host.
- `crypto.randomUUID()` / `Math.random()` trong sandbox đủ cho dữ liệu test, **không** dùng để sinh secret.
- Console của script đi qua `redactValues` (giá trị biến secret bị mask) trước khi hiện ở tab Console.
- ponytail: script chạy trên main thread với deadline 5 s; chuyển sang worker nếu cần script chạy lâu.

## TLS / Proxy

- SSL verification mặc định ON; tắt được global hoặc theo request (hiển thị cảnh báo trên response).
- Client certificate file copy vào `<workspace>/certificates/`, passphrase mã hoá bằng `safeStorage`.
- Proxy password mã hoá như secret.

## File access

- Main chỉ đọc file mà user chọn qua dialog hoặc path đã lưu trong request (form-data/binary). Renderer không truyền path tuỳ ý để đọc nội dung về renderer.
- Response lớn ghi temp file trong thư mục tạm của app; dọn khi đóng tab/app.
