# Hướng dẫn sử dụng — Device Capture Webview (PVI)

> Webview thẩm định thiết bị của PVI. Đối tác nhúng một đường link chứa mã phiên
> (`session=pses_...`); người dùng mở link, chụp 2–4 ảnh thiết bị bằng camera sau,
> hệ thống gửi ảnh lên dịch vụ thẩm định PVI và trả về kết quả **Đạt / Chưa đạt**.

Tài liệu này phục vụ 4 nhóm. Nhảy tới phần phù hợp:

| Bạn là… | Đọc phần |
|---|---|
| Người mở link để chụp ảnh | [1. Dành cho người dùng cuối](#1-dành-cho-người-dùng-cuối) |
| Đối tác tạo link / tích hợp API | [2. Dành cho đối tác tích hợp](#2-dành-cho-đối-tác-tích-hợp) |
| Lập trình viên chạy/sửa code | [3. Dành cho Developer](#3-dành-cho-developer) |
| DevOps triển khai | [4. Dành cho DevOps](#4-dành-cho-devops) |
| QA kiểm thử | [5. Tham chiếu cho QA](#5-tham-chiếu-cho-qa) |
| Lập trình viên app mobile | [6. Tích hợp vào app mobile](#6-tích-hợp-vào-app-mobile-webview) |

Phần kiến trúc & sơ đồ dùng chung cho mọi nhóm:
[Kiến trúc tổng thể](#kiến-trúc-tổng-thể) · [Sơ đồ luồng hoạt động](#sơ-đồ-luồng-hoạt-động).

---

## Tóm tắt hệ thống

`device-capture-webview` gồm **2 phần chạy độc lập**:

1. **Webview SPA** (React 19 + Vite) — giao diện chạy trong trình duyệt của người
   dùng. Đọc mã phiên từ URL, mở camera sau, chụp ảnh, hiển thị kết quả.
2. **BFF proxy** (*Backend-for-Frontend*) — một lớp server mỏng đứng giữa webview
   và API thật của PVI. **Lý do tồn tại:** giữ secret `x-pvi-app-key` ở phía server,
   tuyệt đối không để lộ trong bundle JavaScript gửi xuống trình duyệt.

Trình duyệt **chỉ** gọi BFF cùng origin tại `/api/pvi/*`. BFF gắn `x-pvi-app-key` rồi
forward lên `https://api-admin.pviplus.com.vn`. Một **allowlist** chỉ cho phép đúng
2 endpoint đi qua, nên dù URL proxy có bị lộ cũng không thể lạm dụng key cho route
khác.

---

## Kiến trúc tổng thể

### Sơ đồ thành phần (Mermaid)

```mermaid
flowchart TB
  subgraph Browser["🌐 Trình duyệt người dùng"]
    direction TB
    main["main.tsx"] --> App["App.tsx"]
    App --> DA["DeviceAssessment\n(điều phối)"]
    DA --> CC["CameraCapture\n(khung hình + nút chụp)"]
    DA -. dùng .-> hSV["useSessionVerification"]
    DA -. dùng .-> hAS["useAssessmentSubmission"]
    CC -. dùng .-> hRC["useRearCamera"]
    hSV -. gọi .-> libApi["lib/assessment-api.ts"]
    hAS -. gọi .-> libApi
    hSV -. đọc token .-> libSes["lib/session.ts"]
  end

  subgraph Edge["🖥️ Container webview (nginx)"]
    nginx["nginx :8080\nserve SPA tĩnh\n/api/* → BFF"]
  end

  subgraph BFFBox["🔒 Container BFF (Hono :3000)"]
    proxy["pvi-proxy.ts\n+ x-pvi-app-key\n+ allowlist 2 endpoint"]
  end

  upstream["☁️ PVI Admin API\napi-admin.pviplus.com.vn\n/api/v1/pvi-app/*"]

  libApi -- "fetch /api/pvi/*\n(same-origin)" --> nginx
  nginx -- "proxy_pass /api/*" --> proxy
  proxy -- "fetch + x-pvi-app-key" --> upstream
```

### Sơ đồ thành phần (ASCII)

```text
                         TRÌNH DUYỆT NGƯỜI DÙNG
 ┌───────────────────────────────────────────────────────────────┐
 │  main.tsx → App.tsx → DeviceAssessment  (component điều phối)   │
 │                          │                                      │
 │        ┌─────────────────┼─────────────────────┐               │
 │        ▼                 ▼                     ▼                │
 │  CameraCapture     useSessionVerification  useAssessmentSubmission
 │        │                 │                     │                │
 │        ▼                 └────────┬────────────┘                │
 │  useRearCamera                    ▼                             │
 │  (getUserMedia,            lib/assessment-api.ts                │
 │   camera sau)             (verifySession, submitAssessment)     │
 │                            lib/session.ts (đọc token pses_)     │
 └─────────────────────────────────┬─────────────────────────────┘
                                    │  fetch  /api/pvi/*   (same-origin)
                                    ▼
 ┌───────────────────────────────────────────────────────────────┐
 │  CONTAINER WEBVIEW — nginx :8080  (host expose :8011 → :8080)   │
 │   • serve file tĩnh của SPA (try_files → index.html)           │
 │   • location /api/  →  proxy_pass http://bff:3000              │
 └─────────────────────────────────┬─────────────────────────────┘
                                    │  mạng nội bộ partners-net
                                    ▼
 ┌───────────────────────────────────────────────────────────────┐
 │  CONTAINER BFF — Hono :3000  (server/index.ts → pvi-proxy.ts)  │
 │   • Đọc PVI_APP_API_KEY từ env container                       │
 │   • Allowlist: chỉ POST /sessions/verify & /sessions/:id/assessment
 │   • Gắn header x-pvi-app-key rồi forward                            │
 └─────────────────────────────────┬─────────────────────────────┘
                                    │  HTTPS + x-pvi-app-key
                                    ▼
 ┌───────────────────────────────────────────────────────────────┐
 │  PVI ADMIN API   https://api-admin.pviplus.com.vn              │
 │  /api/v1/pvi-app/sessions/verify                               │
 │  /api/v1/pvi-app/sessions/:token/assessment                    │
 └───────────────────────────────────────────────────────────────┘
```

### Vai trò từng file

| File | Vai trò |
|---|---|
| `src/main.tsx` → `src/App.tsx` | Điểm vào, render `DeviceAssessment`. |
| `src/components/assessment/DeviceAssessment.tsx` | **Bộ điều phối**: ghép xác thực phiên + chụp ảnh + gửi + màn hình kết quả. Giữ state danh sách ảnh (`shots`). |
| `src/components/camera/CameraCapture.tsx` | Khung hình camera trực tiếp + nút chụp. Chỉ tạo blob JPEG, không quản lý tập ảnh. |
| `src/hooks/useRearCamera.ts` | Mở camera sau (`facingMode: environment`), gắn stream vào `<video>`, dọn stream khi unmount. |
| `src/hooks/useSessionVerification.ts` | Đọc token từ URL, gọi xác thực, lái màn hình "guard" trước khi cho chụp. |
| `src/hooks/useAssessmentSubmission.ts` | Quản lý upload multipart và state kết quả/lỗi. |
| `src/lib/session.ts` | `getSessionTokenFromUrl()` — lấy & kiểm tra sơ bộ token `pses_`. |
| `src/lib/assessment-api.ts` | Client gọi BFF: `verifySession`, `submitAssessment`, `assertValidImageSet` + hằng số `MIN/MAX_IMAGES`, `MAX_IMAGE_BYTES`. |
| `src/lib/host-bridge.ts` | `notifyHostResult()` — phát kết quả cho app mobile host (RN/iOS/Android/Flutter). Xem [mục 6](#6-tích-hợp-vào-app-mobile-webview). |
| `server/pvi-proxy.ts` | **Lõi BFF** không phụ thuộc framework: `proxyToPvi` (allowlist + gắn key) và `handlePviWebRequest` (adapter Web Fetch). |
| `server/index.ts` | Server Hono production, mount `/api/pvi/*` + `/healthz`. |
| `api/pvi/[...path].ts` | Cùng lõi BFF, đóng gói cho **Vercel Edge**. |
| `vite-plugin-pvi-proxy.ts` | Middleware **chỉ dùng khi dev**, để `yarn dev` chạy thật luồng proxy. |
| `nginx.conf` | Serve SPA + forward `/api/*` sang BFF. |
| `docker-compose-dev.yml` | 2 service: `webview` (nginx) + `bff`. |
| `.github/workflows/dev.yml` | CI: build image → push registry → SSH deploy. |

---

## Sơ đồ luồng hoạt động

### Luồng end-to-end (Mermaid sequence)

```mermaid
sequenceDiagram
  autonumber
  actor U as Người dùng
  participant W as Webview (SPA)
  participant N as nginx
  participant B as BFF proxy
  participant P as PVI Admin API

  Note over U,W: Mở link applink.pviplus.com.vn/?session=pses_...
  W->>W: getSessionTokenFromUrl()<br/>kiểm tra prefix "pses_"
  alt Thiếu / sai token
    W-->>U: Màn hình lỗi "Thiếu mã phiên" + nút Thử lại
  else Có token hợp lệ
    W->>N: POST /api/pvi/sessions/verify { sessionToken }
    N->>B: forward /sessions/verify
    B->>P: POST /api/v1/pvi-app/sessions/verify<br/>(+ x-pvi-app-key)
    P-->>B: { status, partnerTransactionId, expiresAt }
    B-->>W: kết quả verify
    alt status ≠ "VERIFIED"
      W-->>U: "Phiên chưa được xác thực"
    else VERIFIED
      W->>U: Mở camera sau, hiện khung chụp
      loop Chụp 2–4 ảnh (mỗi ảnh < 3 MiB)
        U->>W: Bấm nút chụp
        W->>W: vẽ frame ra canvas → JPEG blob (q=0.9)
      end
      U->>W: Bấm "Gửi thẩm định"
      W->>W: assertValidImageSet() — kiểm số lượng & dung lượng
      W->>N: POST /api/pvi/sessions/{token}/assessment<br/>(multipart, field "images")
      N->>B: forward (giữ nguyên boundary)
      B->>P: POST .../sessions/{token}/assessment (+ x-pvi-app-key)
      P-->>B: { passed, statusCode, message }
      B-->>W: kết quả thẩm định
      W-->>U: Màn hình "Đạt" / "Chưa đạt" + nút Thẩm định lại
    end
  end
```

### Luồng end-to-end (ASCII)

```text
 Người dùng        Webview SPA         nginx        BFF proxy        PVI API
     │                  │                │              │                │
  mở link ───────────▶  │                │              │                │
     │           đọc token pses_         │              │                │
     │                  │── POST /api/pvi/sessions/verify ──▶            │
     │                  │                │── forward ──▶│                │
     │                  │                │              │── +x-pvi-app-key ─▶│
     │                  │                │              │◀── status ─────│
     │                  │◀───────── { VERIFIED } ───────│                │
     │◀── mở camera ────│                │              │                │
     │                  │                │              │                │
  [chụp 2–4 ảnh] ───▶ canvas→JPEG blob  │              │                │
     │                  │                │              │                │
  bấm "Gửi" ─────────▶ assertValidImageSet()            │                │
     │                  │── POST /sessions/{token}/assessment (multipart)│
     │                  │                │── forward ──▶│── +x-pvi-app-key ─▶│
     │                  │                │              │◀── passed ─────│
     │◀── Đạt/Chưa đạt ─│◀──────────────────────────────│                │
```

### Máy trạng thái (state machines)

Ba hook lái ba máy trạng thái độc lập. Đây là "trái tim" hành vi của UI:

```text
SessionState (useSessionVerification)
  verifying ──► verified          (status === "VERIFIED")
            └─► invalid           (thiếu token | status khác | lỗi mạng)
            retry() ──► verifying

SubmissionState (useAssessmentSubmission)
  idle ──► submitting ──► done    (có kết quả passed/failed)
                      └─► error   (lỗi gửi)
  reset() ──► idle

CameraStatus (useRearCamera)
  requesting ──► ready            (getUserMedia thành công)
            └─► error             (insecure-context | unsupported |
                                    permission-denied | not-found | unknown)
  start() ──► requesting          (thử lại sau lỗi quyền)
```

Màn hình người dùng nhìn thấy là **tổ hợp** của các trạng thái trên:
`verifying` → spinner xác thực · `invalid` → màn lỗi · `verified` + `submitting`
→ camera khoá nút gửi · `done` → màn kết quả.

---

## 1. Dành cho người dùng cuối

Bạn nhận được một đường link thẩm định thiết bị (thường từ ứng dụng/đối tác PVI).
Các bước:

1. **Mở link** trên điện thoại bằng trình duyệt. Link phải chạy qua **HTTPS** —
   camera không hoạt động trên kết nối không an toàn.
2. **Cấp quyền camera** khi trình duyệt hỏi. Nếu lỡ từ chối, bấm **Thử lại** và
   chọn *Cho phép*.
3. **Đưa thiết bị vào khung hình** rồi bấm nút chụp tròn ở giữa dưới. Chụp **tối
   thiểu 2 ảnh, tối đa 4 ảnh**. Bộ đếm `x/4 ảnh` hiển thị phía trên.
4. Ảnh vừa chụp xuất hiện ở dải thumbnail. Bấm dấu **×** trên ảnh để xoá ảnh xấu
   và chụp lại.
5. Khi đủ ảnh, bấm **Gửi thẩm định (n)**. Chờ vài giây.
6. Xem kết quả: **Thẩm định đạt** (xanh) hoặc **Thẩm định chưa đạt** (đỏ, kèm
   hướng dẫn chụp lại). Bấm **Thẩm định lại** nếu muốn làm lại từ đầu.

**Khi gặp lỗi:**

| Thông báo | Nguyên nhân & cách xử lý |
|---|---|
| "Thiếu mã phiên thẩm định trong đường dẫn." | Link bị thiếu/sai. Lấy lại link mới từ đối tác. |
| "Phiên thẩm định không hợp lệ hoặc đã hết hạn." | Mã phiên hết hạn. Yêu cầu link mới. |
| "Camera chỉ hoạt động trên kết nối an toàn (HTTPS…)." | Mở link bằng HTTPS, không dùng HTTP. |
| "Bạn cần cấp quyền camera…" | Vào cài đặt trình duyệt, cho phép camera, bấm Thử lại. |
| "Mỗi ảnh phải nhỏ hơn 3 MiB." | Ảnh quá lớn (hiếm khi xảy ra với JPEG từ webview). Chụp lại. |

---

## 2. Dành cho đối tác tích hợp

### 2.1. Tạo link thẩm định

Webview được kích hoạt bằng **một query param duy nhất** trên URL:

```
https://<host-webview>/?session=pses_xxxxxxxxxxxxxxxx
```

- Tên param: **`session`**.
- Giá trị: **session token** do PVI cấp, **bắt buộc bắt đầu bằng `pses_`**. Token
  không đúng prefix sẽ bị webview coi là thiếu mã phiên (màn hình lỗi).
- Token phải đang ở trạng thái **`VERIFIED`** phía PVI thì người dùng mới được vào
  bước chụp ảnh.

### 2.2. Hợp đồng API (qua BFF)

Webview không gọi thẳng API PVI — nó gọi BFF cùng origin. Nhưng để hiểu dữ liệu
trao đổi, đây là 2 endpoint (đường dẫn tính từ gốc webview):

**a) Xác thực phiên**
```
POST /api/pvi/sessions/verify
Content-Type: application/json

{ "sessionToken": "pses_..." }
```
Phản hồi (200):
```json
{ "partnerTransactionId": "…", "status": "VERIFIED", "expiresAt": "…" }
```
Webview chỉ cho đi tiếp khi `status === "VERIFIED"`.

**b) Gửi ảnh thẩm định**
```
POST /api/pvi/sessions/{sessionToken}/assessment
Content-Type: multipart/form-data

images: <file JPEG 1>
images: <file JPEG 2>
...            (2–4 file, mỗi file < 3 MiB)
```
Phản hồi (200):
```json
{ "passed": true, "statusCode": "…", "message": "…", "raw": { } }
```

BFF forward 2 request này lên upstream thật:
```
POST https://api-admin.pviplus.com.vn/api/v1/pvi-app/sessions/verify
POST https://api-admin.pviplus.com.vn/api/v1/pvi-app/sessions/{token}/assessment
```
kèm header `x-pvi-app-key` (secret, do server giữ).

### 2.3. Ràng buộc cần biết

- **Số ảnh:** 2–4. **Dung lượng:** mỗi ảnh < 3 MiB. Webview tự kiểm tra trước khi
  gửi (`assertValidImageSet`).
- **Định dạng ảnh:** JPEG chất lượng 0.9, kích thước theo độ phân giải camera
  (mục tiêu 1920×1080).
- Mọi endpoint khác `/sessions/verify` và `/sessions/:id/assessment` đều bị BFF
  trả **404** — đây là thiết kế bảo mật, không phải lỗi.

---

## 3. Dành cho Developer

### 3.1. Yêu cầu

- Node.js (khuyến nghị ≥ 20), **Yarn 1.22.x** (đã ghim trong `package.json`).
- Một **`PVI_APP_API_KEY`** hợp lệ để chạy thật luồng proxy.

### 3.2. Chạy local

```bash
yarn install

# Tạo file env server-side (KHÔNG commit):
cp .env.example .env.local
#   PVI_APP_API_KEY=pvi_...           ← key thật
#   PVI_API_BASE=https://api-admin.pviplus.com.vn   (tuỳ chọn)

yarn dev      # Vite + middleware proxy, mở http://localhost:5173
```

Mở app kèm token để test:
`http://localhost:5173/?session=pses_<token-test>`

> **Camera trên localhost:** trình duyệt coi `localhost` là secure context nên
> camera hoạt động. Nếu test trên IP LAN, cần HTTPS.

### 3.3. Biến môi trường (⚠️ phân biệt client vs server)

| Biến | Phía | Mục đích |
|---|---|---|
| `PVI_APP_API_KEY` | **Server-only** | Secret `x-pvi-app-key`. **Không** prefix `VITE_`. |
| `PVI_API_BASE` | Server-only | Override origin upstream (mặc định `api-admin.pviplus.com.vn`). |
| `VITE_BFF_BASE` | Client | Đổi base path BFF nếu host khác (mặc định `/api/pvi`). |
| `PORT` | Server | Cổng BFF Hono (mặc định 3000). |

> 🔐 **Quy tắc vàng:** mọi biến prefix `VITE_` sẽ bị **nhúng vào bundle** gửi xuống
> trình duyệt. Vì vậy key PVI **không bao giờ** được đặt tên `VITE_...`.
> `vite.config.ts` cố tình `loadEnv(mode, cwd, '')` (prefix rỗng) để đọc biến
> `PVI_*` **chỉ** cho middleware server, không expose cho client.

### 3.4. Lệnh thường dùng

```bash
yarn dev       # dev server + HMR + proxy
yarn build     # tsc -b && vite build  → dist/
yarn preview   # xem thử bản build tĩnh
yarn lint      # eslint
```

### 3.5. Cách proxy được "tái sử dụng" ở 3 môi trường

Lõi `server/pvi-proxy.ts` (`proxyToPvi` / `handlePviWebRequest`) là duy nhất, được
3 adapter bọc lại nên hành vi giống hệt nhau ở mọi nơi:

```text
                    server/pvi-proxy.ts  (lõi, allowlist + gắn key)
                    /            |             \
        vite-plugin-       server/index.ts    api/pvi/[...path].ts
        pvi-proxy.ts        (Hono node,         (Vercel Edge)
        (CHỈ khi dev)        production tự host)
```

---

## 4. Dành cho DevOps

### 4.1. Mô hình triển khai (Docker Compose)

Hai container, build từ chính repo này:

```text
   Internet
      │  :8011 (host) → :8080 (container)
      ▼
 ┌──────────────────────────┐        partners-net (mạng nội bộ)
 │ webview  (nginx)         │ ───────────────────────────────┐
 │  • serve SPA tĩnh        │                                 │
 │  • /api/* → bff:3000     │                                 ▼
 └──────────────────────────┘                    ┌──────────────────────────┐
                                                  │ bff  (Hono :3000)        │
                                                  │  • KHÔNG mở port ra ngoài │
                                                  │  • env_file: .pvi.env     │
                                                  └──────────────────────────┘
```

- **`webview`** (nginx): map cổng host `8011` → container `8080`. Phục vụ file
  tĩnh và forward `/api/*`.
- **`bff`** (Hono): **không** có khối `ports:` — chỉ webview gọi được qua mạng nội
  bộ `partners-net`. Đây là rào chắn để không ai gọi thẳng BFF từ ngoài.
- Mạng `partners-net` là **external**, tạo một lần:
  `docker network create partners-net`.

### 4.2. Quản lý secret

Secret nằm trong file **`.pvi.env`** trên host (**không bao giờ** commit):

```ini
PVI_APP_API_KEY=<key-thật>
# PVI_API_BASE=https://api-admin.pviplus.com.vn   # tuỳ chọn
```

> **Cùng biến, khác file theo môi trường:** khi chạy local dev bạn đặt
> `PVI_APP_API_KEY` trong `.env.local` (xem [mục 3.2](#32-chạy-local)); khi deploy
> Docker thì cùng biến đó nằm trong `.pvi.env` nạp vào container `bff`. Hai file
> chỉ khác tên/môi trường, không trùng nhau và đều **không commit**.

`docker-compose-dev.yml` nạp file này vào container `bff` qua `env_file`. Nếu
`PVI_APP_API_KEY` rỗng, BFF sẽ log cảnh báo và mọi request `/api/pvi/*` trả **500**.

### 4.3. nginx — điểm cần lưu ý (`nginx.conf`)

- `client_max_body_size 25m` — dư cho 4 ảnh × 3 MiB + overhead multipart.
- `proxy_request_buffering off` — stream thẳng body ảnh sang BFF, không buffer.
- `resolver 127.0.0.11` + biến `$bff_upstream` — hoãn phân giải hostname `bff` tới
  lúc request, nên nginx khởi động được kể cả khi BFF chưa lên mạng, và tự bắt IP
  mới khi BFF restart **mà không cần reload nginx**.
- `proxy_read/send_timeout 120s` — nới timeout cho upload ảnh chậm.

### 4.4. CI/CD (`.github/workflows/dev.yml`)

Trigger: **push lên `main`**. Hai job:

1. **publish** (runner self-hosted):
   - Build 2 image (`--target serve`): webview (`Dockerfile`) và BFF
     (`Dockerfile.bff`).
   - Tag `:<sha>` và `:latest`, push lên registry riêng.
2. **deploy-dev**:
   - "Materialize" `.pvi.env` từ secret JSON `WEBVIEW_BFF_ENV_JSON` (jq → base64).
   - SCP `docker-compose-dev.yml` lên server.
   - SSH vào server: ghi lại `.pvi.env` (chmod 600), `docker compose pull` +
     `up -d --force-recreate`.

> File `.pvi.env` được **ghi đè mỗi lần deploy** từ secret CI, không sửa tay trên
> server.

### 4.5. Health check

BFF expose `GET /healthz` → `ok`. Dùng cho probe/liveness.

---

## 5. Tham chiếu cho QA

### 5.1. Điều kiện hợp lệ (rút từ code)

| Hạng mục | Quy tắc | Nguồn |
|---|---|---|
| Prefix token | Phải bắt đầu `pses_`, param tên `session` | `lib/session.ts` |
| Trạng thái phiên | Chỉ `VERIFIED` mới qua được guard | `useSessionVerification.ts` |
| Số ảnh tối thiểu | 2 | `MIN_IMAGES` |
| Số ảnh tối đa | 4 (nút chụp khoá khi đạt) | `MAX_IMAGES` |
| Dung lượng/ảnh | < 3 MiB | `MAX_IMAGE_BYTES` |
| Định dạng | JPEG, quality 0.9 | `CameraCapture.tsx` |
| Camera | Phải secure context + có quyền | `useRearCamera.ts` |
| Body proxy dev | ≤ 40 MiB (nếu vượt → 413) | `vite-plugin-pvi-proxy.ts` |

### 5.2. Ma trận lỗi camera (`useRearCamera`)

| Kind | Khi nào | Thông báo người dùng |
|---|---|---|
| `insecure-context` | Không phải HTTPS/localhost | "Camera chỉ hoạt động trên kết nối an toàn…" |
| `unsupported` | Trình duyệt không có `getUserMedia` | "Trình duyệt không hỗ trợ truy cập camera." |
| `permission-denied` | `NotAllowedError`/`SecurityError` | "Bạn cần cấp quyền camera…" (+ nút Thử lại) |
| `not-found` | `NotFoundError`/`OverconstrainedError` | "Không tìm thấy camera trên thiết bị." |
| `unknown` | Lỗi khác | "Không thể mở camera. Vui lòng thử lại." |

### 5.3. Mã lỗi từ BFF (`server/pvi-proxy.ts`)

| HTTP | Khi nào | Body |
|---|---|---|
| 404 | Endpoint ngoài allowlist | `{ "error": "Endpoint không được hỗ trợ." }` |
| 500 | `PVI_APP_API_KEY` chưa cấu hình | `{ "error": "PVI_APP_API_KEY chưa được cấu hình…" }` |
| 502 | Không kết nối được upstream PVI | `{ "error": "Không kết nối được dịch vụ thẩm định PVI." }` |
| 413 | (Dev) body vượt 40 MiB | `{ "error": "Ảnh vượt quá dung lượng cho phép." }` |
| khác | Trả nguyên status từ upstream PVI | (forward verbatim) |

### 5.4. Kịch bản kiểm thử gợi ý

1. **Không token** → màn "Thiếu mã phiên" + nút Thử lại.
2. **Token sai prefix** (không `pses_`) → coi như thiếu mã phiên.
3. **Token hết hạn** → "Phiên không hợp lệ hoặc đã hết hạn".
4. **Từ chối quyền camera** rồi bấm Thử lại → mở lại được sau khi cấp quyền.
5. **Chụp 1 ảnh** → nút Gửi vẫn bị khoá (cần ≥ 2).
6. **Chụp đủ 4 ảnh** → nút chụp khoá, hiện "Đã đạt tối đa 4 ảnh".
7. **Xoá 1 ảnh** rồi chụp lại → bộ đếm cập nhật đúng.
8. **Gửi thành công – passed=true** → màn xanh "Thẩm định đạt".
9. **Gửi – passed=false** → màn đỏ + mã kết quả.
10. **Mất mạng giữa chừng khi gửi** → màn lỗi "Gửi ảnh… thất bại" (vẫn ở lại
    màn chụp để thử lại).
11. **Mở qua HTTP (không HTTPS)** trên thiết bị thật → lỗi `insecure-context`.

---

## 6. Tích hợp vào app mobile (WebView)

Khi nhúng link webview vào app mobile, webview **tự phát kết quả thẩm định** cho
app host qua JS→native bridge ngay khi có verdict (đạt **hoặc** chưa đạt). App
host bắt tín hiệu để đóng webview / chuyển màn.

### 6.1. Hợp đồng tin nhắn

Webview gửi payload khi thẩm định xong:

```json
{
  "type": "PVI_ASSESSMENT_RESULT",
  "passed": true,
  "statusCode": "…",
  "message": "…",
  "partnerTransactionId": "…"
}
```

- Kiểm `type === "PVI_ASSESSMENT_RESULT"` để lọc đúng tin của webview.
- `passed === true` ⇒ **đạt**; `false` ⇒ chưa đạt (kèm `message` để hiển thị).
- `partnerTransactionId` để app đối chiếu đúng giao dịch.
- React Native / Android / Flutter nhận **chuỗi JSON**; iOS WKWebView nhận **object**.

Tên bridge theo nền tảng (đã cố định trong `src/lib/host-bridge.ts`):

| Nền tảng | Cơ chế | Tên |
|---|---|---|
| React Native WebView | prop `onMessage` | — |
| iOS WKWebView | `WKScriptMessageHandler` | `PviAssessment` |
| Android WebView | `addJavascriptInterface`, method `onResult` | `AndroidPvi` |
| Flutter `webview_flutter` | `JavascriptChannel` | `PviAssessment` |

### 6.2. Cách nhận từng nền tảng

**React Native WebView**
```tsx
<WebView
  source={{ uri: 'https://device-capture.pviplus.com.vn/?session=pses_...' }}
  onMessage={(e) => {
    const d = JSON.parse(e.nativeEvent.data)
    if (d.type === 'PVI_ASSESSMENT_RESULT' && d.passed) { /* thành công */ }
  }}
/>
```

**iOS WKWebView (Swift)**
```swift
let cc = WKUserContentController()
cc.add(self, name: "PviAssessment")
config.userContentController = cc
// delegate:
func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
  guard m.name == "PviAssessment", let b = m.body as? [String: Any] else { return }
  if b["type"] as? String == "PVI_ASSESSMENT_RESULT", b["passed"] as? Bool == true {
    /* thành công */
  }
}
```

**Android WebView (Kotlin)**
```kotlin
class PviBridge(val cb: (String) -> Unit) {
  @JavascriptInterface fun onResult(json: String) = cb(json)
}
webView.settings.javaScriptEnabled = true
webView.addJavascriptInterface(PviBridge { json -> /* parse; passed==true */ }, "AndroidPvi")
// onResult chạy ở thread nền → marshal về main thread khi cập nhật UI
```

**Flutter (`webview_flutter`)**
```dart
controller.addJavaScriptChannel('PviAssessment', onMessageReceived: (m) {
  final d = jsonDecode(m.message);
  if (d['type'] == 'PVI_ASSESSMENT_RESULT' && d['passed'] == true) { /* thành công */ }
});
```

### 6.3. Bắt buộc: cấp quyền camera cho WebView native

Webview chụp ảnh bằng `getUserMedia`. WebView native **mặc định không** cấp
quyền camera — phải bật, nếu không người dùng không chụp được:

| Nền tảng | Cần làm |
|---|---|
| Android | `WebChromeClient.onPermissionRequest { it.grant(it.resources) }` + quyền `CAMERA` trong manifest + xin runtime permission |
| iOS | `NSCameraUsageDescription` trong Info.plist; `config.allowsInlineMediaPlayback = true` |
| React Native | Quyền camera của app + `mediaCapturePermissionGrantType="grant"` |
| Flutter | Xử lý `onPermissionRequest` của webview + quyền camera |

Link **phải chạy HTTPS** (đã có) — camera không hoạt động trên HTTP.

### 6.4. ⚠️ Bảo mật — chỉ là gợi ý UX

Tín hiệu `PVI_ASSESSMENT_RESULT` chạy ở phía client nên **có thể bị giả mạo**.
Dùng nó để điều hướng luồng (đóng webview, hiện "đang xác nhận"), **không** dùng
làm bằng chứng "đã đạt" cho nghiệp vụ. Nguồn sự thật phải **phía server**:
callback (`callbackUrl`) PVI gọi về backend khi phiên chuyển `ASSESSED`, hoặc
backend tự poll trạng thái phiên qua `partnerTransactionId`.

---

## Phụ lục — Cấu trúc thư mục

```text
device-capture-webview/
├── index.html                      # HTML gốc của SPA
├── src/
│   ├── main.tsx, App.tsx           # điểm vào
│   ├── components/
│   │   ├── assessment/             # DeviceAssessment (điều phối) + CSS
│   │   └── camera/                 # CameraCapture + CSS
│   ├── hooks/                      # useRearCamera, useSessionVerification,
│   │   │                           #   useAssessmentSubmission
│   └── lib/                        # session.ts, assessment-api.ts, host-bridge.ts
├── server/
│   ├── pvi-proxy.ts                # lõi BFF (allowlist + gắn key)
│   └── index.ts                    # server Hono production
├── api/pvi/[...path].ts            # adapter Vercel Edge
├── vite-plugin-pvi-proxy.ts        # middleware proxy CHỈ khi dev
├── vite.config.ts                  # nạp env server-only cho proxy
├── nginx.conf                      # serve SPA + forward /api/*
├── docker-compose-dev.yml          # 2 service: webview + bff
├── Dockerfile, Dockerfile.bff      # build 2 image
└── .github/workflows/dev.yml       # CI build → push → deploy
```

---

*Tài liệu sinh từ codebase. Khi sửa hằng số (số ảnh, dung lượng), endpoint, hoặc
quy trình deploy, hãy cập nhật lại phần tương ứng ở đây.*
