import type { FinancialSnapshot } from '../domain/contracts';
import type { CashFlowProjection } from '../domain/projection';

export class AnalysisWorkerClient {
  project(snapshot: FinancialSnapshot, horizonMonths = 24): Promise<CashFlowProjection> {
    const worker = new Worker(new URL('../workers/analysis.worker.ts', import.meta.url), { type: 'module' });
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<{ id: string; result?: CashFlowProjection; error?: string }>) => {
        if (event.data.id !== id) return;
        worker.terminate();
        if (event.data.error) reject(new Error(event.data.error));
        else if (event.data.result) resolve(event.data.result);
      };
      worker.onerror = () => {
        worker.terminate();
        reject(new Error('ANALYSIS_WORKER_FAILED'));
      };
      worker.postMessage({ id, snapshot, horizonMonths });
    });
  }
}
