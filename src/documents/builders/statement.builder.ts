import { dateLong, money } from '../format.js';
import type { CompanyIdentity, StatementPayment } from '../documents.types.js';

export function buildStatementView(
  project: { name: string; code: string; address: string; clientName: string },
  contractValue: number,
  payments: StatementPayment[],
  company: CompanyIdentity,
) {
  const paid = payments.reduce((acc, p) => acc + p.amount, 0);
  const pending = Math.max(0, contractValue - paid);
  const progress = contractValue > 0 ? Math.min(100, Math.round((paid / contractValue) * 100)) : 0;
  return {
    company,
    projectName: project.name,
    projectCode: project.code,
    address: project.address,
    clientName: project.clientName,
    issuedAt: dateLong(new Date()),
    contractValue: money(contractValue),
    totalPaid: money(paid),
    pending: money(pending),
    progress,
    payments: payments.map((p) => ({
      date: dateLong(p.date),
      method: p.method,
      amount: money(p.amount),
    })),
  };
}
