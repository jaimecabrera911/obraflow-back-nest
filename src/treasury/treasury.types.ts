export type AccountType = 'savings' | 'checking';

export interface PaymentMethod {
  id: string;
  name: string;
  requiresBank: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface PaymentMethodInput {
  name: string;
  requiresBank: boolean;
  isActive: boolean;
  sortOrder?: number;
}

export interface BankAccount {
  id: string;
  bankId: string;
  bankName: string;
  accountType: AccountType;
  accountNumber: string;
  isActive: boolean;
  /** null = cuenta de la empresa. */
  supplierId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BankAccountInput {
  bankId: string;
  accountType: AccountType;
  accountNumber: string;
  isActive: boolean;
}
