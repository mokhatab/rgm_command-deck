"use client";

import { useEffect, useRef, type HTMLAttributes, type ReactNode } from "react";

export interface ProMaxSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  variant?: "light" | "dark";
  showRim?: boolean;
  spotlightRadiusPx?: number;
}

/**
 * ProMax interactive spotlight surface driven by pointermove + ResizeObserver
 * with GPU CSS custom property updates (no per-frame React re-renders).
 */
export function ProMaxSurface({
  children,
  variant = "light",
  showRim = false,
  spotlightRadiusPx,
  className = "",
  ...rest
}: ProMaxSurfaceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const pendingCoordsRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }

    const updateRadius = () => {
      const rect = el.getBoundingClientRect();
      const computed =
        spotlightRadiusPx ?? Math.max(280, Math.min(620, Math.round(Math.max(rect.width, rect.height) * 0.48)));
      el.style.setProperty("--spot-outer", `${computed}px`);
    };

    updateRadius();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateRadius) : null;
    observer?.observe(el);

    return () => {
      observer?.disconnect();
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
      }
    };
  }, [spotlightRadiusPx]);

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" && event.pointerType !== "pen") {
      return;
    }
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const rect = el.getBoundingClientRect();
    pendingCoordsRef.current = {
      x: Math.round(event.clientX - rect.left),
      y: Math.round(event.clientY - rect.top),
    };

    if (frameRef.current === null) {
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null;
        const coords = pendingCoordsRef.current;
        const target = containerRef.current;
        if (!coords || !target) {
          return;
        }
        target.style.setProperty("--ptr-x", `${coords.x}px`);
        target.style.setProperty("--ptr-y", `${coords.y}px`);
        target.style.setProperty("--ptr-active", "1");
      });
    }
  };

  const handlePointerLeave = () => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    const el = containerRef.current;
    if (el) {
      el.style.setProperty("--ptr-active", "0");
    }
  };

  const surfaceVariantClass = variant === "dark" ? "promax-pointer-surface--dark" : "";

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`promax-pointer-surface ${surfaceVariantClass} ${className}`.trim()}
      {...rest}
    >
      <div className="promax-pointer-halo" aria-hidden="true" />
      {showRim ? <div className="promax-pointer-rim" aria-hidden="true" /> : null}
      <div className="promax-pointer-content">{children}</div>
    </div>
  );
}
