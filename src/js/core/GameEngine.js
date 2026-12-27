import { BoardState } from './BoardState.js';
import {
  GAME_STATUS,
  PLAYER_CELLS,
  QUAN_INDICES,
  RESOW_COUNT,
  directionToStep,
  getOpponent,
  isCellEmpty,
  isQuanCell,
  nextIndex
} from './GameRules.js';
import { MoveValidator } from './MoveValidator.js';
import { Scoring } from './Scoring.js';

/**
 * GameEngine độc lập điều khiển toàn bộ luật chơi Ô Ăn Quan.
 * Dùng chung cho Chơi đơn (VS AI), Multiplayer P2P và bộ kiểm thử.
 */
export class GameEngine {
  constructor() {
    this.state = new BoardState();
    this.moveHistory = [];
    this._locked = false;
  }

  getState() {
    return this.state;
  }

  isLocked() {
    return this._locked;
  }

  setLocked(locked) {
    this._locked = Boolean(locked);
  }

  /**
   * Khởi tạo ván đấu mới trong bộ nhớ.
   */
  startNewGame({ player0Name = 'Bạn', player1Name = 'Đối thủ', startingPlayer = 0 } = {}) {
    this.state = new BoardState();
    this.state.players[0].name = player0Name;
    this.state.players[1].name = player1Name;
    this.state.currentTurn = startingPlayer === 1 ? 1 : 0;
    this.moveHistory = [];
    this._locked = false;
    return this.state;
  }

  /**
   * Nạp lại một trạng thái đồng bộ (ví dụ khi resync multiplayer).
   */
  loadState(stateData) {
    this.state = stateData instanceof BoardState ? stateData.clone() : BoardState.fromJSON(stateData);
    return this.state;
  }

  /**
   * Xóa sạch dữ liệu ván đấu khỏi bộ nhớ khi kết thúc hoặc rời phòng.
   */
  reset() {
    this.state = new BoardState();
    this.moveHistory = [];
    this._locked = false;
  }

  /**
   * Thực thi một nước đi trên engine hiện tại (có khóa chống nước đi chồng chéo từ thao tác cục bộ).
   * Tùy chọn bypassLock chỉ dùng khi nạp nước đi hợp lệ từ peer multiplayer đang chờ animation cục bộ chạy xong.
   */
  executeMove(playerIndex, cellIndex, direction, { bypassLock = false } = {}) {
    if (this._locked && !bypassLock) {
      return { ok: false, reason: 'Nước đi trước đang được xử lý.' };
    }

    const outcome = GameEngine.applyMove(this.state, playerIndex, cellIndex, direction);
    if (!outcome.ok) {
      return outcome;
    }

    this.state = outcome.nextState;
    this.moveHistory.push({
      seq: this.state.moveCount,
      playerIndex,
      cellIndex,
      direction,
      stateHash: outcome.stateHash
    });

    return outcome;
  }

  /**
   * Kiểm tra hai ô quan đã hết quân quan chưa.
   */
  static areBothQuanEmpty(state) {
    return !state.cells[QUAN_INDICES[0]].quan && !state.cells[QUAN_INDICES[1]].quan;
  }

  /**
   * Kiểm tra toàn bộ 5 ô dân của người chơi có trống hết không.
   */
  static hasNoDanOnSide(state, playerIndex) {
    return PLAYER_CELLS[playerIndex].every((idx) => state.cells[idx].dan === 0);
  }

  /**
   * Thu quân dân còn lại trên các ô dân của mỗi người chơi khi ván kết thúc.
   */
  static finalizeBoard(state, reason, events) {
    const sweptByPlayer = [0, 0];

    for (const playerIdx of [0, 1]) {
      for (const cellIdx of PLAYER_CELLS[playerIdx]) {
        const count = state.cells[cellIdx].dan;
        if (count > 0) {
          state.cells[cellIdx].dan = 0;
          state.players[playerIdx].capturedDan += count;
          sweptByPlayer[playerIdx] += count;
        }
      }
    }

    const remainingInQuan = QUAN_INDICES.map((idx) => ({
      cellIndex: idx,
      dan: state.cells[idx].dan
    }));

    state.status = GAME_STATUS.ENDED;
    state.endReason = reason;

    const result = Scoring.calculateFinalResult(state);
    events.push({
      type: 'GAME_END',
      reason,
      sweptByPlayer,
      remainingInQuan,
      result
    });

    return result;
  }

  /**
   * Thực hiện luật rải lại quân nếu 5 ô dân của người đến lượt đều trống.
   */
  static applyResowIfNeeded(state, playerIndex, events) {
    if (state.status !== GAME_STATUS.PLAYING) return;
    if (!GameEngine.hasNoDanOnSide(state, playerIndex)) return;

    const player = state.players[playerIndex];
    const opponentIndex = getOpponent(playerIndex);
    const opponent = state.players[opponentIndex];

    const ownAvailable = player.capturedDan;
    const neededFromOpponent = Math.max(0, RESOW_COUNT - ownAvailable);
    const borrowed = Math.min(neededFromOpponent, opponent.capturedDan);
    const ownUsed = Math.min(RESOW_COUNT, ownAvailable);

    const totalPlaced = ownUsed + borrowed;
    if (totalPlaced === 0) {
      // Trường hợp cực hiếm: cả hai kho quân thu đều bằng 0 nên không thể rải lại.
      GameEngine.finalizeBoard(state, 'no_stones_available', events);
      return;
    }

    player.capturedDan -= ownUsed;
    opponent.capturedDan -= borrowed;
    player.debt += borrowed;

    const placedCells = [];
    const ownedCells = PLAYER_CELLS[playerIndex];
    for (let i = 0; i < totalPlaced; i++) {
      const targetCellIdx = ownedCells[i];
      state.cells[targetCellIdx].dan += 1;
      placedCells.push(targetCellIdx);
    }

    events.push({
      type: 'RESOW',
      playerIndex,
      cellIndices: placedCells,
      ownUsed,
      borrowedFromOpponent: borrowed,
      totalPlaced
    });
  }

  /**
   * Hàm thuần (pure function) thực thi một nước đi trên bản sao của trạng thái.
   * Trả về trạng thái mới, chuỗi sự kiện animation và mã băm xác thực.
   */
  static applyMove(sourceState, playerIndex, cellIndex, direction) {
    const validation = MoveValidator.validateMove(sourceState, playerIndex, cellIndex, direction);
    if (!validation.valid) {
      return { ok: false, reason: validation.reason };
    }

    const state = sourceState.clone();
    const step = directionToStep(direction);
    const events = [];
    const player = state.players[playerIndex];

    // 1. Bốc toàn bộ quân dân trong ô được chọn
    let currentIdx = cellIndex;
    let hand = state.cells[currentIdx].dan;
    state.cells[currentIdx].dan = 0;

    events.push({
      type: 'PICKUP',
      playerIndex,
      cellIndex: currentIdx,
      count: hand,
      direction
    });

    // Giới hạn vòng lặp phòng ngừa tuyệt đối (với 50 quân không thể vô hạn, nhưng vẫn có guard an toàn)
    let safetyCounter = 0;
    const MAX_STEPS = 500;

    while (safetyCounter < MAX_STEPS) {
      safetyCounter += 1;

      // 2. Rải từng quân theo đúng hướng đã chọn
      while (hand > 0) {
        const prevIdx = currentIdx;
        currentIdx = nextIndex(currentIdx, step);
        state.cells[currentIdx].dan += 1;
        hand -= 1;

        events.push({
          type: 'SOW_STEP',
          playerIndex,
          fromIndex: prevIdx,
          toIndex: currentIdx,
          direction,
          remainingHand: hand,
          cellDanAfter: state.cells[currentIdx].dan
        });
      }

      // 3. Rải hết quân, xét ô tiếp theo
      const nextIdx = nextIndex(currentIdx, step);
      const nextCell = state.cells[nextIdx];

      if (isQuanCell(nextIdx)) {
        // Nếu ô tiếp theo là ô quan:
        // - Nếu còn quân quan hoặc còn quân dân trong ô quan -> kết thúc lượt (không bốc ô quan).
        // - Nếu ô quan hoàn toàn trống -> xét ăn ô phía sau ô quan đó.
        if (!isCellEmpty(nextCell)) {
          events.push({
            type: 'STOP_AT_QUAN',
            playerIndex,
            cellIndex: nextIdx,
            hasQuan: nextCell.quan,
            dan: nextCell.dan
          });
          break;
        }
      } else if (nextCell.dan > 0) {
        // Ô dân có quân -> bốc toàn bộ và tiếp tục rải
        hand = nextCell.dan;
        nextCell.dan = 0;
        currentIdx = nextIdx;

        events.push({
          type: 'REFILL_HAND',
          playerIndex,
          cellIndex: nextIdx,
          count: hand,
          direction
        });
        continue;
      }

      // 4. Ô nextIdx trống -> xét ăn quân và ăn liên hoàn
      let probeEmptyIdx = nextIdx;
      const capturedThisTurn = new Set();

      while (isCellEmpty(state.cells[probeEmptyIdx])) {
        const captureIdx = nextIndex(probeEmptyIdx, step);
        const captureCell = state.cells[captureIdx];

        if (isCellEmpty(captureCell) || capturedThisTurn.has(captureIdx)) {
          // Gặp hai ô trống liên tiếp -> kết thúc chuỗi ăn & kết thúc lượt
          events.push({
            type: 'STOP_TWO_EMPTY',
            playerIndex,
            firstEmptyIndex: probeEmptyIdx,
            secondEmptyIndex: captureIdx
          });
          break;
        }

        // Ăn toàn bộ quân trong ô captureIdx
        capturedThisTurn.add(captureIdx);
        const capturedDan = captureCell.dan;
        const capturedQuan = captureCell.quan ? 1 : 0;

        captureCell.dan = 0;
        captureCell.quan = false;

        player.capturedDan += capturedDan;
        player.capturedQuan += capturedQuan;

        events.push({
          type: 'CAPTURE',
          playerIndex,
          emptyIndex: probeEmptyIdx,
          captureIndex: captureIdx,
          capturedDan,
          capturedQuan,
          playerCapturedDan: player.capturedDan,
          playerCapturedQuan: player.capturedQuan
        });

        // Kiểm tra ô tiếp theo để ăn liên hoàn
        probeEmptyIdx = nextIndex(captureIdx, step);
      }

      // Kết thúc lượt sau khi hoàn tất xử lý ô trống / chuỗi ăn
      break;
    }

    state.moveCount += 1;

    // 5. Kiểm tra điều kiện kết thúc trận đấu (cả hai ô quan đều mất quân quan)
    let result = null;
    if (GameEngine.areBothQuanEmpty(state)) {
      result = GameEngine.finalizeBoard(state, 'both_quan_captured', events);
    } else {
      // 6. Chuyển lượt và thực hiện rải lại quân nếu bên sắp đi hết quân
      const nextTurn = getOpponent(playerIndex);
      state.currentTurn = nextTurn;
      events.push({
        type: 'TURN_END',
        previousTurn: playerIndex,
        nextTurn,
        moveCount: state.moveCount
      });

      GameEngine.applyResowIfNeeded(state, nextTurn, events);
      if (state.status === GAME_STATUS.ENDED) {
        result = events[events.length - 1].result;
      }
    }

    const invariantCheck = state.verifyInvariants();
    if (!invariantCheck.valid) {
      throw new Error(`Vi phạm bảo toàn quân: ${invariantCheck.reason}`);
    }

    return {
      ok: true,
      nextState: state,
      events,
      result,
      stateHash: state.computeHash()
    };
  }
}
