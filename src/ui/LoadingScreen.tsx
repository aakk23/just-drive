import { useEffect, useState } from 'react';
import { useGameStore } from '../state/gameStore.ts';

const RELAXATION_QUOTES: readonly string[] = [
  'No destination. No timer. Just the quiet hum of the road.',
  'Breathe out. Let the highway carry the noise away.',
  "Some roads aren't meant to be rushed.",
  'The night asks nothing of you except to keep moving.',
  'Unclench your jaw. Drop your shoulders. Watch the horizon.',
  'Miles fade differently after midnight.',
  'Nowhere to be right now. Only the glow ahead.',
];

/**
 * Concept A — Centered Minimal loading screen.
 * Holds seamlessly over the WebGL canvas until Rapier WASM, the scene, hero Porsche GLB,
 * and the first complete rendered frame are ready, then fades out smoothly.
 */
export function LoadingScreen() {
  const assetsReady = useGameStore((s) => s.assetsReady);
  const loadingProgress = useGameStore((s) => s.loadingProgress);
  const rendererStatus = useGameStore((s) => s.rendererStatus);

  const [quoteIdx, setQuoteIdx] = useState(() =>
    Math.floor(Math.random() * RELAXATION_QUOTES.length),
  );
  const [quoteVisible, setQuoteVisible] = useState(true);
  const [unmounted, setUnmounted] = useState(false);

  const shouldHide =
    assetsReady ||
    rendererStatus === 'unavailable' ||
    rendererStatus === 'error';

  useEffect(() => {
    if (shouldHide) {
      const id = window.setTimeout(() => setUnmounted(true), 560);
      return () => window.clearTimeout(id);
    }
  }, [shouldHide]);

  // Gently cross-fade quotes if loading takes longer on slower mobile hardware.
  useEffect(() => {
    if (shouldHide || unmounted) {
      return;
    }
    let swapTimer: number | null = null;
    const interval = window.setInterval(() => {
      setQuoteVisible(false);
      swapTimer = window.setTimeout(() => {
        setQuoteIdx((prev) => (prev + 1) % RELAXATION_QUOTES.length);
        setQuoteVisible(true);
      }, 380);
    }, 4800);
    return () => {
      window.clearInterval(interval);
      if (swapTimer !== null) {
        window.clearTimeout(swapTimer);
      }
    };
  }, [shouldHide, unmounted]);

  if (unmounted) {
    return null;
  }

  return (
    <div
      className={`jd-loading-screen${shouldHide ? ' is-hidden' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Preparing the night"
      data-testid="loading-screen"
    >
      <div className="jd-loading-center">
        <div className="jd-loading-logo-wrap" aria-hidden="true">
          <img
            src="/icons/icon-512.png"
            alt=""
            className="jd-loading-logo"
            decoding="async"
          />
        </div>

        <h1 className="jd-loading-wordmark">JUST DRIVE</h1>

        <div className="jd-loading-progress-track" aria-hidden="true">
          <div
            className="jd-loading-progress-fill"
            style={{ width: `${Math.max(4, Math.min(100, loadingProgress))}%` }}
          />
        </div>

        <p className="jd-loading-status">Preparing the night...</p>
      </div>

      <p className={`jd-loading-quote${quoteVisible ? ' is-visible' : ''}`}>
        {RELAXATION_QUOTES[quoteIdx]}
      </p>
    </div>
  );
}
