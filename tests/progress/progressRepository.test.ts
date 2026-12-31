import { describe, expect, it } from 'vitest';
import { ProgressRepository } from '../../src/progress/progressRepository.ts';
import { ProgressService } from '../../src/progress/progressService.ts';
import { createMemoryLocalDatabase } from '../../src/storage/localDatabase.ts';

describe('ProgressRepository & ProgressService (guest-first local storage)', () => {
  it('persists guest identity, records drive sessions, and tracks pending sync cleanly', async () => {
    const db = createMemoryLocalDatabase();
    const repo = new ProgressRepository(db);
    const service = new ProgressService(repo);
    await service.init();

    const id1 = service.getGuestIdentity()!;
    expect(id1.guestId).toMatch(/^[0-9a-f-]{36}$/);

    // Re-opening keeps the same guest ID.
    const id2 = await repo.getOrCreateGuestIdentity();
    expect(id2.guestId).toBe(id1.guestId);

    // Record a drive session and update progress incrementally.
    const s1 = await service.startDriveSession('forest');
    expect(s1).not.toBeNull();
    await service.updateActiveSessionDistance(12_400);
    await service.completeActiveSession();

    const s2 = await service.startDriveSession('mountain_pass');
    expect(s2).not.toBeNull();
    await service.updateActiveSessionDistance(30_100);
    await service.completeActiveSession();

    expect(service.getStats()).toEqual({
      totalDistanceKm: 42.5,
      bestDriveKm: 30.1,
      totalSessions: 2,
    });

    // Pending queue picks up local guest sessions ready for migration.
    const pending = await repo.getPendingSessions('user-xyz');
    expect(pending.length).toBe(2);

    // Updating a single setting preserves the others and updates only its timestamp.
    const patched = await service.recordSettingPatch({ selectedVehicleColor: 'night_blue' });
    expect(patched?.selectedVehicleColor).toBe('night_blue');
    expect(patched?.preferredMap).toBe('forest');

    // Clear on confirmed account deletion wipes sessions & ledger cleanly.
    await repo.clearAllLocalProgress();
    expect(await repo.getAllSessions()).toEqual([]);
  });
});
