export interface BankRow {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export interface SaveBankInput {
  name: string;
  isActive: boolean;
}
