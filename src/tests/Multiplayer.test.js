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
});
