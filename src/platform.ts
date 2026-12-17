const memoryStore = new Map<string, unknown>();

export interface SavedStats {
  p1Wins: number;
  p2Wins: number;
  p3Wins?: number;
  matchesPlayed: number;
  muted: boolean;
}

export interface TouchInputState {
  moveX: number;
  moveY: number;
  bombJustPressed: boolean;
  knifeJustPressed: boolean;
  parryJustPressed: boolean;
  dashJustPressed: boolean;
}

const DEFAULT_STATS: SavedStats = {
  p1Wins: 0,
  p2Wins: 0,
  p3Wins: 0,
  matchesPlayed: 0,
  muted: false,
};

export async function loadStats(): Promise<SavedStats> {
  try {
    if (window.pillowfort?.storage) {
      const data = await Promise.race([
        window.pillowfort.storage.get<Partial<SavedStats>>('stats', DEFAULT_STATS),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
      ]);
      if (data) return { ...DEFAULT_STATS, ...data };
    } else {
      try {
        const raw = window.localStorage.getItem('baoren_stats');
        if (raw) return { ...DEFAULT_STATS, ...JSON.parse(raw) };
      } catch {
        const cached = memoryStore.get('stats') as Partial<SavedStats> | undefined;
        if (cached) return { ...DEFAULT_STATS, ...cached };
      }
    }
  } catch {
    // Fallback safely
  }
  return { ...DEFAULT_STATS };
}

export function saveStats(stats: SavedStats): void {
  memoryStore.set('stats', stats);
  try {
    if (window.pillowfort?.storage) {
      void window.pillowfort.storage.set('stats', stats);
    } else {
      try {
        window.localStorage.setItem('baoren_stats', JSON.stringify(stats));
      } catch {
        // Sandboxed iframe without localStorage
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export function isCoarsePointer(): boolean {
  try {
    return window.matchMedia?.('(pointer: coarse)').matches ?? false;
  } catch {
    return false;
  }
}

// Built-in fallback touch controls when external platform touch-gamepad is unavailable
let touchOverlay: HTMLDivElement | null = null;
let touchActive = false;
let stickPointerId: number | null = null;
let stickCenterX = 0;
let stickCenterY = 0;
const STICK_MAX_RADIUS = 44;

const virtualInput: TouchInputState = {
  moveX: 0,
  moveY: 0,
  bombJustPressed: false,
  knifeJustPressed: false,
  parryJustPressed: false,
  dashJustPressed: false,
};

function resetVirtualInput(): void {
  stickPointerId = null;
  virtualInput.moveX = 0;
  virtualInput.moveY = 0;
  virtualInput.bombJustPressed = false;
  virtualInput.knifeJustPressed = false;
  virtualInput.parryJustPressed = false;
  virtualInput.dashJustPressed = false;
}

function createFallbackTouchOverlay(): HTMLDivElement {
  const root = document.createElement('div');
  root.id = 'fallback-touch-controls';
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    zIndex: '50',
    display: 'none',
    userSelect: 'none',
    webkitUserSelect: 'none',
    touchAction: 'none',
  });

  // Left virtual joystick
  const stickBase = document.createElement('div');
  Object.assign(stickBase.style, {
    position: 'absolute',
    left: 'max(22px, env(safe-area-inset-left, 22px))',
    bottom: 'max(22px, env(safe-area-inset-bottom, 22px))',
    width: '124px',
    height: '124px',
    borderRadius: '50%',
    background: 'rgba(12, 16, 32, 0.48)',
    border: '2px solid rgba(56, 217, 255, 0.72)',
    boxShadow: '0 0 16px rgba(56, 217, 255, 0.22)',
    pointerEvents: 'auto',
    touchAction: 'none',
  });

  const stickKnob = document.createElement('div');
  Object.assign(stickKnob.style, {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: '48px',
    height: '48px',
    marginLeft: '-24px',
    marginTop: '-24px',
    borderRadius: '50%',
    background: 'radial-gradient(circle at 35% 35%, #7ef0ff, #1ca7d9)',
    border: '2px solid #e6fbff',
    boxShadow: '0 2px 10px rgba(0, 0, 0, 0.45)',
    pointerEvents: 'none',
    transform: 'translate3d(0, 0, 0)',
  });
  stickBase.appendChild(stickKnob);

  const updateStick = (clientX: number, clientY: number): void => {
    const dx = clientX - stickCenterX;
    const dy = clientY - stickCenterY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, STICK_MAX_RADIUS);
    const angle = dist > 0.001 ? Math.atan2(dy, dx) : 0;
    const ox = Math.cos(angle) * clamped;
    const oy = Math.sin(angle) * clamped;
    stickKnob.style.transform = `translate3d(${ox}px, ${oy}px, 0)`;
    virtualInput.moveX = dist > 8 ? ox / STICK_MAX_RADIUS : 0;
    virtualInput.moveY = dist > 8 ? oy / STICK_MAX_RADIUS : 0;
  };

  const releaseStick = (): void => {
    stickPointerId = null;
    stickKnob.style.transform = 'translate3d(0, 0, 0)';
    virtualInput.moveX = 0;
    virtualInput.moveY = 0;
  };

  stickBase.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (stickPointerId !== null) return;
    stickPointerId = e.pointerId;
    const rect = stickBase.getBoundingClientRect();
    stickCenterX = rect.left + rect.width / 2;
    stickCenterY = rect.top + rect.height / 2;
    try {
      stickBase.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors
    }
    updateStick(e.clientX, e.clientY);
  });

  stickBase.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickPointerId) return;
    e.preventDefault();
    updateStick(e.clientX, e.clientY);
  });

  stickBase.addEventListener('pointerup', (e) => {
    if (e.pointerId !== stickPointerId) return;
    e.preventDefault();
    releaseStick();
  });

  stickBase.addEventListener('pointercancel', (e) => {
    if (e.pointerId !== stickPointerId) return;
    releaseStick();
  });

  // Right action cluster (4 buttons matching the game's arena palette)
  const btnCluster = document.createElement('div');
  Object.assign(btnCluster.style, {
    position: 'absolute',
    right: 'max(20px, env(safe-area-inset-right, 20px))',
    bottom: 'max(18px, env(safe-area-inset-bottom, 18px))',
    width: '164px',
    height: '148px',
    pointerEvents: 'none',
  });

  const makeActionButton = (
    label: string,
    left: number,
    top: number,
    size: number,
    borderColor: string,
    bgColor: string,
    onPress: () => void,
  ): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    Object.assign(btn.style, {
      position: 'absolute',
      left: `${left}px`,
      top: `${top}px`,
      width: `${size}px`,
      height: `${size}px`,
      borderRadius: '50%',
      background: bgColor,
      border: `2px solid ${borderColor}`,
      color: '#f2f7ff',
      fontFamily: "'Chakra Petch', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
      fontSize: size >= 64 ? '15px' : '13px',
      fontWeight: '700',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      boxShadow: '0 3px 10px rgba(0, 0, 0, 0.45)',
      pointerEvents: 'auto',
      touchAction: 'none',
      outline: 'none',
      padding: '0',
    });

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.style.transform = 'scale(0.92)';
      onPress();
    });
    const resetScale = (): void => {
      btn.style.transform = 'scale(1)';
    };
    btn.addEventListener('pointerup', resetScale);
    btn.addEventListener('pointercancel', resetScale);
    btn.addEventListener('pointerleave', resetScale);
    return btn;
  };

  // Primary: 挥刀 (Knife), Secondary: 炸弹 (Bomb), 格挡 (Parry), 冲刺 (Dash)
  btnCluster.appendChild(
    makeActionButton('挥刀', 92, 76, 68, '#38d9ff', 'rgba(20, 72, 110, 0.78)', () => {
      virtualInput.knifeJustPressed = true;
    }),
  );
  btnCluster.appendChild(
    makeActionButton('炸弹', 22, 86, 58, '#ffc83d', 'rgba(116, 64, 18, 0.78)', () => {
      virtualInput.bombJustPressed = true;
    }),
  );
  btnCluster.appendChild(
    makeActionButton('格挡', 100, 8, 56, '#7ef5a3', 'rgba(20, 86, 58, 0.78)', () => {
      virtualInput.parryJustPressed = true;
    }),
  );
  btnCluster.appendChild(
    makeActionButton('冲刺', 32, 18, 56, '#ff6b9d', 'rgba(112, 24, 68, 0.78)', () => {
      virtualInput.dashJustPressed = true;
    }),
  );

  root.appendChild(stickBase);
  root.appendChild(btnCluster);
  document.body.appendChild(root);
  return root;
}

export function setTouchGamepad(active: boolean): void {
  touchActive = active;
  if (window.pillowfort?.gamepad) {
    if (touchOverlay) {
      touchOverlay.style.display = 'none';
      resetVirtualInput();
    }
    if (!active) {
      window.pillowfort.gamepad.setControls(null);
      return;
    }
    window.pillowfort.gamepad.setControls({
      dpad: 'wasd',
      a: { label: '挥刀', key: 'G' },
      b: { label: '炸弹', key: 'F' },
      x: { label: '格挡', key: 'H' },
      y: { label: '冲刺', key: 'Space' },
    });
    return;
  }

  if (!isCoarsePointer()) {
    if (touchOverlay) {
      touchOverlay.style.display = 'none';
      resetVirtualInput();
    }
    return;
  }

  if (active) {
    if (!touchOverlay && typeof document !== 'undefined' && document.body) {
      touchOverlay = createFallbackTouchOverlay();
    }
    if (touchOverlay) {
      touchOverlay.style.display = 'block';
    }
  } else {
    resetVirtualInput();
    if (touchOverlay) {
      touchOverlay.style.display = 'none';
    }
  }
}

export function consumeTouchInput(): TouchInputState | null {
  if (!touchActive || !touchOverlay || touchOverlay.style.display === 'none') {
    return null;
  }
  const snapshot: TouchInputState = {
    moveX: virtualInput.moveX,
    moveY: virtualInput.moveY,
    bombJustPressed: virtualInput.bombJustPressed,
    knifeJustPressed: virtualInput.knifeJustPressed,
    parryJustPressed: virtualInput.parryJustPressed,
    dashJustPressed: virtualInput.dashJustPressed,
  };
  virtualInput.bombJustPressed = false;
  virtualInput.knifeJustPressed = false;
  virtualInput.parryJustPressed = false;
  virtualInput.dashJustPressed = false;
  return snapshot;
}
