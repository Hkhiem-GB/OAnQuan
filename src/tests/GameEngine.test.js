import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../js/core/GameEngine.js';
import { BoardState } from '../js/core/BoardState.js';
import { DIRECTIONS, GAME_STATUS, PLAYER_CELLS } from '../js/core/GameRules.js';
import { MoveValidator } from '../js/core/MoveValidator.js';

function makeEmptyBoard({ p0Dan = 0, p1Dan = 0, q5 = true, q11 = true } = {}) {
  const state = new BoardState();
  for (const c of state.cells) {
    c.dan = 0;
    if (c.index === 5) c.quan = q5;
    if (c.index === 11) c.quan = q11;
  }
  state.players[0].capturedDan = p0Dan;
  state.players[1].capturedDan = p1Dan;
  return state;
}

describe('GameEngine', () => {
  it('khởi tạo bàn chơi đúng 50 dân và 2 quan trên 12 ô', () => {
    const engine = new GameEngine();
    const state = engine.startNewGame({ player0Name: 'An', player1Name: 'Bình' });
    assert.equal(state.cells.length, 12);
    assert.equal(state.verifyInvariants().valid, true);
    assert.equal(state.cells[5].quan, true);
    assert.equal(state.cells[11].quan, true);
    assert.equal(state.cells[0].dan, 5);
  });

  it('rải tiếp qua nhiều ô và dừng khi gặp ô quan còn quân quan', () => {
    const engine = new GameEngine();
    engine.startNewGame({ startingPlayer: 0 });
    // Nước đi mở màn: chọn ô 0 đi sang phải (+1)
    // Ô 0 (5 quân) -> rải 1,2,3,4,5. Ô 5 là ô quan còn quan (nay có thêm 1 dân), kế tiếp?
    // Chú ý: quân cuối vào ô 5 (ô quan). Ô tiếp theo là ô 6 (có 5 dân) -> bốc ô 6 rải 7,8,9,10,11!
    const res = engine.executeMove(0, 0, DIRECTIONS.RIGHT);
    assert.equal(res.ok, true);
    assert.equal(res.nextState.verifyInvariants().valid, true);
    assert.equal(res.events.some((e) => e.type === 'REFILL_HAND'), true);
    assert.equal(res.nextState.currentTurn, 1);
    assert.equal(res.nextState.moveCount, 1);
  });

  it('ăn quân đúng khi gặp ô trống rồi đến ô có quân và ăn liên hoàn', () => {
    // Thiết lập kịch bản ăn liên hoàn:
    // P0 cầm ô 0 có 1 quân, rải sang phải -> rơi vào ô 1.
    // Ô 2 trống, ô 3 có 4 dân, ô 4 trống, ô 5 (quan) có quan + 2 dân!
    // Đặt phần dân còn lại vào ô 10 và kho thu để tổng = 50.
    const state = makeEmptyBoard({ p0Dan: 20, p1Dan: 20 });
    state.cells[0].dan = 1;
    state.cells[3].dan = 4;
    state.cells[5].dan = 2; // có quan + 2 dân
    state.cells[6].dan = 3; // ô 6 cũng trống? Không, muốn dừng chuỗi ăn thì ô 6 trống và ô 7 trống
    state.cells[9].dan = 1; // đặt 1 dân ở ô 9
    // Tổng dân trên bàn: 1 + 4 + 2 + 3 + 1 = 11 -> điều chỉnh kho: 50 - 11 = 39
    state.cells[6].dan = 0; // ô 6 trống để xét ăn tiếp ô 7
    state.cells[7].dan = 0; // ô 7 cũng trống để kết thúc chuỗi ăn!
    state.cells[9].dan = 3; // 1 + 4 + 2 + 3 = 10 -> kho P0=20, P1=20 -> tổng = 50!

    assert.equal(state.verifyInvariants().valid, true);

    const engine = new GameEngine();
    engine.loadState(state);
    const res = engine.executeMove(0, 0, DIRECTIONS.RIGHT);

    assert.equal(res.ok, true);
    const captures = res.events.filter((e) => e.type === 'CAPTURE');
    assert.equal(captures.length, 2);
    assert.equal(captures[0].captureIndex, 3);
    assert.equal(captures[0].capturedDan, 4);
    assert.equal(captures[1].captureIndex, 5);
    assert.equal(captures[1].capturedDan, 2);
    assert.equal(captures[1].capturedQuan, 1);

    assert.equal(res.nextState.players[0].capturedDan, 26);
    assert.equal(res.nextState.players[0].capturedQuan, 1);
    assert.equal(res.nextState.cells[5].quan, false);
    assert.equal(res.nextState.verifyInvariants().valid, true);
  });

  it('không bốc ô quan khi ô tiếp theo là ô quan còn dân nhưng đã mất quan', () => {
    const state = makeEmptyBoard({ p0Dan: 22, p1Dan: 22, q5: false });
    state.players[0].capturedQuan = 1;
    state.cells[5].dan = 3; // ô quan mất quan nhưng có 3 dân
    state.cells[4].dan = 0;
    state.cells[3].dan = 1;
    state.cells[6].dan = 2; // 1 + 3 + 2 = 6 -> 22 + 22 + 6 = 50
    assert.equal(state.verifyInvariants().valid, true);

    const res = GameEngine.applyMove(state, 0, 3, DIRECTIONS.RIGHT);
    assert.equal(res.ok, true);
    assert.equal(res.events.some((e) => e.type === 'STOP_AT_QUAN'), true);
    assert.equal(res.nextState.cells[5].dan, 3); // không bốc ô quan
  });

  it('tự động rải lại quân và vay đối phương khi đến lượt mà 5 ô dân đều trống', () => {
    // P0 đi 1 nước khiến bên P1 trống hết quân, trong khi P1 chỉ thu được 2 quân (cần vay 3 từ P0).
    const state = makeEmptyBoard({ p0Dan: 40, p1Dan: 2 });
    // Để P0 đi nước kết thúc lượt vào ô 0->1:
    state.cells[0].dan = 1;
    state.cells[1].dan = 0;
    state.cells[2].dan = 0;
    state.cells[3].dan = 0;
    state.cells[4].dan = 7; // 1 + 7 = 8 -> 40 + 2 + 8 = 50
    assert.equal(state.verifyInvariants().valid, true);

    const res = GameEngine.applyMove(state, 0, 0, DIRECTIONS.RIGHT);
    assert.equal(res.ok, true);
    const resowEvent = res.events.find((e) => e.type === 'RESOW');
    assert.ok(resowEvent);
    assert.equal(resowEvent.playerIndex, 1);
    assert.equal(resowEvent.ownUsed, 2);
    assert.equal(resowEvent.borrowedFromOpponent, 3);

    // P1 phải có mỗi ô 1 quân, nợ = 3, kho P1 = 0, kho P0 = 37
    for (const idx of PLAYER_CELLS[1]) {
      assert.equal(res.nextState.cells[idx].dan, 1);
    }
    assert.equal(res.nextState.players[1].debt, 3);
    assert.equal(res.nextState.players[1].capturedDan, 0);
    assert.equal(res.nextState.players[0].capturedDan, 37);
    assert.equal(res.nextState.verifyInvariants().valid, true);
  });

  it('kết thúc ván khi ăn hết cả hai ô quan và thu dân còn lại về chủ sở hữu', () => {
    const state = makeEmptyBoard({ p0Dan: 15, p1Dan: 15, q5: true, q11: false });
    state.players[1].capturedQuan = 1;
    state.cells[3].dan = 1; // rải sang phải -> vào ô 4, ô 5 có quan! Ô 4 trống?
    // Để ăn ô 5: rải vào ô 3 -> ô 4 trống -> ăn ô 5! Vậy xuất phát từ ô 2 với 1 quân.
    state.cells[3].dan = 0;
    state.cells[2].dan = 1;
    state.cells[0].dan = 4; // còn lại bên P0: 4
    state.cells[8].dan = 12; // còn lại bên P1: 12
    state.cells[5].dan = 3; // nằm trong ô quan 5 -> 1 + 4 + 12 + 3 = 20 -> 15+15+20 = 50
    assert.equal(state.verifyInvariants().valid, true);

    const res = GameEngine.applyMove(state, 0, 2, DIRECTIONS.RIGHT);
    assert.equal(res.ok, true);
    assert.equal(res.nextState.status, GAME_STATUS.ENDED);
    assert.equal(res.nextState.endReason, 'both_quan_captured');
    // P0 ăn được 3 dân + 1 quan ở ô 5, sau đó thu thêm 4 dân (ô 0) + 1 dân vừa rải (ô 3) -> tổng dân = 15 + 3 + 4 + 1 = 23, quan = 1 -> điểm 33
    // P1 thu thêm 12 dân ở ô 8 -> tổng dân = 15 + 12 = 27, quan = 1 -> điểm 37
    assert.equal(res.result.players[0].finalScore, 33);
    assert.equal(res.result.players[1].finalScore, 37);
    assert.equal(res.result.winner, 1);
    assert.equal(res.nextState.verifyInvariants().valid, true);
  });

  it('chống thực thi hai nước đi đồng thời khi engine đang khóa', () => {
    const engine = new GameEngine();
    engine.startNewGame();
    engine.setLocked(true);
    const res = engine.executeMove(0, 0, DIRECTIONS.LEFT);
    assert.equal(res.ok, false);
  });

  it('bảo toàn 50 dân và 2 quan xuyên suốt 30 ván đấu ngẫu nhiên hoàn chỉnh', () => {
    for (let g = 0; g < 30; g++) {
      const engine = new GameEngine();
      engine.startNewGame({ startingPlayer: g % 2 });
      let turns = 0;
      while (engine.getState().status === GAME_STATUS.PLAYING && turns < 300) {
        const state = engine.getState();
        const moves = MoveValidator.getValidMoves(state, state.currentTurn);
        assert.ok(moves.length > 0, `Không còn nước hợp lệ ở ván ${g}, lượt ${turns}`);
        const pick = moves[(g * 7 + turns * 13) % moves.length];
        const res = engine.executeMove(state.currentTurn, pick.cellIndex, pick.direction);
        assert.equal(res.ok, true);
        assert.equal(res.nextState.verifyInvariants().valid, true);
        turns++;
      }
    }
  });
});
