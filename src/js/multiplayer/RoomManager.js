import { GameEngine } from '../core/GameEngine.js';
import { MoveValidator } from '../core/MoveValidator.js';
import { MSG_TYPES, createMessage, parseMessage } from './MessageProtocol.js';
import { SignalingClient } from './SignalingClient.js';
import { WebRTCManager } from './WebRTCManager.js';

/**
 * Điều phối vòng đời phòng chơi trực tuyến (2 người chơi + 0..5 người quan sát / trọng tài).
 * Sử dụng mô hình hình sao qua Host để mỗi người tham gia chỉ cần 1 kết nối WebRTC trực tiếp tới Host.
 */
export class RoomManager {
  constructor({ engine, signaling = null, rtc = null, callbacks = {} } = {}) {
    this.engine = engine || new GameEngine();
    this.signaling = signaling;
    this._injectedRtc = rtc; // Giữ tương thích cho unit test mock 1-1
    this.callbacks = callbacks;

    this.playerId = RoomManager._generateTempId();
    this.playerName = 'Người chơi';
    this.opponentName = 'Đối thủ';
    this.roomCode = null;
    this.isHost = false;
    this.hostRole = 'player';      // 'player' | 'spectator' (Trọng tài)
    this.localRole = 'player';     // 'player' | 'spectator'
    this.localPlayerIndex = 0;     // 0 | 1 | -1 (nếu là người quan sát)
    this.maxSpectators = 0;
    this.roomInfo = null;

    this.peers = new Map();        // peerId -> { id, name, role, playerIndex, rtc, transport, open, lastPongAt, fallbackTimer }
    this.hostPeerId = null;
    this.iceServers = null;

    this.processedSeqs = new Set();
    this.pendingMoveSeq = null;
    this._pingTimer = null;
    this._unsubs = [];
    this._rematchVotes = new Set();
    this._status = 'idle'; // 'idle' | 'waiting' | 'connecting' | 'playing' | 'disconnected'

    // Hỗ trợ inject rtc trực tiếp trong unit test
    if (rtc) {
      this.peers.set('mock-peer', {
        id: 'mock-peer',
        name: 'Đối thủ',
        role: 'player',
        playerIndex: 1,
        rtc,
        open: true,
        lastPongAt: Date.now()
      });
    }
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

  getSpectatorCount() {
    if (this.roomInfo?.spectators) {
      return this.roomInfo.spectators.length;
    }
    let count = 0;
    for (const p of this.peers.values()) {
      if (p.role === 'spectator') count++;
    }
    return count;
  }

  _bindSignaling() {
    this._clearSignalingListeners();
    const s = this.signaling;
    this._unsubs.push(
      s.on('room_created', (msg) => {
        this.roomCode = msg.code;
        this.isHost = true;
        this.hostRole = msg.hostRole === 'spectator' ? 'spectator' : 'player';
        this.localRole = this.hostRole;
        this.localPlayerIndex = this.hostRole === 'player' ? 0 : -1;
        this.maxSpectators = msg.maxSpectators ?? 0;
        this.roomInfo = msg.roomInfo || null;
        this._status = 'waiting';
        this._emit('onRoomCreated', {
          code: msg.code,
          playerId: this.playerId,
          hostRole: this.hostRole,
          maxSpectators: this.maxSpectators,
          roomInfo: this.roomInfo
        });
      }),
      s.on('room_state', (msg) => {
        this.roomInfo = msg.roomInfo || this.roomInfo;
        this._emit('onRoomStateChanged', { roomInfo: this.roomInfo });
      }),
      s.on('peer_joined', async (msg) => {
        if (!this.isHost || !msg.peer) return;
        this.roomInfo = msg.roomInfo || this.roomInfo;
        if (msg.peer.role === 'player' && this.hostRole === 'player') {
          this.opponentName = msg.peer.name || 'Bạn chơi';
        }
        this._emit('onPartnerJoined', {
          peer: msg.peer,
          opponentName: msg.peer.name,
          roomInfo: this.roomInfo
        });
        await this._connectToPeerAsHost(msg.peer);
      }),
      s.on('room_joined', async (msg) => {
        this.roomCode = msg.code;
        this.isHost = false;
        this.localRole = msg.role === 'spectator' ? 'spectator' : 'player';
        this.localPlayerIndex = Number.isInteger(msg.playerIndex)
          ? msg.playerIndex
          : (this.localRole === 'spectator' ? -1 : 1);
        this.maxSpectators = msg.maxSpectators ?? 0;
        this.hostRole = msg.host?.role || 'player';
        this.hostPeerId = msg.host?.id || 'host';
        this.opponentName = msg.host?.name || 'Chủ phòng';
        this.roomInfo = msg.roomInfo || null;
        this._status = 'connecting';

        this._emit('onRoomJoined', {
          code: msg.code,
          role: this.localRole,
          playerIndex: this.localPlayerIndex,
          opponentName: this.opponentName,
          roomInfo: this.roomInfo
        });
        await this._connectToHostAsClient(this.hostPeerId);
      }),
      s.on('signal', async (msg) => {
        const fromId = msg.from || this.hostPeerId || 'mock-peer';
        const peerEntry = this.peers.get(fromId);
        if (peerEntry?.rtc && peerEntry.transport !== 'relay') {
          await peerEntry.rtc.handleSignal(msg.data);
        }
      }),
      s.on('relay_data', (msg) => {
        const fromId = msg.from || this.hostPeerId;
        const peerEntry = this.peers.get(fromId);
        if (!peerEntry) return;
        if (peerEntry.transport !== 'relay') {
          this._switchPeerToRelay(peerEntry, false);
        }
        this.handleDataMessage(msg.payload, fromId);
      }),
      s.on('peer_disconnected', (msg) => {
        const member = this.roomInfo?.spectators?.find((sp) => sp.id === msg.playerId);
        if (member) return; // Người quan sát rớt mạng không gián đoạn trận
        this._emit('onPeerDisconnected', { graceSeconds: msg.graceSeconds || 30 });
      }),
      s.on('peer_reconnected', () => {
        this._emit('onPeerReconnected', {});
      }),
      s.on('peer_left', (msg) => {
        if (msg.role === 'spectator') {
          this._removePeer(msg.playerId);
          this._emit('onRoomStateChanged', { roomInfo: this.roomInfo });
          return;
        }
        if (this._status === 'waiting') {
          this._removePeer(msg.playerId);
          this._emit('onRoomStateChanged', { roomInfo: this.roomInfo });
          return;
        }
        this._emit('onPeerLeft', { message: 'Một người chơi đã rời phòng.' });
        this.cleanup();
      }),
      s.on('room_closed', (msg) => {
        if (this._status !== 'idle') {
          this._emit('onRoomClosed', { reason: msg.reason });
          this.cleanup();
        }
      }),
      s.on('error', (msg) => {
        this._emit('onError', {
          code: msg.code,
          message: msg.message || 'Có lỗi xảy ra với phòng chơi.'
        });
      })
    );
  }

  _clearSignalingListeners() {
    for (const unsub of this._unsubs) unsub();
    this._unsubs = [];
  }

  async createRoom(playerName, signalingUrl = null, { maxSpectators = 0, hostRole = 'player' } = {}) {
    this.cleanup();
    this.playerName = playerName || 'Chủ phòng';
    this.signaling = this.signaling || new SignalingClient(signalingUrl);
    this._bindSignaling();
    await this.signaling.connect();
    this.iceServers = (await this.signaling.fetchIceServers?.()) || null;
    this.signaling.createRoom(this.playerName, this.playerId, { maxSpectators, hostRole });
  }

  async joinRoom(code, playerName, signalingUrl = null, { role = 'player' } = {}) {
    this.cleanup();
    this.playerName = playerName || (role === 'spectator' ? 'Người quan sát' : 'Khách');
    this.signaling = this.signaling || new SignalingClient(signalingUrl);
    this._bindSignaling();
    await this.signaling.connect();
    this.iceServers = (await this.signaling.fetchIceServers?.()) || null;
    this.signaling.joinRoom(code.trim().toUpperCase(), this.playerName, this.playerId, { role });
  }

  async _connectToPeerAsHost(peer) {
    this._removePeer(peer.id);
    const entry = {
      id: peer.id,
      name: peer.name,
      role: peer.role,
      playerIndex: peer.playerIndex,
      rtc: null,
      transport: 'webrtc',
      open: false,
      lastPongAt: Date.now(),
      fallbackTimer: null
    };

    entry.fallbackTimer = setTimeout(() => {
      if (!entry.open && this.peers.has(peer.id)) {
        this._switchPeerToRelay(entry, true);
      }
    }, 5000);

    entry.rtc = new WebRTCManager({
      iceServers: this.iceServers,
      onSignal: (data) => {
        if (this.signaling && this.roomCode) {
          this.signaling.sendSignal(this.roomCode, data, peer.id);
        }
      },
      onDataMessage: (raw) => this.handleDataMessage(raw, peer.id),
      onOpen: () => {
        if (entry.fallbackTimer) {
          clearTimeout(entry.fallbackTimer);
          entry.fallbackTimer = null;
        }
        entry.transport = 'webrtc';
        this._handleHostPeerOpen(entry);
      },
      onDisconnect: () => {
        if (entry.transport === 'relay') return;
        if (entry.role === 'player' && this._status === 'playing') {
          this._emit('onPeerDisconnected', { graceSeconds: 30 });
        }
      },
      onClose: () => {
        if (entry.transport === 'relay') return;
        const wasPlayingPlayer = entry.role === 'player' && this._status === 'playing';
        this._removePeer(peer.id);
        if (wasPlayingPlayer) {
          this._emit('onPeerLeft', { message: `Kết nối với ${entry.name} đã đóng.` });
          this.cleanup();
        }
      }
    });

    this.peers.set(peer.id, entry);
    try {
      await entry.rtc.initConnection({ isHost: true });
    } catch {
      this._switchPeerToRelay(entry, true);
    }
  }

  async _connectToHostAsClient(hostId) {
    this._removePeer(hostId);
    const entry = {
      id: hostId,
      name: this.opponentName,
      role: 'host',
      playerIndex: -1,
      rtc: null,
      transport: 'webrtc',
      open: false,
      lastPongAt: Date.now(),
      fallbackTimer: null
    };

    entry.fallbackTimer = setTimeout(() => {
      if (!entry.open && this.peers.has(hostId)) {
        this._switchPeerToRelay(entry, true);
      }
    }, 5000);

    entry.rtc = new WebRTCManager({
      iceServers: this.iceServers,
      onSignal: (data) => {
        if (this.signaling && this.roomCode) {
          this.signaling.sendSignal(this.roomCode, data, hostId);
        }
      },
      onDataMessage: (raw) => this.handleDataMessage(raw, hostId),
      onOpen: () => {
        if (entry.fallbackTimer) {
          clearTimeout(entry.fallbackTimer);
          entry.fallbackTimer = null;
        }
        entry.transport = 'webrtc';
        entry.open = true;
        entry.lastPongAt = Date.now();
        this._startHeartbeat();
        this._sendToPeer(entry, MSG_TYPES.HELLO, {
          playerId: this.playerId,
          playerName: this.playerName,
          role: this.localRole,
          roomCode: this.roomCode
        });
      },
      onDisconnect: () => {
        if (entry.transport === 'relay') return;
        if (this._status === 'playing') {
          this._status = 'disconnected';
          this._emit('onPeerDisconnected', { graceSeconds: 30 });
        }
      },
      onClose: () => {
        if (entry.transport === 'relay') return;
        if (this._status === 'playing' || this._status === 'connecting') {
          this._emit('onPeerLeft', { message: 'Kết nối với chủ phòng đã đóng.' });
          this.cleanup();
        }
      }
    });

    this.peers.set(hostId, entry);
    try {
      await entry.rtc.initConnection({ isHost: false });
    } catch {
      this._switchPeerToRelay(entry, true);
    }
  }

  /**
   * Tự động chuyển sang kênh chuyển tiếp WebSocket khi mạng di động (4G/5G) chặn P2P trực tiếp.
   */
  _switchPeerToRelay(entry, triggerOpen = true) {
    if (!entry || entry.transport === 'relay') return;
    if (entry.fallbackTimer) {
      clearTimeout(entry.fallbackTimer);
      entry.fallbackTimer = null;
    }
    entry.transport = 'relay';
    entry.rtc?.close();
    entry.rtc = null;
    entry.open = true;
    entry.lastPongAt = Date.now();

    if (!triggerOpen) return;
    if (this.isHost) {
      this._handleHostPeerOpen(entry);
    } else {
      this._startHeartbeat();
      this._sendToPeer(entry, MSG_TYPES.HELLO, {
        playerId: this.playerId,
        playerName: this.playerName,
        role: this.localRole,
        roomCode: this.roomCode
      });
    }
  }

  _removePeer(peerId) {
    const existing = this.peers.get(peerId);
    if (existing) {
      if (existing.fallbackTimer) {
        clearTimeout(existing.fallbackTimer);
        existing.fallbackTimer = null;
      }
      existing.rtc?.close();
      this.peers.delete(peerId);
    }
  }

  _areBothPlayersReady() {
    let openPlayers = this.hostRole === 'player' ? 1 : 0;
    for (const p of this.peers.values()) {
      if (p.role === 'player' && p.open) openPlayers++;
    }
    return openPlayers === 2;
  }

  _getPlayerNames() {
    let p0 = 'Người chơi 1';
    let p1 = 'Người chơi 2';

    if (this.hostRole === 'player') {
      p0 = this.playerName;
    }
    for (const p of this.peers.values()) {
      if (p.role === 'player') {
        if (p.playerIndex === 0) p0 = p.name;
        else if (p.playerIndex === 1) p1 = p.name;
      }
    }
    return { p0, p1 };
  }

  _handleHostPeerOpen(entry) {
    entry.open = true;
    entry.lastPongAt = Date.now();
    this._startHeartbeat();

    this._sendToPeer(entry, MSG_TYPES.HELLO, {
      playerId: this.playerId,
      playerName: this.playerName,
      role: this.localRole,
      roomCode: this.roomCode
    });

    // Nếu trận đấu đã đang diễn ra và người vừa vào là người quan sát -> gửi ngay trạng thái hiện tại
    if (this._status === 'playing' && entry.role === 'spectator') {
      this._sendToPeer(entry, MSG_TYPES.SPECTATOR_SYNC, {
        assignedPlayerIndex: -1,
        state: this.engine.getState().toJSON(),
        stateHash: this.engine.getState().computeHash(),
        roomInfo: this.roomInfo
      });
      return;
    }

    // Nếu đủ 2 người chơi đã kết nối DataChannel -> bắt đầu trận mới
    if (this._status !== 'playing' && this._areBothPlayersReady()) {
      this._startMatchAsHost();
    }
  }

  _startMatchAsHost() {
    const startingPlayer = Math.random() < 0.5 ? 0 : 1;
    const { p0, p1 } = this._getPlayerNames();

    this.engine.startNewGame({
      player0Name: p0,
      player1Name: p1,
      startingPlayer
    });
    this.processedSeqs.clear();
    this._status = 'playing';

    const stateJSON = this.engine.getState().toJSON();
    const stateHash = this.engine.getState().computeHash();

    for (const peer of this.peers.values()) {
      if (!peer.open) continue;
      this._sendToPeer(peer, MSG_TYPES.GAME_INIT, {
        startingPlayer,
        assignedPlayerIndex: peer.role === 'player' ? peer.playerIndex : -1,
        hostName: this.playerName,
        hostRole: this.hostRole,
        state: stateJSON,
        stateHash,
        roomInfo: this.roomInfo
      });
    }

    this._emit('onMatchStart', {
      localPlayerIndex: this.localPlayerIndex,
      localRole: this.localRole,
      isHostReferee: this.hostRole === 'spectator',
      roomInfo: this.roomInfo,
      state: this.engine.getState()
    });
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    this._pingTimer = setInterval(() => {
      for (const peer of this.peers.values()) {
        if (!this._isPeerReady(peer)) continue;
        this._sendToPeer(peer, MSG_TYPES.PING, {});
        if (peer.role === 'player' && Date.now() - peer.lastPongAt > 12000 && this._status === 'playing') {
          this._emit('onPeerDisconnected', { graceSeconds: 20 });
        }
      }
    }, 3000);
  }

  _isPeerReady(peer) {
    if (!peer) return false;
    if (peer.transport === 'relay') {
      return Boolean(peer.open && this.signaling?.connected);
    }
    return Boolean(peer.rtc?.isOpen());
  }

  _stopHeartbeat() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  _sendSerializedToPeer(peer, serialized) {
    if (!peer) return false;
    if (peer.transport === 'relay') {
      if (this.signaling?.connected && this.roomCode) {
        this.signaling.sendRelayData(this.roomCode, peer.id, serialized);
        return true;
      }
      return false;
    }
    if (peer.rtc?.isOpen()) {
      return peer.rtc.send(serialized);
    }
    return false;
  }

  _sendToPeer(peer, type, payload) {
    return this._sendSerializedToPeer(peer, createMessage(type, payload));
  }

  _broadcastData(type, payload, excludePeerId = null) {
    const serialized = createMessage(type, payload);
    for (const peer of this.peers.values()) {
      if (peer.id === excludePeerId) continue;
      if (this._isPeerReady(peer)) {
        this._sendSerializedToPeer(peer, serialized);
      }
    }
  }

  /**
   * Gửi nước đi của người chơi cục bộ (chỉ người chơi trực tiếp đến lượt mới được phép gửi).
   */
  sendLocalMove(cellIndex, direction) {
    if (this._status !== 'playing') {
      return { ok: false, reason: 'Trận đấu chưa sẵn sàng.' };
    }
    if (this.localRole !== 'player' || (this.localPlayerIndex !== 0 && this.localPlayerIndex !== 1)) {
      return { ok: false, reason: 'Người quan sát chỉ có thể xem trận đấu.' };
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

    this._broadcastData(MSG_TYPES.MOVE, {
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
   * Xử lý gói tin nhận từ DataChannel (có kiểm tra quyền người chơi vs người quan sát và chống trùng).
   */
  handleDataMessage(raw, senderPeerId = null) {
    const msg = parseMessage(raw);
    if (!msg) return;

    const senderPeer = senderPeerId
      ? this.peers.get(senderPeerId)
      : this.peers.values().next().value;

    switch (msg.type) {
      case MSG_TYPES.PING:
        if (senderPeer) {
          senderPeer.lastPongAt = Date.now();
          this._sendToPeer(senderPeer, MSG_TYPES.PONG, {});
        }
        break;

      case MSG_TYPES.PONG:
        if (senderPeer) senderPeer.lastPongAt = Date.now();
        break;

      case MSG_TYPES.HELLO:
        if (senderPeer && msg.playerName) {
          senderPeer.name = msg.playerName;
        }
        break;

      case MSG_TYPES.GAME_INIT:
      case MSG_TYPES.SPECTATOR_SYNC: {
        if (this.isHost) break;
        this.processedSeqs.clear();
        if (Number.isInteger(msg.assignedPlayerIndex)) {
          this.localPlayerIndex = msg.assignedPlayerIndex;
          this.localRole = msg.assignedPlayerIndex === -1 ? 'spectator' : 'player';
        }
        if (msg.roomInfo) this.roomInfo = msg.roomInfo;
        this.engine.loadState(msg.state);
        this._status = 'playing';
        this._emit('onMatchStart', {
          localPlayerIndex: this.localPlayerIndex,
          localRole: this.localRole,
          isHostReferee: false,
          roomInfo: this.roomInfo,
          state: this.engine.getState()
        });
        break;
      }

      case MSG_TYPES.MOVE: {
        // Chặn tuyệt đối mọi gói MOVE xuất phát từ người quan sát
        if (senderPeer && senderPeer.role === 'spectator') {
          return;
        }
        if (this.processedSeqs.has(msg.seq)) {
          return;
        }

        const currentState = this.engine.getState();
        if (msg.seq !== currentState.moveCount + 1) {
          if (senderPeer) {
            this._sendToPeer(senderPeer, MSG_TYPES.RESYNC_REQUEST, {
              expectedSeq: currentState.moveCount + 1
            });
          }
          return;
        }

        if (
          (this.localRole === 'player' && msg.playerIndex === this.localPlayerIndex) ||
          msg.playerIndex !== currentState.currentTurn
        ) {
          return;
        }

        const prevState = currentState.clone();
        const outcome = this.engine.executeMove(msg.playerIndex, msg.cellIndex, msg.direction, {
          bypassLock: true
        });
        if (!outcome.ok) {
          if (senderPeer) {
            this._sendToPeer(senderPeer, MSG_TYPES.RESYNC_REQUEST, { reason: outcome.reason });
          }
          return;
        }

        this.processedSeqs.add(msg.seq);
        const hashMatches = outcome.stateHash === msg.stateHash;

        if (senderPeer) {
          this._sendToPeer(senderPeer, MSG_TYPES.MOVE_ACK, {
            seq: msg.seq,
            accepted: hashMatches,
            stateHash: outcome.stateHash
          });
        }

        if (!hashMatches && senderPeer) {
          this._sendToPeer(senderPeer, MSG_TYPES.RESYNC_REQUEST, { seq: msg.seq });
        }

        // Nếu là Host trung tâm -> phát tiếp nước đi cho người chơi còn lại và toàn bộ người quan sát
        if (this.isHost) {
          this._broadcastData(
            MSG_TYPES.MOVE,
            {
              seq: msg.seq,
              playerId: msg.playerId,
              playerIndex: msg.playerIndex,
              cellIndex: msg.cellIndex,
              direction: msg.direction,
              stateHash: outcome.stateHash
            },
            senderPeerId
          );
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
          if (!msg.accepted && this.isHost && senderPeer) {
            this._sendToPeer(senderPeer, MSG_TYPES.RESYNC_STATE, {
              state: this.engine.getState().toJSON()
            });
          }
        }
        break;
      }

      case MSG_TYPES.RESYNC_REQUEST: {
        if (this.isHost && senderPeer) {
          this._sendToPeer(senderPeer, MSG_TYPES.RESYNC_STATE, {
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
        if (senderPeer?.role === 'spectator') return;
        this._rematchVotes.add(senderPeerId || 'remote');
        this._emit('onRematchRequested', {});
        this._checkRematchReady();
        break;
      }

      case MSG_TYPES.LEAVE: {
        if (senderPeer?.role === 'spectator') {
          this._removePeer(senderPeer.id);
          return;
        }
        this._emit('onPeerLeft', { message: 'Người chơi đã rời phòng.' });
        this.cleanup();
        break;
      }

      default:
        break;
    }
  }

  requestRematch() {
    if (this.localRole !== 'player') return;
    this._rematchVotes.add('local');
    this._broadcastData(MSG_TYPES.REMATCH_REQUEST, {});
    this._checkRematchReady();
  }

  _checkRematchReady() {
    const neededVotes = this.hostRole === 'spectator' ? 2 : 2;
    if (this._rematchVotes.size >= neededVotes) {
      this._rematchVotes.clear();
      if (this.isHost) {
        this._startMatchAsHost();
      }
    }
  }

  leaveRoom() {
    try {
      this._broadcastData(MSG_TYPES.LEAVE, { playerId: this.playerId, role: this.localRole });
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
    for (const peer of this.peers.values()) {
      if (peer.fallbackTimer) {
        clearTimeout(peer.fallbackTimer);
        peer.fallbackTimer = null;
      }
      peer.rtc?.close();
    }
    this.peers.clear();
    if (this.signaling) {
      this.signaling.close();
      this.signaling = null;
    }
    this.engine.reset();
    this.processedSeqs.clear();
    this._rematchVotes.clear();
    this.pendingMoveSeq = null;
    this.roomCode = null;
    this.hostPeerId = null;
    this.roomInfo = null;
    this._status = 'idle';
  }
}
