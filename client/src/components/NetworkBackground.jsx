import { useEffect, useRef } from 'react';

// Drifting connected points behind the sign-in showcase: a few bright hubs high up and a
// denser web across the lower half. Lines take `line` and points take `dot` (both "r,g,b").
// It pauses while the tab is hidden and stands still for people who ask for less motion.
const POSITIONS = [
  [0.04, 0.55], [0.21, 0.43], [0.32, 0.23], [0.41, 0.2], [0.56, 0.08], [0.64, 0.25], [0.74, 0.12], [0.9, 0.61],
  [0.015, 0.98], [0.13, 0.87], [0.22, 0.75], [0.31, 0.83], [0.39, 0.72], [0.45, 0.91], [0.52, 0.77], [0.61, 0.88],
  [0.7, 0.75], [0.79, 0.91], [0.91, 0.84], [0.99, 0.99], [0.09, 0.72], [0.23, 0.6], [0.33, 0.51], [0.43, 0.55],
  [0.51, 0.59], [0.59, 0.49], [0.68, 0.56], [0.78, 0.55], [0.85, 0.72], [0.15, 0.99], [0.29, 0.97], [0.37, 0.99],
  [0.47, 0.99], [0.57, 0.98], [0.67, 0.99], [0.77, 0.98], [0.87, 0.99], [0.96, 0.99], [0.55, 0.37], [0.66, 0.4],
  [0.76, 0.43], [0.4, 0.4], [0.6, 0.69], [0.72, 0.91], [0.24, 0.93], [0.84, 0.94],
].map(([x, y], index) => ({ x, y, phase: index * 2.39996, speed: 0.78 + (index % 5) * 0.108 }));

const HUBS = 8; // the first eight points are hubs: larger, linked more, and pulsing

const EDGES = (() => {
  const edges = [];
  const seen = new Set();
  POSITIONS.forEach((point, from) => {
    POSITIONS.map((other, to) => ({ to, distance: Math.hypot(point.x - other.x, point.y - other.y) }))
      .filter((edge) => edge.to !== from && edge.distance <= 0.36)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, from < HUBS ? 9 : 5)
      .forEach(({ to, distance }) => {
        const key = `${Math.min(from, to)}:${Math.max(from, to)}`;
        if (!seen.has(key)) {
          seen.add(key);
          edges.push({ from, to, distance });
        }
      });
  });
  return edges;
})();

export default function NetworkBackground({ line, dot, dark = false, className = 'login-network' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return undefined;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0;
    let height = 0;
    let frame = null;
    let lastFrame = 0;
    const origin = performance.now();

    const draw = (now) => {
      const seconds = reducedMotion.matches ? 0 : (now - origin) / 1000;
      context.clearRect(0, 0, width, height);
      const points = POSITIONS.map((point) => ({
        x: point.x * width + Math.sin(seconds * point.speed + point.phase) * (width * 0.012),
        y: point.y * height + Math.cos(seconds * point.speed * 0.8 + point.phase) * (height * 0.013),
      }));
      context.lineWidth = 0.75;
      for (const edge of EDGES) {
        const from = points[edge.from];
        const to = points[edge.to];
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.lineTo(to.x, to.y);
        context.strokeStyle = `rgba(${line},${(dark ? 0.2 : 0.16) * Math.max(0.25, 1 - edge.distance)})`;
        context.stroke();
      }
      points.forEach((point, index) => {
        const hub = index < HUBS;
        const pulse = 0.7 + Math.sin(seconds * 0.8 + index) * 0.2;
        context.beginPath();
        context.arc(point.x, point.y, hub ? 2.2 : 1.4, 0, Math.PI * 2);
        context.fillStyle = `rgba(${dot},${hub ? pulse : dark ? 0.5 : 0.42})`;
        context.shadowColor = `rgba(${dot},0.55)`;
        context.shadowBlur = hub ? 8 : 0;
        context.fill();
      });
      context.shadowBlur = 0;
    };

    const stop = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    };
    const animate = (now) => {
      frame = null;
      if (document.hidden || !width || !height || reducedMotion.matches) return;
      if (now - lastFrame >= 1000 / 30) {
        draw(now);
        lastFrame = now;
      }
      frame = requestAnimationFrame(animate);
    };
    const restart = () => {
      stop();
      if (!width || !height || document.hidden) return;
      draw(performance.now());
      if (!reducedMotion.matches) frame = requestAnimationFrame(animate);
    };
    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      width = bounds.width;
      height = bounds.height;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      restart();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    document.addEventListener('visibilitychange', restart);
    reducedMotion.addEventListener('change', restart);
    resize();
    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener('visibilitychange', restart);
      reducedMotion.removeEventListener('change', restart);
    };
  }, [line, dot, dark]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
