/** Responsable de la tarea: un miembro del tenant. */
export interface Assignee {
  id: string;
  name: string;
}

/** Elemento del arreglo JSON `comments`. `authorName` es una instantánea al comentar. */
export interface Comment {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  /** Texto generado por SQL (to_char), igual que en Go: no pasa por isoUtc. */
  createdAt: string;
}

/** Tarea del cronograma, con las mismas claves JSON que el struct Task de Go. */
export interface Task {
  id: string;
  projectId: string;
  parentId: string | null;
  title: string;
  startDate: string;
  endDate: string;
  progressPct: number;
  status: string;
  position: number;
  assignee: Assignee | null;
  description: string | null;
  comments: Comment[];
}
