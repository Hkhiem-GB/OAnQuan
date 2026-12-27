import {
  BOARD_SIZE,
  DIRECTIONS,
  GAME_STATUS,
  PLAYER_CELLS,
  isQuanCell
} from './GameRules.js';

/**
 * Kiểm tra tính hợp lệ của một nước đi theo đúng luật Ô Ăn Quan.
 */
export class MoveValidator {
  static validateMove(state, playerIndex, cellIndex, direction) {
    if (!state || state.status !== GAME_STATUS.PLAYING) {
      return { valid: false, reason: 'Ván chơi đã kết thúc, không thể đi tiếp.' };
    }

    if (playerIndex !== 0 && playerIndex !== 1) {
      return { valid: false, reason: 'Người chơi không hợp lệ.' };
    }

    if (playerIndex !== state.currentTurn) {
      return { valid: false, reason: 'Chưa đến lượt của bạn.' };
    }

    if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= BOARD_SIZE) {
      return { valid: false, reason: 'Vị trí ô không hợp lệ.' };
    }

    if (isQuanCell(cellIndex)) {
      return { valid: false, reason: 'Không được bốc quân từ ô quan.' };
    }

    const cell = state.cells[cellIndex];
    if (cell.owner !== playerIndex) {
      return { valid: false, reason: 'Không được bốc ô của đối phương.' };
    }

    if (cell.dan <= 0) {
      return { valid: false, reason: 'Ô này đang trống, hãy chọn ô có quân.' };
    }

    if (direction !== DIRECTIONS.LEFT && direction !== DIRECTIONS.RIGHT) {
      return { valid: false, reason: 'Hướng rải không hợp lệ.' };
    }

    return { valid: true };
  }

  /**
   * Liệt kê toàn bộ nước đi hợp lệ của một người chơi trên trạng thái hiện tại.
   */
  static getValidMoves(state, playerIndex = state.currentTurn) {
    if (!state || state.status !== GAME_STATUS.PLAYING || playerIndex !== state.currentTurn) {
      return [];
    }

    const moves = [];
    const owned = PLAYER_CELLS[playerIndex];
    for (const cellIndex of owned) {
      if (state.cells[cellIndex].dan > 0) {
        moves.push({ cellIndex, direction: DIRECTIONS.LEFT });
        moves.push({ cellIndex, direction: DIRECTIONS.RIGHT });
      }
    }
    return moves;
  }
}
