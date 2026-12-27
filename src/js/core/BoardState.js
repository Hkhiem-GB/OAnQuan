import {
  BOARD_SIZE,
  GAME_STATUS,
  INITIAL_DAN_PER_CELL,
  PLAYER_CELLS,
  TOTAL_DAN,
  TOTAL_QUAN,
  isQuanCell
} from './GameRules.js';

/**
 * Biểu diễn toàn bộ trạng thái bàn chơi Ô Ăn Quan tại một thời điểm.
 * Có thể clone nhanh để phục vụ AI mô phỏng và kiểm tra tính đồng bộ multiplayer.
 */
export class BoardState {
  constructor(data = null) {
    if (data) {
      this.cells = data.cells.map((c) => ({ ...c }));
      this.players = data.players.map((p) => ({ ...p }));
      this.currentTurn = data.currentTurn;
      this.moveCount = data.moveCount;
      this.status = data.status;
      this.endReason = data.endReason ?? null;
    } else {
      this.cells = BoardState.createInitialCells();
      this.players = [
        { index: 0, name: 'Người chơi 1', capturedDan: 0, capturedQuan: 0, debt: 0 },
        { index: 1, name: 'Người chơi 2', capturedDan: 0, capturedQuan: 0, debt: 0 }
      ];
      this.currentTurn = 0;
      this.moveCount = 0;
      this.status = GAME_STATUS.PLAYING;
      this.endReason = null;
    }
  }

  static createInitialCells() {
    const cells = [];
    for (let i = 0; i < BOARD_SIZE; i++) {
      if (isQuanCell(i)) {
        cells.push({
          index: i,
          type: 'quan',
          owner: null,
          dan: 0,
          quan: true
        });
      } else {
        const owner = PLAYER_CELLS[0].includes(i) ? 0 : 1;
        cells.push({
          index: i,
          type: 'dan',
          owner,
          dan: INITIAL_DAN_PER_CELL,
          quan: false
        });
      }
    }
    return cells;
  }

  clone() {
    return new BoardState(this);
  }

  toJSON() {
    return {
      cells: this.cells.map((c) => ({ ...c })),
      players: this.players.map((p) => ({ ...p })),
      currentTurn: this.currentTurn,
      moveCount: this.moveCount,
      status: this.status,
      endReason: this.endReason
    };
  }

  static fromJSON(json) {
    return new BoardState(json);
  }

  /**
   * Tạo mã băm ngắn gọn đại diện trạng thái bàn chơi để đối chiếu giữa hai máy.
   */
  computeHash() {
    const cellsSig = this.cells.map((c) => `${c.dan}${c.quan ? 'Q' : ''}`).join(',');
    const playersSig = this.players
      .map((p) => `${p.capturedDan}:${p.capturedQuan}:${p.debt}`)
      .join('|');
    return `${cellsSig}|${playersSig}|T${this.currentTurn}|M${this.moveCount}|${this.status}`;
  }

  /**
   * Kiểm tra bất biến bảo toàn số lượng quân trong toàn bộ hệ thống.
   */
  verifyInvariants() {
    let boardDan = 0;
    let boardQuan = 0;
    for (const cell of this.cells) {
      if (cell.dan < 0) {
        return { valid: false, reason: `Ô ${cell.index} có số dân âm (${cell.dan})` };
      }
      if (cell.type === 'dan' && cell.quan) {
        return { valid: false, reason: `Ô dân ${cell.index} không thể chứa quân quan` };
      }
      boardDan += cell.dan;
      if (cell.quan) boardQuan += 1;
    }

    const p0 = this.players[0];
    const p1 = this.players[1];
    if (p0.capturedDan < 0 || p1.capturedDan < 0 || p0.capturedQuan < 0 || p1.capturedQuan < 0 || p0.debt < 0 || p1.debt < 0) {
      return { valid: false, reason: 'Số quân ăn được hoặc khoản vay bị âm' };
    }

    const totalDan = boardDan + p0.capturedDan + p1.capturedDan;
    const totalQuan = boardQuan + p0.capturedQuan + p1.capturedQuan;

    if (totalDan !== TOTAL_DAN) {
      return { valid: false, reason: `Tổng quân dân sai lệch: ${totalDan} !== ${TOTAL_DAN}` };
    }
    if (totalQuan !== TOTAL_QUAN) {
      return { valid: false, reason: `Tổng quân quan sai lệch: ${totalQuan} !== ${TOTAL_QUAN}` };
    }

    return { valid: true };
  }
}
