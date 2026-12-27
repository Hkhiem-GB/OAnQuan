import {
  GAME_STATUS,
  PLAYER_CELLS,
  QUAN_INDICES,
  QUAN_VALUE,
  getOpponent,
  isCellEmpty,
  nextIndex
} from '../core/GameRules.js';
import { Scoring } from '../core/Scoring.js';

/**
 * Hàm lượng giá trạng thái bàn chơi Ô Ăn Quan cho AI.
 * Giá trị dương có lợi cho aiPlayerIndex, giá trị âm có lợi cho đối thủ.
 */
export class Evaluation {
  static evaluate(state, aiPlayerIndex) {
    const oppIndex = getOpponent(aiPlayerIndex);

    if (state.status === GAME_STATUS.ENDED) {
      const result = Scoring.calculateFinalResult(state);
      const myScore = result.players[aiPlayerIndex].finalScore;
      const oppScore = result.players[oppIndex].finalScore;
      const diff = myScore - oppScore;
      if (result.winner === aiPlayerIndex) return 100000 + diff * 100;
      if (result.winner === oppIndex) return -100000 + diff * 100;
      return diff * 100;
    }

    const me = state.players[aiPlayerIndex];
    const opp = state.players[oppIndex];

    // 1. Chênh lệch điểm thực tế hiện có (đã tính cả nợ vay)
    const myMaterial = me.capturedDan + me.capturedQuan * QUAN_VALUE - me.debt;
    const oppMaterial = opp.capturedDan + opp.capturedQuan * QUAN_VALUE - opp.debt;
    let score = (myMaterial - oppMaterial) * 100;

    // 2. Lợi thế số quân còn giữ trên phần sân của mình (tránh bị cạn quân phải vay)
    let myBoardDan = 0;
    let oppBoardDan = 0;
    for (const idx of PLAYER_CELLS[aiPlayerIndex]) {
      myBoardDan += state.cells[idx].dan;
    }
    for (const idx of PLAYER_CELLS[oppIndex]) {
      oppBoardDan += state.cells[idx].dan;
    }
    score += (myBoardDan - oppBoardDan) * 6;

    // 3. Đánh giá thế cờ quanh hai ô quan: ô kề ô quan trống là mối nguy bị ăn quan
    for (const qIdx of QUAN_INDICES) {
      const qCell = state.cells[qIdx];
      if (!qCell.quan && qCell.dan === 0) continue;

      const quanWorth = (qCell.quan ? QUAN_VALUE : 0) + qCell.dan;
      const prevLeft = nextIndex(qIdx, -1);
      const prevRight = nextIndex(qIdx, 1);

      for (const adjIdx of [prevLeft, prevRight]) {
        if (isCellEmpty(state.cells[adjIdx])) {
          // Nếu đang đến lượt đối thủ mà ô kề quan trống, đối thủ có cơ hội rải vào ô kế để ăn quan
          const penalty = state.currentTurn === oppIndex ? 14 : 7;
          score -= quanWorth * penalty * 0.15;
        }
      }
    }

    // 4. Lợi thế quyền đi lượt hiện tại và thế ô trống kề ô nhiều quân
    if (state.currentTurn === aiPlayerIndex) {
      score += 12;
    } else {
      score -= 12;
    }

    return score;
  }
}
