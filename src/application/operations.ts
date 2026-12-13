export const OPERATIONS_CHANGED_EVENT = 'budget-operations-changed';
export const UPDATE_AVAILABLE_EVENT = 'budget-update-available';

let activeOperations = 0;

export function beginOperation(): void {
  activeOperations += 1;
  window.dispatchEvent(new Event(OPERATIONS_CHANGED_EVENT));
}

export function endOperation(): void {
  activeOperations = Math.max(0, activeOperations - 1);
  window.dispatchEvent(new Event(OPERATIONS_CHANGED_EVENT));
}

export function activeOperationCount(): number {
  return activeOperations;
}

export function resetOperations(): void {
  activeOperations = 0;
  window.dispatchEvent(new Event(OPERATIONS_CHANGED_EVENT));
}
