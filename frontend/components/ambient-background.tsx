"use client";

import { useEffect, useRef } from "react";

interface Star {
  x: number;
  y: number;
  r: number;
  baseAlpha: number;
  phase: number;
  speed: number;
  driftY: number;
}

export function AmbientBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };

    function resize() {
      if (!canvas || !ctx) return;
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function onPointerMove(e: PointerEvent) {
      pointer.tx = e.clientX / Math.max(1, width);
      pointer.ty = e.clientY / Math.max(1, height);
    }

    resize();
    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    const starCount = Math.max(28, Math.min(60, Math.floor((width * height) / 26000)));
    const stars: Star[] = Array.from({ length: starCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height * 0.85,
      r: Math.random() * 1.35 + 0.6,
      baseAlpha: Math.random() * 0.55 + 0.25,
      phase: Math.random() * Math.PI * 2,
      speed: Math.random() * 0.02 + 0.008,
      driftY: Math.random() * 0.1 + 0.025,
    }));

    const waves = [
      { yRatio: 0.62, amp1: 120, amp2: 44, freq1: 1.05, freq2: 2.1, speed: 0.00032, phase: 0.4, strokeWidth: 2.0, alpha: 0.68, glowAlpha: 0.22, fillAlpha: 0.055 },
      { yRatio: 0.72, amp1: 140, amp2: 52, freq1: 0.9, freq2: 1.7, speed: -0.00025, phase: 2.1, strokeWidth: 1.6, alpha: 0.5, glowAlpha: 0.16, fillAlpha: 0.04 },
      { yRatio: 0.52, amp1: 98, amp2: 36, freq1: 1.25, freq2: 2.4, speed: 0.0002, phase: 4.3, strokeWidth: 1.25, alpha: 0.36, glowAlpha: 0.12, fillAlpha: 0.025 },
      { yRatio: 0.82, amp1: 90, amp2: 30, freq1: 1.1, freq2: 1.9, speed: -0.00018, phase: 5.5, strokeWidth: 1.1, alpha: 0.28, glowAlpha: 0.09, fillAlpha: 0.02 },
    ];

    let rafId = 0;

    function drawFrame(t: number) {
      if (!ctx) return;
      pointer.x += (pointer.tx - pointer.x) * 0.03;
      pointer.y += (pointer.ty - pointer.y) * 0.03;

      ctx.fillStyle = "#060608";
      ctx.fillRect(0, 0, width, height);

      const bgGlow = ctx.createRadialGradient(
        width * (0.5 + (pointer.x - 0.5) * 0.2),
        height * 0.72,
        10,
        width * 0.5,
        height * 0.72,
        Math.max(width, height) * 0.65
      );
      bgGlow.addColorStop(0, "rgba(255, 255, 255, 0.04)");
      bgGlow.addColorStop(0.5, "rgba(180, 180, 195, 0.015)");
      bgGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, width, height);

      const steps = Math.max(64, Math.floor(width / 16));
      for (let wi = 0; wi < waves.length; wi++) {
        const w = waves[wi];
        const baseY = height * w.yRatio + (pointer.y - 0.5) * (24 + wi * 8);
        const shift = t * w.speed + w.phase + (pointer.x - 0.5) * 0.7;

        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = u * width;
          const curve =
            Math.sin(u * Math.PI * 2 * w.freq1 + shift) * w.amp1 * (height / 820) +
            Math.cos(u * Math.PI * 2 * w.freq2 - shift * 0.75) * w.amp2 * (height / 820);
          pts.push({ x, y: baseY + curve });
        }

        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.lineTo(width, height);
        ctx.lineTo(0, height);
        ctx.closePath();

        const fillGrad = ctx.createLinearGradient(0, baseY - w.amp1, 0, height);
        fillGrad.addColorStop(0, `rgba(255, 255, 255, ${w.fillAlpha})`);
        fillGrad.addColorStop(0.55, `rgba(180, 180, 195, ${w.fillAlpha * 0.3})`);
        fillGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = fillGrad;
        ctx.fill();

        const highlightCenter = 0.5 + 0.42 * Math.sin(t * 0.00022 + w.phase);
        const lineGrad = ctx.createLinearGradient(0, 0, width, 0);
        const leftStop = Math.max(0, highlightCenter - 0.28);
        const rightStop = Math.min(1, highlightCenter + 0.28);

        lineGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
        if (leftStop > 0.02) lineGrad.addColorStop(leftStop, `rgba(212, 212, 216, ${w.alpha * 0.16})`);
        lineGrad.addColorStop(highlightCenter, `rgba(255, 255, 255, ${w.alpha})`);
        if (rightStop < 0.98) lineGrad.addColorStop(rightStop, `rgba(212, 212, 216, ${w.alpha * 0.16})`);
        lineGrad.addColorStop(1, "rgba(255, 255, 255, 0)");

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = w.strokeWidth + 6;
        ctx.globalAlpha = w.glowAlpha;
        ctx.stroke();

        ctx.lineWidth = w.strokeWidth;
        ctx.globalAlpha = 1;
        ctx.stroke();
        ctx.restore();
      }

      for (const s of stars) {
        if (!prefersReduced) {
          s.phase += s.speed;
          s.y -= s.driftY;
          if (s.y < -4) {
            s.y = height * 0.85;
            s.x = Math.random() * width;
          }
        }
        const twinkle = 0.55 + 0.45 * Math.sin(s.phase);
        const alpha = s.baseAlpha * twinkle;
        const sg = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 3.8);
        sg.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
        sg.addColorStop(0.35, `rgba(228, 228, 231, ${alpha * 0.4})`);
        sg.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * 3.8, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!prefersReduced) rafId = window.requestAnimationFrame(drawFrame);
    }

    if (prefersReduced) drawFrame(0);
    else rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 block h-full w-full"
    />
  );
}
