import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveBackupFile } from '../../src/adapters/backupFileGateway';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('сохранение файла', () => {
  it('использует Web Share при поддержке', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    const blob = new Blob(['encrypted']);
    expect(await saveBackupFile(blob, 'backup.budget.json')).toBe('shared');
    expect(share).toHaveBeenCalledOnce();
    expect(share.mock.calls[0]![0].files[0]!.name).toBe('backup.budget.json');
  });

  it('использует download как fallback', async () => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:backup' });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    expect(await saveBackupFile(new Blob(['encrypted']), 'backup.budget.json')).toBe('downloaded');
    expect(click).toHaveBeenCalledOnce();
  });
});
