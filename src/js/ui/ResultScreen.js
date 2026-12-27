/**
 * Màn hình tổng kết kết quả trận đấu: dân, quan, quy đổi, khoản vay và tổng điểm.
 * Hỗ trợ hiển thị phù hợp cho cả Người chơi và Người quan sát / Trọng tài.
 */
export class ResultScreen {
  constructor({
    result,
    localPlayerIndex = 0,
    localRole = 'player',
    isHostReferee = false,
    mode = 'single',
    audio,
    onRematch,
    onHome
  }) {
    this.result = result;
    this.localPlayerIndex = localPlayerIndex;
    this.localRole = localRole;
    this.isHostReferee = isHostReferee;
    this.mode = mode;
    this.audio = audio;
    this.onRematch = onRematch;
    this.onHome = onHome;
    this.root = null;
  }

  mount(container) {
    const r = this.result;
    const isSpectator = this.localRole === 'spectator';
    const isWin = !isSpectator && r.winner === this.localPlayerIndex;
    const isDraw = r.isDraw;

    if (isSpectator || isWin || isDraw) {
      this.audio.playVictory();
    } else {
      this.audio.playDefeat();
    }

    let headline;
    let subtitle;
    if (isSpectator) {
      headline = isDraw
        ? '🤝 Hai người chơi hòa nhau!'
        : `🏆 ${this._escape(r.players[r.winner]?.name || 'Người thắng')} giành chiến thắng!`;
      subtitle = this.isHostReferee
        ? 'Trận đấu đã hoàn tất. Bạn có thể mở ván mới cho hai người chơi hoặc về trang chủ.'
        : 'Trận đấu đã khép lại. Cảm ơn bạn đã theo dõi!';
    } else {
      headline = isDraw
        ? '🤝 Hòa nhau đầy kịch tính!'
        : isWin
          ? '🎉 Bạn đã giành chiến thắng!'
          : '🌿 Thua keo này ta bày keo khác!';
      subtitle = isDraw
        ? 'Hai bên ngang tài ngang sức, đúng tinh thần sân trường ngày xưa.'
        : isWin
          ? 'Nước đi khéo léo và tính toán chuẩn xác!'
          : 'Ván sau thử chiến thuật rải quân khác xem sao nhé.';
    }

    this.root = document.createElement('section');
    this.root.className = 'result-screen';

    const rowsHtml = r.players
      .map((p) => {
        const isWinnerRow = r.winner === p.index;
        const outcomeLabel = r.isDraw ? 'Hòa' : isWinnerRow ? '🏆 Thắng' : 'Thua';
        const loanNote =
          p.debtAdjustment < 0
            ? `Trả vay ${Math.abs(p.debtAdjustment)}`
            : p.debtAdjustment > 0
              ? `Nhận trả +${p.debtAdjustment}`
              : 'Không';
        const youTag = !isSpectator && p.index === this.localPlayerIndex ? ' (Bạn)' : '';

        return `
          <tr class="${isWinnerRow ? 'winner-row' : ''}">
            <td>${this._escape(p.name)}${youTag}</td>
            <td>${p.capturedDan}</td>
            <td>${p.capturedQuan} <small>(=${p.quanPoints})</small></td>
            <td>${loanNote}</td>
            <td><strong>${p.finalScore}</strong></td>
            <td>${outcomeLabel}</td>
          </tr>
        `;
      })
      .join('');

    const showRematchBtn = !isSpectator || this.isHostReferee;
    const rematchLabel = this.isHostReferee ? 'Mở ván mới cho người chơi' : 'Chơi lại';

    this.root.innerHTML = `
      <div class="paper-card result-card stack-lg">
        ${isWin || (isSpectator && !isDraw) ? '<div class="confetti-layer" id="result-confetti" aria-hidden="true"></div>' : ''}

        <div class="stack-sm" style="text-align: center;">
          <h1 class="display-title" style="font-size: 2rem;">${headline}</h1>
          <p style="color: var(--earth-brown-soft); font-weight: 600;">${subtitle}</p>
        </div>

        <table class="score-table">
          <thead>
            <tr>
              <th>Người chơi</th>
              <th>Quân dân</th>
              <th>Quân quan (×10)</th>
              <th>Quyết toán vay</th>
              <th>Tổng điểm</th>
              <th>Kết quả</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <p id="rematch-wait-note" class="room-status-pill ${isSpectator && !this.isHostReferee ? '' : 'hidden'}" style="align-self: center;">
          ${isSpectator && !this.isHostReferee
            ? '👁️ Nếu hai người chơi mở ván mới, bạn sẽ tự động xem tiếp!'
            : '⏳ Đã gửi lời mời chơi lại, đang chờ đối thủ đồng ý...'}
        </p>

        <div class="row-gap" style="justify-content: center;">
          ${showRematchBtn ? `<button type="button" id="btn-result-rematch" class="btn btn-primary">${rematchLabel}</button>` : ''}
          <button type="button" id="btn-result-home" class="btn btn-outline">
            Về trang chủ
          </button>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    if (isWin || (isSpectator && !isDraw)) {
      this._spawnConfetti();
    }

    const rematchBtn = this.root.querySelector('#btn-result-rematch');
    const waitNote = this.root.querySelector('#rematch-wait-note');

    if (rematchBtn) {
      rematchBtn.addEventListener('click', () => {
        this.audio.playClick();
        if (this.mode === 'multi' && !this.isHostReferee) {
          rematchBtn.disabled = true;
          waitNote.classList.remove('hidden');
        }
        this.onRematch();
      });
    }

    this.root.querySelector('#btn-result-home').addEventListener('click', () => {
      this.audio.playClick();
      this.onHome();
    });
  }

  _spawnConfetti() {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const layer = this.root.querySelector('#result-confetti');
    if (!layer) return;

    const colors = ['#A94F3C', '#657B52', '#B78B59', '#D69E4E'];
    for (let i = 0; i < 24; i++) {
      const piece = document.createElement('div');
      piece.className = 'confetti-piece';
      piece.style.left = `${(i * 4.2) % 100}%`;
      piece.style.backgroundColor = colors[i % colors.length];
      piece.style.animationDelay = `${(i % 6) * 0.14}s`;
      piece.style.setProperty('--drift', `${(i % 2 === 0 ? 1 : -1) * (16 + (i % 4) * 10)}px`);
      layer.appendChild(piece);
    }
  }

  _escape(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  destroy() {
    this.root?.remove();
    this.root = null;
  }
}
