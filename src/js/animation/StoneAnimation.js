import { ANIMATION_CONFIG, EASING } from './AnimationConfig.js';

/**
 * Điều khiển chuyển động vật lý tự nhiên của từng viên sỏi bằng requestAnimationFrame
 * và transform/opacity thuần (tách riêng bóng đổ theo độ cao).
 */
export class StoneAnimation {
  constructor(overlayEl) {
    this.overlayEl = overlayEl;
    this._activeActors = new Set();
    this._handActors = [];
  }

  _createActor({ isQuan = false, variant = 0 } = {}) {
    const shadow = document.createElement('div');
    shadow.className = isQuan
      ? 'flying-stone-shadow flying-stone-shadow--quan'
      : 'flying-stone-shadow';

    const stone = document.createElement('div');
    stone.className = isQuan
      ? 'flying-stone flying-stone--quan'
      : `flying-stone flying-stone--dan stone-variant-${variant % 4}`;

    this.overlayEl.appendChild(shadow);
    this.overlayEl.appendChild(stone);

    const halfW = isQuan ? 17 : 9;
    const halfH = isQuan ? 20 : 8;

    const actor = {
      stone,
      shadow,
      x: 0,
      y: 0,
      elevation: 0,
      variant,
      setPose(x, y, elevation = 0, scaleX = 1, scaleY = 1, opacity = 1) {
        this.x = x;
        this.y = y;
        this.elevation = elevation;

        const liftScale = 1 + Math.min(0.24, elevation * 0.0075);
        stone.style.opacity = String(opacity);
        stone.style.transform =
          `translate3d(${x - halfW}px, ${y - halfH - elevation}px, 0) ` +
          `scale(${(scaleX * liftScale).toFixed(3)}, ${(scaleY * liftScale).toFixed(3)})`;

        const shadowScale = 1 + elevation * 0.011;
        const shadowOpacity = Math.max(0.1, 0.36 - elevation * 0.0075);
        shadow.style.opacity = String((shadowOpacity * opacity).toFixed(3));
        shadow.style.transform =
          `translate3d(${x - halfW + elevation * 0.28}px, ${y - halfH + 3 + elevation * 0.16}px, 0) ` +
          `scale(${shadowScale.toFixed(3)})`;
      },
      remove() {
        stone.remove();
        shadow.remove();
      }
    };

    this._activeActors.add(actor);
    return actor;
  }

  _removeActor(actor) {
    if (!actor) return;
    actor.remove();
    this._activeActors.delete(actor);
  }

  clearAll() {
    for (const actor of this._activeActors) {
      actor.remove();
    }
    this._activeActors.clear();
    this._handActors = [];
  }

  /**
   * Đọc vị trí thực tế của các viên sỏi trong ô trong một lần đo duy nhất.
   */
  snapshotCellStonePoints(cellEl, fallbackPt, maxCount = 12) {
    if (!cellEl || !this.overlayEl) {
      return this._fallbackClusterPoints(fallbackPt, maxCount);
    }
    const overlayRect = this.overlayEl.getBoundingClientRect();
    const pebbles = cellEl.querySelectorAll('.pebble');
    if (!pebbles.length) {
      return this._fallbackClusterPoints(fallbackPt, maxCount);
    }

    const pts = [];
    const limit = Math.min(pebbles.length, maxCount);
    for (let i = 0; i < limit; i++) {
      const r = pebbles[i].getBoundingClientRect();
      pts.push({
        x: r.left - overlayRect.left + r.width / 2,
        y: r.top - overlayRect.top + r.height / 2,
        variant: i
      });
    }
    return pts;
  }

  _fallbackClusterPoints(centerPt, count) {
    const pts = [];
    const total = Math.max(1, Math.min(count, 12));
    for (let i = 0; i < total; i++) {
      const angle = (i / total) * Math.PI * 2;
      const radius = total === 1 ? 0 : 8 + (i % 3) * 4;
      pts.push({
        x: centerPt.x + Math.cos(angle) * radius,
        y: centerPt.y + Math.sin(angle) * radius * 0.7,
        variant: i
      });
    }
    return pts;
  }

  /**
   * Tính tọa độ hơi lệch nhau tự nhiên cho nắm quân trên tay (không chồng khít 100%).
   */
  _handSlotOffset(index, total) {
    if (total <= 1) return { dx: 0, dy: 0 };
    const angle = index * 2.39996; // Golden angle phân bố tự nhiên
    const radius = Math.min(13, 3.5 + Math.sqrt(index) * 3.6);
    return {
      dx: Math.cos(angle) * radius,
      dy: Math.sin(angle) * radius * 0.72
    };
  }

  /**
   * Bước 1: Nhấc lần lượt các viên sỏi lên khỏi mặt bàn rồi gom thành nhóm trên tay.
   */
  async pickupToHand({
    stonePts,
    handCenterPt,
    totalCount,
    timings,
    signal,
    onBeforeLift,
    onStoneLift
  }) {
    this.clearHand();
    if (signal?.aborted) return;

    const hoverH = ANIMATION_CONFIG.hoverHeightPx;
    const actors = stonePts.map((pt, idx) => {
      const actor = this._createActor({ isQuan: false, variant: pt.variant ?? idx });
      actor.setPose(pt.x, pt.y, 0, 1, 1, 1);
      return { actor, startPt: pt };
    });

    // Ẩn sỏi tĩnh trong ô ngay sau khi đã tạo bản sao bay
    onBeforeLift?.();

    // Nhấc tuần tự từng viên lên với độ trễ nhẹ
    await Promise.all(
      actors.map(async (entry, idx) => {
        await this.waitDelay(idx * timings.stonePickupStagger, signal);
        if (signal?.aborted) return;
        onStoneLift?.(idx);
        await this._animateFrame(
          timings.stoneLiftDuration,
          (t) => {
            const p = EASING.easeOutCubic(t);
            const elev = hoverH * p;
            entry.actor.setPose(entry.startPt.x, entry.startPt.y - 2 * p, elev, 1, 1, 1);
          },
          signal
        );
      })
    );

    if (signal?.aborted) {
      actors.forEach((a) => this._removeActor(a.actor));
      return;
    }

    // Gom các viên đã nhấc vào nắm tay lơ lửng phía trên ô
    const gatherSnapshot = actors.map((entry, idx) => {
      const slot = this._handSlotOffset(idx, actors.length);
      return {
        actor: entry.actor,
        fromX: entry.actor.x,
        fromY: entry.actor.y,
        toX: handCenterPt.x + slot.dx,
        toY: handCenterPt.y + slot.dy,
        slot
      };
    });

    await this._animateFrame(
      timings.stoneGatherDuration,
      (t) => {
        const p = EASING.easeInOutCubic(t);
        for (const item of gatherSnapshot) {
          const x = item.fromX + (item.toX - item.fromX) * p;
          const y = item.fromY + (item.toY - item.fromY) * p;
          item.actor.setPose(x, y, hoverH, 1, 1, 1);
        }
      },
      signal
    );

    if (signal?.aborted) {
      actors.forEach((a) => this._removeActor(a.actor));
      return;
    }

    this._handActors = gatherSnapshot.map((item) => ({
      actor: item.actor,
      slot: item.slot,
      totalCount
    }));
  }

  /**
   * Di chuyển đồng bộ nhóm quân còn lại trên tay theo ô đang rải.
   */
  _moveRemainingHandTo(targetHandPt, progress, prevHandOrigin) {
    for (const item of this._handActors) {
      const startX = prevHandOrigin.x + item.slot.dx;
      const startY = prevHandOrigin.y + item.slot.dy;
      const endX = targetHandPt.x + item.slot.dx;
      const endY = targetHandPt.y + item.slot.dy;
      const x = startX + (endX - startX) * progress;
      const y = startY + (endY - startY) * progress;
      item.actor.setPose(x, y, ANIMATION_CONFIG.hoverHeightPx, 1, 1, 1);
    }
  }

  clearHand() {
    for (const item of this._handActors) {
      this._removeActor(item.actor);
    }
    this._handActors = [];
  }

  /**
   * Bước 2 (Ưu tiên cao nhất): Rải từng viên sỏi theo quỹ đạo Bezier tự nhiên:
   * Nhấc -> Bay cong nhẹ -> Hạ theo trọng lực -> Chạm bàn (phát âm thanh + cập nhật ô) -> Nảy nhẹ & ổn định.
   */
  async sowSingleStone({
    fromHandPt,
    toCellPt,
    toHandPt,
    remainingAfter,
    stepVariant = 0,
    timings,
    paceScale = 1,
    signal,
    onTouchdown
  }) {
    if (signal?.aborted) return;

    const hoverH = ANIMATION_CONFIG.hoverHeightPx;
    const peakArcH = ANIMATION_CONFIG.travelArcHeightPx + hoverH * 0.65;
    const bounceH = ANIMATION_CONFIG.bounceHeightPx;

    // Lấy 1 viên từ nhóm trên tay (nếu tay có > 12 viên ban đầu, giữ lại viên cuối để tái sử dụng cho đến viên cuối)
    let activeEntry = null;
    if (this._handActors.length > 0) {
      if (this._handActors.length === 1 && remainingAfter > 0) {
        // Tạo viên mới từ vị trí nắm tay khi tổng số vượt quá 12 viên hiển thị
        const ref = this._handActors[0];
        const actor = this._createActor({ isQuan: false, variant: stepVariant });
        actor.setPose(ref.actor.x, ref.actor.y, hoverH, 1, 1, 1);
        activeEntry = { actor };
      } else {
        activeEntry = this._handActors.pop();
      }
    }

    const stoneActor = activeEntry
      ? activeEntry.actor
      : this._createActor({ isQuan: false, variant: stepVariant });

    if (!activeEntry) {
      stoneActor.setPose(fromHandPt.x, fromHandPt.y, hoverH, 1, 1, 1);
    }

    const startX = stoneActor.x;
    const startY = stoneActor.y;
    // Điểm chạm trong ô hơi lệch tự nhiên quanh tâm ô
    const landX = toCellPt.x + ((stepVariant % 3) - 1) * 4;
    const landY = toCellPt.y + (((stepVariant + 1) % 3) - 1) * 3;

    // Điểm điều khiển Bezier tạo độ cong tự nhiên sang một bên nhẹ
    const dx = landX - startX;
    const dy = landY - startY;
    const dist = Math.hypot(dx, dy) || 1;
    const perpX = -dy / dist;
    const perpY = dx / dist;
    const curveSide = (stepVariant % 2 === 0 ? 1 : -1) * Math.min(14, dist * 0.08);
    const ctrlX = startX + dx * 0.48 + perpX * curveSide;
    const ctrlY = startY + dy * 0.48 + perpY * curveSide;

    const liftDur = Math.round(timings.stoneLiftDuration * paceScale * 0.78);
    const travelDur = Math.round(timings.stoneTravelDuration * paceScale);
    const dropDur = Math.round(timings.stoneDropDuration * paceScale);
    const bounceDur = Math.round(timings.stoneBounceDuration * paceScale);
    const settleGap = Math.round(timings.stoneStaggerDelay * paceScale);

    // 1. Nhấc nhẹ viên sỏi tách khỏi nắm tay
    await this._animateFrame(
      liftDur,
      (t) => {
        const p = EASING.easeOutCubic(t);
        stoneActor.setPose(startX, startY, hoverH + 9 * p, 1, 1, 1);
      },
      signal
    );
    if (signal?.aborted) {
      this._removeActor(stoneActor);
      return;
    }

    // 2. Di chuyển theo đường cong Bezier + đưa nhóm tay còn lại sang phía trên ô kế
    const liftH = hoverH + 9;
    await this._animateFrame(
      travelDur,
      (t) => {
        const p = EASING.easeInOutCubic(t);
        const inv = 1 - p;
        const bx = inv * inv * startX + 2 * inv * p * ctrlX + p * p * landX;
        const by = inv * inv * startY + 2 * inv * p * ctrlY + p * p * landY;
        const elev = liftH + Math.sin(p * Math.PI) * (peakArcH - liftH);
        stoneActor.setPose(bx, by, elev, 1, 1, 1);

        if (remainingAfter > 0) {
          this._moveRemainingHandTo(toHandPt, p, fromHandPt);
        }
      },
      signal
    );
    if (signal?.aborted) {
      this._removeActor(stoneActor);
      return;
    }

    // 3. Hạ sỏi xuống mặt gỗ (ease-in trọng lực)
    await this._animateFrame(
      dropDur,
      (t) => {
        const p = EASING.easeInQuad(t);
        const elev = liftH * (1 - p);
        stoneActor.setPose(landX, landY, elev, 1, 1, 1);
      },
      signal
    );
    if (signal?.aborted) {
      this._removeActor(stoneActor);
      return;
    }

    // Đúng thời điểm tiếp xúc mặt bàn: phát âm thanh và hiển thị viên sỏi trong ô
    onTouchdown?.();

    // 4. Độ nảy nhỏ dập tắt tự nhiên khi tiếp xúc gỗ
    if (bounceDur > 0) {
      await this._animateFrame(
        bounceDur,
        (t) => {
          const hop = EASING.gentleDampedBounce(t) * bounceH;
          const squash = t < 0.2 ? 1 - t * 0.25 : 1;
          stoneActor.setPose(landX, landY, hop, 1 + (1 - squash) * 0.4, squash, 1 - t * 0.25);
        },
        signal
      );
    }

    this._removeActor(stoneActor);

    // 5. Khoảng nghỉ ổn định ngắn trước khi viên tiếp theo bắt đầu
    if (settleGap > 0 && !signal?.aborted) {
      await this.waitDelay(settleGap, signal);
    }
  }

  /**
   * Bước 3: Thu quân ăn được (dân và/hoặc quan) về khay điểm theo trình tự rõ ràng.
   */
  async captureSequence({
    stonePts,
    quanPt = null,
    trayPt,
    hasQuan = false,
    timings,
    signal,
    onBeforeCapture,
    onQuanLift,
    onStoneArrive,
    onQuanArrive
  }) {
    if (signal?.aborted) return;

    const danActors = stonePts.map((pt, idx) => {
      const actor = this._createActor({ isQuan: false, variant: pt.variant ?? idx });
      actor.setPose(pt.x, pt.y, 0, 1, 1, 1);
      return { actor, pt };
    });

    let quanActor = null;
    if (hasQuan && quanPt) {
      quanActor = this._createActor({ isQuan: true });
      quanActor.setPose(quanPt.x, quanPt.y, 0, 1, 1, 1);
    }

    onBeforeCapture?.();

    const promises = [];

    // Quân Quan có chuyển động nhấc lên rõ ràng, nhấn mạnh giá trị rồi thu về khay
    if (quanActor) {
      promises.push(
        (async () => {
          onQuanLift?.();
          await this._animateFrame(
            timings.captureQuanLift,
            (t) => {
              const p = EASING.easeOutCubic(t);
              quanActor.setPose(quanPt.x, quanPt.y, 32 * p, 1 + 0.14 * p, 1 + 0.14 * p, 1);
            },
            signal
          );
          if (signal?.aborted) {
            this._removeActor(quanActor);
            return;
          }
          await this.waitDelay(Math.min(110, timings.captureQuanLift * 0.6), signal);
          if (signal?.aborted) {
            this._removeActor(quanActor);
            return;
          }

          const ctrlX = (quanPt.x + trayPt.x) * 0.5;
          const ctrlY = Math.min(quanPt.y, trayPt.y) - 36;
          await this._animateFrame(
            timings.captureQuanDuration,
            (t) => {
              const p = EASING.easeInOutCubic(t);
              const inv = 1 - p;
              const x = inv * inv * quanPt.x + 2 * inv * p * ctrlX + p * p * trayPt.x;
              const y = inv * inv * quanPt.y + 2 * inv * p * ctrlY + p * p * trayPt.y;
              const elev = 32 * (1 - p * 0.75);
              const fade = t > 0.8 ? 1 - (t - 0.8) / 0.2 : 1;
              quanActor.setPose(x, y, elev, 1.08 - 0.16 * p, 1.08 - 0.16 * p, fade);
            },
            signal
          );
          this._removeActor(quanActor);
          if (!signal?.aborted) onQuanArrive?.();
        })()
      );
    }

    // Quân dân thu về theo trình tự nhẹ nhàng
    danActors.forEach((entry, idx) => {
      promises.push(
        (async () => {
          await this.waitDelay(idx * timings.captureStaggerDelay, signal);
          if (signal?.aborted) {
            this._removeActor(entry.actor);
            return;
          }

          const startX = entry.pt.x;
          const startY = entry.pt.y;
          await this._animateFrame(
            timings.captureLiftDuration,
            (t) => {
              const p = EASING.easeOutCubic(t);
              entry.actor.setPose(startX, startY, 20 * p, 1, 1, 1);
            },
            signal
          );
          if (signal?.aborted) {
            this._removeActor(entry.actor);
            return;
          }

          const ctrlX = (startX + trayPt.x) * 0.5 + ((idx % 2 === 0 ? 1 : -1) * 14);
          const ctrlY = Math.min(startY, trayPt.y) - 24;
          await this._animateFrame(
            timings.captureDuration,
            (t) => {
              const p = EASING.easeInOutCubic(t);
              const inv = 1 - p;
              const x = inv * inv * startX + 2 * inv * p * ctrlX + p * p * trayPt.x;
              const y = inv * inv * startY + 2 * inv * p * ctrlY + p * p * trayPt.y;
              const elev = 20 * (1 - p * 0.8);
              const fade = t > 0.82 ? 1 - (t - 0.82) / 0.18 : 1;
              entry.actor.setPose(x, y, elev, 1, 1, fade);
            },
            signal
          );
          this._removeActor(entry.actor);
          if (!signal?.aborted) onStoneArrive?.(idx);
        })()
      );
    });

    await Promise.all(promises);
  }

  /**
   * Di chuyển một viên sỏi từ khay điểm đặt vào ô dân khi rải lại quân.
   */
  async placeResowStone({ fromPt, toPt, variant = 0, timings, signal, onTouchdown }) {
    if (signal?.aborted) return;

    const actor = this._createActor({ isQuan: false, variant });
    actor.setPose(fromPt.x, fromPt.y, 12, 1, 1, 1);

    const ctrlX = (fromPt.x + toPt.x) * 0.5;
    const ctrlY = Math.min(fromPt.y, toPt.y) - 22;

    await this._animateFrame(
      timings.resowTravelDuration,
      (t) => {
        const p = EASING.easeInOutCubic(t);
        const inv = 1 - p;
        const x = inv * inv * fromPt.x + 2 * inv * p * ctrlX + p * p * toPt.x;
        const y = inv * inv * fromPt.y + 2 * inv * p * ctrlY + p * p * toPt.y;
        const elev = 12 + Math.sin(p * Math.PI) * 16 - p * 12;
        actor.setPose(x, y, Math.max(0, elev), 1, 1, 1);
      },
      signal
    );

    if (!signal?.aborted) {
      onTouchdown?.();
    }
    this._removeActor(actor);
  }

  _animateFrame(durationMs, onFrame, signal) {
    if (signal?.aborted) return Promise.resolve();
    if (durationMs <= 0) {
      onFrame(1);
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const start = performance.now();
      let rafId = null;

      const onAbort = () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        resolve();
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      const step = (now) => {
        if (signal?.aborted) {
          signal?.removeEventListener('abort', onAbort);
          resolve();
          return;
        }
        const t = Math.min(1, (now - start) / durationMs);
        onFrame(t);
        if (t < 1) {
          rafId = requestAnimationFrame(step);
        } else {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }
      };

      rafId = requestAnimationFrame(step);
    });
  }

  waitDelay(ms, signal) {
    if (ms <= 0 || signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const start = performance.now();
      let rafId = null;

      const onAbort = () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        resolve();
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      const tick = (now) => {
        if (signal?.aborted || now - start >= ms) {
          signal?.removeEventListener('abort', onAbort);
          resolve();
          return;
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    });
  }
}
