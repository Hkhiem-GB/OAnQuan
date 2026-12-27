import { GameEngine } from '../core/GameEngine.js';
import { MoveValidator } from '../core/MoveValidator.js';
import { Evaluation } from './Evaluation.js';
import { Minimax } from './Minimax.js';

export const AI_DIFFICULTY = Object.freeze({
  EASY: 'easy',
  NORMAL: 'normal',
  HARD: 'hard'
});

/**
 * Bộ điều khiển AI dùng chung GameEngine và MoveValidator với người chơi.
 */
export class AIEngine {
  constructor(difficulty = AI_DIFFICULTY.NORMAL) {
    this.difficulty = difficulty;
  }

  setDifficulty(difficulty) {
    this.difficulty = difficulty;
  }

  /**
   * Chọn một nước đi hợp lệ dựa trên cấp độ hiện tại.
   */
  chooseMove(state, aiPlayerIndex) {
    const validMoves = MoveValidator.getValidMoves(state, aiPlayerIndex);
    if (validMoves.length === 0) return null;

    switch (this.difficulty) {
      case AI_DIFFICULTY.EASY:
        return this._chooseEasyMove(state, aiPlayerIndex, validMoves);
      case AI_DIFFICULTY.HARD:
        return this._chooseHardMove(state, aiPlayerIndex);
      case AI_DIFFICULTY.NORMAL:
      default:
        return this._chooseNormalMove(state, aiPlayerIndex, validMoves);
    }
  }

  _chooseEasyMove(state, aiPlayerIndex, validMoves) {
    const evaluated = validMoves.map((move) => {
      const outcome = GameEngine.applyMove(state, aiPlayerIndex, move.cellIndex, move.direction);
      const before = state.players[aiPlayerIndex];
      const after = outcome.nextState.players[aiPlayerIndex];
      const gain =
        after.capturedDan - before.capturedDan + (after.capturedQuan - before.capturedQuan) * 10;
      return { move, gain };
    });

    const capturing = evaluated.filter((item) => item.gain > 0);
    // 55% ưu tiên nước ăn được quân nếu có, 45% chọn tự do tạo cảm giác chơi nhẹ nhàng
    if (capturing.length > 0 && Math.random() < 0.55) {
      const pick = capturing[Math.floor(Math.random() * capturing.length)];
      return { ...pick.move };
    }

    const randomPick = evaluated[Math.floor(Math.random() * evaluated.length)];
    return { ...randomPick.move };
  }

  _chooseNormalMove(state, aiPlayerIndex, validMoves) {
    let bestScore = -Infinity;
    let candidates = [];

    for (const move of validMoves) {
      const outcome = GameEngine.applyMove(state, aiPlayerIndex, move.cellIndex, move.direction);
      if (!outcome.ok) continue;

      const afterAI = outcome.nextState;
      let moveScore;

      const oppMoves = MoveValidator.getValidMoves(afterAI, afterAI.currentTurn);
      if (oppMoves.length === 0) {
        moveScore = Evaluation.evaluate(afterAI, aiPlayerIndex);
      } else {
        // Giả định đối thủ phản công bằng nước tốt nhất ngay sau đó (2-ply)
        let worstReply = Infinity;
        for (const oppMove of oppMoves) {
          const oppOutcome = GameEngine.applyMove(
            afterAI,
            afterAI.currentTurn,
            oppMove.cellIndex,
            oppMove.direction
          );
          if (!oppOutcome.ok) continue;
          const val = Evaluation.evaluate(oppOutcome.nextState, aiPlayerIndex);
          if (val < worstReply) worstReply = val;
        }
        moveScore = worstReply;
      }

      if (moveScore > bestScore + 15) {
        bestScore = moveScore;
        candidates = [move];
      } else if (Math.abs(moveScore - bestScore) <= 15) {
        candidates.push(move);
        if (moveScore > bestScore) bestScore = moveScore;
      }
    }

    const chosen = candidates[Math.floor(Math.random() * candidates.length)] || validMoves[0];
    return { ...chosen };
  }

  _chooseHardMove(state, aiPlayerIndex) {
    const result = Minimax.findBestMove(state, aiPlayerIndex, {
      maxDepth: 5,
      timeLimitMs: 320
    });
    return result ? { cellIndex: result.cellIndex, direction: result.direction, meta: result } : null;
  }
}
