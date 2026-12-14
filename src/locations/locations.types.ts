export interface Department {
  id: string;
  name: string;
}

export interface City {
  id: string;
  departmentId: string;
  name: string;
}

export interface DocumentTypeItem {
  code: string;
  name: string;
}
