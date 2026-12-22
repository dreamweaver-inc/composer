import { observeVisibleAnimation } from "../../lib/visibleAnimation";

const LOOP_SECONDS = 4;
const STEPS_PER_SECOND = 480;
const KEYFRAMES = 120;

const jumps = [
  { start: 1.42, length: 0.48, height: 12.4 },
  { start: 2.42, length: 0.34, height: 5.2 },
  { start: 3.02, length: 0.34, height: 5.2 },
];

function smooth(progress: number) {
  const x = Math.min(1, Math.max(0, progress));
  return x ** 3 * (x * (6 * x - 15) + 10);
}

/** Rises and falls once between two times. */
function pulse(t: number, from: number, to: number) {
  return t <= from || t >= to ? 0 : Math.sin((Math.PI * (t - from)) / (to - from)) ** 2;
}

/** Eases to 1, stays there, then eases back. */
function held(t: number, from: number, to: number) {
  return smooth((t - from) / 0.12) - smooth((t - to) / 0.12);
}

function soften(value: number, limit: number) {
  return limit * Math.tanh(value / limit);
}

function stepAside(t: number) {
  return 6.6 * (smooth((t - 2.4) / 0.38) - smooth((t - 3) / 0.38));
}

function rise(t: number) {
  const jump = jumps.find(({ start, length }) => t > start && t < start + length);
  if (!jump) return 0;
  const progress = (t - jump.start) / jump.length;
  return -4 * jump.height * progress * (1 - progress);
}

function spring(stiffness: number, damping: number) {
  let value = 0;
  let speed = 0;
  return (target: number, push = 0) => {
    speed += (stiffness * (target - value) - damping * speed) / STEPS_PER_SECOND + push;
    value += speed / STEPS_PER_SECOND;
    return { value, speed };
  };
}

// Distances are in the 40-unit box the characters are drawn in. Stiff springs settle first and
// loose ones trail, so each layer carries its speed from one move into the next.
function simulate() {
  const springs = {
    lean: spring(900, 34),
    squash: spring(620, 27),
    skew: spring(260, 17),
    eyeX: spring(720, 38),
    eyeY: spring(620, 31),
    eyeTilt: spring(300, 18),
    eyeSize: spring(700, 34),
    leaves: spring(230, 13),
    brim: spring(260, 15),
    mouth: spring(500, 28),
  };
  const steps = LOOP_SECONDS * STEPS_PER_SECOND;
  let lastSpeedX = 0;
  let lastSpeedY = 0;

  function step(index: number) {
    const t = (index % steps) / STEPS_PER_SECOND;
    const next = t + 1 / STEPS_PER_SECOND;
    const x = stepAside(t);
    const y = rise(t);
    const speedX = (stepAside(next) - x) * STEPS_PER_SECOND;
    const speedY = (rise(next) - y) * STEPS_PER_SECOND;
    const pushX = speedX - lastSpeedX;
    const pushY = speedY - lastSpeedY;
    lastSpeedX = speedX;
    lastSpeedY = speedY;

    const shake = pulse(t, 0.05, 1.1);
    const squint = Math.min(1, shake * 1.5);
    const lean = springs.lean(12.5 * shake * Math.sin(6 * Math.PI * t) + speedX * 0.3);

    const breath = 0.018 * Math.sin((4 * Math.PI * t) / LOOP_SECONDS);
    const crouch =
      0.15 * pulse(t, 1.1, 1.49) + 0.06 * (pulse(t, 2.26, 2.46) + pulse(t, 2.86, 3.06));
    const landing = jumps.reduce((total, { start, length, height }) => {
      const end = start + length;
      return total + height * 0.0135 * pulse(t, end - 0.03, end + 0.18);
    }, 0);
    const squash = springs.squash(breath + Math.abs(speedY) * 0.00105 - crouch - landing).value;
    const skew = springs.skew(-lean.speed * 0.035 - speedX * 0.12).value;

    // The eyes go first: up before the jump and across before each step.
    const lookX = 3.6 * (held(t, 2.12, 2.72) - held(t, 2.76, 3.32));
    const lookY = -2.8 * held(t, 1, 1.4) + 1.1 * held(t, 1.7, 1.95) - 0.7 * held(t, 2.12, 3.32);
    const eyeX = springs.eyeX(lookX - lean.speed * 0.016, -pushX * 0.45).value;
    const eyeY = springs.eyeY(lookY, -pushY * 0.42).value;
    const blink = Math.max(pulse(t, 1.88, 2.04), pulse(t, 2.7, 2.84), pulse(t, 3.56, 3.7));
    const eyeSize = springs.eyeSize(0.16 * held(t, 1.34, 1.84) - 0.42 * squint).value;
    const open = 0.5 * held(t, 1.36, 1.84) + 0.12 * held(t, 2.3, 3.4) - 0.45 * squint;

    return {
      x: x + lean.value * 0.12,
      y,
      lean: lean.value,
      skew: soften(skew, 9),
      width: 1 - 0.75 * squash,
      height: 1 + squash,
      eyeX: soften(eyeX, 4.4) - skew * 0.2,
      eyeY: soften(eyeY, 3.6) - 17 * squash,
      eyeTilt: springs.eyeTilt(-lean.value * 0.45).value,
      eyeWidth: 1 + 0.35 * eyeSize + 0.12 * blink,
      eyeHeight: (1 + eyeSize) * (1 - 0.92 * blink),
      leaves: soften(springs.leaves(0, -pushY * 3.4).value, 26),
      brim: soften(springs.brim(-lean.value * 0.7, -pushX * 1.6).value, 11),
      mouth: springs.mouth(open).value,
      turn: 90 * smooth((t - 1.36) / 0.66),
      leftLeg: 3.2 * (pulse(t, 2.36, 2.62) + pulse(t, 3.12, 3.4)) + 2.2 * pulse(t, 0.2, 0.55),
      rightLeg: 3.2 * (pulse(t, 2.5, 2.8) + pulse(t, 2.96, 3.24)) + 2.2 * pulse(t, 0.5, 0.88),
    };
  }

  // The first pass starts the springs from rest. The second ends where it began.
  for (let index = 0; index < steps; index++) step(index);
  const poses = Array.from({ length: steps }, (_, index) => step(index));
  return Array.from({ length: KEYFRAMES }, (_, index) => poses[(index * steps) / KEYFRAMES]!);
}

type Pose = ReturnType<typeof simulate>[number];

function move(x: number, y: number) {
  return `${(x * 2.5).toFixed(2)}% ${(y * 2.5).toFixed(2)}%`;
}

function turn(degrees: number) {
  return `rotate(${degrees.toFixed(2)}deg)`;
}

const layers = {
  character: (pose: Pose) => `translate:${move(pose.x, pose.y)};transform:${turn(pose.lean)}`,
  body: (pose: Pose) =>
    `transform:skewX(${pose.skew.toFixed(2)}deg) scale(${pose.width.toFixed(3)},${pose.height.toFixed(3)})`,
  eyes: (pose: Pose) =>
    `translate:${move(pose.eyeX, pose.eyeY)};transform:${turn(pose.eyeTilt)} scale(${pose.eyeWidth.toFixed(3)},${pose.eyeHeight.toFixed(3)})`,
  mouth: (pose: Pose) =>
    `translate:${move(pose.eyeX * 0.7, pose.eyeY * 0.9)};transform:scale(${(1 + 0.25 * pose.mouth).toFixed(3)},${(1 + pose.mouth).toFixed(3)})`,
  "left-leaf": (pose: Pose) => `transform:${turn(pose.leaves)}`,
  "right-leaf": (pose: Pose) => `transform:${turn(-pose.leaves)}`,
  "left-leg": (pose: Pose) => `translate:${move(0, -pose.leftLeg)}`,
  "right-leg": (pose: Pose) => `translate:${move(0, -pose.rightLeg)}`,
  brim: (pose: Pose) => `transform:${turn(pose.brim)}`,
  turning: (pose: Pose) => `transform:${turn(pose.turn)}`,
};

export type CharacterLayer = keyof typeof layers;

function motionCss() {
  const poses = simulate();
  // A quarter turn looks the same as none, so only that layer ends away from where it began.
  const loop = [...poses, { ...poses[0]!, turn: 90 }];
  return Object.entries(layers)
    .map(([layer, draw]) => {
      const frames = loop.map(
        (pose, index) => `${((100 * index) / KEYFRAMES).toFixed(3)}%{${draw(pose)}}`,
      );
      return `@keyframes character-${layer}{${frames.join("")}}
@media (prefers-reduced-motion:no-preference){[data-working] [data-layer="${layer}"]{animation:character-${layer} ${LOOP_SECONDS}s linear var(--character-delay,0s) infinite;animation-play-state:var(--visible-animation-state,paused);will-change:var(--visible-animation-will-change,auto)}}`;
    })
    .join("\n");
}

let installed = false;

export function observeWorkingCharacter(element: HTMLElement | null) {
  if (!element) return;
  if (!installed) {
    installed = true;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(motionCss());
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  const stopObserving = observeVisibleAnimation(element);
  return () => {
    // Work can end in mid-jump. Every layer eases to rest from where it is.
    const moving = [...element.querySelectorAll("[data-layer]")].map((layer) => {
      const { translate, transform } = getComputedStyle(layer);
      return { layer, pose: { translate, transform } };
    });
    stopObserving?.();
    for (const { layer, pose } of moving) {
      layer.animate([pose, {}], { duration: 300, easing: "ease-out" });
    }
  };
}

/** Spreads characters that are already working through the loop, so they never move in step. */
export function workingDelay(index: number) {
  return `${(-LOOP_SECONDS * ((index * 0.618) % 1)).toFixed(2)}s`;
}
