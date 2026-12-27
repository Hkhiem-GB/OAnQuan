/**
 * Quản lý lưu trữ cục bộ.
 * Tuân thủ nguyên tắc dữ liệu: CHỈ lưu tên người chơi vào localStorage,
 * tuyệt đối không lưu trạng thái bàn chơi, điểm số hay lịch sử đấu.
 */
const PLAYER_NAME_KEY = 'oanquan_player_name';

export class StorageManager {
  static getPlayerName() {
    try {
      const value = window.localStorage.getItem(PLAYER_NAME_KEY);
      return value ? value.trim() : '';
    } catch {
      return '';
    }
  }

  static savePlayerName(name) {
    try {
      const clean = String(name || '').trim().slice(0, 24);
      if (clean) {
        window.localStorage.setItem(PLAYER_NAME_KEY, clean);
      } else {
        window.localStorage.removeItem(PLAYER_NAME_KEY);
      }
      return clean;
    } catch {
      return String(name || '').trim().slice(0, 24);
    }
  }

  static clearPlayerName() {
    try {
      window.localStorage.removeItem(PLAYER_NAME_KEY);
    } catch {
      // Bỏ qua nếu trình duyệt chặn storage
    }
  }
}
