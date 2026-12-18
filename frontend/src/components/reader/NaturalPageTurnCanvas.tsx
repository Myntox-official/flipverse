import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import type { PaperFinish, PaperHardness, ReadingDirection } from '../../types';

export interface PageSlotMeta {
  rotation?: number;
  isBlank?: boolean;
  label?: string;
}

export interface NaturalPageTurnHandle {
  turnNext: (cornerV?: CornerV) => void;
  turnPrev: (cornerV?: CornerV) => void;
}

export interface NaturalPageTurnProps {
  /** Ordered array of resolved R2 page image URLs (0-indexed) */
  pageUrls: string[];
  /** Optional metadata for blank/rotated pages aligned by 0-based index */
  pageMeta?: PageSlotMeta[];
  /** Index of the currently visible left/single page (0 = pages 1-2 in 2P, or page 1 in 1P) */
  spreadStartIndex: number;
  /** Logical single-page dimensions (e.g., 520 x 680) */
  pageWidth?: number;
  pageHeight?: number;
  /** Turn duration in ms (matches Editor Flip Speed slider, default 620) */
  flipSpeedMs?: number;
  paperHardness?: PaperHardness;
  paperFinish?: PaperFinish;
  hardcoverSpine?: boolean;
  isSinglePage?: boolean;
  readingDirection?: ReadingDirection;
  /** Called atomically when a turn finishes landing */
  onSpreadChange: (nextSpreadStartIndex: number) => void;
  /** Optional audio callback triggered near flip midpoint */
  onFlipSound?: () => void;
  /** Optional curl state callback so parent can hide/fade overlays while turning */
  onCurlingChange?: (curling: boolean) => void;
  className?: string;
}

interface Pt {
  x: number;
  y: number;
}

type TurnDir = 'next' | 'prev';
type CornerV = 'top' | 'bottom';

interface ActiveCurl {
  dir: TurnDir;
  cornerV: CornerV;
  pos: Pt;
  target: Pt;
  mode: 'peek' | 'drag' | 'animating';
  animStart?: Pt;
  animEnd?: Pt;
  animStartTime?: number;
  animDuration?: number;
  commitOnFinish?: boolean;
  soundPlayed?: boolean;
}

/* ---------- Pure 2D Geometry Helpers ---------- */

/** Constrain dragged corner P so the sheet stays physically attached to the spine */
function clampToSpine(
  p: Pt,
  W: number,
  H: number,
  dir: TurnDir,
  cornerV: CornerV,
  isSinglePage: boolean
): Pt {
  const spineX = isSinglePage ? 0 : W;
  const spineTop: Pt = { x: spineX, y: 0 };
  const spineBot: Pt = { x: spineX, y: H };
  const nearSpine = cornerV === 'bottom' ? spineBot : spineTop;
  const farSpine = cornerV === 'bottom' ? spineTop : spineBot;
  const maxNear = W;
  const maxFar = Math.hypot(W, H);

  let x = p.x;
  let y = p.y;

  let dx = x - nearSpine.x;
  let dy = y - nearSpine.y;
  let d = Math.hypot(dx, dy);
  if (d > maxNear && d > 0.0001) {
    x = nearSpine.x + (dx / d) * maxNear;
    y = nearSpine.y + (dy / d) * maxNear;
  }

  dx = x - farSpine.x;
  dy = y - farSpine.y;
  d = Math.hypot(dx, dy);
  if (d > maxFar && d > 0.0001) {
    x = farSpine.x + (dx / d) * maxFar;
    y = farSpine.y + (dy / d) * maxFar;
  }

  const maxX = isSinglePage ? W : 2 * W;
  if (dir === 'next') {
    x = Math.min(maxX - 0.5, Math.max(0, x));
  } else {
    x = Math.max(0.5, Math.min(maxX, x));
  }

  return { x, y };
}

/** Sutherland-Hodgman polygon clip against half-plane: (X - M) . N <= 0 */
function clipPolygonHalfPlane(poly: Pt[], m: Pt, n: Pt): Pt[] {
  if (poly.length === 0) return [];
  const out: Pt[] = [];
  const dist = (p: Pt) => (p.x - m.x) * n.x + (p.y - m.y) * n.y;

  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const next = poly[(i + 1) % poly.length];
    const dc = dist(curr);
    const dn = dist(next);
    const currIn = dc <= 0;
    const nextIn = dn <= 0;

    if (currIn && nextIn) {
      out.push(next);
    } else if (currIn && !nextIn) {
      const t = dc / (dc - dn);
      out.push({ x: curr.x + t * (next.x - curr.x), y: curr.y + t * (next.y - curr.y) });
    } else if (!currIn && nextIn) {
      const t = dc / (dc - dn);
      out.push({ x: curr.x + t * (next.x - curr.x), y: curr.y + t * (next.y - curr.y) });
      out.push(next);
    }
  }
  return out;
}

function reflectPoint(p: Pt, m: Pt, n: Pt): Pt {
  const dot = (p.x - m.x) * n.x + (p.y - m.y) * n.y;
  return { x: p.x - 2 * dot * n.x, y: p.y - 2 * dot * n.y };
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/* ---------- Component ---------- */

export const NaturalPageTurnCanvas = forwardRef<NaturalPageTurnHandle, NaturalPageTurnProps>(
  (
    {
      pageUrls,
      pageMeta,
      spreadStartIndex,
      pageWidth = 500,
      pageHeight = 660,
      flipSpeedMs = 620,
      paperHardness = 'medium',
      paperFinish = 'satin',
      hardcoverSpine = true,
      isSinglePage = false,
      readingDirection = 'ltr',
      onSpreadChange,
      onFlipSound,
      onCurlingChange,
      className = ''
    },
    ref
  ) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
    const curlRef = useRef<ActiveCurl | null>(null);
    const pointerDownRef = useRef<{ pt: Pt; time: number; moved: boolean } | null>(null);
    const rafRef = useRef<number | null>(null);
    const queuedTurnsRef = useRef<Array<{ dir: TurnDir; cornerV: CornerV }>>([]);
    const lastCurlingNotifiedRef = useRef(false);

    const stepSize = isSinglePage ? 1 : 2;
    const isRtl = readingDirection === 'rtl';
    const canAdvanceForward = spreadStartIndex + stepSize < pageUrls.length;
    const canStepBackward = spreadStartIndex - stepSize >= 0;

    // Visual-side logical availability (mirrors readingDirection when RTL)
    const canGoRightVisual = isRtl ? canStepBackward : canAdvanceForward;
    const canGoLeftVisual = isRtl ? canAdvanceForward : canStepBackward;

    const notifyCurling = useCallback(
      (isCurling: boolean) => {
        if (lastCurlingNotifiedRef.current !== isCurling) {
          lastCurlingNotifiedRef.current = isCurling;
          onCurlingChange?.(isCurling);
        }
      },
      [onCurlingChange]
    );

    const getLoadedImage = useCallback(
      (index: number): HTMLImageElement | null => {
        if (index < 0 || index >= pageUrls.length) return null;
        const url = pageUrls[index];
        if (!url) return null;
        const cached = imgCacheRef.current.get(url);
        if (cached && cached.complete && cached.naturalWidth > 0) return cached;
        return null;
      },
      [pageUrls]
    );

    const drawPageSlot = useCallback(
      (
        ctx: CanvasRenderingContext2D,
        pageIndex: number,
        x: number,
        y: number,
        w: number,
        h: number
      ) => {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(x, y, w, h);

        if (pageIndex < 0 || pageIndex >= pageUrls.length) {
          if (pageUrls.length > 0 && pageIndex >= pageUrls.length) {
            ctx.fillStyle = '#EDF1F5';
            ctx.fillRect(x, y, w, h);
            ctx.fillStyle = '#5A657D';
            ctx.font = '600 12px "DM Sans", system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('End of Publication', x + w / 2, y + h / 2);
          }
          return;
        }

        const meta = pageMeta?.[pageIndex];
        if (meta?.isBlank) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(x, y, w, h);
          ctx.fillStyle = '#5A657D';
          ctx.font = '600 12px "DM Sans", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(meta.label || `Page ${pageIndex + 1}`, x + w / 2, y + h / 2);
          return;
        }

        const img = getLoadedImage(pageIndex);
        if (!img) return;

        const rot = meta?.rotation || 0;
        const swapped = rot === 90 || rot === 270;
        const iw = swapped ? img.naturalHeight : img.naturalWidth;
        const ih = swapped ? img.naturalWidth : img.naturalHeight;
        const scale = Math.min(w / Math.max(1, iw), h / Math.max(1, ih));
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;

        if (rot === 0) {
          const dx = x + (w - dw) / 2;
          const dy = y + (h - dh) / 2;
          ctx.drawImage(img, dx, dy, dw, dh);
        } else {
          ctx.save();
          ctx.translate(x + w / 2, y + h / 2);
          ctx.rotate((rot * Math.PI) / 180);
          ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
          ctx.restore();
        }
      },
      [getLoadedImage, pageMeta, pageUrls.length]
    );

    const resolveVisualIndex = useCallback(
      (baseIndex: number, side: 'left' | 'right' | 'single'): number => {
        if (side === 'single') return baseIndex;
        if (isRtl) {
          return side === 'left' ? baseIndex + 1 : baseIndex;
        }
        return side === 'left' ? baseIndex : baseIndex + 1;
      },
      [isRtl]
    );

    const nextIndexFromDir = useCallback(
      (dir: TurnDir): number => {
        const delta = (dir === 'next' ? 1 : -1) * (isRtl ? -stepSize : stepSize);
        return Math.max(0, Math.min(Math.max(0, pageUrls.length - 1), spreadStartIndex + delta));
      },
      [isRtl, pageUrls.length, spreadStartIndex, stepSize]
    );

    /** Main 60fps Canvas Render Pass */
    const renderFrame = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = pageWidth;
      const H = pageHeight;
      const totalW = isSinglePage ? W : W * 2;

      if (canvas.width !== Math.round(totalW * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(totalW * dpr);
        canvas.height = Math.round(H * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, totalW, H);

      if (isSinglePage) {
        drawPageSlot(ctx, spreadStartIndex, 0, 0, W, H);
        // Subtle left binding gutter shadow in 1P mode
        const leftGutter = ctx.createLinearGradient(0, 0, 22, 0);
        leftGutter.addColorStop(0, hardcoverSpine ? 'rgba(15, 23, 42, 0.16)' : 'rgba(15, 23, 42, 0.1)');
        leftGutter.addColorStop(1, 'rgba(15, 23, 42, 0)');
        ctx.fillStyle = leftGutter;
        ctx.fillRect(0, 0, 22, H);
      } else {
        // 1. Draw current resting spread (Left + Right)
        drawPageSlot(ctx, resolveVisualIndex(spreadStartIndex, 'left'), 0, 0, W, H);
        drawPageSlot(ctx, resolveVisualIndex(spreadStartIndex, 'right'), W, 0, W, H);

        // 2. Permanent subtle center spine crease shadow
        const spineWidth = hardcoverSpine ? 34 : 22;
        const spineGrad = ctx.createLinearGradient(W - spineWidth, 0, W + spineWidth, 0);
        spineGrad.addColorStop(0, 'rgba(15, 23, 42, 0)');
        spineGrad.addColorStop(0.38, 'rgba(15, 23, 42, 0.06)');
        spineGrad.addColorStop(0.5, hardcoverSpine ? 'rgba(15, 23, 42, 0.22)' : 'rgba(15, 23, 42, 0.14)');
        spineGrad.addColorStop(0.62, 'rgba(15, 23, 42, 0.05)');
        spineGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
        ctx.fillStyle = spineGrad;
        ctx.fillRect(W - spineWidth, 0, spineWidth * 2, H);
      }

      // 3. Draw active natural page curl
      const curl = curlRef.current;
      notifyCurling(Boolean(curl && (curl.mode === 'drag' || curl.mode === 'animating')));

      if (curl) {
        const originCorner: Pt = {
          x: curl.dir === 'next' ? totalW : 0,
          y: curl.cornerV === 'bottom' ? H : 0
        };
        const P = clampToSpine(curl.pos, W, H, curl.dir, curl.cornerV, isSinglePage);
        const dx = P.x - originCorner.x;
        const dy = P.y - originCorner.y;
        const dist = Math.hypot(dx, dy);

        if (dist > 1) {
          const M: Pt = { x: (originCorner.x + P.x) / 2, y: (originCorner.y + P.y) / 2 };
          const N: Pt = { x: dx / dist, y: dy / dist };
          const progress = Math.min(1, dist / totalW);

          const activePageRect: Pt[] = isSinglePage
            ? [
                { x: 0, y: 0 },
                { x: W, y: 0 },
                { x: W, y: H },
                { x: 0, y: H }
              ]
            : curl.dir === 'next'
              ? [
                  { x: W, y: 0 },
                  { x: 2 * W, y: 0 },
                  { x: 2 * W, y: H },
                  { x: W, y: H }
                ]
              : [
                  { x: 0, y: 0 },
                  { x: W, y: 0 },
                  { x: W, y: H },
                  { x: 0, y: H }
                ];

          const peeledPoly = clipPolygonHalfPlane(activePageRect, M, N);

          if (peeledPoly.length >= 3) {
            const destSpreadStart = nextIndexFromDir(curl.dir);

            // 3A. Draw revealed underlying page inside peeledPoly
            ctx.save();
            tracePoly(ctx, peeledPoly);
            ctx.clip();

            if (isSinglePage) {
              drawPageSlot(ctx, destSpreadStart, 0, 0, W, H);
            } else if (curl.dir === 'next') {
              drawPageSlot(ctx, resolveVisualIndex(destSpreadStart, 'right'), W, 0, W, H);
            } else {
              drawPageSlot(ctx, resolveVisualIndex(destSpreadStart, 'left'), 0, 0, W, H);
            }

            // Dynamic cast shadow thrown by curling sheet onto page beneath
            const shadowSpread =
              (paperHardness === 'soft' ? 56 : paperHardness === 'stiff' ? 28 : 42) *
              (0.4 + 0.6 * (1 - progress * 0.5));
            const underShadow = ctx.createLinearGradient(
              M.x,
              M.y,
              M.x - N.x * shadowSpread,
              M.y - N.y * shadowSpread
            );
            underShadow.addColorStop(0, `rgba(15, 23, 42, ${0.28 * (1 - progress * 0.35)})`);
            underShadow.addColorStop(0.45, `rgba(15, 23, 42, ${0.1 * (1 - progress * 0.35)})`);
            underShadow.addColorStop(1, 'rgba(15, 23, 42, 0)');
            ctx.fillStyle = underShadow;
            ctx.fillRect(0, 0, totalW, H);
            ctx.restore();

            // 3B. Compute reflected folded flap polygon
            const flapPoly = peeledPoly.map((pt) => reflectPoint(pt, M, N));

            // Ambient drop shadow cast by lifted flap
            ctx.save();
            ctx.shadowColor = `rgba(15, 23, 42, ${0.22 * Math.sin(Math.min(1, progress) * Math.PI * 0.85 + 0.15)})`;
            ctx.shadowBlur = paperHardness === 'soft' ? 24 : 16;
            ctx.shadowOffsetX = curl.dir === 'next' ? -6 : 6;
            ctx.shadowOffsetY = 4;
            tracePoly(ctx, flapPoly);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.restore();

            // 3C. Draw real backside page artwork onto folded flap
            ctx.save();
            tracePoly(ctx, flapPoly);
            ctx.clip();

            ctx.translate(M.x, M.y);
            ctx.transform(
              1 - 2 * N.x * N.x,
              -2 * N.x * N.y,
              -2 * N.x * N.y,
              1 - 2 * N.y * N.y,
              0,
              0
            );
            ctx.translate(-M.x, -M.y);

            if (isSinglePage) {
              // Subtle off-white verso paper backing for single page peel
              ctx.fillStyle = '#F8FAFC';
              ctx.fillRect(0, 0, W, H);
            } else if (curl.dir === 'next') {
              ctx.translate(2 * W, 0);
              ctx.scale(-1, 1);
              drawPageSlot(ctx, resolveVisualIndex(destSpreadStart, 'left'), 0, 0, W, H);
            } else {
              ctx.translate(W, 0);
              ctx.scale(-1, 1);
              drawPageSlot(ctx, resolveVisualIndex(destSpreadStart, 'right'), 0, 0, W, H);
            }
            ctx.restore();

            // 3D. Cylindrical paper highlight & crease lighting across folded flap
            ctx.save();
            tracePoly(ctx, flapPoly);
            ctx.clip();

            const sheenWidth = paperHardness === 'soft' ? 72 : paperHardness === 'stiff' ? 36 : 54;
            const sheenAlpha =
              paperFinish === 'glossy' ? 0.34 : paperFinish === 'matte' ? 0.1 : 0.2;

            const curlGrad = ctx.createLinearGradient(
              M.x,
              M.y,
              M.x + N.x * sheenWidth,
              M.y + N.y * sheenWidth
            );
            curlGrad.addColorStop(0, 'rgba(15, 23, 42, 0.18)');
            curlGrad.addColorStop(0.22, `rgba(255, 255, 255, ${sheenAlpha})`);
            curlGrad.addColorStop(0.55, 'rgba(15, 23, 42, 0.04)');
            curlGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = curlGrad;
            ctx.fillRect(0, 0, totalW, H);

            ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
            ctx.lineWidth = 1;
            tracePoly(ctx, flapPoly);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      ctx.restore();
    }, [
      drawPageSlot,
      hardcoverSpine,
      isSinglePage,
      nextIndexFromDir,
      notifyCurling,
      pageHeight,
      pageWidth,
      paperFinish,
      paperHardness,
      resolveVisualIndex,
      spreadStartIndex
    ]);

    const scheduleTick = useCallback(() => {
      if (rafRef.current !== null) return;

      const tick = (now: number) => {
        rafRef.current = null;
        const curl = curlRef.current;

        if (!curl) {
          renderFrame();
          return;
        }

        const totalW = isSinglePage ? pageWidth : pageWidth * 2;

        if (curl.mode === 'peek') {
          const lerp = 0.22;
          curl.pos.x += (curl.target.x - curl.pos.x) * lerp;
          curl.pos.y += (curl.target.y - curl.pos.y) * lerp;
          renderFrame();

          const settled = Math.hypot(curl.target.x - curl.pos.x, curl.target.y - curl.pos.y) < 0.4;
          if (!settled) {
            rafRef.current = requestAnimationFrame(tick);
          } else {
            const originX = curl.dir === 'next' ? totalW : 0;
            const originY = curl.cornerV === 'bottom' ? pageHeight : 0;
            if (Math.hypot(curl.target.x - originX, curl.target.y - originY) < 1) {
              curlRef.current = null;
              renderFrame();
            }
          }
          return;
        }

        if (
          curl.mode === 'animating' &&
          curl.animStart &&
          curl.animEnd &&
          curl.animStartTime !== undefined &&
          curl.animDuration
        ) {
          const rawT = Math.min(1, (now - curl.animStartTime) / curl.animDuration);
          const t = easeOutCubic(rawT);
          const arcLift = curl.commitOnFinish
            ? Math.sin(rawT * Math.PI) * (curl.cornerV === 'bottom' ? -42 : 42)
            : 0;

          curl.pos = {
            x: curl.animStart.x + (curl.animEnd.x - curl.animStart.x) * t,
            y: curl.animStart.y + (curl.animEnd.y - curl.animStart.y) * t + arcLift
          };

          if (curl.commitOnFinish && !curl.soundPlayed && rawT >= 0.25) {
            curl.soundPlayed = true;
            onFlipSound?.();
          }

          renderFrame();

          if (rawT < 1) {
            rafRef.current = requestAnimationFrame(tick);
          } else {
            const shouldCommit = curl.commitOnFinish;
            const dir = curl.dir;
            curlRef.current = null;
            if (shouldCommit) {
              onSpreadChange(nextIndexFromDir(dir));
            } else {
              renderFrame();
            }
          }
          return;
        }

        renderFrame();
      };

      rafRef.current = requestAnimationFrame(tick);
    }, [isSinglePage, nextIndexFromDir, onFlipSound, onSpreadChange, pageHeight, pageWidth, renderFrame]);

    // Preload & decode pages [spread - 4 .. spread + 5] with zero CORS break on public/presigned R2 URLs
    useEffect(() => {
      let active = true;
      const start = Math.max(0, spreadStartIndex - 4);
      const end = Math.min(pageUrls.length - 1, spreadStartIndex + 5);

      for (let i = start; i <= end; i++) {
        const url = pageUrls[i];
        if (!url || imgCacheRef.current.has(url)) continue;
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
        imgCacheRef.current.set(url, img);

        const onReady = () => {
          if (active) renderFrame();
        };
        if (typeof img.decode === 'function') {
          img.decode().then(onReady).catch(() => {
            img.onload = onReady;
          });
        } else {
          img.onload = onReady;
        }
      }

      renderFrame();
      return () => {
        active = false;
      };
    }, [pageUrls, spreadStartIndex, renderFrame]);

    useEffect(() => {
      return () => {
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      };
    }, []);

    const triggerVisualTurn = useCallback(
      (dir: TurnDir, cornerV: CornerV = 'bottom') => {
        if (dir === 'next' && !canGoRightVisual) return;
        if (dir === 'prev' && !canGoLeftVisual) return;

        if (curlRef.current?.mode === 'animating') {
          if (queuedTurnsRef.current.length < 3) {
            queuedTurnsRef.current.push({ dir, cornerV });
          }
          return;
        }

        const reduced =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (reduced) {
          onFlipSound?.();
          onSpreadChange(nextIndexFromDir(dir));
          return;
        }

        const totalW = isSinglePage ? pageWidth : pageWidth * 2;
        const startX = dir === 'next' ? totalW - 2 : 2;
        const endX = dir === 'next' ? 0 : totalW;
        const cornerY = cornerV === 'bottom' ? pageHeight : 0;

        const currentPos = curlRef.current?.pos ?? { x: startX, y: cornerY };
        curlRef.current = {
          dir,
          cornerV,
          pos: { ...currentPos },
          target: { x: endX, y: cornerY },
          mode: 'animating',
          animStart: { ...currentPos },
          animEnd: { x: endX, y: cornerY },
          animStartTime: performance.now(),
          animDuration: flipSpeedMs,
          commitOnFinish: true,
          soundPlayed: false
        };
        scheduleTick();
      },
      [
        canGoLeftVisual,
        canGoRightVisual,
        flipSpeedMs,
        isSinglePage,
        nextIndexFromDir,
        onFlipSound,
        onSpreadChange,
        pageHeight,
        pageWidth,
        scheduleTick
      ]
    );

    // Drain any queued turn cleanly after previous turn commits
    useEffect(() => {
      if (curlRef.current?.mode === 'animating' || queuedTurnsRef.current.length === 0) return;
      const next = queuedTurnsRef.current.shift();
      if (!next) return;
      const timer = window.setTimeout(() => {
        triggerVisualTurn(next.dir, next.cornerV);
      }, 16);
      return () => window.clearTimeout(timer);
    }, [spreadStartIndex, triggerVisualTurn]);

    useImperativeHandle(
      ref,
      () => ({
        turnNext: (cornerV = 'bottom') => triggerVisualTurn(isRtl ? 'prev' : 'next', cornerV),
        turnPrev: (cornerV = 'bottom') => triggerVisualTurn(isRtl ? 'next' : 'prev', cornerV)
      }),
      [isRtl, triggerVisualTurn]
    );

    /* ---------- Pointer / Touch Handlers ---------- */

    const totalW = isSinglePage ? pageWidth : pageWidth * 2;

    const toLogicalPoint = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
      const rect = e.currentTarget.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * totalW,
        y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * pageHeight
      };
    };

    const detectCornerZone = (pt: Pt): { dir: TurnDir; cornerV: CornerV } | null => {
      const zone = 110;
      const isBottom = pt.y > pageHeight - zone;
      const isTop = pt.y < zone;
      if (!isBottom && !isTop) return null;

      if (pt.x > totalW - zone && canGoRightVisual) {
        return { dir: 'next', cornerV: isBottom ? 'bottom' : 'top' };
      }
      if (pt.x < zone && canGoLeftVisual && !isSinglePage) {
        return { dir: 'prev', cornerV: isBottom ? 'bottom' : 'top' };
      }
      if (isSinglePage && pt.x < zone && canGoLeftVisual) {
        return { dir: 'prev', cornerV: isBottom ? 'bottom' : 'top' };
      }
      return null;
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const pt = toLogicalPoint(e);
      const curl = curlRef.current;

      if (curl && curl.mode === 'drag') {
        if (
          pointerDownRef.current &&
          Math.hypot(pt.x - pointerDownRef.current.pt.x, pt.y - pointerDownRef.current.pt.y) > 8
        ) {
          pointerDownRef.current.moved = true;
        }
        curl.pos = pt;
        renderFrame();
        return;
      }

      if (curl && curl.mode === 'animating') return;

      const zone = detectCornerZone(pt);
      if (zone) {
        const originX = zone.dir === 'next' ? totalW : 0;
        const originY = zone.cornerV === 'bottom' ? pageHeight : 0;
        const peekTarget: Pt = {
          x: originX + (zone.dir === 'next' ? -46 : 46),
          y: originY + (zone.cornerV === 'bottom' ? -28 : 28)
        };

        if (!curl || curl.dir !== zone.dir || curl.cornerV !== zone.cornerV) {
          curlRef.current = {
            dir: zone.dir,
            cornerV: zone.cornerV,
            pos: { x: originX, y: originY },
            target: peekTarget,
            mode: 'peek'
          };
        } else {
          curl.target = peekTarget;
        }
        scheduleTick();
      } else if (curl && curl.mode === 'peek') {
        const originX = curl.dir === 'next' ? totalW : 0;
        const originY = curl.cornerV === 'bottom' ? pageHeight : 0;
        curl.target = { x: originX, y: originY };
        scheduleTick();
      }
    };

    const handlePointerLeave = () => {
      const curl = curlRef.current;
      if (curl && curl.mode === 'peek') {
        const originX = curl.dir === 'next' ? totalW : 0;
        const originY = curl.cornerV === 'bottom' ? pageHeight : 0;
        curl.target = { x: originX, y: originY };
        scheduleTick();
      }
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (curlRef.current?.mode === 'animating') return;
      const pt = toLogicalPoint(e);
      const midX = isSinglePage ? pageWidth * 0.32 : pageWidth;
      const dir: TurnDir = pt.x >= midX ? 'next' : 'prev';
      if ((dir === 'next' && !canGoRightVisual) || (dir === 'prev' && !canGoLeftVisual)) return;

      const cornerV: CornerV = pt.y >= pageHeight / 2 ? 'bottom' : 'top';
      e.currentTarget.setPointerCapture(e.pointerId);
      pointerDownRef.current = { pt, time: performance.now(), moved: false };

      const startPos = curlRef.current?.mode === 'peek' ? curlRef.current.pos : pt;
      curlRef.current = {
        dir,
        cornerV,
        pos: startPos,
        target: startPos,
        mode: 'drag'
      };
      renderFrame();
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const curl = curlRef.current;
      const down = pointerDownRef.current;
      pointerDownRef.current = null;
      if (!curl || curl.mode !== 'drag') return;

      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      const pt = toLogicalPoint(e);
      const cornerY = curl.cornerV === 'bottom' ? pageHeight : 0;

      if (down && !down.moved) {
        triggerVisualTurn(curl.dir, curl.cornerV);
        return;
      }

      const elapsed = Math.max(16, performance.now() - (down?.time ?? 0));
      const velocityX = down ? (pt.x - down.pt.x) / elapsed : 0;
      const progress = curl.dir === 'next' ? (totalW - pt.x) / totalW : pt.x / totalW;
      const fastFlick = curl.dir === 'next' ? velocityX < -0.45 : velocityX > 0.45;
      const shouldCommit = progress > 0.32 || fastFlick;

      const destX = shouldCommit
        ? curl.dir === 'next'
          ? 0
          : totalW
        : curl.dir === 'next'
          ? totalW
          : 0;

      const remainingDist = Math.abs(destX - curl.pos.x) / Math.max(1, totalW);
      curl.mode = 'animating';
      curl.animStart = { ...curl.pos };
      curl.animEnd = { x: destX, y: cornerY };
      curl.animStartTime = performance.now();
      curl.animDuration = Math.max(180, Math.round(flipSpeedMs * Math.max(0.35, remainingDist)));
      curl.commitOnFinish = shouldCommit;
      curl.soundPlayed = false;
      scheduleTick();
    };

    return (
      <div
        className={`relative select-none rounded-lg shadow-[0_24px_56px_-14px_rgba(15,23,42,0.22),0_8px_20px_-8px_rgba(15,23,42,0.12)] ${className}`}
        style={{ width: '100%', height: '100%' }}
      >
        {/* Subtle stacked paper edges left & right for book thickness */}
        {!isSinglePage && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-1.5 -left-1.5 w-1.5 rounded-l bg-gradient-to-r from-slate-300 via-white to-slate-200 border-y border-l border-slate-300/70"
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-1.5 -right-1.5 w-1.5 rounded-r bg-gradient-to-l from-slate-300 via-white to-slate-200 border-y border-r border-slate-300/70"
        />

        <canvas
          ref={canvasRef}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="h-full w-full block rounded-[4px] touch-none cursor-grab active:cursor-grabbing"
        />
      </div>
    );
  }
);
NaturalPageTurnCanvas.displayName = 'NaturalPageTurnCanvas';
