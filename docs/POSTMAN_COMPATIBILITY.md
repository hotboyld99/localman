# Postman compatibility

Postman là định dạng ở biên, **không** phải schema nội bộ.

```
Postman JSON → postman/parser.ts → domain (Collection, Folder, HttpRequest, Variable) → DB
DB → domain → postman/serializer.ts → Postman Collection v2.1 JSON
```

## Collection v2.0 / v2.1 — Import

Nhận diện qua `info.schema` (`.../v2.0.0/collection.json` hoặc `.../v2.1.0/collection.json`). Khác biệt chính: v2.0 cho phép `url` là string và auth dạng object-theo-type (`auth.bearer = { token }`), v2.1 dùng mảng `[{ key, value, type }]` — parser chấp nhận cả hai.

| Postman | Localman | Ghi chú |
|---|---|---|
| `info.name`, `info.description` | `Collection.name/description` | description có thể là string hoặc `{ content }` |
| `item[]` có `item` | `Folder` (đệ quy, `parentFolderId`) | thứ tự giữ qua `sortOrder` |
| `item[]` có `request` | `HttpRequest` | |
| `request` dạng string | GET với URL đó | |
| `request.method` | `method` | method lạ → giữ GET + warning |
| `request.url` (string hoặc object) | `url` = `raw` (hoặc dựng từ protocol/host/path), `params` = `url.query` | `disabled: true` → `enabled: false` |
| `url.variable` (path `:id`) | giữ trong URL; giá trị thành warning | path variables UI phase sau |
| `request.header[]` | `headers` | |
| `request.auth` | `auth` | `noauth`, `bearer`, `basic`, `apikey` (`in: header/query`); khác → `inherit` + warning |
| `request.body.mode = raw` | `raw` + `options.raw.language` | json/text/xml/html/javascript |
| `body.mode = formdata` | `form-data` (`type: text/file`, `src` → path) | |
| `body.mode = urlencoded` | `urlencoded` | |
| `body.mode = file` | `binary` (`file.src`) | |
| `body.mode = graphql` | raw JSON `{query, variables}` + warning | GraphQL phase 3 |
| `event[listen=prerequest]` | `scripts.preRequest` (nối `script.exec[]`) | |
| `event[listen=test]` | `scripts.tests` | |
| `variable[]` (collection) | `collection_variables` | |
| `auth`/`event` ở collection/folder | `Collection.auth/scripts`, `Folder.auth/scripts` | |
| `response[]` (examples) | bỏ qua + warning | Request examples phase 2 |
| `protocolProfileBehavior`, `proxy`, `certificate` | bỏ qua + warning | |
| auth `oauth2`, `digest`, `hawk`, `awsv4`, `ntlm`... | `inherit` + warning | |

Thêm các trường hợp đã xử lý:

- `header` dạng chuỗi (v2.0): mỗi dòng `Key: value`, dòng bắt đầu `//` là header bị tắt.
- `url` object không có `raw`: dựng lại từ `protocol/host/port/path/query/hash`.
- Raw body không có `options.raw.language`: suy ra từ header `Content-Type` (json/xml), mặc định `text`.
- Method ngoài GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS → GET + cảnh báo.
- `item` là `null`, string hay số → bỏ qua; giá trị không phải chuỗi → chuyển thành chuỗi (object → JSON).
- Postman Collection v1 (`requests` + `order`) và OpenAPI/Swagger: báo lỗi rõ ràng thay vì import sai.
- Scripts (`event`) được import đầy đủ ở collection/folder/request và **chạy** khi Send (xem mục Scripts).

Field không hỗ trợ **không crash**: thu thập vào `ImportAnalysis.warnings` dạng
`Unsupported Postman feature: example responses (12)`, hiển thị ở bước Preview.

## Export (v2.1)

- `info: { _postman_id, name, description, schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" }`.
- `url` xuất dạng object `{ raw, protocol, host[], path[], query[] }` (Postman cần object để hiển thị params); `raw` luôn có.
- Body: `raw` kèm `options.raw.language`; form-data file → `{ type: "file", src }`.
- Auth v2.1 dạng mảng key/value; `inherit` → không ghi `auth` (Postman hiểu là inherit).
- Scripts → `event[]` với `script.exec` tách theo dòng, `type: "text/javascript"`.
- Secret variable: export giá trị thật **chỉ khi** user bật "Include secret variable values" (có cảnh báo); mặc định xuất rỗng.
- Biến collection xuất `type: "string"`: schema v2.1 chỉ cho `string | boolean | any | number`, nên cờ secret của **biến collection** không giữ được qua file Postman (giá trị vẫn bị xoá trống nếu không include). File environment giữ `type: "secret"`.
- Folder và request xen kẽ theo `sort_order`; folder/request đã xoá mềm không được export.
- Request examples (`response`) luôn là `[]`.
- Mọi file export được kiểm tra bằng **JSON schema chính thức** của Postman v2.1 (`tests/fixtures/postman/schema/collection-v2.1.json`, validate bằng `ajv-draft-04` trong unit test và e2e).

## Environment

Import: `{ name, values: [{ key, value, enabled, type? }] }`; `type: "secret"` → `isSecret: true`.
Export: `<Name>.postman_environment.json` với `_postman_variable_scope: "environment"`.

## Kiểm thử

`tests/fixtures/postman/`: `simple.json`, `nested-folders.json`, `auth.json`, `variables.json`, `form-data.json`, `scripts.json`, `legacy-v2.0.json`, `environment.json`. Collection lớn được sinh trong test (10.000 request ở unit test, ~50 MB / 20.000 request ở e2e) thay vì commit một file `large.json` hàng chục MB.
Mỗi fixture: import → domain → export → validate schema → import lại → so sánh semantics (tên, thứ tự con của mỗi folder, method, url, params, headers, auth, body, scripts, description, variables), không so từng byte. Có thêm vòng qua DB (`ImportService` → `ExportService` → import lại) và e2e qua UI.

## Scripts (`pm` API)

Chạy theo thứ tự collection → folder (ngoài vào trong) → request, cho cả Pre-request lẫn Post-response.

| Postman | Hỗ trợ |
|---|---|
| `pm.environment` / `pm.collectionVariables` / `pm.globals`: `get, set, unset, has, clear, toObject, replaceIn` | ✅ (giá trị được lưu sau khi script chạy) |
| `pm.variables.get/set/has/replaceIn` (local > environment > collection > global) | ✅ |
| `pm.request.method`, `pm.request.url.toString()/update()`, `pm.request.headers.get/add/upsert/remove`, `pm.request.body.raw` | ✅ (Pre-request) |
| `pm.response.code/status/responseTime/responseSize/headers/text()/json()`, `pm.response.to.have.status/header/body/jsonBody`, `pm.response.to.be.ok/success/error/json` | ✅ |
| `pm.test`, `pm.expect` (chai: `to.be/have/not/deep`, `equal, eql, include, property, a/an, above, below, least, most, lengthOf, match, oneOf, ok, true, false, null, undefined, exist, empty`) | ✅ |
| Simplified API: `test()`, `expect().toBe/toEqual/toBeDefined/…`, `response.status/json()` | ✅ |
| `crypto.randomUUID()`, `btoa/atob`, `console.*`, `pm.info`, `postman.setEnvironmentVariable` (legacy) | ✅ |
| `pm.sendRequest`, `require(...)` (lodash, moment, …), `setTimeout`, `pm.cookies`, `pm.vault` | ❌ |
