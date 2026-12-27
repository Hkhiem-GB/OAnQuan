import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { OrientationManager } from '../js/ui/OrientationManager.js';

function setupMockEnv({ width, height, coarse = false, lockBehavior = 'reject' }) {
  const listeners = new Map();
  const classes = new Set();

  globalThis.window = {
    innerWidth: width,
    innerHeight: height,
    screen: {
      orientation: {
        type: width >= height ? 'landscape-primary' : 'portrait-primary',
        addEventListener: (ev, fn) => listeners.set(`so:${ev}`, fn),
        removeEventListener: (ev) => listeners.delete(`so:${ev}`),
        lock: async () => {
          if (lockBehavior === 'reject') {
            throw new DOMException('Not supported', 'NotSupportedError');
          }
          return true;
        }
      }
    },
    matchMedia: (query) => ({
      matches:
        query === '(orientation: portrait)'
          ? globalThis.window.innerHeight > globalThis.window.innerWidth
          : query === '(pointer: coarse)'
            ? coarse
            : false,
      addEventListener: () => {},
      removeEventListener: () => {}
    }),
    addEventListener: (ev, fn) => listeners.set(ev, fn),
    removeEventListener: (ev) => listeners.delete(ev)
  };

  globalThis.document = {
    visibilityState: 'visible',
    documentElement: {
      classList: {
        toggle: (cls, force) => {
          if (force) classes.add(cls);
          else classes.delete(cls);
        },
        contains: (cls) => classes.has(cls)
      }
    },
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  return { listeners, classes };
}

describe('OrientationManager', () => {
  afterEach(() => {
    delete globalThis.window;
    delete globalThis.document;
  });

  it('không chặn trên Desktop / Laptop', () => {
    const { classes } = setupMockEnv({ width: 1280, height: 800, coarse: false });
    const mgr = new OrientationManager();
    mgr.start();
    assert.equal(mgr.isBlocked(), false);
    assert.equal(classes.has('orientation-portrait-blocked'), false);
    mgr.stop();
  });

  it('chặn khi mở trên Mobile Portrait và mở khóa ngay khi xoay sang Landscape', () => {
    const { classes } = setupMockEnv({ width: 375, height: 812, coarse: true });
    const events = [];
    const mgr = new OrientationManager({
      onChange: (info) => events.push(info)
    });
    mgr.start();

    assert.equal(mgr.isBlocked(), true);
    assert.equal(classes.has('orientation-portrait-blocked'), true);

    // Xoay sang Landscape
    globalThis.window.innerWidth = 812;
    globalThis.window.innerHeight = 375;
    globalThis.window.screen.orientation.type = 'landscape-primary';
    mgr.update();

    assert.equal(mgr.isBlocked(), false);
    assert.equal(classes.has('orientation-portrait-blocked'), false);
    assert.equal(classes.has('orientation-landscape-ready'), true);

    // Xoay ngược lại Portrait
    globalThis.window.innerWidth = 375;
    globalThis.window.innerHeight = 812;
    globalThis.window.screen.orientation.type = 'portrait-primary';
    mgr.update();

    assert.equal(mgr.isBlocked(), true);
    assert.equal(events.length, 3);
    mgr.stop();
  });

  it('xử lý an toàn khi screen.orientation.lock() bị từ chối (iOS Safari)', async () => {
    setupMockEnv({ width: 390, height: 844, coarse: true, lockBehavior: 'reject' });
    const mgr = new OrientationManager();
    mgr.start();
    const locked = await mgr.tryLockLandscape();
    assert.equal(locked, false);
    mgr.stop();
  });
});
