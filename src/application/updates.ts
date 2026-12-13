import { database, type BudgetDatabase } from '../adapters/db';
import { activeOperationCount } from './operations';

export const CURRENT_SCHEMA_VERSION = 1;

interface UpdateConfiguration {
  reload: () => Promise<void>;
  db: BudgetDatabase;
  migrate: (db: BudgetDatabase) => Promise<void>;
}

let configuration: UpdateConfiguration = {
  reload: async () => undefined,
  db: database,
  migrate: async (db) => { await db.open(); },
};

export function configureUpdates(next: Partial<UpdateConfiguration>): void {
  configuration = { ...configuration, ...next };
}

export function assertAppShellCompatible(db: BudgetDatabase): void {
  if (db.verno > CURRENT_SCHEMA_VERSION) throw new Error('INCOMPATIBLE_APP_SHELL_ROLLBACK');
}

export async function applyPendingUpdate(): Promise<void> {
  if (activeOperationCount() > 0) throw new Error('UPDATE_IN_PROGRESS');
  assertAppShellCompatible(configuration.db);
  if (configuration.db.verno < CURRENT_SCHEMA_VERSION) await configuration.migrate(configuration.db);
  await configuration.reload();
}
