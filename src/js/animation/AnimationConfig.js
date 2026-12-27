/**
 * Cấu hình tập trung cho toàn bộ thông số thời gian và vật lý chuyển động quân sỏi.
 * Tinh chỉnh tại một nơi duy nhất mà không ảnh hưởng tới GameEngine hay luật chơi.
 */
export const ANIMATION_CONFIG = Object.freeze({
  // Giai đoạn bốc quân
  stoneLiftDuration: 55,      // Nhấc viên sỏi khỏi mặt bàn (ms)
  stonePickupStagger: 16,     // Độ trễ giữa các viên khi nhấc lần lượt (ms)
  stoneGatherDuration: 65,    // Gom các viên đã nhấc thành một nắm trên tay (ms)

  // Giai đoạn rải từng viên sỏi
  stoneTravelDuration: 135,   // Bay theo đường cong Bezier đến ô tiếp theo (ms)
  stoneDropDuration: 55,      // Hạ xuống mặt gỗ tăng tốc theo trọng lực (ms)
  stoneBounceDuration: 45,    // Độ nảy nhẹ dập tắt khi tiếp xúc mặt bàn (ms)
  stoneStaggerDelay: 38,      // Khoảng nghỉ ổn định trước khi rải viên kế tiếp (ms)

  // Nhịp chuyển tiếp giữa các chặng
  chainPauseDuration: 140,    // Nghỉ ngắn khi hết tay và chuẩn bị bốc ô kế tiếp (ms)
  captureChainPause: 120,     // Nghỉ phân tách giữa các lần ăn liên hoàn (ms)
  turnEndPause: 90,           // Nghỉ nhẹ khi kết thúc lượt (ms)

  // Giai đoạn ăn quân & ăn quan
  captureLiftDuration: 70,    // Nhấc quân bị ăn lên trước khi thu về (ms)
  captureDuration: 180,       // Thu quân dân về khay điểm (ms)
  captureStaggerDelay: 28,    // Độ trễ thu lần lượt từng viên dân bị ăn (ms)
  captureQuanLift: 95,        // Nhấc Quân Quan nhấn mạnh giá trị (ms)
  captureQuanDuration: 260,   // Thu Quân Quan về khay điểm (ms)

  // Giai đoạn rải lại 5 quân khi hết quân
  resowStepDelay: 55,
  resowTravelDuration: 130,

  // Tham số hình học & vật lý nhẹ
  hoverHeightPx: 24,          // Độ cao lơ lửng khi cầm trên tay
  travelArcHeightPx: 28,      // Độ vồng đỉnh đường cong Bezier
  bounceHeightPx: 4.5,        // Biên độ nảy nhỏ tự nhiên khi chạm bàn

  // Tự động rút gọn nhẹ khi cầm nhiều quân trong một tay để giữ nhịp chơi tự nhiên
  getHandPacingScale(handCount) {
    if (handCount >= 14) return 0.62;
    if (handCount >= 9) return 0.76;
    if (handCount >= 6) return 0.88;
    return 1;
  },

  // Chế độ giảm chuyển động (prefers-reduced-motion)
  reducedMotion: Object.freeze({
    stoneLiftDuration: 40,
    stonePickupStagger: 12,
    stoneGatherDuration: 45,
    stoneTravelDuration: 85,
    stoneDropDuration: 35,
    stoneBounceDuration: 0,
    stoneStaggerDelay: 25,
    chainPauseDuration: 90,
    captureChainPause: 80,
    turnEndPause: 60,
    captureLiftDuration: 45,
    captureDuration: 110,
    captureStaggerDelay: 18,
    captureQuanLift: 60,
    captureQuanDuration: 140,
    resowStepDelay: 35,
    resowTravelDuration: 75
  })
});

/**
 * Các hàm easing vật lý không tuyến tính cho chuyển động sỏi.
 */
export const EASING = Object.freeze({
  // Nhấc sỏi nhẹ nhàng lên khỏi mặt bàn
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),

  // Di chuyển trên đường cong có gia tốc và giảm tốc tự nhiên
  easeInOutCubic: (t) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,

  // Hạ sỏi xuống mặt bàn chịu lực hút trọng lực
  easeInQuad: (t) => t * t,

  // Độ nảy nhỏ tắt dần khi chạm gỗ (biên độ nhỏ, không kiểu arcade)
  gentleDampedBounce: (t) => {
    if (t <= 0 || t >= 1) return 0;
    return Math.sin(t * Math.PI) * (1 - t * 0.45);
  }
});
