Bạn là Senior Full-stack Engineer + Software Architect.

Hãy thiết kế và phát triển một ứng dụng Desktop API Client tương tự Postman, nhưng tập trung vào:

- Hoạt động hoàn toàn local.
- Không cần đăng nhập.
- Không cần cloud.
- Không telemetry.
- Không gửi dữ liệu người dùng ra server ngoài.
- Dữ liệu Collections, Requests, Environments, History... lưu trên máy.
- Có khả năng Import/Export tương thích với Postman Collection.
- Có chức năng Generate Code từ request.
- UX nhanh, nhẹ, dễ sử dụng.

Tên tạm thời của ứng dụng:

Localman

## 1. Technology Stack

Sử dụng:

Desktop:
- Electron

Frontend:
- React
- TypeScript
- Vite
- TailwindCSS
- Zustand hoặc Redux Toolkit

Backend/Desktop services:
- Node.js
- TypeScript

Database:
- SQLite

ORM:
- Drizzle ORM hoặc Prisma

HTTP Client:
- undici / native fetch
- Có thể dùng axios nếu thực sự cần

Code editor:
- Monaco Editor

JSON Viewer:
- Monaco Editor hoặc component tree JSON riêng

Terminal/log:
- xterm.js nếu cần

Build:
- electron-builder

Testing:
- Vitest
- React Testing Library
- Playwright

Không phụ thuộc backend server bên ngoài.

Electron Main Process chịu trách nhiệm:
- HTTP request
- filesystem
- SQLite
- import/export
- SSL/TLS
- proxy
- certificate
- code generation
- IPC

Renderer không được trực tiếp truy cập filesystem hoặc Node.js API.

Sử dụng:

contextIsolation: true
nodeIntegration: false

Thiết kế IPC API rõ ràng giữa Renderer và Main Process.

---

# 2. UI tổng thể

Thiết kế giao diện tương tự Postman nhưng hiện đại và đơn giản hơn.

Layout:

┌─────────────────────────────────────────────┐
│ Toolbar                                     │
├────────────┬────────────────────────────────┤
│ Sidebar    │ Tabs                           │
│            ├────────────────────────────────┤
│ Collection │ Request Editor                 │
│ Env        │                                │
│ History    │                                │
│            ├────────────────────────────────┤
│            │ Response Viewer                │
└────────────┴────────────────────────────────┘

Sidebar gồm:

- Collections
- Environments
- History

Toolbar:

- New Request
- New Collection
- Import
- Export
- Environment Selector
- Settings

---

# 3. Request Tabs

Cho phép mở nhiều Request cùng lúc dưới dạng tab.

Ví dụ:

[ GET User ] [ POST Login * ] [ PUT Profile ] [+]

Dấu `*` cho biết request có thay đổi chưa save.

Hỗ trợ:

- mở tab
- đóng tab
- duplicate tab
- reorder tab
- restore tabs khi mở lại app

---

# 4. HTTP Request Editor

Request editor gồm:

Method dropdown:

GET
POST
PUT
PATCH
DELETE
HEAD
OPTIONS

URL:

https://api.example.com/users/{{user_id}}

Button:

Send

Shortcut:

Ctrl/Cmd + Enter

---

# 5. Query Params

Tab:

Params

Hiển thị dạng table:

| Enable | Key | Value | Description |
|--------|-----|-------|-------------|

Ví dụ:

page = 1
limit = 20
search = hello

Khi sửa params phải tự động update URL.

Khi sửa URL phải parse query string ngược lại vào Params.

---

# 6. Headers

Table:

| Enable | Key | Value | Description |

Ví dụ:

Authorization
Bearer {{access_token}}

Content-Type
application/json

User-Agent

Có autocomplete cho các HTTP header phổ biến.

Cho phép enable/disable từng header.

---

# 7. Authentication

Request hỗ trợ:

No Auth

Bearer Token

Basic Auth

API Key

API Key cho phép:

Add to:
- Header
- Query Params

OAuth 2.0 có thể để phase sau.

---

# 8. Request Body

Các loại:

none

form-data

x-www-form-urlencoded

raw

binary

Raw hỗ trợ:

JSON
Text
XML
HTML
JavaScript

JSON dùng Monaco Editor.

Có:

Format JSON

Validate JSON

Minify JSON

---

# 9. File Upload

form-data phải hỗ trợ:

Text
File

Ví dụ:

avatar -> /Users/user/avatar.png

Electron Main Process đọc file và gửi multipart request.

Không load toàn bộ file lớn vào Renderer memory.

---

# 10. Response Viewer

Sau khi Send request, hiển thị:

Status:
200 OK

Time:
245 ms

Size:
12.4 KB

Tabs:

Body
Headers
Cookies
Console

Body hỗ trợ:

Pretty
Raw
Preview

Pretty formatter:

JSON
XML
HTML
Text

JSON Viewer hỗ trợ:

- syntax highlight
- collapse object
- expand object
- search
- copy property
- copy JSON path

Ví dụ:

data.users[0].id

---

# 11. Response metadata

Hiển thị:

DNS Time
TCP Time
TLS Time
TTFB
Download Time
Total Time

Nếu thư viện HTTP cho phép thu thập.

Nếu không thu thập đầy đủ thì ít nhất:

Total Time
Response Size

---

# 12. Collections

Collection cấu trúc:

Collection
 ├── Folder
 │    ├── Request
 │    └── Request
 │
 ├── Folder
 │    └── Request
 │
 └── Request

Cho phép:

Create Collection
Rename Collection
Delete Collection
Duplicate Collection

Create Folder
Rename Folder
Delete Folder
Duplicate Folder

Create Request
Rename Request
Delete Request
Duplicate Request

Drag & Drop:

- request giữa folder
- folder giữa collection
- reorder request
- reorder folder

---

# 13. Request Save

Request có thể:

Save
Save As
Duplicate

Request lưu:

name
method
url
params
headers
auth
body
scripts
description

---

# 14. Environments

Environment gồm:

Development
Staging
Production

Mỗi environment có variables.

Ví dụ:

base_url
https://api.dev.com

token
abc123

user_id
100

Table:

| Enable | Variable | Initial Value | Current Value |

Có thể đơn giản hóa thành:

| Variable | Value | Secret |

Secret phải được mask.

---

# 15. Variables

Variable syntax:

{{variable_name}}

Ví dụ:

{{base_url}}/users/{{user_id}}

Có thể sử dụng variable trong:

URL

Params

Headers

Authorization

Body

Scripts

Priority resolve:

1. Local variables
2. Environment variables
3. Collection variables
4. Global variables

Nếu variable không tồn tại:

highlight màu cảnh báo.

Hover:

hiển thị resolved value.

---

# 16. Global Variables

Có Global Environment riêng.

Ví dụ:

GLOBAL:
api_version = v1

Sau đó:

{{base_url}}/{{api_version}}/users

---

# 17. Collection Variables

Collection có variables riêng.

Ví dụ:

Collection:
User API

variables:

service_url
version

---

# 18. History

Lưu request history local.

History entry:

timestamp
method
url
status
duration
request
response metadata

Không bắt buộc lưu toàn bộ response body nếu body quá lớn.

Settings:

Max History:
100
500
1000
Unlimited

Có:

Clear history

Search history

Filter:

GET
POST
PUT
DELETE
PATCH

---

# 19. Import Postman

Ứng dụng phải hỗ trợ Import:

Postman Collection v2.0

Postman Collection v2.1

File:

.json

Parse các thành phần:

info

item

request

response

auth

event

variable

folder

header

query

body

url

description

Nếu có field không hỗ trợ:

không crash.

Log warning:

Unsupported Postman feature:
- example responses
- OAuth configuration
...

Import Wizard:

Select file

→ Analyze

→ Preview

→ Import

Hiển thị:

Collections: 2
Folders: 15
Requests: 120
Variables: 20

---

# 20. Import Postman Environment

Hỗ trợ file:

Postman Environment JSON.

Ví dụ:

{
  "name": "Development",
  "values": [
    {
      "key": "base_url",
      "value": "https://api.dev.com",
      "enabled": true
    }
  ]
}

Convert vào environment local.

---

# 21. Export Postman

Collection có:

Export

Options:

Postman Collection v2.1

Export phải tạo JSON có thể Import trở lại Postman.

Mapping đầy đủ nhất có thể:

Collection
Folder
Request
URL
Params
Headers
Body
Auth
Variables
Scripts

---

# 22. Export Environment

Export environment dưới format Postman Environment.

File ví dụ:

Development.postman_environment.json

---

# 23. Import cURL

Hỗ trợ:

Import → Raw Text

Paste:

curl -X POST 
'https://api.example.com/login' 
-H 'Content-Type: application/json' 
-H 'Authorization: Bearer xxx' 
-d '{
  "username":"admin",
  "password":"123456"
}'

Parser tự động convert thành Request.

Parse:

method
URL
headers
body
query

---

# 24. Copy as cURL

Mỗi request có:

Copy → cURL

Ví dụ:

curl --request POST 
  --url 'https://api.example.com/users' 
  --header 'Authorization: Bearer abc' 
  --header 'Content-Type: application/json' 
  --data '{
    "name": "John"
  }'

Hỗ trợ:

bash
PowerShell
Windows CMD nếu có thể.

---

# 25. Generate Code

Đây là chức năng quan trọng.

Button:

</> Code

Khi click mở modal:

Generate Code

Languages:

cURL
JavaScript Fetch
JavaScript Axios
Node.js Fetch
Node.js Axios
Python Requests
Python HTTPX
PHP cURL
PHP Guzzle
Java OkHttp
Java HttpClient
C# HttpClient
Go net/http
Ruby Net::HTTP
Swift URLSession
Dart HTTP
Kotlin OkHttp

Ví dụ request:

POST {{base_url}}/users

Headers:

Authorization: Bearer {{token}}
Content-Type: application/json

Body:

{
  "name": "John"
}

Generate Python:

import requests

url = "https://api.example.com/users"

headers = {
    "Authorization": "Bearer abc",
    "Content-Type": "application/json"
}

payload = {
    "name": "John"
}

response = requests.post(
    url,
    headers=headers,
    json=payload
)

print(response.status_code)
print(response.json())

Generate PHP:

$ch = curl_init();

curl_setopt_array($ch, [
    CURLOPT_URL => 'https://api.example.com/users',
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CUSTOMREQUEST => 'POST',
    CURLOPT_HTTPHEADER => [
        'Authorization: Bearer abc',
        'Content-Type: application/json'
    ],
    CURLOPT_POSTFIELDS => json_encode([
        'name' => 'John'
    ])
]);

$response = curl_exec($ch);

curl_close($ch);

echo $response;

Cho phép:

Resolve environment variables:
ON/OFF

ON:

{{base_url}} → https://api.example.com

OFF:

giữ nguyên {{base_url}}

Có:

Copy Code

---

# 26. Code Generator Architecture

Không hard-code generator trong React component.

Thiết kế interface:

interface CodeGenerator {
    id: string;
    name: string;
    language: string;

    generate(
        request: ResolvedHttpRequest,
        options: GeneratorOptions
    ): string;
}

Ví dụ:

CurlGenerator

PythonRequestsGenerator

PhpCurlGenerator

JavascriptFetchGenerator

GoHttpGenerator

Các generator nằm:

src/core/codegen/

Ví dụ:

codegen/
  curl.ts
  javascript-fetch.ts
  javascript-axios.ts
  python-requests.ts
  python-httpx.ts
  php-curl.ts
  php-guzzle.ts
  java-okhttp.ts
  csharp-httpclient.ts
  go-http.ts

Dễ thêm language mới.

---

# 27. Pre-request Script

Request hỗ trợ:

Pre-request Script

Sử dụng JavaScript.

Ví dụ:

pm.environment.set(
    "timestamp",
    Date.now().toString()
);

Có API compatibility cơ bản với Postman:

pm.environment.get()

pm.environment.set()

pm.collectionVariables.get()

pm.collectionVariables.set()

pm.globals.get()

pm.globals.set()

pm.variables.get()

Có:

console.log()

Script chạy trong sandbox.

TUYỆT ĐỐI không dùng trực tiếp:

eval()

hoặc

new Function()

trong Renderer.

Dùng sandbox an toàn ở Main Process/Worker.

Có thể nghiên cứu:

isolated-vm

hoặc VM sandbox phù hợp.

---

# 28. Tests Script

Có tab:

Tests

Ví dụ:

pm.test("Status code is 200", function () {
    pm.response.to.have.status(200);
});

Phase đầu có thể hỗ trợ simplified API:

test("Status 200", () => {
    expect(response.status).toBe(200);
});

test("Has token", () => {
    const json = response.json();

    expect(json.token).toBeDefined();
});

Hiển thị:

Tests

✓ Status 200
✓ Has token
✗ User exists

2 passed
1 failed

---

# 29. Dynamic Variables

Hỗ trợ:

{{$timestamp}}

{{$randomUUID}}

{{$randomInt}}

{{$randomEmail}}

Ví dụ:

{
    "request_id": "{{$randomUUID}}",
    "timestamp": "{{$timestamp}}"
}

---

# 30. Cookie Manager

Lưu cookies theo domain.

Ví dụ:

example.com

session_id
csrf_token

Cookie jar được quản lý tự động.

UI:

Cookies

domain
name
value
path
expires

---

# 31. SSL Settings

Settings:

SSL Certificate Verification

ON/OFF

Client Certificates

Add certificate:

Host
Port
CRT
KEY
PFX
Passphrase

Dữ liệu certificate chỉ lưu local.

Secret phải được bảo vệ tốt nhất có thể.

---

# 32. Proxy

Settings:

Use System Proxy

No Proxy

Custom Proxy

HTTP Proxy

HTTPS Proxy

Example:

http://127.0.0.1:8080

Optional authentication:

username
password

---

# 33. Redirect

Option:

Automatically follow redirects

Max redirects:
10

---

# 34. Timeout

Request timeout:

Default:
30 seconds

Có thể override theo request.

---

# 35. Large Response

Không freeze UI khi response lớn.

Nếu response > 5 MB:

warning:

Large response detected.

Không render Monaco ngay lập tức nếu quá lớn.

Cho phép:

View Raw

Save to File

---

# 36. Binary Response

Nếu response:

image/png
image/jpeg
application/pdf
application/octet-stream

Cho phép:

Preview
Save As

Image có preview.

---

# 37. Search

Global Search:

Cmd/Ctrl + K

Search:

Collections
Folders
Requests
URLs

Ví dụ:

login

Hiển thị:

User API
 └ Authentication
   └ Login

---

# 38. Quick Open

Cmd/Ctrl + P

Search request nhanh.

---

# 39. Keyboard Shortcuts

Cmd/Ctrl + Enter
Send Request

Cmd/Ctrl + S
Save Request

Cmd/Ctrl + N
New Request

Cmd/Ctrl + W
Close Tab

Cmd/Ctrl + P
Quick Open

Cmd/Ctrl + K
Global Search

Cmd/Ctrl + Shift + F
Format body

---

# 40. Context Menu

Collection:

New Request
New Folder
Rename
Duplicate
Export
Delete

Folder:

New Request
New Folder
Rename
Duplicate
Delete

Request:

Open
Duplicate
Rename
Copy as cURL
Generate Code
Delete

---

# 41. Database Model

Thiết kế SQLite schema.

collections

id
name
description
created_at
updated_at
sort_order

folders

id
collection_id
parent_folder_id
name
description
sort_order
created_at
updated_at

requests

id
collection_id
folder_id
name
method
url
description
auth_type
auth_config
body_type
body
settings
sort_order
created_at
updated_at

request_headers

id
request_id
key
value
description
enabled
sort_order

request_params

id
request_id
key
value
description
enabled
sort_order

environments

id
name
is_active
created_at
updated_at

environment_variables

id
environment_id
key
value
enabled
is_secret

collection_variables

id
collection_id
key
value
enabled
is_secret

global_variables

id
key
value
enabled
is_secret

history

id
method
url
status_code
duration_ms
request_snapshot
response_metadata
created_at

tabs

id
request_id
sort_order
is_active

app_settings

key
value

Tạo migration system.

---

# 42. Internal Data Model

Không để UI phụ thuộc trực tiếp Postman schema.

Tạo normalized internal format:

interface HttpRequest {
    id: string;

    name: string;

    method: HttpMethod;

    url: string;

    params: KeyValue[];

    headers: KeyValue[];

    auth?: RequestAuth;

    body?: RequestBody;

    scripts?: {
        preRequest?: string;
        tests?: string;
    };

    settings?: RequestSettings;
}

Postman Import:

Postman Schema
↓
Postman Parser
↓
Internal HttpRequest

Export:

Internal HttpRequest
↓
Postman Serializer
↓
Postman v2.1 JSON

Điều này rất quan trọng.

Không sử dụng Postman schema làm database schema.

---

# 43. HTTP Engine

Tách HTTP Engine thành module độc lập:

src/core/http/

request-builder.ts

http-client.ts

cookie-manager.ts

proxy-manager.ts

certificate-manager.ts

variable-resolver.ts

response-parser.ts

request-timing.ts

Kiểu dữ liệu:

interface ExecutableRequest {
    method: string;
    url: string;
    headers: Record<string, string>;
    body?: Buffer | string;
}

Flow:

UI Request
↓
Resolve Variables
↓
Run Pre-request Script
↓
Resolve Variables Again
↓
Build Request
↓
Apply Auth
↓
Apply Cookies
↓
Apply Proxy
↓
HTTP Request
↓
Response
↓
Save Cookies
↓
Run Tests
↓
Save History
↓
Return Response

---

# 44. Variable Resolver

Tạo module riêng:

VariableResolver

Input:

{{base_url}}/users/{{user_id}}

Context:

global
collection
environment
local
dynamic

Output:

https://api.example.com/users/123

Phải hỗ trợ recursive variable.

Ví dụ:

api_host = api.example.com

base_url = https://{{api_host}}

Resolve:

https://api.example.com

Phải có recursion limit để tránh:

a = {{b}}
b = {{a}}

---

# 45. Security

Ứng dụng quản lý API token nên bảo mật là yêu cầu quan trọng.

Không log:

Authorization
Cookie
API Key
Password

vào console production.

Có utility:

maskSecret()

Ví dụ:

Bearer eyJabc123456789

hiển thị:

Bearer eyJa********6789

Secret environment variable phải mask trong UI.

Có thể dùng OS Keychain cho master encryption key:

macOS Keychain
Windows Credential Manager
Linux Secret Service

Có thể sử dụng:

keytar

hoặc giải pháp tương đương.

---

# 46. Auto Save

Settings:

Auto Save Request:
ON/OFF

Default:
ON

Debounce:
500ms

---

# 47. Backup

Cho phép:

Settings
→ Backup Data

Export toàn bộ workspace:

localman-backup.json

Bao gồm:

collections
folders
requests
environments
variables
settings

Không export secret mặc định.

Option:

Include secrets

phải warning người dùng.

---

# 48. Restore

Settings:

Restore Backup

Preview trước:

Collections
Requests
Environments

Options:

Replace existing data

hoặc

Merge

---

# 49. Workspace Storage

Default location:

macOS:

~/Library/Application Support/Localman/

Windows:

%APPDATA%/Localman/

Linux:

~/.config/localman/

Files:

localman.db

backups/

logs/

certificates/

Không lưu database trong source code folder.

---

# 50. Logs

Có application log.

Log level:

error
warn
info
debug

Production mặc định:

warn

Request Authorization/header secret không được log raw.

---

# 51. Settings

General:

Theme
Light
Dark
System

Font Size

Request Timeout

Follow Redirects

SSL Verification

History Limit

Proxy

Certificates

Storage

Backup

Keyboard Shortcuts

About

---

# 52. Theme

Support:

Dark
Light
System

Dark mode là giao diện ưu tiên.

Thiết kế gần các developer tools như:

Postman
Insomnia
VS Code
Bruno

nhưng không copy nguyên UI.

---

# 53. Performance

Các Collection lớn có thể có:

10,000 requests.

Sidebar phải dùng virtualization.

Search phải nhanh.

Không load toàn bộ request body vào memory nếu chưa cần.

Database nên có index:

requests.name
requests.url
folders.collection_id
history.created_at

---

# 54. Import Large Collection

File Postman Collection có thể > 50MB.

Import parser không được freeze UI.

Chạy import trong:

Worker Thread

hoặc Main Process background job.

Hiển thị progress:

Parsing collection...
32%

Importing requests...
780 / 2410

---

# 55. Undo Delete

Khi delete:

Collection
Folder
Request

không delete ngay.

Toast:

Request deleted.

[Undo]

Có thể soft delete trong một khoảng thời gian.

---

# 56. OpenAPI Import

Thiết kế architecture để tương lai hỗ trợ:

OpenAPI 3.0
Swagger 2.0

Phase sau.

Không bắt buộc MVP.

Nhưng import architecture phải có interface:

interface Importer {
    canImport(input: unknown): boolean;

    analyze(input: unknown): ImportAnalysis;

    import(input: unknown): Promise<ImportResult>;
}

Implement trước:

PostmanCollectionImporter
PostmanEnvironmentImporter
CurlImporter

---

# 57. Export Architecture

interface Exporter {
    id: string;

    name: string;

    export(data: WorkspaceData): Promise<string | Buffer>;
}

Implement:

PostmanCollectionExporter

PostmanEnvironmentExporter

BackupExporter

CurlExporter

---

# 58. Error Handling

Không hiển thị error kiểu:

TypeError: Cannot read properties of undefined

Cho user thấy:

Request failed

Could not connect to:
api.example.com

Reason:
Connection refused

Technical Details
[Show]

Technical details có thể chứa:

ECONNREFUSED
DNS error
TLS error

---

# 59. Request Error Types

Phân loại:

DNS_ERROR

CONNECTION_REFUSED

CONNECTION_TIMEOUT

REQUEST_TIMEOUT

TLS_ERROR

PROXY_ERROR

INVALID_URL

SCRIPT_ERROR

VARIABLE_ERROR

UNKNOWN_ERROR

---

# 60. Developer Console

Có console panel nhỏ giống Postman Console.

Hiển thị:

request URL

method

duration

redirects

console.log từ scripts

Không hiển thị secret.

---

# 61. Folder Runner / Collection Runner

Phase 2.

Cho phép chạy:

Collection

hoặc

Folder

theo thứ tự request.

UI:

Run Collection

Iterations:
1

Delay:
0 ms

Environment:
Development

Results:

✓ Login
✓ Get Profile
✗ Update User
✓ Logout

Hiển thị:

Passed
Failed
Average Time

---

# 62. Request Examples

Có thể lưu response example cho request.

Ví dụ:

Examples

200 Success

401 Unauthorized

500 Server Error

Phase sau.

---

# 63. Architecture

Thiết kế source code:

src/

main/
  index.ts
  ipc/
  database/
  services/
  security/

preload/
  index.ts

renderer/
  app/
  components/
  features/
    collections/
    requests/
    environments/
    history/
    settings/
    importer/
    codegen/
  stores/
  hooks/

core/
  http/
  variables/
  importers/
  exporters/
  codegen/
  scripts/
  postman/
  curl/
  types/

shared/
  types/
  constants/
  utils/

tests/

---

# 64. IPC

Không tạo IPC channel tùy tiện.

Define typed IPC interface.

Ví dụ:

interface ElectronAPI {

    request: {
        send(request: HttpRequest): Promise<HttpResponse>;
    };

    collections: {
        list(): Promise<Collection[]>;
        create(input: CreateCollectionInput): Promise<Collection>;
        update(...): Promise<void>;
        delete(...): Promise<void>;
    };

    import: {
        postmanCollection(path: string): Promise<ImportResult>;
    };

}

Renderer chỉ sử dụng:

window.api

Không import:

fs
path
electron
child_process

trong Renderer.

---

# 65. Database Repository Pattern

UI không query SQLite trực tiếp.

Flow:

Renderer
↓
IPC
↓
Service
↓
Repository
↓
SQLite

Ví dụ:

CollectionRepository

RequestRepository

EnvironmentRepository

HistoryRepository

---

# 66. Testing

Unit test bắt buộc cho:

VariableResolver

Postman Import

Postman Export

cURL Parser

cURL Generator

Code Generators

HTTP Request Builder

Auth

Collection Tree

Các test quan trọng:

Postman export → import

phải giữ lại:

method
url
headers
params
body
folder structure
variables

---

# 67. Postman Compatibility Tests

Tạo fixtures:

tests/fixtures/postman/

simple.json

nested-folders.json

auth.json

variables.json

form-data.json

scripts.json

large.json

Test:

import Postman
↓
internal model
↓
export Postman

So sánh semantics.

Không nhất thiết JSON giống từng byte.

---

# 68. cURL Compatibility Tests

Test:

GET

POST JSON

POST Form

Headers

Bearer

Basic Auth

Query params

Multipart

File upload

---

# 69. Code Generator Tests

Snapshot tests:

Request

POST /users

phải generate đúng:

cURL

JavaScript

Python

PHP

Go

Java

C#

Không generate syntax lỗi.

---

# 70. MVP

Phase 1 chỉ tập trung:

Collections

Folders

Requests

GET/POST/PUT/PATCH/DELETE

Params

Headers

JSON body

form-data

Bearer Auth

Basic Auth

Environment Variables

History

Postman Import

Postman Export

cURL Import

Copy as cURL

Generate Code:

cURL
JavaScript Fetch
Python Requests
PHP cURL
Go net/http

Response Viewer

SQLite

Tabs

Search

Dark Mode

---

# 71. Phase 2

Thêm:

Scripts

Tests

Collection Runner

Cookies

Certificates

Proxy

Advanced Code Generation

Postman Environment import/export

Dynamic variables

Request examples

---

# 72. Phase 3

Thêm:

OpenAPI Import

Swagger Import

GraphQL

WebSocket

SSE

gRPC

Performance testing

Mock Server local

---

# 73. Không làm

Không cần:

Login

Register

Cloud Sync

Team Workspace

Subscription

Analytics tracking

Telemetry

Remote database

User account

---

# 74. UX yêu cầu

Ưu tiên:

fast

keyboard friendly

clean

developer focused

Không làm UI quá nhiều animation.

Thao tác phổ biến phải tối đa 1-2 click.

Ví dụ:

Send request:
Cmd + Enter

Save:
Cmd + S

Quick open:
Cmd + P

---

# 75. Request Flow UI

Khi user click Send:

Ngay lập tức disable Send button.

Hiển thị:

Sending...

Có button:

Cancel

Request phải hỗ trợ AbortController.

Sau khi xong:

200 OK
245 ms
12.4 KB

Nếu Cancel:

Request cancelled.

---

# 76. Tab persistence

Khi đóng app:

lưu:

opened tabs

active tab

selected collection

selected environment

sidebar width

request/response pane size

Khi mở lại app:

restore workspace.

---

# 77. First Launch

Không bắt login.

Hiển thị:

Welcome to Localman

Create your first request

[New Request]

hoặc

[Import Postman Collection]

Có sample request:

GET
https://httpbin.org/get

nhưng không tự động gửi request.

---

# 78. Data Privacy

Settings → Privacy

Hiển thị rõ:

All workspace data is stored locally on this computer.

No account required.

No cloud synchronization.

No analytics or telemetry.

---

# 79. Coding Standards

Sử dụng:

TypeScript strict mode

Không dùng:

any

trừ trường hợp thực sự bắt buộc.

Các module phải:

small

testable

loosely coupled

Không tạo component React > 500 lines.

Không đặt toàn bộ logic vào:

App.tsx

Tách:

UI

business logic

HTTP

database

import/export

code generation

---

# 80. Yêu cầu triển khai

Không viết toàn bộ project trong một lần.

Triển khai theo từng phase.

Mỗi phase phải đảm bảo:

- project build được
- app chạy được
- không để code chết
- không để mock nếu chức năng có thể implement thật
- không comment TODO cho các chức năng thuộc phase hiện tại

Sau mỗi phase:

1. chạy TypeScript check
2. chạy lint
3. chạy unit tests
4. build Electron app
5. sửa toàn bộ lỗi trước khi sang phase tiếp theo

---

# 81. Trình tự triển khai

Thực hiện theo thứ tự:

STEP 1

Khởi tạo:

Electron
React
TypeScript
Vite
Tailwind

Tạo Main / Preload / Renderer architecture.

STEP 2

SQLite + migrations.

STEP 3

Collections / Folders / Requests CRUD.

STEP 4

Sidebar Collection Tree.

STEP 5

Request tabs.

STEP 6

Request Editor.

STEP 7

HTTP Engine.

STEP 8

Response Viewer.

STEP 9

Environment + Variable Resolver.

STEP 10

History.

STEP 11

Postman Import.

STEP 12

Postman Export.

STEP 13

cURL Import / Export.

STEP 14

Code Generator.

STEP 15

Search.

STEP 16

Settings.

STEP 17

Tests.

STEP 18

Packaging.

---

# 82. Output mong muốn từ bạn

Trước khi code:

Hãy phân tích requirement.

Sau đó tạo:

1. Architecture
2. Folder structure
3. Database schema
4. TypeScript domain models
5. IPC contract
6. HTTP engine design
7. Variable resolver design
8. Postman import/export architecture
9. Code generator architecture
10. Development roadmap

Sau khi thiết kế xong thì bắt đầu code.

Không hỏi tôi những câu hỏi không cần thiết.

Nếu có chi tiết nhỏ chưa rõ, tự chọn phương án hợp lý nhất và ghi lại quyết định trong:

docs/DECISIONS.md

Ngoài ra tạo:

docs/ARCHITECTURE.md
docs/DATABASE.md
docs/POSTMAN_COMPATIBILITY.md
docs/CODE_GENERATOR.md
docs/SECURITY.md

README.md phải có:

- project overview
- requirements
- development setup
- commands
- build
- package
- project architecture

---

# 83. Definition of Done cho MVP

MVP được xem là hoàn thành khi user có thể:

1. Mở app mà không đăng nhập.

2. Tạo Collection.

3. Tạo nested Folder.

4. Tạo Request.

5. Gửi GET/POST/PUT/PATCH/DELETE.

6. Sử dụng:
   - Params
   - Headers
   - Bearer Token
   - Basic Auth
   - JSON Body
   - Form Data

7. Xem:
   - Status
   - Time
   - Size
   - Response Headers
   - Pretty JSON
   - Raw Response

8. Tạo Environment.

9. Sử dụng:

{{base_url}}
{{token}}

10. Lưu History.

11. Import được Postman Collection v2.1.

12. Export được Postman Collection v2.1 và import lại được trong Postman.

13. Import cURL.

14. Copy request thành cURL.

15. Generate code thành ít nhất:

- cURL
- JavaScript Fetch
- JavaScript Axios
- Python Requests
- PHP cURL
- Go net/http

16. Lưu toàn bộ dữ liệu local SQLite.

17. Restore tabs khi restart app.

18. Search requests.

19. Chạy được trên:

macOS
Windows
Linux

20. Không sử dụng login, cloud hoặc external backend.

Bắt đầu bằng việc thiết kế architecture, database schema và project structure trước. Sau đó triển khai STEP 1. Không nhảy ngay vào việc viết toàn bộ ứng dụng trong một file.