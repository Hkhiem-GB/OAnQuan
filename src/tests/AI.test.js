import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../js/core/GameEngine.js';
import { BoardState } from '../js/core/BoardState.js';
import { MoveValidator } from '../js/core/MoveValidator.js';
import { AIEngine, AI_DIFFICULTY } from '../js/ai/AIEngine.js';
import { DIRECTIONS } from '../js/core/GameRules.js';

describe('AIEngine', () => {
  it('cả 3 cấp độ luôn chọn nước đi hợp lệ theo MoveValidator', () => {
    const state = new BoardState();
    state.currentTurn = 1;

    for (const diff of [AI_DIFFICULTY.EASY, AI_DIFFICULTY.NORMAL, AI_DIFFICULTY.HARD]) {
      const ai = new AIEngine(diff);
      const move = ai.chooseMove(state, 1);
      assert.ok(move, `AI ${diff} không chọn được nước đi`);
      const check = MoveValidator.validateMove(state, 1, move.cellIndex, move.direction);
      assert.equal(check.valid, true, `AI ${diff} chọn nước đi sai luật: ${check.reason}`);
    }
  });

  it('AI Khó không bị treo và tính toán xong trong giới hạn thời gian', () => {
    const state = new BoardState();
    state.currentTurn = 1;
    const ai = new AIEngine(AI_DIFFICULTY.HARD);

    const start = performance.now();
    const move = ai.chooseMove(state, 1);
    const elapsed = performance.now() - start;

    assert.ok(move);
    assert.ok(elapsed < 1000, `AI Khó mất quá nhiều thời gian: ${elapsed}ms`);
  });

  it('AI Khó và Bình thường biết chớp thời cơ ăn quân quan ngay trước mắt', () => {
    const state = new BoardState();
    for (const c of state.cells) c.dan = 0;
    // P1 (AI) ở ô 10 có 1 dân, đi sang phải (+1) -> vào ô 11? Khoan: 10 + 1 = 11 (là ô quan)!
    // Để ăn ô 11 (quan), P1 phải rải kết thúc ở ô 9, ô 10 trống -> ăn ô 11!
    // Vậy đặt 1 quân ở ô 8, ô 9 có 0, ô 10 có 0 -> 8 đi +1 -> vào ô 9, ô 10 trống -> ăn ô 11 (quan)!
    state.cells[8].dan = 1;
    state.cells[6].dan = 10;
    state.cells[2].dan = 9;
    state.players[0].capturedDan = 15;
    state.players[1].capturedDan = 15; // tổng = 1+10+9+15+15 = 50
    state.currentTurn = 1;
    assert.equal(state.verifyInvariants().valid, true);

    for (const diff of [AI_DIFFICULTY.NORMAL, AI_DIFFICULTY.HARD]) {
      const ai = new AIEngine(diff);
      const move = ai.chooseMove(state, 1);
      assert.equal(move.cellIndex, 8);
      assert.equal(move.direction, DIRECTIONS.RIGHT);
    }
  });

  it('AI Khó đạt tỷ lệ thắng cao hơn AI Dễ khi đấu đối kháng nhiều ván', () => {
    const hardAI = new AIEngine(AI_DIFFICULTY.HARD);
    const easyAI = new AIEngine(AI_DIFFICULTY.EASY);

    let hardWins = 0;
    let easyWins = 0;

    for (let g = 0; g < 10; g++) {
      const engine = new GameEngine();
      engine.startNewGame({ startingPlayer: g % 2 });
      let steps = 0;
      while (engine.getState().status === 'playing' && steps < 200) {
        const st = engine.getState();
        const move = st.currentTurn === 0
          ? hardAI.chooseMove(st, 0)
          : easyAI.chooseMove(st, 1);
        const res = engine.executeMove(st.currentTurn, move.cellIndex, move.direction);
        assert.equal(res.ok, true);
        if (res.result) {
          if (res.result.winner === 0) hardWins++;
          else if (res.result.winner === 1) easyWins++;
        }
        steps++;
      }
    }

    assert.ok(hardWins >= easyWins, `Hard (${hardWins}) nên thắng nhiều hơn hoặc bằng Easy (${easyWins})`);
  });
});
