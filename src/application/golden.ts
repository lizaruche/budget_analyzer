import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import analysisResultSchema from '../../contracts/schema/analysis-result.schema.json';
import financialSnapshotSchema from '../../contracts/schema/financial-snapshot.schema.json';
import normalizedOperationSchema from '../../contracts/schema/normalized-operation.schema.json';
import scenarioSchema from '../../contracts/schema/scenario.schema.json';
import type { AnalysisResult, FinancialSnapshot, GoldenVector, Scenario } from '../domain/contracts';

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
ajv.addSchema(normalizedOperationSchema);
ajv.addSchema(financialSnapshotSchema);
ajv.addSchema(scenarioSchema);
ajv.addSchema(analysisResultSchema);

export type ContractName = 'normalized-operation' | 'financial-snapshot' | 'scenario' | 'analysis-result';

export function validateContract(name: ContractName, value: unknown): void {
  const validate = ajv.getSchema(`${name}.schema.json`) as ValidateFunction | undefined;
  if (!validate) throw new Error('CONTRACT_NOT_FOUND');
  if (!validate(value)) {
    const details = (validate.errors ?? []).map((error) => `${error.instancePath}:${error.keyword}`).join(',');
    throw new Error(`CONTRACT_VALIDATION_FAILED:${name}:${details}`);
  }
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => deepEqual(value, right[index]));
  }
  const leftObject = left as Record<string, unknown>;
  const rightObject = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftObject).sort();
  const rightKeys = Object.keys(rightObject).sort();
  return deepEqual(leftKeys, rightKeys) && leftKeys.every((key) => deepEqual(leftObject[key], rightObject[key]));
}

export function runGoldenVector(
  vector: GoldenVector,
  evaluate: (snapshot: FinancialSnapshot, scenario: Scenario) => AnalysisResult,
): AnalysisResult {
  validateContract('financial-snapshot', vector.snapshot);
  validateContract('scenario', vector.scenario);
  validateContract('analysis-result', vector.expected);

  const first = evaluate(vector.snapshot, vector.scenario);
  const second = evaluate(vector.snapshot, vector.scenario);
  validateContract('analysis-result', first);
  if (!deepEqual(first, second)) throw new Error(`NON_DETERMINISTIC_RESULT:${vector.id}`);
  if (!deepEqual(first, vector.expected)) throw new Error(`GOLDEN_MISMATCH:${vector.id}`);
  return first;
}
