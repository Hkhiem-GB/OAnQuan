import {
  DIRECTIONS,
  GAME_STATUS,
  getOpponent,
  isQuanCell
} from '../core/GameRules.js';
import { MoveValidator } from '../core/MoveValidator.js';
import { Scoring } from '../core/Scoring.js';
import { AI_DIFFICULTY } from '../ai/AIEngine.js';

/**
 * Màn hình bàn chơi Ô Ăn Quan chính, dùng chung cho Chơi với máy và Multiplayer P2P.
 * Tự động xoay bàn 180° khi người chơi cục bộ là Người chơi 1 (khách trong phòng)
 * để hàng ô của chính mình luôn nằm phía dưới thuận tay.
 */
export class GameScreen {
  constructor({
    mode, // 'single' | 'multi'
    difficulty = AI_DIFFICULTY.NORMAL,
    localPlayerIndex = 0,
    localRole = 'player', // 'player' | 'spectator'
    isHostReferee = false,
    roomCode = null,
    engine,
    aiEngine,
    roomManager,
    animationManager,
    audio,
    onGameOver,
    onOpenSoundModal,
    onOpenTutorial,
    onExit
  }) {
    this.mode = mode;
    this.difficulty = difficulty;
    this.localPlayerIndex = localPlayerIndex;
    this.localRole = localRole;
    this.isHostReferee = isHostReferee;
    this.roomCode = roomCode;
    this.engine = engine;
    this.aiEngine = aiEngine;
    this.roomManager = roomManager;
    this.animationManager = animationManager;
    this.audio = audio;
    this.onGameOver = onGameOver;
    this.onOpenSoundModal = onOpenSoundModal;
    this.onOpenTutorial = onOpenTutorial;
    this.onExit = onExit;

    this.root = null;
    this.selectedCell = null;
    this.cellEls = new Map();
    this.trayEls = new Map();
    this.scoreEls = new Map();
    this.panelEls = new Map();
    this._destroyed = false;
    this._disconnectInterval = null;
    this._aiTimeout = null;
    this._animQueue = [];
    this._isDrainingQueue = false;
  }

  mount(container) {
    this._destroyed = false;
    this.root = document.createElement('section');
    this.root.className = 'game-screen';

    // Nếu là người quan sát (localPlayerIndex === -1), hiển thị bàn theo góc chuẩn P0 dưới - P1 trên
    const bottomIdx = this.localRole === 'spectator' ? 0 : this.localPlayerIndex;
    const topIdx = getOpponent(bottomIdx);
    const modeLabel = this._buildModeLabel();

    this.root.innerHTML = `
      <div class="game-hud">
        <div class="hud-top-flex">
          <div class="hud-left row-gap">
            <button type="button" id="btn-leave-game" class="btn btn-outline btn-sm">← Rời trận</button>
            <span class="brand-mini-pill">
              <img src="./assets/images/logo.png" alt="Ô Ăn Quan" class="brand-mini-logo" />
              <span>Ô Ăn Quan</span>
            </span>
            <span class="mode-chip" id="game-mode-chip">${modeLabel}</span>
          </div>

          <div id="turn-banner" class="turn-banner hud-turn">Chuẩn bị ván đấu...</div>

          <div class="hud-right row-gap">
            <button type="button" id="btn-game-tutorial" class="btn btn-outline btn-sm">📖 Luật chơi</button>
            <button type="button" id="btn-game-sound" class="btn btn-outline btn-sm">🔔 Âm thanh</button>
          </div>
        </div>

        <div class="player-panel hud-p-top" data-player-panel="${topIdx}">
          <div class="player-meta">
            <div class="player-name-row">
              <span class="turn-dot"></span>
              <span data-player-name="${topIdx}">Đối thủ</span>
            </div>
            <span class="player-sub" data-player-sub="${topIdx}">Đang sẵn sàng</span>
          </div>
          <div class="player-tray" data-player-tray="${topIdx}">
            <div class="tray-score" data-player-score="${topIdx}">0</div>
            <div class="tray-detail" data-player-detail="${topIdx}">0 dân<br/>0 quan</div>
          </div>
        </div>

        <div class="player-panel hud-p-bottom" data-player-panel="${bottomIdx}">
          <div class="player-meta">
            <div class="player-name-row">
              <span class="turn-dot"></span>
              <span data-player-name="${bottomIdx}">Bạn</span>
            </div>
            <span class="player-sub" data-player-sub="${bottomIdx}">Phần sân dưới</span>
          </div>
          <div class="player-tray" data-player-tray="${bottomIdx}">
            <div class="tray-score" data-player-score="${bottomIdx}">0</div>
            <div class="tray-detail" data-player-detail="${bottomIdx}">0 dân<br/>0 quan</div>
          </div>
        </div>
      </div>

      <div id="mp-disconnect-banner" class="disconnect-banner hidden"></div>

      <div class="board-stage">
        <div class="wooden-board" id="wooden-board">
          <div class="board-grid" id="board-grid"></div>
          <div class="animation-overlay" id="animation-overlay"></div>
          <div class="hand-indicator hidden" id="hand-indicator"></div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.animationManager.attach(this.root.querySelector('#animation-overlay'));
    this._buildBoardGrid();
    this._bindGlobalControls();
    this.renderFullState(this.engine.getState());
    this._scheduleTurnSideEffects();
  }

  _difficultyLabel(diff) {
    if (diff === AI_DIFFICULTY.EASY) return 'Dễ';
    if (diff === AI_DIFFICULTY.HARD) return 'Khó';
    return 'Bình thường';
  }

  _buildModeLabel() {
    if (this.mode === 'single') {
      return `🤖 Máy (${this._difficultyLabel(this.difficulty)})`;
    }
    const maxSpec = this.roomManager?.maxSpectators ?? 0;
    const specCount = this.roomManager?.getSpectatorCount?.() ?? 0;
    const specTag = maxSpec > 0 ? ` • 👁️ ${specCount}/${maxSpec}` : '';

    if (this.localRole === 'spectator') {
      const rolePrefix = this.isHostReferee ? '⚖️ Trọng tài' : '👁️ Quan sát';
      return `${rolePrefix} • ${this.roomCode || ''}${specTag}`;
    }
    return `🌿 Phòng ${this.roomCode || ''}${specTag}`;
  }

  updateRoomBadge() {
    const chip = this.root?.querySelector('#game-mode-chip');
    if (chip) chip.textContent = this._buildModeLabel();
  }

  /**
   * Xây dựng 12 ô tuần hoàn trên lưới CSS theo góc nhìn người chơi cục bộ.
   */
  _buildBoardGrid() {
    const grid = this.root.querySelector('#board-grid');
    grid.innerHTML = '';
    this.cellEls.clear();

    // Khi localPlayerIndex === 0: Trái=11, Trên=[10,9,8,7,6], Dưới=[0,1,2,3,4], Phải=5
    // Khi localPlayerIndex === 1: Trái=5,  Trên=[4,3,2,1,0],  Dưới=[6,7,8,9,10], Phải=11
    const isFlipped = this.localPlayerIndex === 1;
    const leftQuan = isFlipped ? 5 : 11;
    const rightQuan = isFlipped ? 11 : 5;
    const topRow = isFlipped ? [4, 3, 2, 1, 0] : [10, 9, 8, 7, 6];
    const bottomRow = isFlipped ? [6, 7, 8, 9, 10] : [0, 1, 2, 3, 4];

    const createCellEl = (idx, gridCol, gridRow, extraClass = '') => {
      const cell = document.createElement('div');
      cell.className = `cell-bowl ${extraClass}`.trim();
      cell.dataset.cellIndex = String(idx);
      cell.style.gridColumn = String(gridCol);
      cell.style.gridRow = gridRow;

      cell.innerHTML = `
        <span class="cell-count-badge" data-badge="${idx}">0</span>
        <div class="stones-cluster" data-cluster="${idx}"></div>
      `;

      cell.addEventListener('click', (e) => {
        e.stopPropagation();
        this._handleCellClick(idx);
      });

      grid.appendChild(cell);
      this.cellEls.set(idx, cell);
    };

    createCellEl(leftQuan, 1, '1 / span 2', 'cell-bowl--quan cell-bowl--quan-left');
    topRow.forEach((idx, i) => createCellEl(idx, i + 2, '1', 'cell-bowl--opponent'));
    bottomRow.forEach((idx, i) => createCellEl(idx, i + 2, '2', 'cell-bowl--mine'));
    createCellEl(rightQuan, 7, '1 / span 2', 'cell-bowl--quan cell-bowl--quan-right');

    for (const pIdx of [0, 1]) {
      this.trayEls.set(pIdx, this.root.querySelector(`[data-player-tray="${pIdx}"]`));
      this.scoreEls.set(pIdx, this.root.querySelector(`[data-player-score="${pIdx}"]`));
      this.panelEls.set(pIdx, this.root.querySelector(`[data-player-panel="${pIdx}"]`));
    }
  }

  _bindGlobalControls() {
    this.root.addEventListener('click', () => this._clearSelection());

    this.root.querySelector('#btn-leave-game').addEventListener('click', () => {
      this.audio.playClick();
      this.onExit();
    });

    this.root.querySelector('#btn-game-sound').addEventListener('click', () => {
      this.audio.playClick();
      this.onOpenSoundModal();
    });

    this.root.querySelector('#btn-game-tutorial').addEventListener('click', () => {
      this.audio.playClick();
      this.onOpenTutorial();
    });
  }

  renderFullState(state) {
    if (this._destroyed || !this.root) return;

    for (const cell of state.cells) {
      this._renderCellVisual(cell.index, cell);
    }

    for (const p of state.players) {
      const nameEl = this.root.querySelector(`[data-player-name="${p.index}"]`);
      const detailEl = this.root.querySelector(`[data-player-detail="${p.index}"]`);
      const subEl = this.root.querySelector(`[data-player-sub="${p.index}"]`);
      const scoreEl = this.scoreEls.get(p.index);

      if (nameEl) nameEl.textContent = p.name;
      if (scoreEl) scoreEl.textContent = String(Scoring.getRawScore(p));
      if (detailEl) {
        detailEl.innerHTML = `${p.capturedDan} dân<br/>${p.capturedQuan} quan`;
      }
      if (subEl) {
        let prefix;
        if (this.localRole === 'spectator') {
          prefix = p.index === 0 ? 'Người chơi 1 (Dưới)' : 'Người chơi 2 (Trên)';
        } else {
          prefix = p.index === this.localPlayerIndex ? 'Sân của bạn' : 'Sân đối thủ';
        }
        subEl.textContent = p.debt > 0 ? `${prefix} • Đang nợ ${p.debt} dân` : prefix;
      }
    }

    this._updateTurnHighlight(state.currentTurn, state);
  }

  _updateTurnHighlight(turnIndex, state = this.engine.getState()) {
    if (!this.root) return;
    for (const pIdx of [0, 1]) {
      const panel = this.panelEls.get(pIdx);
      panel?.classList.toggle('active-turn', state.status === GAME_STATUS.PLAYING && turnIndex === pIdx);
    }

    const banner = this.root.querySelector('#turn-banner');
    if (state.status === GAME_STATUS.ENDED) {
      banner.textContent = 'Ván chơi đã kết thúc!';
    } else if (this.localRole === 'spectator') {
      const activeName = state.players[turnIndex]?.name || 'Người chơi';
      banner.textContent = `👁️ Lượt của ${activeName}`;
    } else if (turnIndex === this.localPlayerIndex) {
      banner.textContent = '👉 Lượt bạn! Chọn ô';
    } else {
      const oppName = state.players[turnIndex]?.name || 'Đối thủ';
      banner.textContent = this.mode === 'single' ? `🤔 ${oppName} đang nghĩ...` : `⏳ Chờ ${oppName}...`;
    }

    // Cập nhật khả năng click vào các ô (người quan sát không bao giờ được click ô)
    const canInteract =
      this.localRole === 'player' &&
      state.status === GAME_STATUS.PLAYING &&
      turnIndex === this.localPlayerIndex &&
      !this.animationManager.isAnimating;

    for (const [idx, el] of this.cellEls.entries()) {
      const cell = state.cells[idx];
      const selectable = canInteract && cell.owner === this.localPlayerIndex && cell.dan > 0;
      el.classList.toggle('cell-bowl--selectable', selectable);
    }
  }

  _renderCellVisual(cellIndex, cellData) {
    const el = this.cellEls.get(cellIndex);
    if (!el) return;

    const badge = el.querySelector(`[data-badge="${cellIndex}"]`);
    const cluster = el.querySelector(`[data-cluster="${cellIndex}"]`);

    if (badge) {
      if (isQuanCell(cellIndex) && cellData.quan) {
        badge.textContent = cellData.dan > 0 ? `Quan + ${cellData.dan}` : 'Quan';
      } else {
        badge.textContent = String(cellData.dan);
      }
    }

    if (!cluster) return;
    cluster.innerHTML = '';

    if (cellData.quan) {
      const quanEl = document.createElement('div');
      quanEl.className = 'quan-stone';
      quanEl.title = 'Quân Quan (10 điểm)';
      cluster.appendChild(quanEl);
    }

    const visualDan = Math.min(cellData.dan, 14);
    for (let i = 0; i < visualDan; i++) {
      const pebble = document.createElement('div');
      pebble.className = `pebble stone-variant-${(cellIndex + i) % 4}`;
      cluster.appendChild(pebble);
    }
  }

  _handleCellClick(cellIndex) {
    if (this.localRole !== 'player') return;
    if (this.animationManager.isAnimating || this.engine.isLocked()) return;
    const state = this.engine.getState();
    if (state.status !== GAME_STATUS.PLAYING) return;
    if (state.currentTurn !== this.localPlayerIndex) return;

    const cell = state.cells[cellIndex];
    if (cell.owner !== this.localPlayerIndex || cell.dan <= 0) return;

    this.audio.unlock();
    this.audio.playClick();

    if (this.selectedCell === cellIndex) {
      this._clearSelection();
      return;
    }

    this._clearSelection();
    this.selectedCell = cellIndex;
    const cellEl = this.cellEls.get(cellIndex);
    cellEl.classList.add('cell-bowl--selected');

    const picker = document.createElement('div');
    picker.className = 'direction-picker';
    picker.innerHTML = `
      <button type="button" class="dir-btn" data-dir="${DIRECTIONS.LEFT}">← Trái</button>
      <button type="button" class="dir-btn" data-dir="${DIRECTIONS.RIGHT}">Phải →</button>
    `;

    picker.querySelectorAll('.dir-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const dir = btn.dataset.dir;
        this._clearSelection();
        this._commitLocalMove(cellIndex, dir);
      });
    });

    cellEl.appendChild(picker);
  }

  _clearSelection() {
    if (this.selectedCell !== null) {
      const oldEl = this.cellEls.get(this.selectedCell);
      oldEl?.classList.remove('cell-bowl--selected');
      oldEl?.querySelector('.direction-picker')?.remove();
      this.selectedCell = null;
    }
  }

  async _commitLocalMove(cellIndex, direction) {
    if (this.animationManager.isAnimating || this.engine.isLocked()) return;
    const prevState = this.engine.getState().clone();

    const validation = MoveValidator.validateMove(prevState, this.localPlayerIndex, cellIndex, direction);
    if (!validation.valid) return;

    let outcome;
    if (this.mode === 'multi') {
      outcome = this.roomManager.sendLocalMove(cellIndex, direction);
    } else {
      outcome = this.engine.executeMove(this.localPlayerIndex, cellIndex, direction);
    }

    if (!outcome.ok) return;
    await this._animateOutcome(prevState, outcome);
  }

  async handleRemoteMoveOutcome(prevState, outcome) {
    if (this._destroyed) return;
    this._clearSelection();
    await this._enqueueAnimation(prevState, outcome);
  }

  async _animateOutcome(prevState, outcome) {
    await this._enqueueAnimation(prevState, outcome);
  }

  /**
   * Hàng đợi animation tuần tự: đảm bảo hai nước đi (hoặc gói tin multiplayer liên tiếp)
   * không bao giờ chồng chéo hoặc cắt ngang chuyển động đang diễn ra.
   */
  async _enqueueAnimation(prevState, outcome) {
    this._animQueue.push({ prevState, outcome });
    if (this._isDrainingQueue) return;

    this._isDrainingQueue = true;
    this.engine.setLocked(true);

    try {
      while (this._animQueue.length > 0 && !this._destroyed) {
        const { prevState: stepPrev, outcome: stepOutcome } = this._animQueue.shift();
        this._updateTurnHighlight(stepPrev.currentTurn, stepPrev);

        const banner = this.root?.querySelector('#turn-banner');
        const handEl = this.root?.querySelector('#hand-indicator');

        await this.animationManager.playMoveSequence({
          events: stepOutcome.events,
          initialVisualState: stepPrev,
          finalState: stepOutcome.nextState,
          cellEls: this.cellEls,
          trayEls: this.trayEls,
          scoreEls: this.scoreEls,
          onVisualCellUpdate: (idx, cellData) => this._renderCellVisual(idx, cellData),
          onHandChange: ({ active, count, position }) => {
            if (!handEl) return;
            if (!active || count <= 0 || !position) {
              handEl.classList.add('hidden');
              return;
            }
            handEl.textContent = `Cầm ${count} quân`;
            handEl.style.left = `${position.x}px`;
            handEl.style.top = `${position.y}px`;
            handEl.classList.remove('hidden');
          },
          onStatusBanner: (text) => {
            if (banner) banner.textContent = text;
          },
          onTurnHighlight: (nextTurn) => {
            this._updateTurnHighlight(nextTurn, stepOutcome.nextState);
          }
        });

        if (this._destroyed) return;
        this.renderFullState(stepOutcome.nextState);

        if (stepOutcome.nextState.status === GAME_STATUS.ENDED && stepOutcome.result) {
          this._animQueue = [];
          this.onGameOver(stepOutcome.result);
          return;
        }
      }
    } finally {
      this._isDrainingQueue = false;
      if (!this._destroyed) {
        this.engine.setLocked(false);
        this.renderFullState(this.engine.getState());
        this._scheduleTurnSideEffects();
      }
    }
  }

  _scheduleTurnSideEffects() {
    if (this._destroyed) return;
    const state = this.engine.getState();
    if (this.mode === 'single' && state.status === GAME_STATUS.PLAYING && state.currentTurn === 1) {
      // Cho máy nghỉ nhẹ 420ms rồi mới tính toán và đi để người chơi dễ theo dõi
      this._aiTimeout = setTimeout(() => {
        if (this._destroyed) return;
        const curr = this.engine.getState();
        if (curr.status !== GAME_STATUS.PLAYING || curr.currentTurn !== 1) return;

        const move = this.aiEngine.chooseMove(curr, 1);
        if (!move) return;
        const prev = curr.clone();
        const outcome = this.engine.executeMove(1, move.cellIndex, move.direction);
        if (outcome.ok) {
          this._animateOutcome(prev, outcome);
        }
      }, 420);
    }
  }

  showDisconnectBanner(graceSeconds) {
    const banner = this.root?.querySelector('#mp-disconnect-banner');
    if (!banner) return;
    this.clearDisconnectBanner();

    let remaining = graceSeconds;
    const updateText = () => {
      banner.textContent = `⚠️ Đối thủ tạm mất kết nối. Đang chờ kết nối lại (${remaining}s)...`;
    };
    banner.classList.remove('hidden');
    updateText();

    this._disconnectInterval = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        this.clearDisconnectBanner();
        return;
      }
      updateText();
    }, 1000);
  }

  clearDisconnectBanner() {
    if (this._disconnectInterval) {
      clearInterval(this._disconnectInterval);
      this._disconnectInterval = null;
    }
    const banner = this.root?.querySelector('#mp-disconnect-banner');
    banner?.classList.add('hidden');
  }

  destroy() {
    this._destroyed = true;
    this._animQueue = [];
    this._isDrainingQueue = false;
    if (this._aiTimeout) {
      clearTimeout(this._aiTimeout);
      this._aiTimeout = null;
    }
    this.clearDisconnectBanner();
    this.animationManager.cancel();
    this.root?.remove();
    this.root = null;
    this.cellEls.clear();
    this.trayEls.clear();
    this.scoreEls.clear();
    this.panelEls.clear();
  }
}
