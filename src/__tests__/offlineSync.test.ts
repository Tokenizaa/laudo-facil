import { describe, expect, it } from 'vitest';
import { detectSyncConflict, resolveConflictPayload } from '../lib/offlineSync';

describe('offlineSync conflict prevention', () => {
  it('detects conflict when server version exceeds local base version', () => {
    expect(detectSyncConflict(1, 2)).toBe(true);
    expect(detectSyncConflict(2, 2)).toBe(false);
    expect(detectSyncConflict(3, 2)).toBe(false);
  });

  it('merges notes without silent loss of offline field entries', () => {
    const merged = resolveConflictPayload(
      { generalNotes: 'Anotação feita no celular offline.' },
      { generalNotes: 'Registro salvo no escritório.', syncVersion: 3 },
      'merge_notes',
      3,
    );
    expect(String(merged.generalNotes)).toContain('Registro salvo no escritório.');
    expect(String(merged.generalNotes)).toContain('Anotação feita no celular offline.');
    expect(merged.syncVersion).toBe(4);
  });

  it('keeps server version cleanly when requested', () => {
    const kept = resolveConflictPayload(
      { generalNotes: 'Local' },
      { generalNotes: 'Servidor', syncVersion: 5 },
      'keep_server',
      5,
    );
    expect(kept.generalNotes).toBe('Servidor');
    expect(kept.syncVersion).toBe(5);
  });
});
