import { ANIMATION_CONFIG } from './AnimationConfig.js';
import { StoneAnimation } from './StoneAnimation.js';
import { BoardAnimation } from './BoardAnimation.js';

/**
 * Điều phối toàn bộ chuỗi animation theo các sự kiện từ GameEngine.
 * - Dùng AnimationConfig tập trung.
 * - Hỗ trợ resize/xoay màn hình giữa chừng bằng cách cập nhật lại tọa độ ô đích theo thời gian thực.
 * - Tách bạch hoàn toàn trạng thái logic của engine với trình diễn animation.
 */
export class AnimationManager {
  constructor({ audio = null, config = ANIMATION_CONFIG } = {}) {
    this.audio = audio;
    this.config = config;
    this.boardAnim = new BoardAnimation();
    this.stoneAnim = null;
    this.overlayEl = null;
    this.isAnimating = false;
    this._abortController = null;
  }

  attach(overlayEl) {
    this.overlayEl = overlayEl;
    this.stoneAnim = new StoneAnimation(overlayEl);
  }

  isReducedMotion() {
    return (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  _getTimings() {
    return this.isReducedMotion() ? this.config.reducedMotion : this.config;
  }

  cancel() {
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
    this.boardAnim.cancelAll();
    this.stoneAnim?.clearAll();
    if (this.overlayEl) {
      this.overlayEl.innerHTML = '';
    }
    this.isAnimating = false;
  }

  /**
   * Đo tọa độ tâm tất cả ô và khay điểm trong một lần đọc duy nhất (tránh layout thrashing).
   */
  _snapshotRects(cellEls, trayEls) {
    if (!this.overlayEl) return null;
    const overlayRect = this.overlayEl.getBoundingClientRect();
    const cells = new Map();
    for (const [idx, el] of cellEls.entries()) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      cells.set(idx, {
        x: r.left - overlayRect.left + r.width / 2,
        y: r.top - overlayRect.top + r.height / 2
      });
    }
    const trays = new Map();
    for (const [idx, el] of trayEls.entries()) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      trays.set(idx, {
        x: r.left - overlayRect.left + r.width / 2,
        y: r.top - overlayRect.top + r.height / 2
      });
    }
    return { cells, trays };
  }

  /**
   * Phát tuần tự các sự kiện của một nước đi trên bàn chơi giao diện.
   */
  async playMoveSequence({
    events,
    initialVisualState,
    finalState,
    cellEls,
    trayEls,
    scoreEls,
    onVisualCellUpdate,
    onHandChange,
    onStatusBanner,
    onTurnHighlight
  }) {
    if (!this.stoneAnim || !this.overlayEl) return;

    this.cancel();
    this._abortController = new AbortController();
    const { signal } = this._abortController;
    const timings = this._getTimings();
    this.isAnimating = true;

    const visualCells = initialVisualState.cells.map((c) => ({ ...c }));
    const visualScores = [
      initialVisualState.players[0].capturedDan + initialVisualState.players[0].capturedQuan * 10,
      initialVisualState.players[1].capturedDan + initialVisualState.players[1].capturedQuan * 10
    ];

    let coords = this._snapshotRects(cellEls, trayEls);
    const refreshCoordsOnResize = () => {
      // Chỉ cập nhật tọa độ mới khi không bị ẩn bởi Portrait guard
      if (document.documentElement.classList.contains('orientation-portrait-blocked')) return;
      const fresh = this._snapshotRects(cellEls, trayEls);
      if (fresh && fresh.cells.size > 0) {
        coords = fresh;
      }
    };
    window.addEventListener('resize', refreshCoordsOnResize, { passive: true });

    let handPt = null;
    let currentHandTotal = 0;
    let sowStepCounter = 0;

    try {
      for (let i = 0; i < events.length; i++) {
        if (signal.aborted) break;
        const ev = events[i];

        switch (ev.type) {
          case 'PICKUP':
          case 'REFILL_HAND': {
            // Khi bốc tiếp ô kế tiếp, nghỉ một nhịp rõ ràng để người chơi nhận biết ô vừa chạm tới
            if (ev.type === 'REFILL_HAND') {
              onHandChange?.({ active: false, count: 0 });
              onStatusBanner?.(`Ô kế tiếp còn ${ev.count} quân — chuẩn bị bốc tiếp...`);
              this.boardAnim.pulseCell(cellEls.get(ev.cellIndex), 'cell--pickup', timings.chainPauseDuration);
              await this.stoneAnim.waitDelay(timings.chainPauseDuration, signal);
              if (signal.aborted) break;
            }

            currentHandTotal = ev.count;
            const cellEl = cellEls.get(ev.cellIndex);
            const cellCenter = coords?.cells.get(ev.cellIndex);
            const nextHandPt = cellCenter ? { x: cellCenter.x, y: cellCenter.y - 10 } : null;
            const stonePts = this.stoneAnim.snapshotCellStonePoints(cellEl, cellCenter || { x: 0, y: 0 }, 12);

            onStatusBanner?.(
              ev.type === 'PICKUP'
                ? `${finalState.players[ev.playerIndex].name} bốc ${ev.count} quân`
                : `Rải tiếp! Bốc ${ev.count} quân ở ô kế tiếp`
            );

            this.boardAnim.pulseCell(cellEl, 'cell--pickup', 320);

            if (nextHandPt) {
              await this.stoneAnim.pickupToHand({
                stonePts,
                handCenterPt: nextHandPt,
                totalCount: ev.count,
                timings,
                signal,
                onBeforeLift: () => {
                  visualCells[ev.cellIndex].dan = 0;
                  onVisualCellUpdate(ev.cellIndex, visualCells[ev.cellIndex]);
                },
                onStoneLift: (idx) => {
                  if (idx === 0) this.audio?.playPickup();
                  else if (idx % 2 === 1) this.audio?.playPickupStone(idx);
                }
              });
            }

            if (signal.aborted) break;
            handPt = nextHandPt;
            onHandChange?.({
              active: true,
              count: ev.count,
              playerIndex: ev.playerIndex,
              position: handPt ? { x: handPt.x, y: handPt.y - this.config.hoverHeightPx - 14 } : null
            });
            break;
          }

          case 'SOW_STEP': {
            const fromCellPt = coords?.cells.get(ev.fromIndex);
            const toCellPt = coords?.cells.get(ev.toIndex);
            const fromHandPt = handPt || (fromCellPt ? { x: fromCellPt.x, y: fromCellPt.y - 10 } : null);
            const toHandPt = toCellPt ? { x: toCellPt.x, y: toCellPt.y - 10 } : fromHandPt;

            const paceScale = this.config.getHandPacingScale(currentHandTotal);

            onHandChange?.({
              active: true,
              count: ev.remainingHand + 1,
              playerIndex: ev.playerIndex,
              position: fromHandPt ? { x: fromHandPt.x, y: fromHandPt.y - this.config.hoverHeightPx - 14 } : null
            });

            if (fromHandPt && toCellPt) {
              const stepIdx = sowStepCounter++;
              await this.stoneAnim.sowSingleStone({
                fromHandPt,
                toCellPt,
                toHandPt,
                remainingAfter: ev.remainingHand,
                stepVariant: stepIdx,
                timings,
                paceScale,
                signal,
                onTouchdown: () => {
                  visualCells[ev.toIndex].dan = ev.cellDanAfter;
                  onVisualCellUpdate(ev.toIndex, visualCells[ev.toIndex]);
                  this.boardAnim.pulseCell(cellEls.get(ev.toIndex), 'cell--sow-land', 210);
                  this.audio?.playSowStep(stepIdx);
                }
              });
            }

            if (signal.aborted) break;
            handPt = toHandPt;
            onHandChange?.({
              active: ev.remainingHand > 0,
              count: ev.remainingHand,
              playerIndex: ev.playerIndex,
              position: handPt ? { x: handPt.x, y: handPt.y - this.config.hoverHeightPx - 14 } : null
            });

            if (ev.remainingHand === 0) {
              this.stoneAnim.clearHand();
            }
            break;
          }

          case 'STOP_AT_QUAN': {
            this.stoneAnim.clearHand();
            onHandChange?.({ active: false, count: 0 });
            this.boardAnim.pulseCell(cellEls.get(ev.cellIndex), 'cell--stop', 340);
            onStatusBanner?.('Gặp ô quan nên dừng lượt');
            await this.stoneAnim.waitDelay(timings.turnEndPause, signal);
            break;
          }

          case 'STOP_TWO_EMPTY': {
            this.stoneAnim.clearHand();
            onHandChange?.({ active: false, count: 0 });
            this.boardAnim.pulseCell(cellEls.get(ev.firstEmptyIndex), 'cell--stop', 260);
            this.boardAnim.pulseCell(cellEls.get(ev.secondEmptyIndex), 'cell--stop', 260);
            onStatusBanner?.('Gặp hai ô trống liên tiếp, hết lượt');
            await this.stoneAnim.waitDelay(timings.turnEndPause, signal);
            break;
          }

          case 'CAPTURE': {
            this.stoneAnim.clearHand();
            onHandChange?.({ active: false, count: 0 });

            // Nhịp nghỉ ngắn để phân biệt từng lần ăn trong chuỗi ăn liên hoàn
            await this.stoneAnim.waitDelay(timings.captureChainPause, signal);
            if (signal.aborted) break;

            const captureEl = cellEls.get(ev.captureIndex);
            const fromPt = coords?.cells.get(ev.captureIndex);
            const trayPt = coords?.trays.get(ev.playerIndex);
            const stonePts = this.stoneAnim.snapshotCellStonePoints(captureEl, fromPt || { x: 0, y: 0 }, 10);

            this.boardAnim.pulseCell(cellEls.get(ev.emptyIndex), 'cell--empty-bridge', 300);

            if (ev.capturedQuan > 0) {
              this.boardAnim.highlightQuanCapture(captureEl);
              onStatusBanner?.(
                `${finalState.players[ev.playerIndex].name} ăn được QUAN${ev.capturedDan > 0 ? ` và ${ev.capturedDan} dân` : ''}!`
              );
            } else {
              this.boardAnim.pulseCell(captureEl, 'cell--captured', 340);
              onStatusBanner?.(`${finalState.players[ev.playerIndex].name} ăn được ${ev.capturedDan} quân!`);
            }

            if (fromPt && trayPt) {
              await this.stoneAnim.captureSequence({
                stonePts,
                quanPt: ev.capturedQuan > 0 ? fromPt : null,
                trayPt,
                hasQuan: ev.capturedQuan > 0,
                timings,
                signal,
                onBeforeCapture: () => {
                  visualCells[ev.captureIndex].dan = 0;
                  visualCells[ev.captureIndex].quan = false;
                  onVisualCellUpdate(ev.captureIndex, visualCells[ev.captureIndex]);
                },
                onQuanLift: () => {
                  this.audio?.playCaptureQuan();
                },
                onStoneArrive: (idx) => {
                  if (idx === 0 && ev.capturedQuan === 0) {
                    this.audio?.playCapture();
                  } else {
                    this.audio?.playCaptureStone(idx);
                  }
                }
              });
            }

            if (signal.aborted) break;
            const oldScore = visualScores[ev.playerIndex];
            const newScore = ev.playerCapturedDan + ev.playerCapturedQuan * 10;
            visualScores[ev.playerIndex] = newScore;
            this.boardAnim.animateNumber(scoreEls.get(ev.playerIndex), oldScore, newScore, 360, signal);
            break;
          }

          case 'TURN_END': {
            this.stoneAnim.clearHand();
            onHandChange?.({ active: false, count: 0 });
            this.audio?.playTurnChange();
            onTurnHighlight?.(ev.nextTurn);
            await this.stoneAnim.waitDelay(timings.turnEndPause, signal);
            break;
          }

          case 'RESOW': {
            const pName = finalState.players[ev.playerIndex].name;
            onStatusBanner?.(
              ev.borrowedFromOpponent > 0
                ? `${pName} hết quân, rải lại 5 quân (vay ${ev.borrowedFromOpponent} quân đối thủ)`
                : `${pName} hết quân, lấy 5 quân rải lại vào sân`
            );
            const trayPt = coords?.trays.get(ev.playerIndex);

            for (let k = 0; k < ev.cellIndices.length; k++) {
              if (signal.aborted) break;
              const cIdx = ev.cellIndices[k];
              const targetPt = coords?.cells.get(cIdx);
              if (trayPt && targetPt) {
                await this.stoneAnim.placeResowStone({
                  fromPt: trayPt,
                  toPt: targetPt,
                  variant: cIdx,
                  timings,
                  signal,
                  onTouchdown: () => {
                    visualCells[cIdx].dan += 1;
                    onVisualCellUpdate(cIdx, visualCells[cIdx]);
                    this.boardAnim.pulseCell(cellEls.get(cIdx), 'cell--sow-land', 200);
                    this.audio?.playSowStep(k);
                  }
                });
              }
              await this.stoneAnim.waitDelay(timings.resowStepDelay, signal);
            }
            break;
          }

          case 'GAME_END': {
            this.stoneAnim.clearHand();
            onHandChange?.({ active: false, count: 0 });
            onStatusBanner?.('Cả hai ô quan đã hết! Đang thu quân tính điểm...');
            await this.stoneAnim.waitDelay(380, signal);
            break;
          }

          default:
            break;
        }
      }
    } finally {
      window.removeEventListener('resize', refreshCoordsOnResize);
      this.stoneAnim.clearHand();
      onHandChange?.({ active: false, count: 0 });
      this.isAnimating = false;
      this._abortController = null;
    }
  }
}
