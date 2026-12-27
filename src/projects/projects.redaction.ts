import { zero } from '../security/margin-redaction.js';
import type { ProjectBudgetResponse, ProjectResponse } from './projects.types.js';

export const redactProject = (project: ProjectResponse): ProjectResponse => zero(project, 'initialBudget', 'contractValue');

export function redactProjectBudget(budget: ProjectBudgetResponse): ProjectBudgetResponse {
  return {
    ...zero(budget, 'initialBudget'),
    budgetItems: budget.budgetItems.map((item) => zero(item, 'unitPrice', 'totalPrice')),
  };
}
