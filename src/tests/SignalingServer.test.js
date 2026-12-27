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
    assert.equal(guestJoined1.type, 'guest_joined');
    assert.equal(guestJoined1.guest.name, 'Lan');

    // 3. Người thứ 3 cố vào phòng đang chơi -> bị chặn
    c3.send(JSON.stringify({ type: 'join_room', code: created.code, playerName: 'Khách Lạ', playerId: 'p3' }));
    const err3 = await c3.nextMessage();
    assert.equal(err3.type, 'error');
    assert.equal(err3.code, 'ROOM_FULL');

    // 4. Chuyển tiếp WebRTC signal từ C1 sang C2
    c1.send(JSON.stringify({ type: 'signal', code: created.code, data: { kind: 'sdp', description: { type: 'offer' } } }));
    const sig2 = await c2.nextMessage();
    assert.equal(sig2.type, 'signal');
    assert.equal(sig2.data.kind, 'sdp');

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
});
