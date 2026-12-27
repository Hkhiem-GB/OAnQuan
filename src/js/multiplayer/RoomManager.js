import { GameEngine } from '../core/GameEngine.js';
import { MoveValidator } from '../core/MoveValidator.js';
import { MSG_TYPES, createMessage, parseMessage } from './MessageProtocol.js';
import { SignalingClient } from './SignalingClient.js';
import { WebRTCManager } from './WebRTCManager.js';

/**
 * Điều phối vòng đời phòng chơi trực tuyến, đồng bộ nước đi qua WebRTC DataChannel,
 * chống trùng gói tin, chống đi sai lượt và dọn sạch dữ liệu khi rời phòng.
 */
export class RoomManager {
  constructor({ engine, signaling = null, rtc = null, callbacks = {} } = {}) {
    this.engine = engine || new GameEngine();
    this.signaling = signaling;
    this.rtc = rtc;
    this.callbacks = callbacks;

    this.playerId = RoomManager._generateTempId();
    this.playerName = 'Người chơi';
    this.opponentName = 'Đối thủ';
    this.roomCode = null;
    this.isHost = false;
    this.localPlayerIndex = 0;

    this.processedSeqs = new Set();
    this.pendingMoveSeq = null;
    this._pingTimer = null;
    this._lastPongAt = 0;
    this._unsubs = [];
    this._rematchVotes = new Set();
    this._status = 'idle'; // 'idle' | 'waiting' | 'connecting' | 'playing' | 'disconnected'
  }

  static _generateTempId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return `p_${Math.random().toString(36).slice(2, 10)}`;
  }

  _emit(name, payload) {
    if (typeof this.callbacks[name] === 'function') {
      this.callbacks[name](payload);
    }
  }

  _bindSignaling() {
    this._clearSignalingListeners();
    const s = this.signaling;
    this._unsubs.push(
      s.on('room_created', (msg) => {
        this.roomCode = msg.code;
        this.isHost = true;
        this.localPlayerIndex = 0;
        this._status = 'waiting';
        this._emit('onRoomCreated', { code: msg.code, playerId: this.playerId });
      }),
      s.on('guest_joined', async (msg) => {
        this.opponentName = msg.guest?.name || 'Bạn chơi';
        this._status = 'connecting';
        this._emit('onPartnerJoined', { opponentName: this.opponentName });
        await this._startWebRTC(true);
      }),
      s.on('room_joined', async (msg) => {
        this.roomCode = msg.code;
        this.isHost = false;
        this.localPlayerIndex = 1;
        this.opponentName = msg.host?.name || 'Chủ phòng';
        this._status = 'connecting';
        this._emit('onRoomJoined', {
          code: msg.code,
          opponentName: this.opponentName
        });
        await this._startWebRTC(false);
      }),
      s.on('signal', async (msg) => {
        if (this.rtc) {
          await this.rtc.handleSignal(msg.data);
        }
      }),
      s.on('peer_disconnected', (msg) => {
        this._emit('onPeerDisconnected', { graceSeconds: msg.graceSeconds || 30 });
      }),
      s.on('peer_reconnected', () => {
        this._emit('onPeerReconnected', {});
      }),
      s.on('peer_left', () => {
        this._emit('onPeerLeft', { message: 'Đối thủ đã rời phòng.' });
        this.cleanup();
      }),
      s.on('room_closed', (msg) => {
        if (this._status !== 'idle') {
          this._emit('onRoomClosed', { reason: msg.reason });
          this.cleanup();
        }
      }),
      s.on('error', (msg) => {
        this._emit('onError', { message: msg.message || 'Có lỗi xảy ra với phòng chơi.' });
      })
    );
  }

  _clearSignalingListeners() {
    for (const unsub of this._unsubs) unsub();
    this._unsubs = [];
  }

  async createRoom(playerName, signalingUrl = null) {
    this.cleanup();
    this.playerName = playerName || 'Chủ phòng';
    this.signaling = this.signaling || new SignalingClient(signalingUrl);
    this._bindSignaling();
    await this.signaling.connect();
    this.signaling.createRoom(this.playerName, this.playerId);
  }

  async joinRoom(code, playerName, signalingUrl = null) {
    this.cleanup();
    this.playerName = playerName || 'Khách';
    this.signaling = this.signaling || new SignalingClient(signalingUrl);
    this._bindSignaling();
    await this.signaling.connect();
    this.signaling.joinRoom(code.trim().toUpperCase(), this.playerName, this.playerId);
  }

  async _startWebRTC(isHost) {
    if (this.rtc) {
      this.rtc.close();
    }
    this.rtc = new WebRTCManager({
      onSignal: (data) => {
        if (this.signaling && this.roomCode) {
          this.signaling.sendSignal(this.roomCode, data);
        }
      },
      onDataMessage: (raw) => this.handleDataMessage(raw),
      onOpen: () => this._handleChannelOpen(),
      onDisconnect: () => {
        this._status = 'disconnected';
        this._emit('onPeerDisconnected', { graceSeconds: 30 });
      },
      onClose: () => {
        if (this._status === 'playing' || this._status === 'connecting') {
          this._emit('onPeerLeft', { message: 'Kết nối P2P với đối thủ đã đóng.' });
          this.cleanup();
        }
      }
    });

    await this.rtc.initConnection({ isHost });
  }

  _handleChannelOpen() {
    this._lastPongAt = Date.now();
    this._startHeartbeat();

    this._sendData(MSG_TYPES.HELLO, {
      playerId: this.playerId,
      playerName: this.playerName,
      roomCode: this.roomCode
    });

    if (this.isHost) {
      const startingPlayer = Math.random() < 0.5 ? 0 : 1;
      this.engine.startNewGame({
        player0Name: this.playerName,
        player1Name: this.opponentName,
        startingPlayer
      });
      this.processedSeqs.clear();
      this._status = 'playing';

      this._sendData(MSG_TYPES.GAME_INIT, {
        startingPlayer,
        hostName: this.playerName,
        guestName: this.opponentName,
        state: this.engine.getState().toJSON(),
        stateHash: this.engine.getState().computeHash()
      });

      this._emit('onMatchStart', {
        localPlayerIndex: this.localPlayerIndex,
        state: this.engine.getState()
      });
    }
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    this._pingTimer = setInterval(() => {
      if (!this.rtc?.isOpen()) return;
      this._sendData(MSG_TYPES.PING, {});
      if (Date.now() - this._lastPongAt > 12000 && this._status === 'playing') {
        this._emit('onPeerDisconnected', { graceSeconds: 20 });
      }
    }, 3000);
  }

  _stopHeartbeat() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  _sendData(type, payload) {
    if (!this.rtc) return false;
    return this.rtc.send(createMessage(type, payload));
  }

  /**
   * Gửi nước đi của người chơi cục bộ (chỉ hợp lệ khi đúng lượt và không khóa).
   */
  sendLocalMove(cellIndex, direction) {
    if (this._status !== 'playing') {
      return { ok: false, reason: 'Trận đấu chưa sẵn sàng.' };
    }

    const state = this.engine.getState();
    if (state.currentTurn !== this.localPlayerIndex) {
      return { ok: false, reason: 'Chưa đến lượt của bạn.' };
    }

    const validation = MoveValidator.validateMove(state, this.localPlayerIndex, cellIndex, direction);
    if (!validation.valid) {
      return { ok: false, reason: validation.reason };
    }

    const outcome = this.engine.executeMove(this.localPlayerIndex, cellIndex, direction);
    if (!outcome.ok) return outcome;

    const seq = outcome.nextState.moveCount;
    this.processedSeqs.add(seq);
    this.pendingMoveSeq = seq;

    this._sendData(MSG_TYPES.MOVE, {
      seq,
      playerId: this.playerId,
      playerIndex: this.localPlayerIndex,
      cellIndex,
      direction,
      stateHash: outcome.stateHash
    });

    return outcome;
  }

  /**
   * Xử lý gói tin nhận từ DataChannel (có chống trùng và kiểm tra tính đồng bộ).
   */
  handleDataMessage(raw) {
    const msg = parseMessage(raw);
    if (!msg) return;

    switch (msg.type) {
      case MSG_TYPES.PING:
        this._lastPongAt = Date.now();
        this._sendData(MSG_TYPES.PONG, {});
        break;

      case MSG_TYPES.PONG:
        this._lastPongAt = Date.now();
        break;

      case MSG_TYPES.HELLO:
        if (msg.playerName) {
          this.opponentName = msg.playerName;
        }
        break;

      case MSG_TYPES.GAME_INIT: {
        if (this.isHost) break;
        this.processedSeqs.clear();
        this.opponentName = msg.hostName || this.opponentName;
        this.engine.loadState(msg.state);
        this._status = 'playing';
        this._emit('onMatchStart', {
          localPlayerIndex: this.localPlayerIndex,
          state: this.engine.getState()
        });
        break;
      }

      case MSG_TYPES.MOVE: {
        // Chống xử lý thông điệp trùng lặp
        if (this.processedSeqs.has(msg.seq)) {
          return;
        }

        const currentState = this.engine.getState();
        // Kiểm tra đúng thứ tự nước đi và đúng lượt của đối phương
        if (msg.seq !== currentState.moveCount + 1) {
          this._sendData(MSG_TYPES.RESYNC_REQUEST, { expectedSeq: currentState.moveCount + 1 });
          return;
        }

        if (msg.playerIndex === this.localPlayerIndex || msg.playerIndex !== currentState.currentTurn) {
          return;
        }

        const prevState = currentState.clone();
        const outcome = this.engine.executeMove(msg.playerIndex, msg.cellIndex, msg.direction, {
          bypassLock: true
        });
        if (!outcome.ok) {
          this._sendData(MSG_TYPES.RESYNC_REQUEST, { reason: outcome.reason });
          return;
        }

        this.processedSeqs.add(msg.seq);
        const hashMatches = outcome.stateHash === msg.stateHash;

        this._sendData(MSG_TYPES.MOVE_ACK, {
          seq: msg.seq,
          accepted: hashMatches,
          stateHash: outcome.stateHash
        });

        if (!hashMatches) {
          this._sendData(MSG_TYPES.RESYNC_REQUEST, { seq: msg.seq });
        }

        this._emit('onRemoteMove', {
          move: {
            playerIndex: msg.playerIndex,
            cellIndex: msg.cellIndex,
            direction: msg.direction
          },
          prevState,
          outcome
        });
        break;
      }

      case MSG_TYPES.MOVE_ACK: {
        if (msg.seq === this.pendingMoveSeq) {
          this.pendingMoveSeq = null;
          if (!msg.accepted && this.isHost) {
            this._sendData(MSG_TYPES.RESYNC_STATE, {
              state: this.engine.getState().toJSON()
            });
          }
        }
        break;
      }

      case MSG_TYPES.RESYNC_REQUEST: {
        if (this.isHost) {
          this._sendData(MSG_TYPES.RESYNC_STATE, {
            state: this.engine.getState().toJSON()
          });
        }
        break;
      }

      case MSG_TYPES.RESYNC_STATE: {
        if (!this.isHost && msg.state) {
          this.engine.loadState(msg.state);
          this._emit('onStateResynced', { state: this.engine.getState() });
        }
        break;
      }

      case MSG_TYPES.REMATCH_REQUEST: {
        this._rematchVotes.add('remote');
        this._emit('onRematchRequested', {});
        this._checkRematchReady();
        break;
      }

      case MSG_TYPES.LEAVE: {
        this._emit('onPeerLeft', { message: 'Đối thủ đã rời phòng.' });
        this.cleanup();
        break;
      }

      default:
        break;
    }
  }

  requestRematch() {
    this._rematchVotes.add('local');
    this._sendData(MSG_TYPES.REMATCH_REQUEST, {});
    this._checkRematchReady();
  }

  _checkRematchReady() {
    if (this._rematchVotes.has('local') && this._rematchVotes.has('remote')) {
      this._rematchVotes.clear();
      if (this.isHost) {
        this._handleChannelOpen();
      }
    }
  }

  /**
   * Rời phòng và xóa sạch toàn bộ dữ liệu ván đấu & kết nối.
   */
  leaveRoom() {
    try {
      this._sendData(MSG_TYPES.LEAVE, { playerId: this.playerId });
    } catch {
      // Bỏ qua nếu kênh đã đóng
    }
    if (this.signaling && this.roomCode) {
      this.signaling.leaveRoom(this.roomCode);
    }
    this.cleanup();
  }

  cleanup() {
    this._stopHeartbeat();
    this._clearSignalingListeners();
    if (this.rtc) {
      this.rtc.close();
      this.rtc = null;
    }
    if (this.signaling) {
      this.signaling.close();
      this.signaling = null;
    }
    this.engine.reset();
    this.processedSeqs.clear();
    this._rematchVotes.clear();
    this.pendingMoveSeq = null;
    this.roomCode = null;
    this._status = 'idle';
  }
}
