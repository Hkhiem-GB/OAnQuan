import { GAME_STATUS } from '../core/GameRules.js';
import { GameEngine } from '../core/GameEngine.js';
import { MoveValidator } from '../core/MoveValidator.js';
import { Evaluation } from './Evaluation.js';

/**
 * Thuật toán Minimax kết hợp Alpha-Beta Pruning và Iterative Deepening
 * có giới hạn thời gian để đảm bảo không treo giao diện.
 */
export class Minimax {
  static findBestMove(state, aiPlayerIndex, { maxDepth = 5, timeLimitMs = 350 } = {}) {
    const validMoves = MoveValidator.getValidMoves(state, aiPlayerIndex);
    if (validMoves.length === 0) return null;
    if (validMoves.length === 1) return validMoves[0];

    const startTime = performance.now();
    const deadline = startTime + timeLimitMs;

    // Sắp xếp nước đi sơ bộ theo điểm tăng ngay lập tức để tối ưu cắt tỉa Alpha-Beta
    const initialScored = validMoves.map((move) => {
      const outcome = GameEngine.applyMove(state, aiPlayerIndex, move.cellIndex, move.direction);
      const quickScore = outcome.ok
        ? Evaluation.evaluate(outcome.nextState, aiPlayerIndex)
        : -Infinity;
      return { move, outcome, quickScore };
    });
    initialScored.sort((a, b) => b.quickScore - a.quickScore);

    let bestMove = initialScored[0].move;
    let bestScore = initialScored[0].quickScore;
    let nodesEvaluated = 0;
    let timedOut = false;

    const checkTimeout = () => {
      nodesEvaluated++;
      if ((nodesEvaluated & 63) === 0 && performance.now() >= deadline) {
        timedOut = true;
      }
      return timedOut;
    };

    const alphabeta = (nodeState, depth, alpha, beta, maximizingPlayer) => {
      if (checkTimeout()) return 0;

      if (depth === 0 || nodeState.status === GAME_STATUS.ENDED) {
        return Evaluation.evaluate(nodeState, aiPlayerIndex);
      }

      const activePlayer = nodeState.currentTurn;
      const moves = MoveValidator.getValidMoves(nodeState, activePlayer);
      if (moves.length === 0) {
        return Evaluation.evaluate(nodeState, aiPlayerIndex);
      }

      if (maximizingPlayer) {
        let value = -Infinity;
        for (const m of moves) {
          const res = GameEngine.applyMove(nodeState, activePlayer, m.cellIndex, m.direction);
          if (!res.ok) continue;
          const nextMax = res.nextState.currentTurn === aiPlayerIndex;
          const score = alphabeta(res.nextState, depth - 1, alpha, beta, nextMax);
          if (timedOut) return value;
          if (score > value) value = score;
          if (value > alpha) alpha = value;
          if (alpha >= beta) break;
        }
        return value;
      } else {
        let value = Infinity;
        for (const m of moves) {
          const res = GameEngine.applyMove(nodeState, activePlayer, m.cellIndex, m.direction);
          if (!res.ok) continue;
          const nextMax = res.nextState.currentTurn === aiPlayerIndex;
          const score = alphabeta(res.nextState, depth - 1, alpha, beta, nextMax);
          if (timedOut) return value;
          if (score < value) value = score;
          if (value < beta) beta = value;
          if (alpha >= beta) break;
        }
        return value;
      }
    };

    // Iterative Deepening từ depth 2 đến maxDepth
    for (let depth = 2; depth <= maxDepth; depth++) {
      let currentBestMove = initialScored[0].move;
      let currentBestScore = -Infinity;
      let alpha = -Infinity;
      const beta = Infinity;

      // Đưa nước tốt nhất ở vòng trước lên đầu để tăng hiệu quả cắt tỉa
      const ordered = [...initialScored].sort((a, b) => {
        if (a.move.cellIndex === bestMove.cellIndex && a.move.direction === bestMove.direction) return -1;
        if (b.move.cellIndex === bestMove.cellIndex && b.move.direction === bestMove.direction) return 1;
        return b.quickScore - a.quickScore;
      });

      for (const entry of ordered) {
        if (!entry.outcome.ok) continue;
        const nextMax = entry.outcome.nextState.currentTurn === aiPlayerIndex;
        const score = alphabeta(entry.outcome.nextState, depth - 1, alpha, beta, nextMax);
        if (timedOut) break;

        if (score > currentBestScore) {
          currentBestScore = score;
          currentBestMove = entry.move;
        }
        if (currentBestScore > alpha) {
          alpha = currentBestScore;
        }
      }

      if (timedOut) {
        break;
      }

      bestMove = currentBestMove;
      bestScore = currentBestScore;

      // Nếu đã tìm thấy nước thắng chắc chắn, dừng sớm
      if (bestScore >= 90000) break;
    }

    return {
      ...bestMove,
      score: bestScore,
      nodesEvaluated,
      elapsedMs: Math.round(performance.now() - startTime)
    };
  }
}
