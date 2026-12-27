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

function buildIceServers() {
  const servers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ];
  if (process.env.TURN_URLS) {
    const urls = process.env.TURN_URLS.split(',').map((u) => u.trim()).filter(Boolean);
    if (urls.length > 0) {
      const turnEntry = { urls };
      if (process.env.TURN_USERNAME) turnEntry.username = process.env.TURN_USERNAME;
      if (process.env.TURN_CREDENTIAL) turnEntry.credential = process.env.TURN_CREDENTIAL;
      servers.push(turnEntry);
    }
  }
  return servers;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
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

function getAllMembers(room) {
  const list = [room.host];
  for (const p of room.players) {
    if (p.id !== room.host.id) list.push(p);
  }
  for (const s of room.spectators) {
    if (s.id !== room.host.id) list.push(s);
  }
  return list;
}

function buildRoomSummary(room) {
  return {
    code: room.code,
    status: room.status,
    hostId: room.host.id,
    hostName: room.host.name,
    hostRole: room.hostRole,
    maxSpectators: room.maxSpectators,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      playerIndex: p.playerIndex,
      connected: p.connected
    })),
    spectators: room.spectators.map((s) => ({
      id: s.id,
      name: s.name,
      connected: s.connected
    }))
  };
}

function broadcastRoomState(room) {
  const roomInfo = buildRoomSummary(room);
  for (const member of getAllMembers(room)) {
    if (member.ws) {
      sendJson(member.ws, { type: 'room_state', roomInfo });
    }
  }
}

function findMemberById(room, playerId) {
  if (room.host?.id === playerId) return room.host;
  return (
    room.players.find((p) => p.id === playerId) ||
    room.spectators.find((s) => s.id === playerId) ||
    null
  );
}

function deleteRoom(code, reason = 'closed') {
  const room = rooms.get(code);
  if (!room) return;
  for (const member of getAllMembers(room)) {
    if (member.disconnectTimer) {
      clearTimeout(member.disconnectTimer);
      member.disconnectTimer = null;
    }
    if (member.ws) {
      sendJson(member.ws, { type: 'room_closed', code, reason });
    }
  }
  rooms.delete(code);
}

function allocatePlayerIndex(room) {
  const used = new Set(room.players.map((p) => p.playerIndex));
  if (!used.has(0)) return 0;
  if (!used.has(1)) return 1;
  return -1;
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, activeRooms: rooms.size }));
    return;
  }

  if (urlPath === '/ice-config') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(JSON.stringify({ iceServers: buildIceServers() }));
    return;
  }

  let filePath = path.join(SRC_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(SRC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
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
        const hostRole = msg.hostRole === 'spectator' ? 'spectator' : 'player';
        const rawMaxSpec = Number(msg.maxSpectators ?? 0);
        const maxSpectators = Number.isFinite(rawMaxSpec)
          ? Math.max(0, Math.min(5, Math.floor(rawMaxSpec)))
          : 0;
        const code = generateRoomCode();

        const hostMember = {
          id: playerId,
          name: playerName,
          role: hostRole,
          playerIndex: hostRole === 'player' ? 0 : -1,
          ws,
          connected: true,
          disconnectTimer: null
        };

        const room = {
          code,
          status: 'waiting',
          createdAt: Date.now(),
          lastActivity: Date.now(),
          hostRole,
          maxSpectators,
          host: hostMember,
          players: hostRole === 'player' ? [hostMember] : [],
          spectators: []
        };
        rooms.set(code, room);

        ws.playerId = playerId;
        ws.roomCode = code;

        sendJson(ws, {
          type: 'room_created',
          code,
          playerId,
          playerName,
          hostRole,
          maxSpectators,
          roomInfo: buildRoomSummary(room)
        });
        break;
      }

      case 'join_room': {
        const code = String(msg.code || '').trim().toUpperCase();
        const playerName = String(msg.playerName || 'Khách').trim().slice(0, 24) || 'Khách';
        const playerId = String(msg.playerId || randomUUID());
        const requestedRole = msg.role === 'spectator' ? 'spectator' : 'player';

        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Không tìm thấy mã phòng này.' });
          return;
        }

        if (findMemberById(room, playerId)) {
          sendJson(ws, { type: 'error', code: 'ALREADY_IN_ROOM', message: 'Bạn đang ở trong phòng này rồi.' });
          return;
        }

        if (requestedRole === 'player') {
          if (room.players.length >= 2) {
            if (room.maxSpectators > 0 && room.spectators.length < room.maxSpectators) {
              sendJson(ws, {
                type: 'error',
                code: 'PLAYER_SLOTS_FULL_CAN_SPECTATE',
                message: 'Phòng đã đủ 2 người chơi. Bạn có thể chọn "Vào xem (Người quan sát)".'
              });
            } else {
              sendJson(ws, {
                type: 'error',
                code: 'ROOM_FULL',
                message: 'Phòng này đã đủ người hoặc đang trong trận đấu.'
              });
            }
            return;
          }

          const assignedIdx = allocatePlayerIndex(room);
          const playerMember = {
            id: playerId,
            name: playerName,
            role: 'player',
            playerIndex: assignedIdx,
            ws,
            connected: true,
            disconnectTimer: null
          };
          room.players.push(playerMember);
          if (room.players.length === 2) {
            room.status = 'playing';
          }
          room.lastActivity = Date.now();
          ws.playerId = playerId;
          ws.roomCode = code;

          const roomInfo = buildRoomSummary(room);

          sendJson(ws, {
            type: 'room_joined',
            code,
            playerId,
            playerName,
            role: 'player',
            playerIndex: assignedIdx,
            host: { id: room.host.id, name: room.host.name, role: room.hostRole },
            maxSpectators: room.maxSpectators,
            roomInfo
          });

          sendJson(room.host.ws, {
            type: 'peer_joined',
            code,
            peer: { id: playerId, name: playerName, role: 'player', playerIndex: assignedIdx },
            roomInfo
          });

          // Tương thích thông điệp guest_joined khi chủ phòng cũng là người chơi
          if (room.hostRole === 'player') {
            sendJson(room.host.ws, {
              type: 'guest_joined',
              code,
              guest: { id: playerId, name: playerName }
            });
          }

          broadcastRoomState(room);
          break;
        }

        // Tham gia với tư cách Người quan sát / Trọng tài
        if (room.maxSpectators <= 0) {
          sendJson(ws, {
            type: 'error',
            code: 'SPECTATOR_DISABLED',
            message: 'Phòng này không bật chế độ người quan sát.'
          });
          return;
        }

        if (room.spectators.length >= room.maxSpectators) {
          sendJson(ws, {
            type: 'error',
            code: 'SPECTATOR_FULL',
            message: `Phòng đã đủ ${room.maxSpectators} người quan sát tối đa.`
          });
          return;
        }

        const specMember = {
          id: playerId,
          name: playerName,
          role: 'spectator',
          playerIndex: -1,
          ws,
          connected: true,
          disconnectTimer: null
        };
        room.spectators.push(specMember);
        room.lastActivity = Date.now();
        ws.playerId = playerId;
        ws.roomCode = code;

        const roomInfo = buildRoomSummary(room);

        sendJson(ws, {
          type: 'room_joined',
          code,
          playerId,
          playerName,
          role: 'spectator',
          playerIndex: -1,
          host: { id: room.host.id, name: room.host.name, role: room.hostRole },
          maxSpectators: room.maxSpectators,
          roomInfo
        });

        sendJson(room.host.ws, {
          type: 'peer_joined',
          code,
          peer: { id: playerId, name: playerName, role: 'spectator', playerIndex: -1 },
          roomInfo
        });

        broadcastRoomState(room);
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
        const member = findMemberById(room, playerId);
        if (!member) {
          sendJson(ws, { type: 'error', code: 'UNAUTHORIZED', message: 'Bạn không thuộc phòng này.' });
          return;
        }
        if (member.disconnectTimer) {
          clearTimeout(member.disconnectTimer);
          member.disconnectTimer = null;
        }
        member.ws = ws;
        member.connected = true;
        room.lastActivity = Date.now();
        ws.playerId = playerId;
        ws.roomCode = code;

        sendJson(ws, { type: 'rejoined', code, role: member.role, roomInfo: buildRoomSummary(room) });
        for (const other of getAllMembers(room)) {
          if (other.id !== playerId && other.ws) {
            sendJson(other.ws, { type: 'peer_reconnected', code, playerId });
          }
        }
        broadcastRoomState(room);
        break;
      }

      case 'signal': {
        const code = ws.roomCode || String(msg.code || '').toUpperCase();
        const room = rooms.get(code);
        if (!room) return;
        room.lastActivity = Date.now();

        let target = null;
        if (msg.to) {
          target = findMemberById(room, String(msg.to));
        } else if (ws.playerId === room.host.id) {
          target = room.players.find((p) => p.id !== room.host.id) || room.spectators[0] || null;
        } else {
          target = room.host;
        }

        if (target?.ws && target.id !== ws.playerId) {
          sendJson(target.ws, {
            type: 'signal',
            from: ws.playerId,
            to: target.id,
            data: msg.data
          });
        }
        break;
      }

      case 'relay_data': {
        // Kênh chuyển tiếp dự phòng tức thời qua WebSocket khi mạng di động 4G/5G chặn P2P trực tiếp
        const code = ws.roomCode || String(msg.code || '').toUpperCase();
        const room = rooms.get(code);
        if (!room) return;
        room.lastActivity = Date.now();

        const target = msg.to ? findMemberById(room, String(msg.to)) : null;
        if (target?.ws && target.id !== ws.playerId) {
          sendJson(target.ws, {
            type: 'relay_data',
            from: ws.playerId,
            to: target.id,
            payload: msg.payload
          });
        }
        break;
      }

      case 'leave_room': {
        const code = ws.roomCode || String(msg.code || '').toUpperCase();
        const room = rooms.get(code);
        if (!room) return;

        const member = findMemberById(room, ws.playerId);
        if (!member) return;

        // Nếu chủ phòng rời -> đóng toàn bộ phòng
        if (ws.playerId === room.host.id) {
          for (const other of getAllMembers(room)) {
            if (other.id !== ws.playerId && other.ws) {
              sendJson(other.ws, { type: 'peer_left', code, playerId: ws.playerId, role: room.hostRole });
            }
          }
          deleteRoom(code, 'host_left');
          ws.roomCode = null;
          break;
        }

        // Nếu người quan sát rời -> chỉ xóa người quan sát đó, trận đấu vẫn tiếp tục
        if (member.role === 'spectator') {
          room.spectators = room.spectators.filter((s) => s.id !== ws.playerId);
          ws.roomCode = null;
          if (room.host.ws) {
            sendJson(room.host.ws, {
              type: 'peer_left',
              code,
              playerId: member.id,
              role: 'spectator'
            });
          }
          broadcastRoomState(room);
          break;
        }

        // Nếu người chơi rời khi phòng còn đang chờ -> bỏ slot đó, giữ phòng
        if (room.status === 'waiting') {
          room.players = room.players.filter((p) => p.id !== ws.playerId);
          ws.roomCode = null;
          if (room.host.ws) {
            sendJson(room.host.ws, {
              type: 'peer_left',
              code,
              playerId: member.id,
              role: 'player'
            });
          }
          broadcastRoomState(room);
          break;
        }

        // Nếu người chơi rời giữa trận đấu -> thông báo và đóng phòng
        for (const other of getAllMembers(room)) {
          if (other.id !== ws.playerId && other.ws) {
            sendJson(other.ws, { type: 'peer_left', code, playerId: ws.playerId, role: 'player' });
          }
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

    const member = findMemberById(room, playerId);
    if (!member) return;

    member.connected = false;
    member.ws = null;

    // Chủ phòng mất kết nối khi đang chờ -> đóng phòng
    if (playerId === room.host.id && room.status === 'waiting') {
      deleteRoom(code, 'host_left');
      return;
    }

    // Người quan sát ngắt kết nối -> dọn gọn, không ảnh hưởng trận đấu
    if (member.role === 'spectator' && playerId !== room.host.id) {
      room.spectators = room.spectators.filter((s) => s.id !== playerId);
      if (room.host.ws) {
        sendJson(room.host.ws, { type: 'peer_left', code, playerId, role: 'spectator' });
      }
      broadcastRoomState(room);
      return;
    }

    // Người chơi rời khi chưa bắt đầu trận -> giải phóng slot
    if (room.status === 'waiting') {
      room.players = room.players.filter((p) => p.id !== playerId);
      if (room.host.ws) {
        sendJson(room.host.ws, { type: 'peer_left', code, playerId, role: 'player' });
      }
      broadcastRoomState(room);
      return;
    }

    // Trong trận đấu: thông báo chờ kết nối lại trong DISCONNECT_GRACE_MS
    for (const other of getAllMembers(room)) {
      if (other.id !== playerId && other.ws) {
        sendJson(other.ws, {
          type: 'peer_disconnected',
          code,
          playerId,
          graceSeconds: Math.round(DISCONNECT_GRACE_MS / 1000)
        });
      }
    }

    const anyPlayerStillConnected = room.players.some((p) => p.connected);
    if (!anyPlayerStillConnected && !room.host.connected) {
      deleteRoom(code, 'all_disconnected');
      return;
    }

    member.disconnectTimer = setTimeout(() => {
      if (!member.connected) {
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
