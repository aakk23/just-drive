import { useEffect, useRef, useState } from 'react';
import type { GameEngine } from '../engine/GameEngine.ts';
import { ACHIEVEMENT_MAP, TIER_COLORS } from '../progress/achievementCatalog.ts';
import { useGameStore } from '../state/gameStore.ts';

interface AchievementToastProps {
  engineRef: React.RefObject<GameEngine | null>;
}

const TOAST_HOLD_MS = 4200;
const TOAST_EXIT_MS = 320;

export function AchievementToast({ engineRef }: AchievementToastProps) {
  const toastQueue = useGameStore((s) => s.toastQueue);
  const blackoutOpacity = useGameStore((s) => s.blackoutOpacity);
  const shiftToast = useGameStore((s) => s.shiftAchievementToast);
  const [exiting, setExiting] = useState(false);
  const playedIdRef = useRef<string | null>(null);

  const active = toastQueue[0] ?? null;
  // Hold award popups until ghost blackout/respawn completes so horror immersion stays intact.
  const suppressed = blackoutOpacity > 0.05;

  useEffect(() => {
    if (!active || suppressed) {
      return;
    }

    if (playedIdRef.current !== active.id) {
      playedIdRef.current = active.id;
      engineRef.current?.audio.playAchievementUnlock(active.isHidden);
    }

    let exitTimer: number | null = null;
    const holdTimer = window.setTimeout(() => {
      setExiting(true);
      exitTimer = window.setTimeout(() => {
        setExiting(false);
        shiftToast();
      }, TOAST_EXIT_MS);
    }, TOAST_HOLD_MS);

    return () => {
      window.clearTimeout(holdTimer);
      if (exitTimer !== null) {
        window.clearTimeout(exitTimer);
      }
      setExiting(false);
    };
  }, [active, suppressed, shiftToast, engineRef]);

  if (!active || suppressed) {
    return null;
  }

  const def = ACHIEVEMENT_MAP[active.achievementId];
  if (!def) {
    return null;
  }

  const tierColor = TIER_COLORS[def.tier];

  return (
    <div
      className={`award-toast${exiting ? ' is-exiting' : ''}${def.isHidden ? ' is-hidden-award' : ''}`}
      role="status"
      aria-live="polite"
      data-testid="achievement-toast"
    >
      <span
        className="award-toast-dot"
        style={{ backgroundColor: tierColor, boxShadow: `0 0 12px ${tierColor}` }}
        aria-hidden="true"
      />
      <div className="award-toast-copy">
        <span className="bento-kicker award-toast-kicker">
          {def.isHidden ? 'Hidden Award' : 'Award Unlocked'}
        </span>
        <strong className="award-toast-title">{def.title}</strong>
      </div>
    </div>
  );
}
