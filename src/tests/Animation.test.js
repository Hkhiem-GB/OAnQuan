import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ANIMATION_CONFIG, EASING } from '../js/animation/AnimationConfig.js';
import { GameEngine } from '../js/core/GameEngine.js';
import { RoomManager } from '../js/multiplayer/RoomManager.js';
import { DIRECTIONS } from '../js/core/GameRules.js';
import { MSG_TYPES, createMessage } from '../js/multiplayer/MessageProtocol.js';

describe('AnimationConfig & Đồng bộ không phụ thuộc animation', () => {
  it('cung cấp đầy đủ cấu hình tập trung và easing vật lý hợp lệ', () => {
    assert.ok(ANIMATION_CONFIG.stoneLiftDuration > 0);
    assert.ok(ANIMATION_CONFIG.stoneTravelDuration > 0);
    assert.ok(ANIMATION_CONFIG.stoneDropDuration > 0);
    assert.ok(ANIMATION_CONFIG.stoneStaggerDelay > 0);
    assert.ok(ANIMATION_CONFIG.chainPauseDuration > 0);
    assert.ok(ANIMATION_CONFIG.captureDuration > 0);
    assert.ok(ANIMATION_CONFIG.reducedMotion.stoneTravelDuration < ANIMATION_CONFIG.stoneTravelDuration);

    assert.equal(EASING.easeOutCubic(0), 0);
    assert.equal(EASING.easeOutCubic(1), 1);
    assert.equal(EASING.easeInOutCubic(0), 0);
    assert.equal(EASING.easeInOutCubic(1), 1);
    assert.equal(EASING.easeInQuad(0), 0);
    assert.equal(EASING.easeInQuad(1), 1);
    assert.equal(EASING.gentleDampedBounce(0), 0);
    assert.equal(EASING.gentleDampedBounce(1), 0);
    assert.ok(EASING.gentleDampedBounce(0.5) > 0);
  });

  it('multiplayer vẫn nhận và cập nhật trạng thái nước đi kế tiếp khi animation cục bộ đang khóa', () => {
    const engine = new GameEngine();
    engine.startNewGame({ player0Name: 'An', player1Name: 'Bình', startingPlayer: 0 });
    engine.setLocked(true); // Giả lập máy đang chạy animation nước trước

    let queuedRemoteOutcome = null;
    const guestMgr = new RoomManager({
      engine,
      rtc: { isOpen: () => true, send: () => true, close: () => {} },
      callbacks: {
        onRemoteMove: ({ prevState, outcome }) => {
          queuedRemoteOutcome = { prevState, outcome };
        }
      }
    });
    guestMgr.isHost = false;
    guestMgr.localPlayerIndex = 1;
    guestMgr._status = 'playing';

    const previewOutcome = GameEngine.applyMove(engine.getState(), 0, 1, DIRECTIONS.RIGHT);
    guestMgr.handleDataMessage(createMessage(MSG_TYPES.MOVE, {
      seq: 1,
      playerId: 'host-1',
      playerIndex: 0,
      cellIndex: 1,
      direction: DIRECTIONS.RIGHT,
      stateHash: previewOutcome.stateHash
    }));

    assert.ok(queuedRemoteOutcome);
    assert.equal(queuedRemoteOutcome.prevState.moveCount, 0);
    assert.equal(engine.getState().moveCount, 1);
    assert.equal(engine.getState().computeHash(), previewOutcome.stateHash);
  });
});
