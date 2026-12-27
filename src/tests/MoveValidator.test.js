import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BoardState } from '../js/core/BoardState.js';
import { MoveValidator } from '../js/core/MoveValidator.js';
import { DIRECTIONS, GAME_STATUS } from '../js/core/GameRules.js';

describe('MoveValidator', () => {
  it('cho phép chọn 5 ô dân của mình khi đến lượt', () => {
    const state = new BoardState();
    const moves = MoveValidator.getValidMoves(state, 0);
    assert.equal(moves.length, 10);
    for (let i = 0; i <= 4; i++) {
      assert.equal(MoveValidator.validateMove(state, 0, i, DIRECTIONS.LEFT).valid, true);
      assert.equal(MoveValidator.validateMove(state, 0, i, DIRECTIONS.RIGHT).valid, true);
    }
  });

  it('cấm bốc ô đối phương', () => {
    const state = new BoardState();
    const res = MoveValidator.validateMove(state, 0, 6, DIRECTIONS.LEFT);
    assert.equal(res.valid, false);
  });

  it('cấm bốc ô quan', () => {
    const state = new BoardState();
    assert.equal(MoveValidator.validateMove(state, 0, 5, DIRECTIONS.LEFT).valid, false);
    assert.equal(MoveValidator.validateMove(state, 0, 11, DIRECTIONS.RIGHT).valid, false);
  });

  it('cấm đi khi không đến lượt', () => {
    const state = new BoardState();
    state.currentTurn = 1;
    const res = MoveValidator.validateMove(state, 0, 2, DIRECTIONS.RIGHT);
    assert.equal(res.valid, false);
  });

  it('cấm chọn ô trống hoặc hướng không hợp lệ', () => {
    const state = new BoardState();
    state.cells[2].dan = 0;
    assert.equal(MoveValidator.validateMove(state, 0, 2, DIRECTIONS.LEFT).valid, false);
    assert.equal(MoveValidator.validateMove(state, 0, 1, 'up').valid, false);
    assert.equal(MoveValidator.validateMove(state, 0, 99, DIRECTIONS.LEFT).valid, false);
  });

  it('cấm tiếp tục chơi sau khi ván đấu đã kết thúc', () => {
    const state = new BoardState();
    state.status = GAME_STATUS.ENDED;
    assert.equal(MoveValidator.validateMove(state, 0, 0, DIRECTIONS.RIGHT).valid, false);
    assert.deepEqual(MoveValidator.getValidMoves(state, 0), []);
  });
});
