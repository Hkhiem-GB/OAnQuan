import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '../../src');

const PORT = Number(process.env.PORT || 8080);
const ROOM_IDLE_TTL_MS = 20 * 60 * 1000; // 20 phút tự xóa phòng hết hạn
const DISCONNECT_GRACE_MS = 30 * 1000;   // 30 giây chờ kết nối lại
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

// Lưu phòng tạm thời hoàn toàn trong RAM, không ghi xuống database hay ổ đĩa
const rooms = new Map();

function generateRoomCode() {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return randomUUID().slice(0, 6).toUpperCase();
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function deleteRoom(code, reason = 'closed') {
  const room = rooms.get(code);
  if (!room) return;
  if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  if (room.host?.disconnectTimer) clearTimeout(room.host.disconnectTimer);
  if (room.guest?.disconnectTimer) clearTimeout(room.guest.disconnectTimer);

  if (room.host?.ws) {
    sendJson(room.host.ws, { type: 'room_closed', code, reason });
  }
  if (room.guest?.ws) {
    sendJson(room.guest.ws, { type: 'room_closed', code, reason });
  }
  rooms.delete(code);
}

function findPeer(room, senderId) {
  if (room.host?.id === senderId) return room.guest;
  if (room.guest?.id === senderId) return room.host;
  return null;
}

function findMember(room, playerId) {
  if (room.host?.id === playerId) return { role: 'host', member: room.host };
  if (room.guest?.id === playerId) return { role: 'guest', member: room.guest };
  return null;
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, activeRooms: rooms.size }));
    return;
  }

  // Phục vụ thư mục src/ cho trải nghiệm chạy một lệnh duy nhất
  let filePath = path.join(SRC_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(SRC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // Fallback về index.html cho các đường dẫn trang
      filePath = path.join(SRC_DIR, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    fs.readFile(filePath, (readErr, data) => {
      if (readErr) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(data);
    });
  });
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.playerId = null;
  ws.roomCode = null;
  ws.isAlive = true;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      sendJson(ws, { type: 'error', message: 'Gói tin không hợp lệ.' });
      return;
    }

    switch (msg.type) {
      case 'create_room': {
        const playerName = String(msg.playerName || 'Chủ phòng').trim().slice(0, 24) || 'Chủ phòng';
        const playerId = String(msg.playerId || randomUUID());
        const code = generateRoomCode();

        const room = {
          code,
          status: 'waiting',
          createdAt: Date.now(),
          lastActivity: Date.now(),
          host: { id: playerId, name: playerName, ws, connected: true, disconnectTimer: null },
          guest: null
        };
        rooms.set(code, room);

        ws.playerId = playerId;
        ws.roomCode = code;

        sendJson(ws, {
          type: 'room_created',
          code,
          playerId,
          playerName
        });
        break;
      }

      case 'join_room': {
        const code = String(msg.code || '').trim().toUpperCase();
        const playerName = String(msg.playerName || 'Khách').trim().slice(0, 24) || 'Khách';
        const playerId = String(msg.playerId || randomUUID());

        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Không tìm thấy mã phòng này.' });
          return;
        }

        // Chặn tuyệt đối người thứ ba tham gia phòng đã đủ người hoặc đang chơi
        if (room.guest !== null || room.status === 'playing') {
          sendJson(ws, {
            type: 'error',
            code: 'ROOM_FULL',
            message: 'Phòng này đã đủ 2 người hoặc đang trong trận đấu.'
          });
          return;
        }

        room.guest = { id: playerId, name: playerName, ws, connected: true, disconnectTimer: null };
        room.status = 'playing';
        room.lastActivity = Date.now();

        ws.playerId = playerId;
        ws.roomCode = code;

        sendJson(ws, {
          type: 'room_joined',
          code,
          playerId,
          playerName,
          host: { id: room.host.id, name: room.host.name }
        });

        sendJson(room.host.ws, {
          type: 'guest_joined',
          code,
          guest: { id: playerId, name: playerName }
        });
        break;
      }

      case 'rejoin_room': {
        const code = String(msg.code || '').trim().toUpperCase();
        const playerId = String(msg.playerId || '');
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Phòng không còn tồn tại.' });
          return;
        }
        const found = findMember(room, playerId);
        if (!found) {
          sendJson(ws, { type: 'error', code: 'UNAUTHORIZED', message: 'Bạn không thuộc phòng này.' });
          return;
        }
        if (found.member.disconnectTimer) {
          clearTimeout(found.member.disconnectTimer);
          found.member.disconnectTimer = null;
        }
        found.member.ws = ws;
        found.member.connected = true;
        room.lastActivity = Date.now();
        ws.playerId = playerId;
        ws.roomCode = code;

        const peer = findPeer(room, playerId);
        sendJson(ws, { type: 'rejoined', code, role: found.role });
        if (peer?.ws) {
          sendJson(peer.ws, { type: 'peer_reconnected', code, playerId });
        }
        break;
      }

      case 'signal': {
        const code = ws.roomCode || String(msg.code || '').toUpperCase();
        const room = rooms.get(code);
        if (!room) return;
        room.lastActivity = Date.now();
        const peer = findPeer(room, ws.playerId);
        if (peer?.ws) {
          sendJson(peer.ws, {
            type: 'signal',
            from: ws.playerId,
            data: msg.data
          });
        }
        break;
      }

      case 'leave_room': {
        const code = ws.roomCode || String(msg.code || '').toUpperCase();
        const room = rooms.get(code);
        if (!room) return;

        const peer = findPeer(room, ws.playerId);
        if (peer?.ws) {
          sendJson(peer.ws, { type: 'peer_left', code, playerId: ws.playerId });
        }
        deleteRoom(code, 'player_left');
        ws.roomCode = null;
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => {
    const code = ws.roomCode;
    const playerId = ws.playerId;
    if (!code || !playerId) return;

    const room = rooms.get(code);
    if (!room) return;

    const found = findMember(room, playerId);
    if (!found) return;

    found.member.connected = false;
    found.member.ws = null;

    const peer = findPeer(room, playerId);
    if (room.status === 'waiting') {
      deleteRoom(code, 'host_left');
      return;
    }

    if (peer?.ws) {
      sendJson(peer.ws, {
        type: 'peer_disconnected',
        code,
        playerId,
        graceSeconds: Math.round(DISCONNECT_GRACE_MS / 1000)
      });
    }

    // Nếu đối thủ cũng đã mất kết nối hoặc quá thời gian chờ -> xóa phòng tạm thời
    if (!peer || !peer.connected) {
      deleteRoom(code, 'both_disconnected');
      return;
    }

    found.member.disconnectTimer = setTimeout(() => {
      if (!found.member.connected) {
        deleteRoom(code, 'disconnect_timeout');
      }
    }, DISCONNECT_GRACE_MS);
  });
});

// Kiểm tra heartbeat WebSocket và dọn dẹp phòng hết hạn
const reaperInterval = setInterval(() => {
  const now = Date.now();
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }

  for (const [code, room] of rooms.entries()) {
    if (now - room.lastActivity > ROOM_IDLE_TTL_MS) {
      deleteRoom(code, 'expired');
    }
  }
}, 30 * 1000);

wss.on('close', () => clearInterval(reaperInterval));

server.listen(PORT, () => {
  console.log(`[O An Quan Signaling] Đang chạy tại http://localhost:${PORT} (WebSocket: ws://localhost:${PORT}/ws)`);
});
