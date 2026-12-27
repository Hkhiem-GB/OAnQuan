import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BoardState } from '../js/core/BoardState.js';
import { Scoring } from '../js/core/Scoring.js';

describe('Scoring', () => {
  it('tính điểm chính xác theo quy ước 1 quan = 10 dân', () => {
    const state = new BoardState();
    state.players[0].capturedDan = 18;
    state.players[0].capturedQuan = 2; // 18 + 20 = 38
    state.players[1].capturedDan = 32;
    state.players[1].capturedQuan = 0; // 32

    const result = Scoring.calculateFinalResult(state);
    assert.equal(result.winner, 0);
    assert.equal(result.isDraw, false);
    assert.equal(result.players[0].finalScore, 38);
    assert.equal(result.players[1].finalScore, 32);
  });

  it('quyết toán khoản vay giữa hai người chơi chính xác', () => {
    const state = new BoardState();
    state.players[0].capturedDan = 20;
    state.players[0].capturedQuan = 1; // raw 30
    state.players[0].debt = 5;         // vay 5 từ P1

    state.players[1].capturedDan = 25;
    state.players[1].capturedQuan = 1; // raw 35
    state.players[1].debt = 2;         // vay 2 từ P0 -> ròng P0 nợ P1 = 3

    const result = Scoring.calculateFinalResult(state);
    assert.equal(result.players[0].debtAdjustment, -3);
    assert.equal(result.players[1].debtAdjustment, 3);
    assert.equal(result.players[0].finalScore, 27);
    assert.equal(result.players[1].finalScore, 38);
    assert.equal(result.winner, 1);
  });

  it('xử lý hòa điểm khi hai bên bằng tổng điểm và không nợ', () => {
    const state = new BoardState();
    state.players[0].capturedDan = 25;
    state.players[0].capturedQuan = 1; // 35
    state.players[1].capturedDan = 25;
    state.players[1].capturedQuan = 1; // 35

    const result = Scoring.calculateFinalResult(state);
    assert.equal(result.isDraw, true);
    assert.equal(result.winner, null);
  });

  it('không làm điểm bị âm nếu khoản vay vượt quá tổng quân thu được', () => {
    const state = new BoardState();
    state.players[0].capturedDan = 3;
    state.players[0].capturedQuan = 0; // raw 3
    state.players[0].debt = 5;         // nợ 5

    state.players[1].capturedDan = 47;
    state.players[1].capturedQuan = 2; // raw 67

    const result = Scoring.calculateFinalResult(state);
    assert.equal(result.players[0].finalScore, 0);
    assert.equal(result.players[1].finalScore, 70);
    assert.equal(result.unpaidDebt, 2);
  });
});
