/**
 * Màn hình Tạo phòng & Tham gia phòng chơi trực tuyến (hỗ trợ Wi-Fi và mạng dữ liệu di động 4G/5G tự động).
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

    this.root = document.createElement('section');
    this.root.className = 'room-screen';

    this.root.innerHTML = `
      <div class="paper-card room-card">
        <div class="room-header-bar">
          <div class="row-gap">
            <button type="button" id="room-back-btn" class="btn btn-outline btn-sm">← Quay lại</button>
            <h1 class="display-title room-title">Phòng chơi trực tuyến</h1>
          </div>

          <div class="room-header-right">
            <div class="tab-bar">
              <button type="button" class="tab-btn ${this.activeTab === 'create' ? 'active' : ''}" data-tab="create">
                Tạo phòng
              </button>
              <button type="button" class="tab-btn ${this.activeTab === 'join' ? 'active' : ''}" data-tab="join">
                Tham gia
              </button>
            </div>
          </div>
        </div>

        <!-- Khu vực Tạo phòng -->
        <div id="tab-create-panel" class="${this.activeTab === 'create' ? '' : 'hidden'}">
          <div id="create-config-box" class="room-two-col">
            <div class="room-col stack-sm">
              <div>
                <label for="room-player-name-create" class="field-label">Tên của bạn</label>
                <input
                  id="room-player-name-create"
                  type="text"
                  class="text-input room-name-sync"
                  maxlength="24"
                  placeholder="Nhập tên hiển thị"
                  value="${this._escapeAttr(savedName)}"
                />
              </div>

              <div>
                <span class="field-label">Vai trò chủ phòng</span>
                <div class="choice-pills choice-pills--2" data-group="host-role">
                  <button type="button" class="choice-pill active" data-value="player">🎮 Chơi trực tiếp</button>
                  <button type="button" class="choice-pill" data-value="spectator">⚖️ Trọng tài</button>
                </div>
              </div>
            </div>

            <div class="room-col stack-sm">
              <div>
                <span class="field-label">Số người quan sát tối đa</span>
                <div class="spectator-count-pills" data-group="max-spectators">
                  <button type="button" class="choice-pill active" data-value="0">Không</button>
                  <button type="button" class="choice-pill" data-value="1">1</button>
                  <button type="button" class="choice-pill" data-value="2">2</button>
                  <button type="button" class="choice-pill" data-value="3">3</button>
                  <button type="button" class="choice-pill" data-value="4">4</button>
                  <button type="button" class="choice-pill" data-value="5">5</button>
                </div>
              </div>

              <button type="button" id="btn-create-room" class="btn btn-primary" style="margin-top: auto;">
                Tạo mã phòng ngay
              </button>
            </div>
          </div>

          <div id="created-room-info" class="room-two-col hidden">
            <div class="room-code-box stack-sm">
              <p class="room-code-label">Mã phòng của bạn</p>
              <div id="display-room-code" class="room-code-value">------</div>
              <div class="row-gap" style="justify-content: center;">
                <button type="button" id="btn-copy-code" class="btn btn-wood btn-sm">Sao chép mã</button>
                <button type="button" id="btn-share-invite" class="btn btn-secondary btn-sm">Chia sẻ lời mời</button>
              </div>
            </div>

            <div class="room-col stack-sm">
              <span id="host-wait-status" class="room-status-pill">⏳ Đang chờ người chơi tham gia...</span>
              <div id="host-lobby-roster" class="lobby-roster"></div>
              <button type="button" id="btn-leave-created-room" class="btn btn-outline btn-sm" style="align-self: flex-start;">
                Hủy phòng
              </button>
            </div>
          </div>
        </div>

        <!-- Khu vực Tham gia phòng -->
        <div id="tab-join-panel" class="${this.activeTab === 'join' ? '' : 'hidden'}">
          <div class="room-two-col">
            <div class="room-col stack-sm">
              <div>
                <label for="room-player-name-join" class="field-label">Tên của bạn</label>
                <input
                  id="room-player-name-join"
                  type="text"
                  class="text-input room-name-sync"
                  maxlength="24"
                  placeholder="Nhập tên hiển thị"
                  value="${this._escapeAttr(savedName)}"
                />
              </div>

              <div>
                <label for="join-room-code" class="field-label">Mã phòng (6 ký tự)</label>
                <input
                  id="join-room-code"
                  type="text"
                  class="text-input join-code-input"
                  maxlength="8"
                  placeholder="Ví dụ: AB3K7P"
                  value="${this._escapeAttr(this.initialRoomCode)}"
                />
              </div>
            </div>

            <div class="room-col stack-sm">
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

              <div id="join-status-box" class="room-status-pill hidden"></div>
              <div id="join-lobby-roster" class="lobby-roster hidden"></div>
            </div>
          </div>
        </div>

        <p id="room-error-text" class="disconnect-banner hidden"></p>
      </div>
    `;

    container.appendChild(this.root);
    this._bindEvents();
  }

  _renderRoster(targetEl, roomInfo) {
    if (!targetEl || !roomInfo) return;
    const playersText = roomInfo.players.length > 0
      ? roomInfo.players.map((p) => this._escapeHtml(p.name)).join(' vs ')
      : 'Chưa có người chơi';

    const specList = roomInfo.spectators.length > 0
      ? roomInfo.spectators.map((s) => this._escapeHtml(s.name)).join(', ')
      : 'Chưa có';

    const refereeLine = roomInfo.hostRole === 'spectator'
      ? `<div><strong>⚖️ Trọng tài:</strong> ${this._escapeHtml(roomInfo.hostName)}</div>`
      : '';

    const specLine = roomInfo.maxSpectators > 0
      ? `<div><strong>👁️ Quan sát (${roomInfo.spectators.length}/${roomInfo.maxSpectators}):</strong> ${specList}</div>`
      : '';

    targetEl.innerHTML = `
      ${refereeLine}
      <div><strong>🎮 Người chơi (${roomInfo.players.length}/2):</strong> ${playersText}</div>
      ${specLine}
    `;
    targetEl.classList.remove('hidden');
  }

  _bindEvents() {
    const nameInputs = this.root.querySelectorAll('.room-name-sync');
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

    const getSyncedName = () => {
      const activeInput = this.activeTab === 'create'
        ? this.root.querySelector('#room-player-name-create')
        : this.root.querySelector('#room-player-name-join');
      return activeInput?.value || '';
    };

    nameInputs.forEach((inp) => {
      inp.addEventListener('input', () => {
        this.storage.savePlayerName(inp.value);
        nameInputs.forEach((other) => {
          if (other !== inp) other.value = inp.value;
        });
      });
    });

    const leaveAndBack = () => {
      this.audio.playClick();
      this.roomManager.leaveRoom();
      this.onBack();
    };
    this.root.querySelector('#room-back-btn').addEventListener('click', leaveAndBack);
    this.root.querySelector('#btn-leave-created-room').addEventListener('click', leaveAndBack);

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

    this.root.querySelectorAll('[data-group="host-role"] .choice-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this.root.querySelectorAll('[data-group="host-role"] .choice-pill')
          .forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedHostRole = btn.dataset.value;

        if (this.selectedHostRole === 'spectator' && this.selectedMaxSpectators === 0) {
          this._setMaxSpectatorsPill(1);
        }
      });
    });

    this.root.querySelectorAll('[data-group="max-spectators"] .choice-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this._setMaxSpectatorsPill(Number(btn.dataset.value));
      });
    });

    this.root.querySelectorAll('[data-group="join-role"] .choice-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this._setJoinRolePill(btn.dataset.value);
      });
    });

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
        hostWaitStatus.textContent = '🤝 Đủ 2 người chơi! Đang kết nối bắt đầu ván...';
      }
    };

    this.roomManager.callbacks.onPartnerJoined = ({ peer, roomInfo }) => {
      if (peer.role === 'spectator') {
        hostWaitStatus.textContent = `👁️ ${peer.name} đã vào xem. Đang chờ đủ người chơi...`;
      } else if (roomInfo?.players?.length >= 2) {
        hostWaitStatus.textContent = '🤝 Đủ 2 người chơi! Đang thiết lập kết nối...';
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
            ? '🤝 Đã đủ 2 người chơi! Đang kết nối...'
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
      const playerName = this.storage.savePlayerName(getSyncedName()) || defaultName;
      nameInputs.forEach((inp) => { inp.value = playerName; });

      try {
        await this.roomManager.createRoom(playerName, null, {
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
      const playerName = this.storage.savePlayerName(getSyncedName()) || fallback;
      nameInputs.forEach((inp) => { inp.value = playerName; });

      joinStatusBox.classList.remove('hidden');
      joinStatusBox.textContent = '⏳ Đang tìm phòng...';

      try {
        await this.roomManager.joinRoom(code, playerName, null, {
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
