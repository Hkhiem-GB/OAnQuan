import { SignalingClient } from '../multiplayer/SignalingClient.js';

/**
 * Màn hình Tạo phòng & Tham gia phòng chơi trực tuyến P2P qua WebRTC.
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
          <button type="button" id="btn-create-room" class="btn btn-primary">
            Tạo mã phòng ngay
          </button>

          <div id="created-room-info" class="room-code-box stack-sm hidden">
            <p style="font-weight: 700;">Mã phòng của bạn</p>
            <div id="display-room-code" class="room-code-value">------</div>
            <div class="row-gap" style="justify-content: center;">
              <button type="button" id="btn-copy-code" class="btn btn-wood btn-sm">Sao chép mã</button>
              <button type="button" id="btn-share-invite" class="btn btn-secondary btn-sm">Chia sẻ lời mời</button>
            </div>
            <div style="margin-top: 0.4rem;">
              <span id="host-wait-status" class="room-status-pill">⏳ Đang chờ bạn chơi tham gia...</span>
            </div>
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
          <button type="button" id="btn-join-room" class="btn btn-secondary">
            Kết nối vào phòng
          </button>
          <div id="join-status-box" class="room-status-pill hidden" style="align-self: flex-start;"></div>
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

  _bindEvents() {
    const nameInput = this.root.querySelector('#room-player-name');
    const createPanel = this.root.querySelector('#tab-create-panel');
    const joinPanel = this.root.querySelector('#tab-join-panel');
    const errorEl = this.root.querySelector('#room-error-text');
    const createdInfo = this.root.querySelector('#created-room-info');
    const codeDisplay = this.root.querySelector('#display-room-code');
    const hostWaitStatus = this.root.querySelector('#host-wait-status');
    const joinStatusBox = this.root.querySelector('#join-status-box');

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

    // Chuyển tiếp callback hiển thị trạng thái kết nối
    this.roomManager.callbacks.onRoomCreated = ({ code }) => {
      createdInfo.classList.remove('hidden');
      codeDisplay.textContent = code;
      hostWaitStatus.textContent = '⏳ Đang chờ bạn chơi tham gia...';
    };

    this.roomManager.callbacks.onPartnerJoined = ({ opponentName }) => {
      hostWaitStatus.textContent = `🤝 ${opponentName} đã vào phòng! Đang kết nối P2P...`;
    };

    this.roomManager.callbacks.onRoomJoined = ({ opponentName }) => {
      joinStatusBox.classList.remove('hidden');
      joinStatusBox.textContent = `🤝 Đã gặp ${opponentName}! Đang thiết lập kết nối P2P...`;
    };

    this.roomManager.callbacks.onError = ({ message }) => {
      showError(message);
      joinStatusBox.classList.add('hidden');
    };

    this.root.querySelector('#btn-create-room').addEventListener('click', async () => {
      this.audio.unlock();
      this.audio.playClick();
      clearError();

      const playerName = this.storage.savePlayerName(nameInput.value) || 'Chủ phòng';
      nameInput.value = playerName;
      const sigUrl = this._applyNetworkConfig();

      try {
        await this.roomManager.createRoom(playerName, sigUrl);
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

      const playerName = this.storage.savePlayerName(nameInput.value) || 'Bạn chơi';
      nameInput.value = playerName;
      const sigUrl = this._applyNetworkConfig();

      joinStatusBox.classList.remove('hidden');
      joinStatusBox.textContent = '⏳ Đang tìm phòng...';

      try {
        await this.roomManager.joinRoom(code, playerName, sigUrl);
      } catch (err) {
        joinStatusBox.classList.add('hidden');
        showError(err.message);
      }
    });
  }

  _escapeAttr(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  destroy() {
    this.root?.remove();
    this.root = null;
  }
}
