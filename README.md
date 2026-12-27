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

## 3. Chơi qua Internet (Wi-Fi & Mạng dữ liệu di động 4G/5G)

- **Chơi trên Internet giữa hai mạng khác nhau (Wi-Fi ↔ 4G/5G)**: Bạn cần triển khai `server/signaling/server.js` lên một máy chủ công cộng (như Render, Railway, Fly.io hoặc VPS có HTTPS/WSS). Máy chủ này phục vụ đồng thời giao diện web (`src/`) và WebSocket (`/ws`).
- **Tự động xuyên NAT di động**: Trò chơi ưu tiên kết nối WebRTC P2P trực tiếp; nếu nhà mạng 4G/5G chặn kết nối P2P trực tiếp, hệ thống tự động chuyển sang kênh chuyển tiếp (`relay_data`) qua WebSocket của máy chủ mà người chơi không cần cấu hình gì thêm.
- **Tùy chọn TURN Server trên máy chủ**: Khi triển khai, có thể khai báo các biến môi trường `PORT`, `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`; client sẽ tự động lấy danh sách qua `GET /ice-config`.

Nếu tách riêng frontend tĩnh và máy chủ Signaling, có thể khai báo trước khi nạp `app.js`:

```html
<script>
  window.OAN_QUAN_CONFIG = {
    signalingUrl: 'wss://signaling.tenmien.vn/ws'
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
