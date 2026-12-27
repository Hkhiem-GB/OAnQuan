/**
 * Định nghĩa giao thức gói tin đồng bộ trận đấu qua WebRTC DataChannel.
 */

export const MSG_TYPES = Object.freeze({
  HELLO: 'HELLO',
  GAME_INIT: 'GAME_INIT',
  SPECTATOR_SYNC: 'SPECTATOR_SYNC',
  MOVE: 'MOVE',
  MOVE_ACK: 'MOVE_ACK',
  RESYNC_REQUEST: 'RESYNC_REQUEST',
  RESYNC_STATE: 'RESYNC_STATE',
  REMATCH_REQUEST: 'REMATCH_REQUEST',
  REMATCH_ACCEPT: 'REMATCH_ACCEPT',
  LEAVE: 'LEAVE',
  PING: 'PING',
  PONG: 'PONG'
});

const VALID_TYPES = new Set(Object.values(MSG_TYPES));

export function createMessage(type, payload = {}) {
  if (!VALID_TYPES.has(type)) {
    throw new Error(`Loại gói tin không hợp lệ: ${type}`);
  }
  return JSON.stringify({
    v: 1,
    type,
    ts: Date.now(),
    ...payload
  });
}

export function parseMessage(raw) {
  let parsed;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || !VALID_TYPES.has(parsed.type)) {
    return null;
  }
  return parsed;
}
