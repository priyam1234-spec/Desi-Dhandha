import { ROOM_CODE_LENGTH } from '../net/roomCode.ts';

export { ROOM_CODE_LENGTH };

export function normalizeRoomCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}

export function roomCodeFromSearch(search: string): string {
  try {
    return normalizeRoomCode(new URLSearchParams(search).get('room') ?? '');
  } catch {
    return '';
  }
}

export function roomCodeFromLocation(): string {
  try {
    return roomCodeFromSearch(window.location.search);
  } catch {
    return '';
  }
}

export function initialScreenForSearch(search: string, hasSavedSession: boolean): 'online' | 'menu' {
  if (hasSavedSession) return 'online';
  return roomCodeFromSearch(search).length === ROOM_CODE_LENGTH ? 'online' : 'menu';
}
