/** One thing in the Archive. `kind` and `id` address it: POST /archive/:kind/:id/restore, DELETE /archive/:kind/:id. */
export interface ArchiveRow { kind: string; id: string; /** What it is, in words: Product, Customer, Expense. */ type: string; title: string; detail: string; at: string | null; by: string | null; /** This person may bring it back / remove it for good. */ canRestore: boolean; canRemove: boolean }
export interface ArchivePage { items: ArchiveRow[]; /** How many there are of each kind, for the filter. */ kinds: { kind: string; type: string; n: number }[] }
