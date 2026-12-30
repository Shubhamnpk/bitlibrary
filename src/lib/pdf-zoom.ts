export const MIN_PDF_ZOOM = 1;
export const MAX_PDF_ZOOM = 5;

export const clampPdfZoom = (value: number): number =>
  Number.isFinite(value) ? Math.max(MIN_PDF_ZOOM, Math.min(MAX_PDF_ZOOM, Number(value.toFixed(3)))) : MIN_PDF_ZOOM;

export const wheelDeltaPixels = (delta: number, mode: number, pagePixels = 800): number =>
  !Number.isFinite(delta) ? 0 : delta * (mode === 1 ? 16 : mode === 2 ? pagePixels : 1);

/** Smooth logarithmic increments, without treating a fast trackpad packet
 * as a fixed mouse-wheel notch. Bound unusually large driver deltas. */
export const wheelZoomFactor = (deltaPixels: number): number =>
  Math.exp(-Math.max(-120, Math.min(120, deltaPixels)) * 0.0025);

/** Time-based easing makes 60Hz and 120Hz devices behave similarly. */
export const easePdfZoom = (current: number, target: number, elapsedMs: number): number => {
  const distance = Math.log(target / current);
  if (Math.abs(distance) < 0.003) return target;
  const amount = 1 - Math.exp(-Math.max(1, Math.min(40, elapsedMs)) / 42);
  const next = clampPdfZoom(current * Math.exp(distance * amount));
  return next === current || Math.abs(next - target) < 0.003 ? target : next;
};
