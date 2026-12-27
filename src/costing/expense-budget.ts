export interface ExpensePosition {
  chapterId: string | null;
  amount: number;
}

/** Presupuesto vigente (base + órdenes aprobadas) y gasto aprobado, sin contar el gasto que se guarda. */
export interface BudgetHeadroom {
  budget: number;
  spent: number;
}

const TOLERANCE = 0.005;

/**
 * Cuánto sube el gasto del ámbito que se controla: el capítulo del gasto, o el total de la obra si no tiene
 * capítulo. Trasladar un gasto a otro capítulo sube el de destino, aunque el total no cambie.
 */
export function spendIncrease(next: ExpensePosition, previous: ExpensePosition | null): number {
  const counted = previous !== null && (next.chapterId === null || previous.chapterId === next.chapterId);
  return next.amount - (counted ? previous.amount : 0);
}

/** Un gasto que sube el ejecutado por encima de lo presupuestado queda por aprobar (RN-002). */
export function expenseApproval(
  next: ExpensePosition,
  previous: ExpensePosition | null,
  headroom: BudgetHeadroom,
): 'approved' | 'pending' {
  if (spendIncrease(next, previous) <= TOLERANCE) return 'approved';
  return headroom.spent + next.amount <= headroom.budget + TOLERANCE ? 'approved' : 'pending';
}
