import { isProfileEmblemId, type ProfileEmblemId } from '../progress/cosmeticRewards.ts';

export function resolveEmblemId(value: string | null | undefined): ProfileEmblemId {
  return isProfileEmblemId(value) ? value : 'standard';
}

export function getEmblemPlateClass(value: string | null | undefined): string {
  return `emblem-plate-${resolveEmblemId(value)}`;
}

export function getEmblemDescription(emblemId: ProfileEmblemId): string {
  switch (emblemId) {
    case 'bronze_ring':
      return 'Notched tachometer bezel';
    case 'alloy_ring':
      return 'Twin-ring brushed frame';
    case 'amber_ring':
      return 'Golden diamond reflector';
    case 'horizon_bar':
      return 'Glowing taillight wing bar';
    case 'phantom_halo':
      return 'Misted ice-blue eclipse';
    case 'standard':
    default:
      return 'Clean matte bezel';
  }
}
