import { SignalingClient } from '../multiplayer/SignalingClient.js';

/**
 * Màn hình Tạo phòng & Tham gia phòng chơi trực tuyến P2P qua WebRTC.
 * Hỗ trợ cấu hình số người quan sát (0..5), vai trò Trọng tài (chỉ quan sát) và vào xem trực tiếp.
 */
export class RoomScreen {
  constructor({ storage, audio, roomManager, initialRoomCode = '', onBack, showToast }) {
    this.storage = storage;
    this.audio = audio;
    this.roomManager = roomManager;
    this.initialRoomCode = initialRoomCode;
    this.onBack = onBack;
    this.showToast = showToast;
    this.root = null;
    this.activeTab = initialRoomCode ? 'join' : 'create';

    this.selectedMaxSpectators = 0;
    this.selectedHostRole = 'player';
    this.selectedJoinRole = 'player';
  }

  mount(container) {
    const savedName = this.storage.getPlayerName() || '';
    const defaultSig = SignalingClient.resolveDefaultUrl();

    this.root = document.createElement('section');
    this.root.className = 'room-screen';

    this.root.innerHTML = `
      <div class="paper-card room-card stack-md">
        <div class="row-gap" style="justify-content: space-between;">
          <button type="button" id="room-back-btn" class="btn btn-outline btn-sm">← Quay lại</button>
          <span class="mode-chip">🌿 Chơi cùng bạn bè</span>
        </div>

        <h1 class="display-title" style="font-size: 1.85rem;">Phòng chơi trực tuyến</h1>

        <div class="tab-bar">
          <button type="button" class="tab-btn ${this.activeTab === 'create' ? 'active' : ''}" data-tab="create">
            Tạo phòng mới
          </button>
          <button type="button" class="tab-btn ${this.activeTab === 'join' ? 'active' : ''}" data-tab="join">
            Tham gia phòng
          </button>
        </div>

        <div>
          <label for="room-player-name" class="field-label">Tên của bạn</label>
          <input
            id="room-player-name"
            type="text"
            class="text-input"
            maxlength="24"
            placeholder="Nhập tên hiển thị khi chơi"
            value="${this._escapeAttr(savedName)}"
          />
        </div>

        <!-- Khu vực Tạo phòng -->
        <div id="tab-create-panel" class="stack-md ${this.activeTab === 'create' ? '' : 'hidden'}">
          <div id="create-config-box" class="stack-md">
            <div>
              <span class="field-label">Vai trò của bạn khi tạo phòng</span>
              <div class="choice-pills choice-pills--2" data-group="host-role">
                <button type="button" class="choice-pill active" data-value="player">🎮 Chơi trực tiếp</button>
                <button type="button" class="choice-pill" data-value="spectator">⚖️ Trọng tài (Quan sát)</button>
              </div>
            </div>

            <div>
              <span class="field-label">Số người quan sát tối đa (tùy chọn giải đấu)</span>
              <div class="spectator-count-pills" data-group="max-spectators">
                <button type="button" class="choice-pill active" data-value="0">Không</button>
                <button type="button" class="choice-pill" data-value="1">1</button>
                <button type="button" class="choice-pill" data-value="2">2</button>
                <button type="button" class="choice-pill" data-value="3">3</button>
                <button type="button" class="choice-pill" data-value="4">4</button>
                <button type="button" class="choice-pill" data-value="5">5</button>
              </div>
            </div>

            <button type="button" id="btn-create-room" class="btn btn-primary">
              Tạo mã phòng ngay
            </button>
          </div>

          <div id="created-room-info" class="room-code-box stack-sm hidden">
            <p style="font-weight: 700;">Mã phòng của bạn</p>
            <div id="display-room-code" class="room-code-value">------</div>
            <div class="row-gap" style="justify-content: center;">
              <button type="button" id="btn-copy-code" class="btn btn-wood btn-sm">Sao chép mã</button>
              <button type="button" id="btn-share-invite" class="btn btn-secondary btn-sm">Chia sẻ lời mời</button>
            </div>
            <div style="margin-top: 0.35rem;">
              <span id="host-wait-status" class="room-status-pill">⏳ Đang chờ người chơi tham gia...</span>
            </div>
            <div id="host-lobby-roster" class="lobby-roster"></div>
          </div>
        </div>

        <!-- Khu vực Tham gia phòng -->
        <div id="tab-join-panel" class="stack-md ${this.activeTab === 'join' ? '' : 'hidden'}">
          <div>
            <label for="join-room-code" class="field-label">Nhập mã phòng (6 ký tự)</label>
            <input
              id="join-room-code"
              type="text"
              class="text-input"
              maxlength="8"
              placeholder="Ví dụ: AB3K7P"
              style="text-transform: uppercase; letter-spacing: 0.14em; font-size: 1.15rem;"
              value="${this._escapeAttr(this.initialRoomCode)}"
            />
          </div>

          <div>
            <span class="field-label">Tham gia với tư cách</span>
            <div class="choice-pills choice-pills--2" data-group="join-role">
              <button type="button" class="choice-pill active" data-value="player">🎮 Người chơi</button>
              <button type="button" class="choice-pill" data-value="spectator">👁️ Người quan sát</button>
            </div>
          </div>

          <button type="button" id="btn-join-room" class="btn btn-secondary">
            Kết nối vào phòng
          </button>

          <div id="join-status-box" class="room-status-pill hidden" style="align-self: flex-start;"></div>
          <div id="join-lobby-roster" class="lobby-roster hidden"></div>
        </div>

        <p id="room-error-text" class="disconnect-banner hidden"></p>

        <!-- Cấu hình nâng cao cho môi trường mạng riêng / TURN -->
        <details class="advanced-net">
          <summary>Cấu hình máy chủ Signaling &amp; TURN (tùy chọn)</summary>
          <div class="stack-sm" style="margin-top: 0.75rem;">
            <div>
              <label for="cfg-signaling-url" class="field-label">Địa chỉ WebSocket Signaling</label>
              <input id="cfg-signaling-url" type="text" class="text-input" value="${this._escapeAttr(defaultSig)}" />
            </div>
            <div>
              <label for="cfg-turn-url" class="field-label">TURN Server URL (nếu mạng chặn P2P)</label>
              <input id="cfg-turn-url" type="text" class="text-input" placeholder="turn:turn.example.com:3478" />
            </div>
            <div class="row-gap">
              <input id="cfg-turn-user" type="text" class="text-input" placeholder="TURN Username" style="flex:1;" />
              <input id="cfg-turn-pass" type="password" class="text-input" placeholder="TURN Credential" style="flex:1;" />
            </div>
          </div>
        </details>
      </div>
    `;

    container.appendChild(this.root);
    this._bindEvents();
  }

  _applyNetworkConfig() {
    const sigUrl = this.root.querySelector('#cfg-signaling-url').value.trim();
    const turnUrl = this.root.querySelector('#cfg-turn-url').value.trim();
    const turnUser = this.root.querySelector('#cfg-turn-user').value.trim();
    const turnPass = this.root.querySelector('#cfg-turn-pass').value.trim();

    window.OAN_QUAN_CONFIG = window.OAN_QUAN_CONFIG || {};
    if (sigUrl) window.OAN_QUAN_CONFIG.signalingUrl = sigUrl;

    const iceServers = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' }
    ];
    if (turnUrl) {
      const turnEntry = { urls: turnUrl };
      if (turnUser) turnEntry.username = turnUser;
      if (turnPass) turnEntry.credential = turnPass;
      iceServers.push(turnEntry);
    }
    window.OAN_QUAN_CONFIG.iceServers = iceServers;
    return sigUrl || null;
  }

  _renderRoster(targetEl, roomInfo) {
    if (!targetEl || !roomInfo) return;
    const playersText = roomInfo.players.length > 0
      ? roomInfo.players.map((p) => this._escapeHtml(p.name)).join(' vs ')
      : 'Chưa có người chơi nào';

    const specList = roomInfo.spectators.length > 0
      ? roomInfo.spectators.map((s) => this._escapeHtml(s.name)).join(', ')
      : 'Chưa có';

    const refereeLine = roomInfo.hostRole === 'spectator'
      ? `<div><strong>⚖️ Trọng tài (Chủ phòng):</strong> ${this._escapeHtml(roomInfo.hostName)}</div>`
      : '';

    const specLine = roomInfo.maxSpectators > 0
      ? `<div><strong>👁️ Người quan sát (${roomInfo.spectators.length}/${roomInfo.maxSpectators}):</strong> ${specList}</div>`
      : '';

    targetEl.innerHTML = `
      ${refereeLine}
      <div><strong>🎮 Người chơi (${roomInfo.players.length}/2):</strong> ${playersText}</div>
      ${specLine}
    `;
    targetEl.classList.remove('hidden');
  }

  _bindEvents() {
    const nameInput = this.root.querySelector('#room-player-name');
    const createPanel = this.root.querySelector('#tab-create-panel');
    const createConfigBox = this.root.querySelector('#create-config-box');
    const joinPanel = this.root.querySelector('#tab-join-panel');
    const errorEl = this.root.querySelector('#room-error-text');
    const createdInfo = this.root.querySelector('#created-room-info');
    const codeDisplay = this.root.querySelector('#display-room-code');
    const hostWaitStatus = this.root.querySelector('#host-wait-status');
    const hostRosterEl = this.root.querySelector('#host-lobby-roster');
    const joinStatusBox = this.root.querySelector('#join-status-box');
    const joinRosterEl = this.root.querySelector('#join-lobby-roster');

    const showError = (msg) => {
      errorEl.textContent = msg;
      errorEl.classList.remove('hidden');
    };
    const clearError = () => errorEl.classList.add('hidden');

    nameInput.addEventListener('input', () => {
      this.storage.savePlayerName(nameInput.value);
    });

    this.root.querySelector('#room-back-btn').addEventListener('click', () => {
      this.audio.playClick();
      this.roomManager.leaveRoom();
      this.onBack();
    });

    this.root.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        clearError();
        this.activeTab = btn.dataset.tab;
        this.root.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        createPanel.classList.toggle('hidden', this.activeTab !== 'create');
        joinPanel.classList.toggle('hidden', this.activeTab !== 'join');
      });
    });

    // Chọn vai trò chủ phòng
    this.root.querySelectorAll('[data-group="host-role"] .choice-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this.root.querySelectorAll('[data-group="host-role"] .choice-pill')
          .forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedHostRole = btn.dataset.value;

        // Nếu chọn Trọng tài (Quan sát) mà đang để 0 người quan sát thì tự gợi ý tối thiểu 1
        if (this.selectedHostRole === 'spectator' && this.selectedMaxSpectators === 0) {
          this._setMaxSpectatorsPill(1);
        }
      });
    });

    // Chọn số người quan sát tối đa (0..5)
    this.root.querySelectorAll('[data-group="max-spectators"] .choice-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this._setMaxSpectatorsPill(Number(btn.dataset.value));
      });
    });

    // Chọn vai trò khi tham gia phòng
    this.root.querySelectorAll('[data-group="join-role"] .choice-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this._setJoinRolePill(btn.dataset.value);
      });
    });

    // Callbacks từ RoomManager
    this.roomManager.callbacks.onRoomCreated = ({ code, roomInfo }) => {
      createConfigBox.classList.add('hidden');
      createdInfo.classList.remove('hidden');
      codeDisplay.textContent = code;
      hostWaitStatus.textContent =
        roomInfo?.hostRole === 'spectator'
          ? '⚖️ Đang chờ 2 người chơi tham gia...'
          : '⏳ Đang chờ người chơi thứ hai tham gia...';
      this._renderRoster(hostRosterEl, roomInfo);
    };

    this.roomManager.callbacks.onRoomStateChanged = ({ roomInfo }) => {
      if (!roomInfo) return;
      this._renderRoster(hostRosterEl, roomInfo);
      this._renderRoster(joinRosterEl, roomInfo);
      if (roomInfo.players.length === 2) {
        hostWaitStatus.textContent = '🤝 Đủ 2 người chơi! Đang kết nối P2P bắt đầu ván...';
      }
    };

    this.roomManager.callbacks.onPartnerJoined = ({ peer, roomInfo }) => {
      if (peer.role === 'spectator') {
        hostWaitStatus.textContent = `👁️ ${peer.name} đã vào xem. Đang chờ đủ người chơi...`;
      } else if (roomInfo?.players?.length >= 2) {
        hostWaitStatus.textContent = `🤝 Đủ 2 người chơi! Đang thiết lập kết nối P2P...`;
      } else {
        hostWaitStatus.textContent = `🎮 ${peer.name} đã vào sân! Đang chờ người chơi thứ hai...`;
      }
      this._renderRoster(hostRosterEl, roomInfo);
    };

    this.roomManager.callbacks.onRoomJoined = ({ role, roomInfo }) => {
      joinStatusBox.classList.remove('hidden');
      joinStatusBox.textContent =
        role === 'spectator'
          ? '👁️ Đã vào phòng quan sát! Đang đồng bộ bàn chơi...'
          : roomInfo?.players?.length === 2
            ? '🤝 Đã đủ 2 người chơi! Đang kết nối P2P...'
            : '⏳ Đã vào phòng! Đang chờ người chơi thứ hai...';
      this._renderRoster(joinRosterEl, roomInfo);
    };

    this.roomManager.callbacks.onError = ({ code, message }) => {
      showError(message);
      joinStatusBox.classList.add('hidden');
      if (code === 'PLAYER_SLOTS_FULL_CAN_SPECTATE') {
        this._setJoinRolePill('spectator');
      }
    };

    this.root.querySelector('#btn-create-room').addEventListener('click', async () => {
      this.audio.unlock();
      this.audio.playClick();
      clearError();

      const defaultName = this.selectedHostRole === 'spectator' ? 'Trọng tài' : 'Chủ phòng';
      const playerName = this.storage.savePlayerName(nameInput.value) || defaultName;
      nameInput.value = playerName;
      const sigUrl = this._applyNetworkConfig();

      try {
        await this.roomManager.createRoom(playerName, sigUrl, {
          maxSpectators: this.selectedMaxSpectators,
          hostRole: this.selectedHostRole
        });
      } catch (err) {
        showError(err.message);
      }
    });

    this.root.querySelector('#btn-copy-code').addEventListener('click', async () => {
      this.audio.playClick();
      const code = codeDisplay.textContent.trim();
      try {
        await navigator.clipboard.writeText(code);
        this.showToast(`Đã sao chép mã phòng ${code}`);
      } catch {
        this.showToast(`Mã phòng: ${code}`);
      }
    });

    this.root.querySelector('#btn-share-invite').addEventListener('click', async () => {
      this.audio.playClick();
      const code = codeDisplay.textContent.trim();
      const url = new URL(window.location.href);
      url.searchParams.set('room', code);
      const inviteUrl = url.toString();

      if (navigator.share) {
        try {
          await navigator.share({
            title: 'Chơi Ô Ăn Quan cùng mình!',
            text: `Vào phòng Ô Ăn Quan với mã: ${code}`,
            url: inviteUrl
          });
          return;
        } catch {
          // Người dùng hủy share -> fallback copy
        }
      }

      try {
        await navigator.clipboard.writeText(inviteUrl);
        this.showToast('Đã sao chép đường dẫn lời mời!');
      } catch {
        this.showToast(`Gửi mã ${code} cho bạn nhé!`);
      }
    });

    this.root.querySelector('#btn-join-room').addEventListener('click', async () => {
      this.audio.unlock();
      this.audio.playClick();
      clearError();

      const code = this.root.querySelector('#join-room-code').value.trim().toUpperCase();
      if (code.length < 4) {
        showError('Vui lòng nhập mã phòng hợp lệ.');
        return;
      }

      const fallback = this.selectedJoinRole === 'spectator' ? 'Người quan sát' : 'Bạn chơi';
      const playerName = this.storage.savePlayerName(nameInput.value) || fallback;
      nameInput.value = playerName;
      const sigUrl = this._applyNetworkConfig();

      joinStatusBox.classList.remove('hidden');
      joinStatusBox.textContent = '⏳ Đang tìm phòng...';

      try {
        await this.roomManager.joinRoom(code, playerName, sigUrl, {
          role: this.selectedJoinRole
        });
      } catch (err) {
        joinStatusBox.classList.add('hidden');
        showError(err.message);
      }
    });
  }

  _setMaxSpectatorsPill(val) {
    this.selectedMaxSpectators = val;
    this.root.querySelectorAll('[data-group="max-spectators"] .choice-pill').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.value) === val);
    });
  }

  _setJoinRolePill(role) {
    this.selectedJoinRole = role;
    this.root.querySelectorAll('[data-group="join-role"] .choice-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.value === role);
    });
  }

  _escapeAttr(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  _escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  destroy() {
    this.root?.remove();
    this.root = null;
  }
}
