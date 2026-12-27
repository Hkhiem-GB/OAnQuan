/**
 * Hiệu ứng phản hồi trên từng ô, ô quan, bảng lượt chơi và ăn mừng kết thúc ván.
 */
export class BoardAnimation {
  constructor() {
    this._activeAnims = new Set();
  }

  pulseCell(cellEl, className = 'cell--active-step', duration = 260) {
    if (!cellEl) return;
    cellEl.classList.add(className);
    const anim = cellEl.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.045)', offset: 0.45 },
        { transform: 'scale(1)' }
      ],
      { duration, easing: 'ease-out' }
    );
    this._activeAnims.add(anim);
    anim.onfinish = () => {
      this._activeAnims.delete(anim);
      cellEl.classList.remove(className);
    };
    anim.oncancel = () => {
      this._activeAnims.delete(anim);
      cellEl.classList.remove(className);
    };
  }

  highlightQuanCapture(cellEl) {
    if (!cellEl) return;
    cellEl.classList.add('cell--quan-captured');
    const anim = cellEl.animate(
      [
        { boxShadow: '0 0 0 0 rgba(169, 79, 60, 0.7)' },
        { boxShadow: '0 0 0 18px rgba(169, 79, 60, 0)' }
      ],
      { duration: 650, easing: 'ease-out' }
    );
    this._activeAnims.add(anim);
    anim.onfinish = () => {
      this._activeAnims.delete(anim);
      cellEl.classList.remove('cell--quan-captured');
    };
    anim.oncancel = () => {
      this._activeAnims.delete(anim);
      cellEl.classList.remove('cell--quan-captured');
    };
  }

  /**
   * Hiệu ứng đếm số mượt cho điểm số bằng requestAnimationFrame.
   */
  animateNumber(el, fromVal, toVal, duration = 360, signal = null) {
    if (!el || fromVal === toVal) {
      if (el) el.textContent = String(toVal);
      return;
    }

    const start = performance.now();
    const diff = toVal - fromVal;

    const frame = (now) => {
      if (signal?.aborted) {
        el.textContent = String(toVal);
        return;
      }
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = String(Math.round(fromVal + diff * eased));
      if (progress < 1) {
        requestAnimationFrame(frame);
      }
    };
    requestAnimationFrame(frame);
  }

  cancelAll() {
    for (const anim of this._activeAnims) {
      try {
        anim.cancel();
      } catch {
        // Bỏ qua
      }
    }
    this._activeAnims.clear();
  }
}
