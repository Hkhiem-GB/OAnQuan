import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../js/core/GameEngine.js';
import { RoomManager } from '../js/multiplayer/RoomManager.js';
import { DIRECTIONS } from '../js/core/GameRules.js';
import { MSG_TYPES, createMessage } from '../js/multiplayer/MessageProtocol.js';

function createMockRtcPair() {
  const hostRtc = {
    peer: null,
    open: true,
    sent: [],
    isOpen() { return this.open; },
    send(msg) {
      if (!this.open) return false;
      this.sent.push(msg);
      queueMicrotask(() => this.peer?.onMessage?.(msg));
      return true;
    },
    close() { this.open = false; }
  };

  const guestRtc = {
    peer: hostRtc,
    open: true,
    sent: [],
    isOpen() { return this.open; },
    send(msg) {
      if (!this.open) return false;
      this.sent.push(msg);
      queueMicrotask(() => this.peer?.onMessage?.(msg));
      return true;
    },
    close() { this.open = false; }
  };

  hostRtc.peer = guestRtc;
  return { hostRtc, guestRtc };
}

describe('Multiplayer RoomManager & Đồng bộ P2P', () => {
  it('đồng bộ trạng thái khởi tạo và nước đi hợp lệ giữa hai người chơi', async () => {
    const { hostRtc, guestRtc } = createMockRtcPair();

    const hostMgr = new RoomManager({
      engine: new GameEngine(),
      rtc: hostRtc
    });
    const guestMgr = new RoomManager({
      engine: new GameEngine(),
      rtc: guestRtc
    });

    hostRtc.onMessage = (raw) => hostMgr.handleDataMessage(raw);
    guestRtc.onMessage = (raw) => guestMgr.handleDataMessage(raw);

    hostMgr.isHost = true;
    hostMgr.localPlayerIndex = 0;
    hostMgr.playerName = 'Minh';
    hostMgr.opponentName = 'Lan';
    hostMgr.roomCode = 'AB3K7P';

    guestMgr.isHost = false;
    guestMgr.localPlayerIndex = 1;
    guestMgr.playerName = 'Lan';
    guestMgr.opponentName = 'Minh';
    guestMgr.roomCode = 'AB3K7P';

    // Khởi tạo trận từ Host với lượt đi đầu là Người chơi 0 (Host)
    hostMgr.engine.startNewGame({ player0Name: 'Minh', player1Name: 'Lan', startingPlayer: 0 });
    hostMgr._status = 'playing';
    guestMgr.handleDataMessage(createMessage(MSG_TYPES.GAME_INIT, {
      startingPlayer: 0,
      hostName: 'Minh',
      guestName: 'Lan',
      state: hostMgr.engine.getState().toJSON(),
      stateHash: hostMgr.engine.getState().computeHash()
    }));

    assert.equal(
      hostMgr.engine.getState().computeHash(),
      guestMgr.engine.getState().computeHash()
    );

    // Guest cố đi khi chưa đến lượt -> bị chặn
    const illegal = guestMgr.sendLocalMove(6, DIRECTIONS.LEFT);
    assert.equal(illegal.ok, false);

    // Host đi nước hợp lệ
    const moveRes = hostMgr.sendLocalMove(2, DIRECTIONS.RIGHT);
    assert.equal(moveRes.ok, true);

    await new Promise((r) => setTimeout(r, 20));

    // Cả hai máy phải có cùng mã băm bàn chơi và cùng chuyển sang lượt Guest (1)
    assert.equal(
      hostMgr.engine.getState().computeHash(),
      guestMgr.engine.getState().computeHash()
    );
    assert.equal(guestMgr.engine.getState().currentTurn, 1);

    // Gửi lặp lại cùng gói tin MOVE (seq=1) -> phải bị bỏ qua, không cộng dồn nước đi
    const hashBeforeDuplicate = guestMgr.engine.getState().computeHash();
    guestMgr.handleDataMessage(createMessage(MSG_TYPES.MOVE, {
      seq: 1,
      playerId: hostMgr.playerId,
      playerIndex: 0,
      cellIndex: 2,
      direction: DIRECTIONS.RIGHT,
      stateHash: moveRes.stateHash
    }));
    assert.equal(guestMgr.engine.getState().computeHash(), hashBeforeDuplicate);

    // Dọn dẹp khi rời phòng -> xóa sạch bộ nhớ
    hostMgr.leaveRoom();
    guestMgr.cleanup();
    assert.equal(hostMgr.roomCode, null);
    assert.equal(hostMgr.engine.moveHistory.length, 0);
  });

  it('hỗ trợ chế độ Trọng tài (Host quan sát) + 2 người chơi + người quan sát vào giữa trận và chặn người quan sát đi quân', async () => {
    function linkMockChannel(hostMgr, clientMgr, peerInfo) {
      const hostSide = {
        open: true,
        isOpen() { return this.open; },
        send(msg) {
          if (!this.open) return false;
          queueMicrotask(() => clientMgr.handleDataMessage(msg, 'host'));
          return true;
        },
        close() { this.open = false; }
      };
      const clientSide = {
        open: true,
        isOpen() { return this.open; },
        send(msg) {
          if (!this.open) return false;
          queueMicrotask(() => hostMgr.handleDataMessage(msg, peerInfo.id));
          return true;
        },
        close() { this.open = false; }
      };

      const entry = {
        id: peerInfo.id,
        name: peerInfo.name,
        role: peerInfo.role,
        playerIndex: peerInfo.playerIndex,
        rtc: hostSide,
        open: true,
        lastPongAt: Date.now()
      };
      hostMgr.peers.set(peerInfo.id, entry);
      clientMgr.peers.set('host', {
        id: 'host',
        name: hostMgr.playerName,
        role: 'host',
        playerIndex: -1,
        rtc: clientSide,
        open: true,
        lastPongAt: Date.now()
      });
      clientMgr.hostPeerId = 'host';
      return entry;
    }

    const referee = new RoomManager({ engine: new GameEngine() });
    referee.isHost = true;
    referee.hostRole = 'spectator';
    referee.localRole = 'spectator';
    referee.localPlayerIndex = -1;
    referee.playerName = 'Trọng tài Khiêm';
    referee.maxSpectators = 3;
    referee.roomCode = 'REF999';

    const p0 = new RoomManager({ engine: new GameEngine() });
    p0.playerName = 'An';
    const p1 = new RoomManager({ engine: new GameEngine() });
    p1.playerName = 'Bình';
    const spec1 = new RoomManager({ engine: new GameEngine() });
    spec1.playerName = 'Khán giả 1';

    linkMockChannel(referee, p0, { id: 'p0', name: 'An', role: 'player', playerIndex: 0 });
    linkMockChannel(referee, p1, { id: 'p1', name: 'Bình', role: 'player', playerIndex: 1 });
    linkMockChannel(referee, spec1, { id: 's1', name: 'Khán giả 1', role: 'spectator', playerIndex: -1 });

    referee._startMatchAsHost();
    await new Promise((r) => setTimeout(r, 30));

    // Xác nhận vai trò và đồng bộ khởi tạo của cả 4 máy
    assert.equal(p0.localPlayerIndex, 0);
    assert.equal(p1.localPlayerIndex, 1);
    assert.equal(spec1.localPlayerIndex, -1);
    assert.equal(spec1.localRole, 'spectator');
    assert.equal(referee.engine.getState().computeHash(), spec1.engine.getState().computeHash());

    // Người quan sát cố đi nước -> bị từ chối cục bộ
    const specMove = spec1.sendLocalMove(0, DIRECTIONS.RIGHT);
    assert.equal(specMove.ok, false);

    // Người quan sát giả mạo gói MOVE gửi trực tiếp lên Host -> bị bỏ qua hoàn toàn
    spec1._broadcastData(MSG_TYPES.MOVE, {
      seq: 1,
      playerId: spec1.playerId,
      playerIndex: referee.engine.getState().currentTurn,
      cellIndex: 0,
      direction: DIRECTIONS.RIGHT,
      stateHash: 'fake'
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(referee.engine.getState().moveCount, 0);

    // Người đang giữ lượt đi nước hợp lệ -> tất cả (Trọng tài + 2 người chơi + Khán giả) đồng bộ
    const starterIdx = referee.engine.getState().currentTurn;
    const starterMgr = starterIdx === 0 ? p0 : p1;
    const cellIdx = starterIdx === 0 ? 1 : 7;
    const okMove = starterMgr.sendLocalMove(cellIdx, DIRECTIONS.RIGHT);
    assert.equal(okMove.ok, true);

    await new Promise((r) => setTimeout(r, 30));

    const expectedHash = referee.engine.getState().computeHash();
    assert.equal(referee.engine.getState().moveCount, 1);
    assert.equal(p0.engine.getState().computeHash(), expectedHash);
    assert.equal(p1.engine.getState().computeHash(), expectedHash);
    assert.equal(spec1.engine.getState().computeHash(), expectedHash);

    // Khán giả thứ 2 vào giữa trận -> nhận SPECTATOR_SYNC ngay lập tức
    const spec2 = new RoomManager({ engine: new GameEngine() });
    spec2.playerName = 'Khán giả 2';
    const spec2Entry = linkMockChannel(referee, spec2, {
      id: 's2',
      name: 'Khán giả 2',
      role: 'spectator',
      playerIndex: -1
    });
    referee._handleHostPeerOpen(spec2Entry);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(spec2.engine.getState().computeHash(), expectedHash);

    referee.cleanup();
    p0.cleanup();
    p1.cleanup();
    spec1.cleanup();
    spec2.cleanup();
  });

  it('tự động chuyển sang kênh relay WebSocket khi mạng di động 4G/5G chặn WebRTC P2P', async () => {
    const relayLog = [];
    const hostMgr = new RoomManager({ engine: new GameEngine() });
    hostMgr.isHost = true;
    hostMgr.localRole = 'player';
    hostMgr.localPlayerIndex = 0;
    hostMgr.playerName = 'Wi-Fi';
    hostMgr.roomCode = 'NET4G1';
    hostMgr.signaling = {
      connected: true,
      sendRelayData: (code, to, payload) => {
        relayLog.push({ code, to, payload });
        queueMicrotask(() => guestMgr.handleDataMessage(payload, 'host'));
      },
      leaveRoom: () => {},
      close: () => {}
    };

    const guestMgr = new RoomManager({ engine: new GameEngine() });
    guestMgr.isHost = false;
    guestMgr.localRole = 'player';
    guestMgr.localPlayerIndex = 1;
    guestMgr.playerName = '4G Mobile';
    guestMgr.roomCode = 'NET4G1';
    guestMgr.hostPeerId = 'host';
    guestMgr.signaling = {
      connected: true,
      sendRelayData: (code, to, payload) => {
        relayLog.push({ code, to, payload });
        queueMicrotask(() => hostMgr.handleDataMessage(payload, 'guest'));
      },
      leaveRoom: () => {},
      close: () => {}
    };

    const hostPeerEntry = {
      id: 'guest',
      name: '4G Mobile',
      role: 'player',
      playerIndex: 1,
      rtc: { close: () => {} },
      transport: 'webrtc',
      open: false,
      lastPongAt: Date.now()
    };
    const guestPeerEntry = {
      id: 'host',
      name: 'Wi-Fi',
      role: 'host',
      playerIndex: -1,
      rtc: { close: () => {} },
      transport: 'webrtc',
      open: false,
      lastPongAt: Date.now()
    };
    hostMgr.peers.set('guest', hostPeerEntry);
    guestMgr.peers.set('host', guestPeerEntry);

    // Giả lập WebRTC không mở được -> kích hoạt fallback sang relay
    guestMgr._switchPeerToRelay(guestPeerEntry, true);
    hostMgr._switchPeerToRelay(hostPeerEntry, true);
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(hostPeerEntry.transport, 'relay');
    assert.equal(guestPeerEntry.transport, 'relay');
    assert.equal(hostMgr.engine.getState().computeHash(), guestMgr.engine.getState().computeHash());

    const activeIdx = hostMgr.engine.getState().currentTurn;
    const activeMgr = activeIdx === 0 ? hostMgr : guestMgr;
    const moveRes = activeMgr.sendLocalMove(activeIdx === 0 ? 0 : 6, DIRECTIONS.RIGHT);
    assert.equal(moveRes.ok, true);
    await new Promise((r) => setTimeout(r, 30));

    assert.ok(relayLog.length > 0);
    assert.equal(hostMgr.engine.getState().computeHash(), guestMgr.engine.getState().computeHash());

    hostMgr.cleanup();
    guestMgr.cleanup();
  });
});
