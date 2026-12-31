import { useEffect, useRef } from 'react';
import './new-year-navbar.css';

const FONT_URL = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,600;1,500;1,600&display=swap';
const BURST_EVERY = 1500;
const SPARKS = 70;

type Spark = { x: number; y: number; z: number };
type Burst = { x: number; y: number; born: number; radius: number; color: number; sparks: Spark[] };

function makeBurst(width: number, height: number, born: number, side: number): Burst {
  const sparks: Spark[] = [];
  // Fibonacci sphere: evenly spread directions, so the burst reads as a ball and not a flat ring.
  for (let i = 0; i < SPARKS; i++) {
    const z = 1 - (2 * (i + 0.5)) / SPARKS;
    const r = Math.sqrt(1 - z * z);
    const a = i * 2.399963 + born;
    sparks.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, z });
  }
  // Alternate left and right of the greeting so the text stays clear.
  const at = side ? 0.6 + Math.random() * 0.3 : 0.1 + Math.random() * 0.3;
  return {
    x: width * at,
    y: height * (0.35 + Math.random() * 0.3),
    born,
    radius: height * (0.55 + Math.random() * 0.35),
    color: Math.random() < 0.5 ? 0 : 1,
    sparks,
  };
}

function useFireworks(ref: React.RefObject<HTMLCanvasElement>) {
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0;
    let height = 0;
    let frame = 0;
    let bursts: Burst[] = [];
    let clock = 0;
    let last = 0;
    let next = 0;
    let side = 0;

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const draw = (now: number) => {
      // Our own clock, so time spent in a hidden tab does not count.
      clock += last ? Math.min(now - last, 50) : 0;
      last = now;
      if (clock >= next) {
        bursts.push(makeBurst(width, height, clock, side));
        side = 1 - side;
        next = clock + BURST_EVERY;
      }
      context.clearRect(0, 0, width, height);
      const dark = document.documentElement.classList.contains('dark');
      const colors = dark ? ['#d9b86c', '#f3dfa8'] : ['#b08a35', '#d4ae5c'];
      bursts = bursts.filter((b) => clock - b.born < 2200);
      for (const burst of bursts) {
        const age = (clock - burst.born) / 2200;
        const spread = burst.radius * (1 - Math.pow(1 - age, 3));
        const spin = age * 0.9;
        const cos = Math.cos(spin);
        const sin = Math.sin(spin);
        context.fillStyle = context.strokeStyle = colors[burst.color];
        context.lineWidth = 0.6;
        for (const spark of burst.sparks) {
          const x = spark.x * cos - spark.z * sin;
          const z = spark.x * sin + spark.z * cos;
          const depth = 2.4 / (2.4 - z); // nearer sparks look bigger
          const sx = burst.x + x * spread * depth;
          const sy = burst.y + spark.y * spread * depth + age * age * 9;
          context.globalAlpha = (1 - age) * (0.3 + 0.35 * (z + 1));
          context.beginPath();
          context.moveTo(sx - x * spread * 0.14, sy - spark.y * spread * 0.14);
          context.lineTo(sx, sy);
          context.stroke();
          context.beginPath();
          context.arc(sx, sy, 0.75 * depth, 0, Math.PI * 2);
          context.fill();
        }
      }
      context.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };

    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    };
    const sync = () => {
      stop();
      if (still.matches) {
        bursts = [];
        context.clearRect(0, 0, width, height);
      } else if (!document.hidden) {
        frame = requestAnimationFrame(draw);
      }
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    document.addEventListener('visibilitychange', sync);
    still.addEventListener('change', sync);
    sync();
    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      still.removeEventListener('change', sync);
    };
  }, [ref]);
}

// Tilts the navbar towards the pointer and shifts the greeting a little against it.
function useTilt(ref: React.RefObject<HTMLDivElement>) {
  useEffect(() => {
    const header = ref.current?.closest('header');
    if (!header) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let x = 0;
    let y = 0;

    const apply = () => {
      frame = 0;
      header.style.setProperty('--ny-x', x.toFixed(3));
      header.style.setProperty('--ny-y', y.toFixed(3));
    };
    const move = (event: PointerEvent) => {
      // Touch would leave the bar stuck at an angle. The popover lives outside the header, so it is unaffected.
      if (still.matches || event.pointerType !== 'mouse') return;
      const box = header.getBoundingClientRect();
      x = Math.max(-1, Math.min(1, ((event.clientX - box.left) / box.width) * 2 - 1));
      y = Math.max(-1, Math.min(1, ((event.clientY - box.top) / box.height) * 2 - 1));
      frame ||= requestAnimationFrame(apply);
    };
    const leave = () => {
      x = y = 0;
      frame ||= requestAnimationFrame(apply);
    };

    header.addEventListener('pointermove', move);
    header.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      header.removeEventListener('pointermove', move);
      header.removeEventListener('pointerleave', leave);
      header.style.removeProperty('--ny-x');
      header.style.removeProperty('--ny-y');
    };
  }, [ref]);
}

/** Ivory and gold New Year layer. Render inside a <header> that has the `ny-navbar` class. */
export default function NewYearDecor({ year }: { year: string }) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useFireworks(canvas);
  useTilt(root);

  useEffect(() => {
    if (document.querySelector(`link[href="${FONT_URL}"]`)) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = FONT_URL;
    document.head.appendChild(link);
  }, []);

  return (
    <div ref={root} className="ny-decor">
      <div className="ny-backdrop" aria-hidden="true">
        <canvas ref={canvas} className="ny-canvas" />
        <div className="ny-sweep" />
        <div className="ny-edge" />
      </div>
      <div className="ny-greeting" role="img" aria-label={`Happy New Year ${year}`}>
        <span className="ny-gyro" aria-hidden="true">
          <i /><i /><i /><b />
        </span>
        <span className="ny-rule ny-rule-left" aria-hidden="true" />
        <span className="ny-words" aria-hidden="true">
          <span className="ny-hello">Happy New Year</span>
          <span className="ny-year">
            {[...year].map((digit, i) => (
              <span key={i} style={{ animationDelay: `${i * 0.14}s` }}>{digit}</span>
            ))}
          </span>
        </span>
        <span className="ny-rule ny-rule-right" aria-hidden="true" />
      </div>
    </div>
  );
}
