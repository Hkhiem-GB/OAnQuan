/**
 * Các hằng số và hàm quy tắc vị trí trên bàn Ô Ăn Quan 12 ô tuần hoàn.
 *
 * Bố cục tuần hoàn theo chỉ số 0..11:
 *   - 0..4  : 5 ô dân của Người chơi 0 (hàng dưới, từ trái sang phải)
 *   - 5     : Ô quan phải (không thuộc sở hữu riêng)
 *   - 6..10 : 5 ô dân của Người chơi 1 (hàng trên, từ phải sang trái)
 *   - 11    : Ô quan trái (không thuộc sở hữu riêng)
 */

export const BOARD_SIZE = 12;
export const QUAN_INDICES = Object.freeze([5, 11]);
export const PLAYER_CELLS = Object.freeze({
  0: Object.freeze([0, 1, 2, 3, 4]),
  1: Object.freeze([6, 7, 8, 9, 10])
});

export const INITIAL_DAN_PER_CELL = 5;
export const TOTAL_DAN = 50;
export const TOTAL_QUAN = 2;
export const QUAN_VALUE = 10;
export const RESOW_COUNT = 5;

export const DIRECTIONS = Object.freeze({
  LEFT: 'left',
  RIGHT: 'right'
});

export const GAME_STATUS = Object.freeze({
  PLAYING: 'playing',
  ENDED: 'ended'
});

/**
 * Chuyển hướng rải ('left' | 'right') thành bước nhảy trên vòng 12 ô.
 * Từ góc nhìn người chơi đang ngồi đối diện hàng ô của mình:
 *   - 'left'  = -1 (theo chiều kim đồng hồ)
 *   - 'right' = +1 (ngược chiều kim đồng hồ)
 */
export function directionToStep(direction) {
  if (direction === DIRECTIONS.LEFT) return -1;
  if (direction === DIRECTIONS.RIGHT) return 1;
  throw new Error(`Hướng đi không hợp lệ: ${direction}`);
}

/**
 * Tính chỉ số ô kế tiếp trên vòng tròn 12 ô.
 */
export function nextIndex(index, step) {
  return (((index + step) % BOARD_SIZE) + BOARD_SIZE) % BOARD_SIZE;
}

/**
 * Kiểm tra ô có phải là ô quan hay không.
 */
export function isQuanCell(index) {
  return index === 5 || index === 11;
}

/**
 * Kiểm tra một ô có hoàn toàn trống (không dân, không quan) hay không.
 */
export function isCellEmpty(cell) {
  return cell.dan === 0 && !cell.quan;
}

/**
 * Lấy chỉ số đối thủ.
 */
export function getOpponent(playerIndex) {
  return playerIndex === 0 ? 1 : 0;
}
