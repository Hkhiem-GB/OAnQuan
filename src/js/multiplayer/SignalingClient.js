/**
 * Client kết nối tới WebSocket Signaling Server để tạo phòng, vào phòng (người chơi / quan sát) và trao đổi ICE/SDP.
 */
export class SignalingClient {
  constructor(url = null) {
    this.url = url || SignalingClient.resolveDefaultUrl();
    this.ws = null;
    this.handlers = new Map();
    this.connected = false;
  }

  static resolveDefaultUrl() {
    if (typeof window !== 'undefined') {
      if (window.OAN_QUAN_CONFIG?.signalingUrl) {
        return window.OAN_QUAN_CONFIG.signalingUrl;
      }
      if (window.location?.host) {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        return `${proto}//${window.location.host}/ws`;
      }
    }
    return 'ws://localhost:8080/ws';
  }

  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event).add(fn);
    return () => this.handlers.get(event)?.delete(fn);
  }

  _emit(event, payload) {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const fn of set) fn(payload);
  }

  connect() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        settled = true;
        this._emit('open');
        resolve();
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(
            new Error(
              'Không thể kết nối tới máy chủ phòng chơi. Hãy kiểm tra kết nối mạng hoặc đảm bảo máy chủ đang chạy.'
            )
          );
        }
        this._emit('error', { message: 'Lỗi kết nối máy chủ phòng.' });
      };

      ws.onclose = () => {
        this.connected = false;
        this._emit('close');
      };

      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        this._emit(msg.type, msg);
      };
    });
  }

  send(payload) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('Chưa kết nối tới máy chủ phòng.');
    }
    this.ws.send(JSON.stringify(payload));
  }

  createRoom(playerName, playerId, { maxSpectators = 0, hostRole = 'player' } = {}) {
    this.send({
      type: 'create_room',
      playerName,
      playerId,
      maxSpectators,
      hostRole
    });
  }

  joinRoom(code, playerName, playerId, { role = 'player' } = {}) {
    this.send({ type: 'join_room', code, playerName, playerId, role });
  }

  rejoinRoom(code, playerId) {
    this.send({ type: 'rejoin_room', code, playerId });
  }

  sendSignal(code, data, to = null) {
    this.send({ type: 'signal', code, to, data });
  }

  sendRelayData(code, to, payload) {
    this.send({ type: 'relay_data', code, to, payload });
  }

  async fetchIceServers() {
    try {
      const wsUrl = new URL(this.url, typeof window !== 'undefined' ? window.location.href : undefined);
      const httpProto = wsUrl.protocol === 'wss:' ? 'https:' : 'http:';
      const res = await fetch(`${httpProto}//${wsUrl.host}/ice-config`);
      if (!res.ok) return null;
      const data = await res.json();
      return Array.isArray(data?.iceServers) ? data.iceServers : null;
    } catch {
      return null;
    }
  }

  leaveRoom(code) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ type: 'leave_room', code });
    }
  }

  close() {
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.onmessage = null;
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
  }
}
