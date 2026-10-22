# Code generator

## Interface

```ts
interface GeneratorOptions {
  indent: string;            // mặc định 4 spaces ("  " cho JS/Dart)
  followRedirects: boolean;
  timeoutMs?: number;
}

interface CodeGenerator {
  id: string;                // 'python-requests'
  name: string;              // 'Python - Requests'
  language: string;          // tên Monaco language: 'python'
  generate(request: ResolvedHttpRequest, options: GeneratorOptions): string;
}
```

- Mỗi generator là một file trong `src/core/codegen/`, thuần, không I/O; `registry.ts` export mảng `generators`.
- Thêm ngôn ngữ = thêm 1 file + 1 dòng trong registry + 1 snapshot test.
- Helpers dùng chung (`codegen/utils.ts`): escape string theo ngôn ngữ (single/double quote, heredoc), split URL/query, nhận diện JSON body để sinh object literal (`json=payload` cho Python, `json_encode([...])` cho PHP).

## Chuẩn bị request (`prepare.ts`)

`prepareForCodegen(request, effectiveAuth)` → `ResolvedHttpRequest`:
- chỉ header đang bật; auth (đã resolve kế thừa) áp vào header/query bằng cùng `applyAuth` của HTTP engine;
- thêm `Content-Type` cho raw/urlencoded nếu user chưa đặt (code sinh ra gửi giống hệt app);
- bỏ field form bị tắt; raw rỗng → không có body.

## cURL (Step 13)

| id | Shell | Quoting | Nối dòng |
|---|---|---|---|
| `curl` | bash/zsh | `'…'`, `'` → `'\''` | `\` |
| `curl-powershell` | PowerShell 7.3+ | `'…'`, `'` → `''`; gọi `curl.exe` (tránh alias `curl` = Invoke-WebRequest của Windows PowerShell 5) | `` ` `` |
| `curl-cmd` | Windows CMD | `"…"`, `"` → `\"` | `^` |

- Body raw nhiều dòng: CMD không giữ được xuống dòng trong chuỗi → JSON được minify, loại khác nối dòng bằng khoảng trắng.
- CMD vẫn mở rộng `%VAR%` trong chuỗi; giá trị chứa `%` có thể cần sửa tay.
- `--data-urlencode`: curl chỉ encode phần giá trị, nên tên trường được encode sẵn.
- form-data text bắt đầu bằng `@`/`<` dùng `--form-string` để curl không hiểu nhầm là file.
- Test: snapshot, round-trip (generate → parse) cho cả 3 shell, và chạy lệnh bash sinh ra bằng **curl thật** tới server local để so request nhận được.

## Luồng

```
Renderer (modal "</> Code")
 → window.api.codegen.generate(draft, languageId, { resolveVariables })
 → main: resolveVariables ? VariableResolver(draft) : giữ nguyên {{var}}
 → apply auth thành header/query (Bearer/Basic/API key)
 → generator.generate(resolved, options)
 → string → Monaco (read-only) + Copy
```

- `resolveVariables: false` giữ nguyên `{{base_url}}` trong code; `true` thay bằng giá trị hiện tại (secret cũng được thay vì user chủ động bật — modal hiển thị cảnh báo nhỏ).
- form-data file: sinh code mở file theo path (`open(path, 'rb')`, `CURLFile`, `--form 'avatar=@/path'`).
- Binary body: đọc file theo path.

## Ngôn ngữ (19 generator, `src/core/codegen/`)

| File | Generator | Kiểm tra cú pháp trong test |
|---|---|---|
| `curl.ts` | cURL (bash), cURL (PowerShell), cURL (Windows CMD) | `bash -n`; bash còn được chạy thật bằng `curl` |
| `javascript.ts` | JavaScript Fetch, JavaScript Axios, Node.js Fetch, Node.js Axios | `node --check` |
| `python.ts` | Python Requests, Python HTTPX | `python3 -m py_compile` |
| `php.ts` | PHP cURL, PHP Guzzle | `php -l` |
| `jvm.ts` | Java OkHttp, Java HttpClient, Kotlin OkHttp | `javac` (HttpClient, compile đầy đủ) |
| `csharp.ts` | C# HttpClient | `csc` (compile đầy đủ) |
| `go.ts` | Go net/http | `go vet` (type-check đầy đủ, bắt import thừa) |
| `ruby.ts` | Ruby Net::HTTP | `ruby -c` |
| `swift.ts` | Swift URLSession | `swiftc -parse` |
| `dart.ts` | Dart http | — (chưa có toolchain) |

Kiểm tra bị bỏ qua (skip) nếu máy không có toolchain tương ứng; OkHttp/Kotlin/Dart cần thư viện ngoài nên chỉ có snapshot.

Quy ước chung:
- Body JSON hợp lệ → literal của ngôn ngữ (dict Python + `json=`, mảng PHP + `json_encode`, object JS + `JSON.stringify`/`data`); JSON có `{{var}}` chưa resolve → chuỗi thô.
- Multipart: không bao giờ ghi `Content-Type` cố định — để thư viện sinh boundary (Java HttpClient/Swift tự ghép part kèm boundary).
- Import (Go, Java, Kotlin, C#) suy ra từ chính code sinh ra, nên không thừa/thiếu.
- Java HttpClient bỏ header bị JDK cấm (`Host`, `Content-Length`, `Connection`, `Expect`, `Upgrade`) kèm comment; C# đặt header `Content-*` lên `request.Content`.
- In ra status và body dạng text (`response.text`, không `response.json()`) để không lỗi với response không phải JSON.
- File: JS trình duyệt dùng `fileInput.files[0]` (trình duyệt không đọc được đường dẫn); Node dùng `fs.openAsBlob`.

## Modal "</> Code"

Nút `</>` cạnh Send, menu "Generate Code" trong sidebar và tab. Danh sách ngôn ngữ lấy từ `codegen:languages`; công tắc "Resolve environment variables" (mặc định tắt, có cảnh báo secret khi bật); "Copy Code" ghi clipboard qua main. Ngôn ngữ và công tắc được nhớ ở `app_settings['codegen.prefs']`.

## Test

`tests/unit/codegen.test.ts`: 8 request mẫu (GET + query + Bearer, POST JSON, chuỗi khó `' " \ $ \` #{ ${ \( é 🚀` + `{{var}}`, form-data có file + Basic, urlencoded, binary, HEAD + API key query, DELETE với header `Host`) × 19 generator → snapshot (`tests/unit/__snapshots__/codegen.test.ts.snap`), kiểm tra format Python/PHP đúng ví dụ spec, và compile/parse bằng toolchain như bảng trên.
