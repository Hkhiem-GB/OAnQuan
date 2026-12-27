import { AI_DIFFICULTY } from '../ai/AIEngine.js';

/**
 * Màn hình Trang chủ mang không khí sân trường tuổi thơ Việt Nam.
 */
export class HomeScreen {
  constructor({ storage, audio, onStartSingle, onOpenMultiplayer, onOpenTutorial, onOpenSoundModal, showToast }) {
    this.storage = storage;
    this.audio = audio;
    this.onStartSingle = onStartSingle;
    this.onOpenMultiplayer = onOpenMultiplayer;
    this.onOpenTutorial = onOpenTutorial;
    this.onOpenSoundModal = onOpenSoundModal;
    this.showToast = showToast;
    this.root = null;
    this.selectedDifficulty = AI_DIFFICULTY.NORMAL;
    this.selectedStarter = 'player';
  }

  mount(container) {
    const savedName = this.storage.getPlayerName();
    this.root = document.createElement('section');
    this.root.className = 'home-screen';

    this.root.innerHTML = `
      <div class="schoolyard-corner" aria-hidden="true"></div>
      <div class="leaf-layer" aria-hidden="true">
        <div class="floating-leaf" style="left: 8%"></div>
        <div class="floating-leaf"></div>
        <div class="floating-leaf"></div>
        <div class="floating-leaf"></div>
      </div>

      <div class="paper-card home-card">
        <div class="home-brand">
          <div class="home-logo-row">
            <img src="./assets/images/logo.png" alt="Logo Ô Ăn Quan" class="home-logo" />
            <div class="home-brand-text">
              <span class="home-badge">🌿 Trò chơi dân gian Việt Nam</span>
              <h1 class="display-title home-title">Ô ĂN QUAN</h1>
            </div>
          </div>
          <p class="home-slogan">“Một chút tuổi thơ, một cuộc vui bất tận.”</p>
          <p class="home-desc">
            Trò chơi dân gian quen thuộc ngày nào. Giờ đây, bạn có thể chơi lại cùng bạn bè dù ở bất cứ đâu.
          </p>
        </div>

        <div class="home-actions">
          <div class="name-box">
            <label for="home-player-name" class="field-label">Tên gọi của bạn</label>
            <input
              id="home-player-name"
              type="text"
              class="text-input"
              maxlength="24"
              placeholder="Ví dụ: Tí Sún, Bé Na..."
              value="${this._escapeAttr(savedName)}"
            />
          </div>

          <div class="main-cta-group">
            <button type="button" id="btn-play-ai" class="btn btn-primary">
              CHƠI VỚI MÁY
            </button>
            <button type="button" id="btn-play-friends" class="btn btn-secondary">
              CHƠI CÙNG BẠN BÈ
            </button>
          </div>

          <div class="home-sub-actions">
            <button type="button" id="btn-tutorial" class="btn btn-outline btn-sm">
              📖 Hướng dẫn luật chơi
            </button>
            <button type="button" id="btn-sound-settings" class="btn btn-outline btn-sm">
              🔔 Cài đặt âm thanh
            </button>
          </div>
        </div>
      </div>

      <!-- Khung cấu hình chơi với máy -->
      <div id="ai-setup-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="ai-setup-title">
        <div class="modal-card paper-card">
          <div class="modal-header">
            <h2 id="ai-setup-title" class="display-title">Chơi với máy</h2>
            <button type="button" class="icon-btn" id="close-ai-modal" aria-label="Đóng">✕</button>
          </div>
          <div class="modal-body stack-md">
            <div>
              <label for="ai-player-name" class="field-label">Tên người chơi</label>
              <input id="ai-player-name" type="text" class="text-input" maxlength="24" placeholder="Nhập tên của bạn" />
            </div>

            <div>
              <span class="field-label">Độ khó của máy</span>
              <div class="choice-pills" data-group="difficulty">
                <button type="button" class="choice-pill" data-value="easy">Dễ</button>
                <button type="button" class="choice-pill active" data-value="normal">Bình thường</button>
                <button type="button" class="choice-pill" data-value="hard">Khó</button>
              </div>
            </div>

            <div>
              <span class="field-label">Người đi trước</span>
              <div class="choice-pills" data-group="starter">
                <button type="button" class="choice-pill active" data-value="player">Tôi đi trước</button>
                <button type="button" class="choice-pill" data-value="ai">Máy đi trước</button>
                <button type="button" class="choice-pill" data-value="random">Ngẫu nhiên</button>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-outline btn-sm" id="cancel-ai-modal">Hủy</button>
            <button type="button" class="btn btn-primary" id="confirm-ai-start">Bắt đầu chơi</button>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.root);
    this._bindEvents();
  }

  _bindEvents() {
    const nameInput = this.root.querySelector('#home-player-name');
    const aiModal = this.root.querySelector('#ai-setup-modal');
    const aiNameInput = this.root.querySelector('#ai-player-name');

    const syncName = (raw) => {
      const clean = this.storage.savePlayerName(raw);
      return clean;
    };

    nameInput.addEventListener('input', () => {
      syncName(nameInput.value);
    });
    nameInput.addEventListener('change', () => {
      syncName(nameInput.value);
    });

    this.root.querySelector('#btn-play-ai').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      const currentName = nameInput.value.trim() || this.storage.getPlayerName() || 'Bạn';
      aiNameInput.value = currentName;
      aiModal.classList.remove('hidden');
    });

    const closeModal = () => aiModal.classList.add('hidden');
    this.root.querySelector('#close-ai-modal').addEventListener('click', closeModal);
    this.root.querySelector('#cancel-ai-modal').addEventListener('click', closeModal);

    this.root.querySelectorAll('.choice-pills[data-group="difficulty"] .choice-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this.root.querySelectorAll('.choice-pills[data-group="difficulty"] .choice-pill')
          .forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedDifficulty = btn.dataset.value;
      });
    });

    this.root.querySelectorAll('.choice-pills[data-group="starter"] .choice-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this.root.querySelectorAll('.choice-pills[data-group="starter"] .choice-pill')
          .forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedStarter = btn.dataset.value;
      });
    });

    this.root.querySelector('#confirm-ai-start').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      const playerName = syncName(aiNameInput.value) || 'Bạn';
      nameInput.value = playerName;
      closeModal();

      let startingPlayer = 0;
      if (this.selectedStarter === 'ai') startingPlayer = 1;
      else if (this.selectedStarter === 'random') startingPlayer = Math.random() < 0.5 ? 0 : 1;

      this.onStartSingle({
        playerName,
        difficulty: this.selectedDifficulty,
        startingPlayer
      });
    });

    this.root.querySelector('#btn-play-friends').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      const name = syncName(nameInput.value) || 'Người chơi';
      this.onOpenMultiplayer(name);
    });

    this.root.querySelector('#btn-tutorial').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.onOpenTutorial();
    });

    this.root.querySelector('#btn-sound-settings').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.onOpenSoundModal();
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
