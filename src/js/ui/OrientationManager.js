/**
 * Quản lý hướng màn hình độc lập cho thiết bị di động.
 * - Theo dõi liên tục qua Screen Orientation API, matchMedia('(orientation: portrait)') và resize/visibilitychange.
 * - Bắt buộc chế độ ngang (Landscape) trên thiết bị di động bằng màn hình hướng dẫn thân thiện.
 * - Cố gắng gọi screen.orientation.lock('landscape') khi được hỗ trợ và xử lý từ chối an toàn.
 */
export class OrientationManager {
  constructor({ overlayEl = null, onChange = null } = {}) {
    this.overlayEl = overlayEl;
    this.onChange = onChange;

    this._portraitMedia = null;
    this._pointerMedia = null;
    this._isPortraitBlocked = false;
    this._started = false;

    this._handleUpdate = this.update.bind(this);
    this._handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        this.update();
      }
    };
  }

  attachOverlay(overlayEl) {
    this.overlayEl = overlayEl;
    this._applyState(this._evaluateBlocked());
  }

  start() {
    if (this._started || typeof window === 'undefined') return;
    this._started = true;

    if (window.matchMedia) {
      this._portraitMedia = window.matchMedia('(orientation: portrait)');
      this._pointerMedia = window.matchMedia('(pointer: coarse)');
      this._addMediaListener(this._portraitMedia, this._handleUpdate);
      this._addMediaListener(this._pointerMedia, this._handleUpdate);
    }

    if (window.screen?.orientation?.addEventListener) {
      window.screen.orientation.addEventListener('change', this._handleUpdate);
    }

    window.addEventListener('resize', this._handleUpdate, { passive: true });
    window.addEventListener('orientationchange', this._handleUpdate, { passive: true });
    window.addEventListener('pageshow', this._handleUpdate, { passive: true });
    document.addEventListener('visibilitychange', this._handleVisibility);

    this.update();
  }

  stop() {
    if (!this._started || typeof window === 'undefined') return;
    this._started = false;

    this._removeMediaListener(this._portraitMedia, this._handleUpdate);
    this._removeMediaListener(this._pointerMedia, this._handleUpdate);

    if (window.screen?.orientation?.removeEventListener) {
      window.screen.orientation.removeEventListener('change', this._handleUpdate);
    }

    window.removeEventListener('resize', this._handleUpdate);
    window.removeEventListener('orientationchange', this._handleUpdate);
    window.removeEventListener('pageshow', this._handleUpdate);
    document.removeEventListener('visibilitychange', this._handleVisibility);
  }

  _addMediaListener(mql, fn) {
    if (!mql) return;
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', fn);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(fn);
    }
  }

  _removeMediaListener(mql, fn) {
    if (!mql) return;
    if (typeof mql.removeEventListener === 'function') {
      mql.removeEventListener('change', fn);
    } else if (typeof mql.removeListener === 'function') {
      mql.removeListener(fn);
    }
  }

  /**
   * Xác định thiết bị hiện tại có đang ở trạng thái dọc cần yêu cầu xoay ngang hay không.
   */
  _evaluateBlocked() {
    if (typeof window === 'undefined') return false;

    const width = window.innerWidth;
    const height = window.innerHeight;
    const minDim = Math.min(width, height);

    const isCoarsePointer = Boolean(
      this._pointerMedia?.matches ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
    );

    // Áp dụng cho điện thoại (chiều nhỏ <= 600px) hoặc thiết bị cảm ứng di động (chiều nhỏ <= 900px)
    const isMobileViewport = minDim <= 600 || (isCoarsePointer && minDim <= 900);
    if (!isMobileViewport) {
      return false;
    }

    return this.isPortrait();
  }

  isPortrait() {
    if (typeof window === 'undefined') return false;

    // Trên một số trình duyệt desktop thu hẹp cửa sổ, screen.orientation vẫn là landscape,
    // nên kết hợp matchMedia + kích thước thực tế + screen.orientation cho mobile thực.
    const matchPortrait = this._portraitMedia
      ? this._portraitMedia.matches
      : window.innerHeight > window.innerWidth;

    const screenType = window.screen?.orientation?.type;
    if (typeof screenType === 'string' && (this._pointerMedia?.matches || navigator.maxTouchPoints > 0)) {
      if (screenType.startsWith('portrait')) return true;
      if (screenType.startsWith('landscape') && window.innerWidth >= window.innerHeight) return false;
    }

    return matchPortrait || window.innerHeight > window.innerWidth;
  }

  isBlocked() {
    return this._isPortraitBlocked;
  }

  update() {
    const blocked = this._evaluateBlocked();
    this._applyState(blocked);
  }

  _applyState(blocked) {
    const changed = this._isPortraitBlocked !== blocked;
    this._isPortraitBlocked = blocked;

    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('orientation-portrait-blocked', blocked);
      document.documentElement.classList.toggle('orientation-landscape-ready', !blocked);
    }

    if (this.overlayEl) {
      this.overlayEl.classList.toggle('is-visible', blocked);
      this.overlayEl.setAttribute('aria-hidden', blocked ? 'false' : 'true');
    }

    if (changed && typeof this.onChange === 'function') {
      this.onChange({
        isPortrait: blocked,
        orientation: blocked ? 'portrait' : 'landscape'
      });
    }
  }

  /**
   * Thử khóa hướng ngang nếu trình duyệt hỗ trợ (ví dụ Android Chrome/PWA).
   * Bắt mọi Promise rejection một cách an toàn để không gây lỗi trên iOS Safari hoặc desktop.
   */
  async tryLockLandscape() {
    if (typeof window === 'undefined') return false;
    const minDim = Math.min(window.innerWidth, window.innerHeight);
    const isMobile =
      minDim <= 600 ||
      Boolean(this._pointerMedia?.matches || navigator.maxTouchPoints > 0);

    if (!isMobile) return false;

    const orientation = window.screen?.orientation;
    if (!orientation || typeof orientation.lock !== 'function') {
      return false;
    }

    try {
      await orientation.lock('landscape');
      return true;
    } catch {
      // iOS Safari hoặc trình duyệt không cho phép lock ngoài fullscreen -> fallback về màn hình nhắc xoay
      return false;
    }
  }
}
