import { QUAN_VALUE } from './GameRules.js';

/**
 * Quy đổi điểm và quyết toán khoản vay quân giữa hai người chơi.
 * Quy ước mặc định: 1 quan = 10 dân.
 */
export class Scoring {
  static getRawScore(player) {
    return player.capturedDan + player.capturedQuan * QUAN_VALUE;
  }

  /**
   * Tính bảng điểm chi tiết và phân định thắng/thua/hòa sau khi đã thu quân cuối ván.
   */
  static calculateFinalResult(state) {
    const p0 = state.players[0];
    const p1 = state.players[1];

    const p0Raw = Scoring.getRawScore(p0);
    const p1Raw = Scoring.getRawScore(p1);

    // Đối trừ khoản vay ròng giữa hai người chơi:
    // netDebt0 > 0 nghĩa là Người chơi 0 nợ Người chơi 1; < 0 nghĩa là Người chơi 1 nợ Người chơi 0.
    const netDebt0 = p0.debt - p1.debt;

    let p0NetChange = 0;
    let p1NetChange = 0;
    let unpaidDebt = 0;
    let debtorIndex = null;

    if (netDebt0 > 0) {
      const transferable = Math.min(p0Raw, netDebt0);
      p0NetChange = -transferable;
      p1NetChange = transferable;
      unpaidDebt = netDebt0 - transferable;
      debtorIndex = 0;
    } else if (netDebt0 < 0) {
      const owed = -netDebt0;
      const transferable = Math.min(p1Raw, owed);
      p1NetChange = -transferable;
      p0NetChange = transferable;
      unpaidDebt = owed - transferable;
      debtorIndex = 1;
    }

    const p0Final = p0Raw + p0NetChange;
    const p1Final = p1Raw + p1NetChange;

    let winner = null;
    if (p0Final > p1Final) {
      winner = 0;
    } else if (p1Final > p0Final) {
      winner = 1;
    } else if (unpaidDebt > 0 && debtorIndex !== null) {
      // Nếu bằng điểm nhưng một bên còn nợ chưa trả hết, bên còn nợ xử thua.
      winner = debtorIndex === 0 ? 1 : 0;
    }

    return {
      winner,
      isDraw: winner === null,
      quanValue: QUAN_VALUE,
      unpaidDebt,
      debtorIndex,
      players: [
        {
          index: 0,
          name: p0.name,
          capturedDan: p0.capturedDan,
          capturedQuan: p0.capturedQuan,
          quanPoints: p0.capturedQuan * QUAN_VALUE,
          rawScore: p0Raw,
          borrowed: p0.debt,
          lent: p1.debt,
          debtAdjustment: p0NetChange,
          finalScore: p0Final
        },
        {
          index: 1,
          name: p1.name,
          capturedDan: p1.capturedDan,
          capturedQuan: p1.capturedQuan,
          quanPoints: p1.capturedQuan * QUAN_VALUE,
          rawScore: p1Raw,
          borrowed: p1.debt,
          lent: p0.debt,
          debtAdjustment: p1NetChange,
          finalScore: p1Final
        }
      ]
    };
  }
}
