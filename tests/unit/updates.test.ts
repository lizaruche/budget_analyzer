import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BudgetDatabase } from '../../src/adapters/db';
import { beginOperation, endOperation, resetOperations } from '../../src/application/operations';
import { applyPendingUpdate, assertAppShellCompatible, configureUpdates } from '../../src/application/updates';

beforeEach(() => {
  resetOperations();
});

describe('обновление app shell', () => {
  it('не выполняет reload во время операции', async () => {
    const reload = vi.fn().mockResolvedValue(undefined);
    configureUpdates({ reload, db: { verno: 1 } as BudgetDatabase });
    beginOperation();
    await expect(applyPendingUpdate()).rejects.toThrow('UPDATE_IN_PROGRESS');
    expect(reload).not.toHaveBeenCalled();
    endOperation();
  });

  it('выполняет миграцию и reload только после подтверждения', async () => {
    const reload = vi.fn().mockResolvedValue(undefined);
    const migrate = vi.fn().mockResolvedValue(undefined);
    configureUpdates({ reload, migrate, db: { verno: 0 } as BudgetDatabase });
    expect(migrate).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    await applyPendingUpdate();
    expect(migrate).toHaveBeenCalledOnce();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('блокирует несовместимый откат', async () => {
    const reload = vi.fn();
    configureUpdates({ reload, db: { verno: 2 } as BudgetDatabase });
    expect(() => assertAppShellCompatible({ verno: 2 } as BudgetDatabase)).toThrow('INCOMPATIBLE_APP_SHELL_ROLLBACK');
    await expect(applyPendingUpdate()).rejects.toThrow('INCOMPATIBLE_APP_SHELL_ROLLBACK');
    expect(reload).not.toHaveBeenCalled();
  });
});
