# Ô Ăn Quan – Trò Chơi Dân Gian Việt Nam Online

Sản phẩm game **Ô Ăn Quan** hoàn chỉnh chạy bằng HTML5, CSS3 và Vanilla JavaScript (ES Modules), hỗ trợ:
- **Chơi với máy** (3 cấp độ: Dễ, Bình thường, Khó sử dụng Minimax + Alpha-Beta Pruning).
- **Chơi cùng bạn bè trực tuyến** qua **WebRTC DataChannel** (P2P) và **WebSocket Signaling Server** (không dùng database, tự động xóa phòng khi kết thúc hoặc hết hạn).
- **Chỉ lưu tên người chơi** qua `localStorage`, không lưu lịch sử đấu hay trạng thái trận đấu.

---

## 1. Yêu cầu môi trường
- Node.js phiên bản **20 trở lên** (đã kiểm thử với Node.js v24).

## 2. Cài đặt và chạy trên máy (Local / LAN)

```bash
# 1. Cài đặt thư viện cho Signaling Server (chỉ dùng gói 'ws')
npm install --prefix server/signaling

# 2. Chạy toàn bộ bộ kiểm thử tự động (Game Engine, AI, Scoring, Multiplayer)
npm test

# 3. Khởi động máy chủ (vừa phục vụ giao diện web vừa chạy WebSocket Signaling tại cổng 8080)
npm start
```

Sau khi chạy `npm start`, mở trình duyệt tại:
- `http://localhost:8080`

Để thử nghiệm **2 thiết bị khác nhau trên cùng mạng Wi-Fi**:
1. Kiểm tra IP nội bộ của máy chạy server (ví dụ `192.168.1.15`).
2. Máy thứ nhất mở `http://192.168.1.15:8080` → chọn **Chơi cùng bạn bè** → **Tạo phòng**.
3. Máy thứ hai mở `http://192.168.1.15:8080` → nhập mã phòng 6 ký tự → **Kết nối vào phòng**.

## 3. Triển khai thực tế & Cấu hình TURN Server

### Triển khai Signaling Server
- Thư mục `server/signaling/` có thể triển khai trực tiếp lên Render, Fly.io, Railway hoặc VPS Node.js (hỗ trợ `wss://` qua reverse proxy Nginx/Caddy).
- Biến môi trường hỗ trợ:
  - `PORT`: Cổng lắng nghe (mặc định `8080`).
- Endpoint kiểm tra sức khỏe: `GET /health`.

### Cấu hình Signaling & TURN trên giao diện hoặc qua biến toàn cục
Nếu triển khai giao diện tĩnh riêng (ví dụ Cloudflare Pages / Netlify) và Signaling Server riêng, bạn có thể:
1. Mở mục **"Cấu hình máy chủ Signaling & TURN (tùy chọn)"** ngay trong màn hình **Phòng chơi trực tuyến** để nhập địa chỉ `wss://...` và thông tin TURN server (`turn:...`, username, credential).
2. Hoặc khai báo trước khi nạp `app.js`:

```html
<script>
  window.OAN_QUAN_CONFIG = {
    signalingUrl: 'wss://signaling.tenmien.vn/ws',
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      {
        urls: 'turn:turn.tenmien.vn:3478',
        username: 'oanquan-user',
        credential: 'secret-password'
      }
    ]
  };
</script>
```

## 4. Cấu trúc mã nguồn

- `src/js/core/`: `GameRules.js`, `BoardState.js`, `MoveValidator.js`, `Scoring.js`, `GameEngine.js`
- `src/js/ai/`: `Evaluation.js`, `Minimax.js`, `AIEngine.js`
- `src/js/multiplayer/`: `MessageProtocol.js`, `SignalingClient.js`, `WebRTCManager.js`, `RoomManager.js`
- `src/js/animation/`: `StoneAnimation.js`, `BoardAnimation.js`, `AnimationManager.js`
- `src/js/audio/`: `AudioManager.js`
- `src/js/storage/`: `StorageManager.js`
- `src/js/ui/`: `HomeScreen.js`, `RoomScreen.js`, `GameScreen.js`, `ResultScreen.js`, `TutorialScreen.js`
- `server/signaling/server.js`: WebSocket Signaling Server tạm thời trong RAM + tự động dọn phòng hết hạn.
- `src/tests/`: Bộ kiểm thử đơn vị chạy bằng `node --test`.
