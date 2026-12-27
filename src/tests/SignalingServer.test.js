import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../server/signaling/package.json', import.meta.url));
const { WebSocket } = require('ws');

const TEST_PORT = 18085;
let serverProc = null;

function waitForServerReady(proc) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server timeout')), 5000);
    proc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('Đang chạy tại')) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.stderr.on('data', (chunk) => {
      clearTimeout(timer);
      reject(new Error(chunk.toString()));
    });
  });
}

function connectClient() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${TEST_PORT}/ws`);
    const queue = [];
    const waiters = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (waiters.length > 0) {
        const w = waiters.shift();
        w(msg);
      } else {
        queue.push(msg);
      }
    });

    ws.nextMessage = () => {
      if (queue.length > 0) return Promise.resolve(queue.shift());
      return new Promise((res) => waiters.push(res));
    };

    ws.nextOfType = async (type) => {
      for (let i = 0; i < 10; i++) {
        const m = await ws.nextMessage();
        if (m.type === type) return m;
      }
      throw new Error(`Không nhận được gói tin loại ${type}`);
    };

    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

describe('Signaling Server (WebSocket)', () => {
  after(() => {
    if (serverProc) {
      serverProc.kill();
      serverProc = null;
    }
  });

  it('tạo phòng, ghép 2 người, chặn người thứ 3, chuyển tiếp signal và xóa phòng khi rời', async () => {
    serverProc = spawn('node', ['server/signaling/server.js'], {
      env: { ...process.env, PORT: String(TEST_PORT) },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    await waitForServerReady(serverProc);

    const c1 = await connectClient();
    const c2 = await connectClient();
    const c3 = await connectClient();

    // 1. Tạo phòng
    c1.send(JSON.stringify({ type: 'create_room', playerName: 'Minh', playerId: 'p1' }));
    const created = await c1.nextMessage();
    assert.equal(created.type, 'room_created');
    assert.equal(created.code.length, 6);

    // 2. Người thứ 2 tham gia
    c2.send(JSON.stringify({ type: 'join_room', code: created.code, playerName: 'Lan', playerId: 'p2' }));
    const joined2 = await c2.nextMessage();
    const guestJoined1 = await c1.nextMessage();
    assert.equal(joined2.type, 'room_joined');
    assert.equal(joined2.host.name, 'Minh');
    assert.equal(guestJoined1.type, 'peer_joined');
    assert.equal(guestJoined1.peer.name, 'Lan');

    // 3. Người thứ 3 cố vào phòng đang chơi -> bị chặn
    c3.send(JSON.stringify({ type: 'join_room', code: created.code, playerName: 'Khách Lạ', playerId: 'p3' }));
    const err3 = await c3.nextMessage();
    assert.equal(err3.type, 'error');
    assert.equal(err3.code, 'ROOM_FULL');

    // 4. Chuyển tiếp WebRTC signal và relay_data (dự phòng 4G/5G) từ C1 sang C2
    c1.send(JSON.stringify({ type: 'signal', code: created.code, data: { kind: 'sdp', description: { type: 'offer' } } }));
    const sig2 = await c2.nextOfType('signal');
    assert.equal(sig2.type, 'signal');
    assert.equal(sig2.data.kind, 'sdp');

    c1.send(JSON.stringify({ type: 'relay_data', code: created.code, to: 'p2', payload: '{"type":"PING"}' }));
    const relay2 = await c2.nextOfType('relay_data');
    assert.equal(relay2.payload, '{"type":"PING"}');

    const iceRes = await fetch(`http://localhost:${TEST_PORT}/ice-config`);
    const iceJson = await iceRes.json();
    assert.equal(Array.isArray(iceJson.iceServers), true);
    assert.ok(iceJson.iceServers.length >= 1);

    // 5. Rời phòng -> xóa sạch phòng khỏi RAM
    c1.send(JSON.stringify({ type: 'leave_room', code: created.code }));
    await new Promise((r) => setTimeout(r, 50));

    const healthRes = await fetch(`http://localhost:${TEST_PORT}/health`);
    const health = await healthRes.json();
    assert.equal(health.activeRooms, 0);

    c1.close();
    c2.close();
    c3.close();
  });

  it('cho phép chọn 1..5 người quan sát, chặn vượt giới hạn và hỗ trợ Trọng tài tạo phòng', async () => {
    const host = await connectClient();
    const p2 = await connectClient();
    const spec1 = await connectClient();
    const spec2 = await connectClient();
    const spec3 = await connectClient();

    host.send(JSON.stringify({
      type: 'create_room',
      playerName: 'Chủ phòng',
      playerId: 'h1',
      hostRole: 'player',
      maxSpectators: 2
    }));
    const created = await host.nextMessage();
    assert.equal(created.type, 'room_created');
    assert.equal(created.maxSpectators, 2);

    p2.send(JSON.stringify({ type: 'join_room', code: created.code, playerName: 'P2', playerId: 'p2', role: 'player' }));
    const p2Joined = await p2.nextMessage();
    assert.equal(p2Joined.type, 'room_joined');
    assert.equal(p2Joined.playerIndex, 1);

    spec1.send(JSON.stringify({ type: 'join_room', code: created.code, playerName: 'Trọng tài', playerId: 's1', role: 'spectator' }));
    const s1Joined = await spec1.nextMessage();
    assert.equal(s1Joined.type, 'room_joined');
    assert.equal(s1Joined.role, 'spectator');
    assert.equal(s1Joined.playerIndex, -1);

    spec2.send(JSON.stringify({ type: 'join_room', code: created.code, playerName: 'Xem 2', playerId: 's2', role: 'spectator' }));
    const s2Joined = await spec2.nextMessage();
    assert.equal(s2Joined.type, 'room_joined');

    // Người quan sát thứ 3 vượt quá giới hạn 2 -> bị từ chối
    spec3.send(JSON.stringify({ type: 'join_room', code: created.code, playerName: 'Xem 3', playerId: 's3', role: 'spectator' }));
    const s3Err = await spec3.nextMessage();
    assert.equal(s3Err.type, 'error');
    assert.equal(s3Err.code, 'SPECTATOR_FULL');

    // Người quan sát 1 rời phòng -> trận vẫn còn và người quan sát 3 vào thế chỗ được
    spec1.send(JSON.stringify({ type: 'leave_room', code: created.code }));
    await new Promise((r) => setTimeout(r, 40));
    spec3.send(JSON.stringify({ type: 'join_room', code: created.code, playerName: 'Xem 3', playerId: 's3', role: 'spectator' }));
    const s3Joined = await spec3.nextMessage();
    assert.equal(s3Joined.type, 'room_joined');

    host.send(JSON.stringify({ type: 'leave_room', code: created.code }));
    await new Promise((r) => setTimeout(r, 50));

    host.close();
    p2.close();
    spec1.close();
    spec2.close();
    spec3.close();
  });
});
