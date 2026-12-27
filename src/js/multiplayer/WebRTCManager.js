/**
 * Quản lý kết nối WebRTC P2P và DataChannel truyền dữ liệu trận đấu trực tiếp giữa hai trình duyệt.
 * Hỗ trợ cấu hình STUN/TURN cho môi trường NAT phức tạp.
 */
export class WebRTCManager {
  constructor({ iceServers = null, onSignal, onDataMessage, onOpen, onDisconnect, onClose } = {}) {
    this.iceServers = iceServers || WebRTCManager.getDefaultIceServers();
    this.onSignal = onSignal || (() => {});
    this.onDataMessage = onDataMessage || (() => {});
    this.onOpen = onOpen || (() => {});
    this.onDisconnect = onDisconnect || (() => {});
    this.onClose = onClose || (() => {});

    this.pc = null;
    this.channel = null;
    this.isHost = false;
    this._remoteDescSet = false;
    this._pendingCandidates = [];
    this._closed = false;
  }

  static getDefaultIceServers() {
    if (typeof window !== 'undefined' && Array.isArray(window.OAN_QUAN_CONFIG?.iceServers)) {
      return window.OAN_QUAN_CONFIG.iceServers;
    }
    return [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' }
    ];
  }

  async initConnection({ isHost }) {
    this.isHost = isHost;
    this._closed = false;
    this._remoteDescSet = false;
    this._pendingCandidates = [];

    this.pc = new RTCPeerConnection({ iceServers: this.iceServers });

    this.pc.onicecandidate = (event) => {
      if (event.candidate && !this._closed) {
        this.onSignal({ kind: 'ice-candidate', candidate: event.candidate });
      }
    };

    this.pc.onconnectionstatechange = () => {
      if (this._closed || !this.pc) return;
      const st = this.pc.connectionState;
      if (st === 'disconnected') {
        this.onDisconnect('temporary');
      } else if (st === 'failed' || st === 'closed') {
        this.onClose('connection_failed');
      }
    };

    if (isHost) {
      const channel = this.pc.createDataChannel('oanquan-sync', { ordered: true });
      this._attachChannel(channel);
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      this.onSignal({ kind: 'sdp', description: this.pc.localDescription });
    } else {
      this.pc.ondatachannel = (event) => {
        this._attachChannel(event.channel);
      };
    }
  }

  _attachChannel(channel) {
    this.channel = channel;
    channel.onopen = () => {
      if (!this._closed) this.onOpen();
    };
    channel.onmessage = (event) => {
      if (!this._closed) this.onDataMessage(event.data);
    };
    channel.onclose = () => {
      if (!this._closed) this.onClose('channel_closed');
    };
  }

  async handleSignal(data) {
    if (!this.pc || this._closed || !data) return;

    if (data.kind === 'sdp' && data.description) {
      const desc = new RTCSessionDescription(data.description);
      await this.pc.setRemoteDescription(desc);
      this._remoteDescSet = true;

      for (const cand of this._pendingCandidates) {
        await this.pc.addIceCandidate(new RTCIceCandidate(cand));
      }
      this._pendingCandidates = [];

      if (desc.type === 'offer') {
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.onSignal({ kind: 'sdp', description: this.pc.localDescription });
      }
    } else if (data.kind === 'ice-candidate' && data.candidate) {
      if (this._remoteDescSet) {
        await this.pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      } else {
        this._pendingCandidates.push(data.candidate);
      }
    }
  }

  send(serializedMessage) {
    if (this.channel && this.channel.readyState === 'open') {
      this.channel.send(serializedMessage);
      return true;
    }
    return false;
  }

  isOpen() {
    return Boolean(this.channel && this.channel.readyState === 'open');
  }

  close() {
    this._closed = true;
    if (this.channel) {
      this.channel.onopen = null;
      this.channel.onmessage = null;
      this.channel.onclose = null;
      try {
        this.channel.close();
      } catch {
        // Bỏ qua lỗi khi đóng kênh đã đóng
      }
      this.channel = null;
    }
    if (this.pc) {
      this.pc.onicecandidate = null;
      this.pc.onconnectionstatechange = null;
      this.pc.ondatachannel = null;
      try {
        this.pc.close();
      } catch {
        // Bỏ qua lỗi khi đóng PeerConnection
      }
      this.pc = null;
    }
    this._pendingCandidates = [];
  }
}
