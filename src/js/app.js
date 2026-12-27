import { GameEngine } from './core/GameEngine.js';
import { AIEngine } from './ai/AIEngine.js';
import { RoomManager } from './multiplayer/RoomManager.js';
import { AnimationManager } from './animation/AnimationManager.js';
import { AudioManager } from './audio/AudioManager.js';
import { StorageManager } from './storage/StorageManager.js';
import { HomeScreen } from './ui/HomeScreen.js';
import { RoomScreen } from './ui/RoomScreen.js';
import { GameScreen } from './ui/GameScreen.js';
import { ResultScreen } from './ui/ResultScreen.js';
import { TutorialScreen } from './ui/TutorialScreen.js';
import { OrientationManager } from './ui/OrientationManager.js';

/**
 * Điểm điều phối chính của ứng dụng Ô Ăn Quan Online.
 */
class OAnQuanApp {
  constructor() {
    this.container = document.getElementById('screen-container');
    this.toastContainer = document.getElementById('toast-container');

    // Khởi tạo Global Orientation Guard trước khi hiển thị bất kỳ màn hình nào
    this.orientationManager = new OrientationManager({
      overlayEl: document.getElementById('orientation-guard')
    });
    this.orientationManager.start();

    this.engine = new GameEngine();
    this.aiEngine = new AIEngine();
    this.audio = new AudioManager();
    this.animationManager = new AnimationManager({ audio: this.audio });

    this.roomManager = new RoomManager({
      engine: this.engine,
      callbacks: {
        onMatchStart: ({ localPlayerIndex, localRole, isHostReferee }) =>
          this._enterMultiplayerGame(localPlayerIndex, localRole, isHostReferee),
        onRemoteMove: ({ prevState, outcome }) => {
          if (this.currentScreen instanceof GameScreen) {
            this.currentScreen.handleRemoteMoveOutcome(prevState, outcome);
          }
        },
        onRoomStateChanged: () => {
          if (this.currentScreen instanceof GameScreen) {
            this.currentScreen.updateRoomBadge();
          }
        },
        onStateResynced: ({ state }) => {
          if (this.currentScreen instanceof GameScreen) {
            this.currentScreen.renderFullState(state);
          }
          this.showToast('Đã đồng bộ lại bàn chơi.');
        },
        onPeerDisconnected: ({ graceSeconds }) => {
          if (this.currentScreen instanceof GameScreen) {
            this.currentScreen.showDisconnectBanner(graceSeconds);
          }
        },
        onPeerReconnected: () => {
          if (this.currentScreen instanceof GameScreen) {
            this.currentScreen.clearDisconnectBanner();
          }
          this.showToast('Đối thủ đã kết nối lại!');
        },
        onPeerLeft: ({ message }) => {
          this.showToast(message || 'Đối thủ đã rời phòng.');
          this._cleanupMatchAndGoHome();
        },
        onRoomClosed: () => {
          if (this.activeSession?.mode === 'multi') {
            this.showToast('Phòng chơi đã đóng.');
            this._cleanupMatchAndGoHome();
          }
        }
      }
    });

    this.currentScreen = null;
    this.activeSession = null;
    this._lastSyncedState = null;

    this._setupSoundModal();
    this._bootInitialScreen();
  }

  _bootInitialScreen() {
    const params = new URLSearchParams(window.location.search);
    const inviteRoom = params.get('room');
    if (inviteRoom) {
      this.showRoomScreen(inviteRoom.toUpperCase());
    } else {
      this.showHome();
    }
  }

  _mountScreen(screen) {
    if (this.currentScreen?.destroy) {
      this.currentScreen.destroy();
    }
    this.container.innerHTML = '';
    this.currentScreen = screen;
    screen.mount(this.container);
  }

  _setupSoundModal() {
    const modal = document.getElementById('sound-modal');
    const sfxToggle = document.getElementById('setting-sfx-toggle');
    const bgmToggle = document.getElementById('setting-bgm-toggle');
    const volSlider = document.getElementById('setting-volume');

    const closeModal = () => modal.classList.add('hidden');
    document.getElementById('close-sound-modal').addEventListener('click', closeModal);
    document.getElementById('done-sound-modal').addEventListener('click', closeModal);

    sfxToggle.addEventListener('change', () => {
      this.audio.unlock();
      this.audio.setSoundEnabled(sfxToggle.checked);
    });
    bgmToggle.addEventListener('change', () => {
      this.audio.unlock();
      this.audio.setBgmEnabled(bgmToggle.checked);
    });
    volSlider.addEventListener('input', () => {
      this.audio.setVolume(Number(volSlider.value) / 100);
    });
  }

  openSoundModal() {
    document.getElementById('sound-modal').classList.remove('hidden');
  }

  showToast(message) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    this.toastContainer.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  showHome() {
    const screen = new HomeScreen({
      storage: StorageManager,
      audio: this.audio,
      onStartSingle: (cfg) => this.startSinglePlayerGame(cfg),
      onOpenMultiplayer: () => this.showRoomScreen(''),
      onOpenTutorial: () => this.showTutorial(() => this.showHome()),
      onOpenSoundModal: () => this.openSoundModal(),
      showToast: (m) => this.showToast(m)
    });
    this._mountScreen(screen);
  }

  showRoomScreen(initialRoomCode = '') {
    const screen = new RoomScreen({
      storage: StorageManager,
      audio: this.audio,
      roomManager: this.roomManager,
      initialRoomCode,
      onBack: () => {
        this.roomManager.leaveRoom();
        this.showHome();
      },
      showToast: (m) => this.showToast(m)
    });
    this._mountScreen(screen);
  }

  showTutorial(onBackFn) {
    const screen = new TutorialScreen({
      audio: this.audio,
      onBack: () => {
        if (this.activeSession) {
          // Nếu mở hướng dẫn khi đang dở ván, dựng lại bàn chơi hiện tại
          this._reopenActiveGameScreen();
        } else {
          onBackFn();
        }
      }
    });
    this._mountScreen(screen);
  }

  startSinglePlayerGame({ playerName, difficulty, startingPlayer }) {
    this.orientationManager.tryLockLandscape();
    this.aiEngine.setDifficulty(difficulty);
    this.engine.startNewGame({
      player0Name: playerName,
      player1Name: `Máy (${difficulty === 'easy' ? 'Dễ' : difficulty === 'hard' ? 'Khó' : 'Thường'})`,
      startingPlayer
    });

    this.activeSession = {
      mode: 'single',
      playerName,
      difficulty,
      startingPlayer,
      localPlayerIndex: 0,
      localRole: 'player',
      isHostReferee: false
    };

    this._reopenActiveGameScreen();
  }

  _enterMultiplayerGame(localPlayerIndex, localRole = 'player', isHostReferee = false) {
    this.orientationManager.tryLockLandscape();
    this.activeSession = {
      mode: 'multi',
      localPlayerIndex,
      localRole,
      isHostReferee,
      roomCode: this.roomManager.roomCode
    };
    this._lastSyncedState = this.engine.getState().clone();
    this._reopenActiveGameScreen();
  }

  _reopenActiveGameScreen() {
    if (!this.activeSession) {
      this.showHome();
      return;
    }

    const screen = new GameScreen({
      mode: this.activeSession.mode,
      difficulty: this.activeSession.difficulty,
      localPlayerIndex: this.activeSession.localPlayerIndex,
      localRole: this.activeSession.localRole || 'player',
      isHostReferee: Boolean(this.activeSession.isHostReferee),
      roomCode: this.activeSession.roomCode,
      engine: this.engine,
      aiEngine: this.aiEngine,
      roomManager: this.roomManager,
      animationManager: this.animationManager,
      audio: this.audio,
      onGameOver: (result) => this.showResult(result),
      onOpenSoundModal: () => this.openSoundModal(),
      onOpenTutorial: () => this.showTutorial(() => this._reopenActiveGameScreen()),
      onExit: () => this._cleanupMatchAndGoHome()
    });
    this._mountScreen(screen);
  }

  showResult(result) {
    const mode = this.activeSession?.mode || 'single';
    const localPlayerIndex = this.activeSession?.localPlayerIndex ?? 0;
    const localRole = this.activeSession?.localRole || 'player';
    const isHostReferee = Boolean(this.activeSession?.isHostReferee);

    const screen = new ResultScreen({
      result,
      localPlayerIndex,
      localRole,
      isHostReferee,
      mode,
      audio: this.audio,
      onRematch: () => {
        if (mode === 'single') {
          this.startSinglePlayerGame({
            playerName: this.activeSession.playerName,
            difficulty: this.activeSession.difficulty,
            startingPlayer: this.activeSession.startingPlayer
          });
        } else if (isHostReferee) {
          this.roomManager._startMatchAsHost();
        } else {
          this.roomManager.requestRematch();
        }
      },
      onHome: () => this._cleanupMatchAndGoHome()
    });
    this._mountScreen(screen);
  }

  /**
   * Tuân thủ nguyên tắc dữ liệu: kết thúc hoặc rời trận sẽ xóa sạch trạng thái, lịch sử nước đi,
   * ngắt WebRTC và đóng phòng tạm thời.
   */
  _cleanupMatchAndGoHome() {
    this.animationManager.cancel();
    if (this.activeSession?.mode === 'multi') {
      this.roomManager.leaveRoom();
    } else {
      this.engine.reset();
    }
    this.activeSession = null;
    this._lastSyncedState = null;

    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    this.showHome();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new OAnQuanApp();
});
