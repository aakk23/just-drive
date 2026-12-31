import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { DRIVER_TITLE_MAP, isDriverTitleId } from '../progress/cosmeticRewards.ts';
import { fetchLeaderboard } from '../progress/leaderboardService.ts';
import {
  LEADERBOARD_BOARDS,
  type LeaderboardBoardId,
  type LeaderboardEntry,
  type LeaderboardResponse,
  type LeaderboardWindowId,
} from '../progress/leaderboardTypes.ts';
import { PLAYER_CAR_COLOR_MAP, isPlayerCarColorId } from '../vehicle/vehicleColors.ts';

function getSwatchHex(colorId: string): string {
  return isPlayerCarColorId(colorId) ? PLAYER_CAR_COLOR_MAP[colorId].swatchHex : '#c81d18';
}

function getTitleLabel(titleId: string): string | null {
  if (!isDriverTitleId(titleId) || titleId === 'none') return null;
  return DRIVER_TITLE_MAP[titleId].label;
}

function LeaderboardRow({ entry }: { entry: LeaderboardEntry }) {
  const rankClass =
    entry.rank === 1
      ? 'lb-rank lb-rank-1'
      : entry.rank === 2
        ? 'lb-rank lb-rank-2'
        : entry.rank === 3
          ? 'lb-rank lb-rank-3'
          : 'lb-rank';
  const titleLabel = getTitleLabel(entry.title_id);

  return (
    <div
      className={`lb-row${entry.is_you ? ' is-you' : ''}`}
      data-testid={entry.is_you ? 'lb-row-you' : `lb-row-${entry.rank}`}
    >
      <span className={rankClass}>#{entry.rank}</span>
      <span
        className={`lb-paint-dot emblem-${entry.emblem_id || 'standard'}`}
        style={{ backgroundColor: getSwatchHex(entry.car_color) }}
        aria-hidden="true"
      />
      <div className="lb-name-col">
        <span className="lb-name-line">
          <strong>{entry.display_name}</strong>
          {entry.is_you && <span className="lb-you-pill">You</span>}
        </span>
        {titleLabel && <span className="lb-title-sub">{titleLabel}</span>}
      </div>
      <span className="lb-value">{Number(entry.value_km).toFixed(2)} km</span>
    </div>
  );
}

export function LeaderboardTab() {
  const { user, openLogin, configured } = useAuth();
  const [board, setBoard] = useState<LeaderboardBoardId>('total_distance');
  const [windowId, setWindowId] = useState<LeaderboardWindowId>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<LeaderboardResponse | null>(null);

  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (!configured) {
      return;
    }
    void fetchLeaderboard(board, windowId, { force: reloadNonce > 0 })
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load rankings.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [board, windowId, configured, reloadNonce]);

  const handleRefresh = useCallback(() => {
    if (!configured) return;
    setLoading(true);
    setError(null);
    setReloadNonce((n) => n + 1);
  }, [configured]);

  const handleSelectBoard = (nextBoard: LeaderboardBoardId) => {
    if (nextBoard === board) return;
    setLoading(configured);
    setError(null);
    setBoard(nextBoard);
  };

  const handleSelectWindow = (nextWindow: LeaderboardWindowId) => {
    if (nextWindow === windowId) return;
    setLoading(configured);
    setError(null);
    setWindowId(nextWindow);
  };

  const myOutsideTop =
    data?.my_entry && !data.entries.some((e) => e.is_you) ? data.my_entry : null;

  return (
    <div className="lb-wrap" data-testid="leaderboard-tab">
      <div className="lb-toolbar">
        <div className="awards-filters" role="tablist" aria-label="Leaderboard boards">
          {LEADERBOARD_BOARDS.map((b) => (
            <button
              key={b.id}
              type="button"
              role="tab"
              aria-selected={board === b.id}
              className={`awards-filter-pill${board === b.id ? ' is-active' : ''}`}
              onClick={() => handleSelectBoard(b.id)}
              data-testid={`lb-board-${b.id}`}
            >
              {b.label}
            </button>
          ))}
        </div>

        <div className="lb-window-group">
          <button
            type="button"
            className={`awards-filter-pill${windowId === 'all' ? ' is-active' : ''}`}
            onClick={() => handleSelectWindow('all')}
            data-testid="lb-window-all"
          >
            All-Time
          </button>
          <button
            type="button"
            className={`awards-filter-pill${windowId === '30d' ? ' is-active' : ''}`}
            onClick={() => handleSelectWindow('30d')}
            data-testid="lb-window-30d"
          >
            30 Days
          </button>
          <button
            type="button"
            className="awards-filter-pill"
            onClick={handleRefresh}
            disabled={loading}
            aria-label="Refresh rankings"
            data-testid="lb-refresh"
          >
            {loading ? '…' : 'Refresh'}
          </button>
        </div>
      </div>

      <p className="lb-disclaimer">
        Plausibility-filtered community rankings ·{' '}
        {windowId === '30d' ? 'Live drives in last 30 days' : 'Includes migrated history'}
      </p>

      {!configured && <div className="auth-error">Cloud rankings are not configured in this build.</div>}

      {configured && error && <div className="auth-error">{error}</div>}

      {!error && loading && !data && <div className="award-empty">Loading rankings…</div>}

      {!error && data && data.entries.length === 0 && (
        <div className="award-empty" data-testid="lb-empty">
          No qualifying drives yet for this board. Drive at least 0.5 km signed in to appear.
        </div>
      )}

      {!error && data && data.entries.length > 0 && (
        <div className="lb-list" data-testid="lb-list">
          {data.entries.map((entry) => (
            <LeaderboardRow key={`${entry.rank}:${entry.display_name}`} entry={entry} />
          ))}
        </div>
      )}

      {myOutsideTop && (
        <LeaderboardRow entry={myOutsideTop} />
      )}

      {!user && (
        <div className="lb-guest-cta" data-testid="lb-guest-cta">
          <span>Browsing read-only as Guest. Sign in to appear on rankings.</span>
          <button type="button" className="awards-mini-btn is-active" onClick={openLogin}>
            Sign In
          </button>
        </div>
      )}
    </div>
  );
}
