/**
 * Màn hình hướng dẫn luật chơi từng bước trực quan bằng tiếng Việt tự nhiên.
 */
const TUTORIAL_STEPS = [
  {
    title: '1. Bàn chơi & Quân cờ',
    body: 'Bàn Ô Ăn Quan gồm 10 ô dân (mỗi người 5 ô ở phía mình) và 2 ô quan hình bán nguyệt ở hai đầu. Khi bắt đầu, mỗi ô dân có 5 viên sỏi nhỏ (quân dân), mỗi ô quan có 1 quân quan lớn.',
    highlight: 'board',
    demoHint: 'Tổng cộng có 50 quân dân và 2 quân quan.'
  },
  {
    title: '2. Cách chọn ô và rải quân',
    body: 'Đến lượt mình, bạn chỉ được chọn một trong 5 ô dân thuộc sân của bạn đang có quân, sau đó chọn hướng rải sang Trái hoặc sang Phải. Bạn cầm toàn bộ quân trong ô đó và rải lần lượt mỗi ô 1 quân.',
    highlight: 'sow',
    demoHint: 'Có thể rải đi qua cả ô dân của đối thủ và ô quan.'
  },
  {
    title: '3. Rải tiếp hoặc dừng lượt',
    body: 'Khi rải hết quân trên tay, nhìn ô kế tiếp: nếu là ô dân còn quân thì bạn bốc toàn bộ ô đó rải tiếp theo cùng hướng. Nếu gặp ô quan đang có quân hoặc gặp 2 ô trống liên tiếp thì hết lượt.',
    highlight: 'refill',
    demoHint: 'Không bao giờ bốc quân từ ô quan để rải tiếp.'
  },
  {
    title: '4. Cách ăn quân & Ăn liên hoàn',
    body: 'Nếu ô kế tiếp trống và ô ngay sau đó có quân (dù là dân hay quan), bạn được ăn toàn bộ số quân ở ô đó! Sau khi ăn, nếu phía trước tiếp tục có "1 ô trống → 1 ô có quân", bạn được ăn liên hoàn nhiều lần trong cùng một lượt.',
    highlight: 'capture',
    demoHint: 'Mẹo hay: tạo thế cách 1 ô trống để ăn trọn ô quan!'
  },
  {
    title: '5. Luật rải lại khi hết quân',
    body: 'Nếu đến lượt bạn mà cả 5 ô dân bên sân bạn đều trống trơn, bạn phải lấy 5 quân dân đã ăn được đặt vào mỗi ô 1 quân để tiếp tục chơi. Nếu chưa đủ 5 quân, bạn được vay tạm từ đối phương và hoàn trả khi tính điểm cuối ván.',
    highlight: 'resow',
    demoHint: 'Trò chơi luôn đảm bảo đủ quân để tiếp tục.'
  },
  {
    title: '6. Kết thúc trận & Tính điểm',
    body: 'Ván đấu khép lại ngay khi cả 2 ô quan đều đã bị ăn hết. Toàn bộ quân dân còn lại trên sân bên nào thuộc về người đó. Sau khi trừ khoản vay (nếu có), ai nhiều điểm hơn là người chiến thắng!',
    highlight: 'score',
    demoHint: 'Quy đổi mặc định: 1 Quân Quan = 10 Quân Dân.'
  }
];

export class TutorialScreen {
  constructor({ audio, onBack }) {
    this.audio = audio;
    this.onBack = onBack;
    this.stepIndex = 0;
    this.root = null;
  }

  mount(container) {
    this.root = document.createElement('section');
    this.root.className = 'tutorial-screen';
    container.appendChild(this.root);
    this._render();
  }

  _render() {
    const step = TUTORIAL_STEPS[this.stepIndex];
    const dots = TUTORIAL_STEPS.map(
      (_, i) => `<span class="tutorial-dot ${i === this.stepIndex ? 'active' : ''}"></span>`
    ).join('');

    this.root.innerHTML = `
      <div class="paper-card tutorial-card">
        <div class="tutorial-top-bar">
          <button type="button" id="tut-back" class="btn btn-outline btn-sm">← Quay lại</button>
          <div class="tutorial-dots">${dots}</div>
          <span class="mode-chip">📖 Bước ${this.stepIndex + 1} / ${TUTORIAL_STEPS.length}</span>
        </div>

        <div class="tutorial-body-grid">
          <div class="tutorial-text-col stack-sm">
            <h1 class="display-title tutorial-step-title">${step.title}</h1>
            <p class="tutorial-step-body">${step.body}</p>
          </div>

          <div class="tutorial-demo-board stack-sm">
            ${this._renderIllustration(step.highlight)}
            <div class="row-gap" style="justify-content: space-between;">
              <small class="tutorial-hint">💡 ${step.demoHint}</small>
              ${step.highlight === 'capture' || step.highlight === 'sow'
                ? '<button type="button" id="tut-play-demo" class="btn btn-wood btn-sm">▶ Xem minh họa</button>'
                : ''}
            </div>
          </div>
        </div>

        <div class="tutorial-nav-bar">
          <button type="button" id="tut-prev" class="btn btn-outline btn-sm" ${this.stepIndex === 0 ? 'disabled' : ''}>
            ← Bước trước
          </button>
          <button type="button" id="tut-next" class="btn btn-primary btn-sm">
            ${this.stepIndex === TUTORIAL_STEPS.length - 1 ? 'Đã hiểu, quay lại!' : 'Bước tiếp theo →'}
          </button>
        </div>
      </div>
    `;

    this.root.querySelector('#tut-back').addEventListener('click', () => {
      this.audio.playClick();
      this.onBack();
    });

    this.root.querySelector('#tut-prev').addEventListener('click', () => {
      if (this.stepIndex > 0) {
        this.audio.playClick();
        this.stepIndex--;
        this._render();
      }
    });

    this.root.querySelector('#tut-next').addEventListener('click', () => {
      this.audio.playClick();
      if (this.stepIndex < TUTORIAL_STEPS.length - 1) {
        this.stepIndex++;
        this._render();
      } else {
        this.onBack();
      }
    });

    const demoBtn = this.root.querySelector('#tut-play-demo');
    if (demoBtn) {
      demoBtn.addEventListener('click', () => {
        this.audio.playSowStep(0);
        const dot = this.root.querySelector('#tut-anim-pebble');
        if (dot) {
          dot.animate(
            [
              { transform: 'translateX(0px) translateY(0px)' },
              { transform: 'translateX(60px) translateY(-14px)', offset: 0.5 },
              { transform: 'translateX(120px) translateY(0px)' }
            ],
            { duration: 650, easing: 'ease-in-out' }
          );
        }
      });
    }
  }

  _renderIllustration(kind) {
    if (kind === 'capture') {
      return `
        <svg viewBox="0 0 360 88" width="100%" height="84">
          <rect x="20" y="14" width="64" height="58" rx="10" fill="#B78B59" stroke="#46372C" stroke-width="2.5"/>
          <rect x="96" y="14" width="64" height="58" rx="10" fill="#E9D9B8" stroke="#657B52" stroke-width="2.5" stroke-dasharray="5 3"/>
          <rect x="172" y="14" width="64" height="58" rx="10" fill="#A94F3C" fill-opacity="0.22" stroke="#A94F3C" stroke-width="2.5"/>
          <text x="52" y="48" text-anchor="middle" font-size="12" font-weight="700" fill="#46372C">Hết tay</text>
          <text x="128" y="48" text-anchor="middle" font-size="12" font-weight="700" fill="#4E613E">Ô trống</text>
          <text x="204" y="48" text-anchor="middle" font-size="12" font-weight="700" fill="#893B2A">Ăn hết!</text>
          <circle id="tut-anim-pebble" cx="52" cy="24" r="6" fill="#46372C"/>
          <path d="M 244 42 L 340 42" stroke="#46372C" stroke-width="2" stroke-dasharray="4 3"/>
          <text x="292" y="34" text-anchor="middle" font-size="11" font-weight="700" fill="#46372C">Nếu trống → ăn tiếp</text>
        </svg>
      `;
    }

    if (kind === 'score') {
      return `
        <svg viewBox="0 0 360 80" width="100%" height="76">
          <ellipse cx="70" cy="40" rx="16" ry="22" fill="#A94F3C" stroke="#46372C" stroke-width="2.5"/>
          <text x="115" y="46" font-size="18" font-weight="700" fill="#46372C">= 10 ×</text>
          <circle cx="195" cy="40" r="10" fill="#D9C4A1" stroke="#46372C" stroke-width="2"/>
          <text x="260" y="45" font-size="13" font-weight="700" fill="#46372C">(1 Quan = 10 Dân)</text>
        </svg>
      `;
    }

    return `
      <svg viewBox="0 0 360 84" width="100%" height="80">
        <path d="M 44 12 A 28 30 0 0 0 44 72 L 316 72 A 28 30 0 0 0 316 12 Z" fill="#B78B59" fill-opacity="0.32" stroke="#46372C" stroke-width="2.5"/>
        <line x1="98" y1="12" x2="98" y2="72" stroke="#46372C" stroke-width="2"/>
        <line x1="152" y1="12" x2="152" y2="72" stroke="#46372C" stroke-width="2"/>
        <line x1="206" y1="12" x2="206" y2="72" stroke="#46372C" stroke-width="2"/>
        <line x1="260" y1="12" x2="260" y2="72" stroke="#46372C" stroke-width="2"/>
        <ellipse cx="26" cy="42" rx="9" ry="13" fill="#A94F3C" stroke="#46372C" stroke-width="2"/>
        <ellipse cx="334" cy="42" rx="9" ry="13" fill="#A94F3C" stroke="#46372C" stroke-width="2"/>
        <circle id="tut-anim-pebble" cx="72" cy="42" r="6" fill="#46372C"/>
        <circle cx="126" cy="42" r="5" fill="#657B52"/>
        <circle cx="180" cy="42" r="5" fill="#D9C4A1" stroke="#46372C"/>
        <circle cx="234" cy="42" r="5" fill="#7F5B3D"/>
        <circle cx="288" cy="42" r="5" fill="#657B52"/>
      </svg>
    `;
  }

  destroy() {
    this.root?.remove();
    this.root = null;
  }
}
