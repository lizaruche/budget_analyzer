/// <reference lib="webworker" />
import type { FinancialSnapshot, Scenario } from '../domain/contracts';
import { projectCashFlows } from '../domain/projection';
import { evaluateScenario } from '../application/scenario';

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<{ id: string; snapshot: FinancialSnapshot; scenario?: Scenario; createdAt?: string; horizonMonths?: number }>) => {
  try {
    const result = event.data.scenario
      ? evaluateScenario(event.data.snapshot, event.data.scenario, event.data.createdAt)
      : projectCashFlows(event.data.snapshot, event.data.horizonMonths);
    scope.postMessage({ id: event.data.id, result });
  } catch (error) {
    scope.postMessage({ id: event.data.id, error: error instanceof Error ? error.message : 'ANALYSIS_FAILED' });
  }
};

export {};
