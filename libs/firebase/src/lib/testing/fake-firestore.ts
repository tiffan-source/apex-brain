type Document = Record<string, unknown>;

type Filter = { field: string; op: '==' | '>='; value: unknown };

/** Un index composite, tel que `firestore.indexes.json` le déclare. */
export type CompositeIndex = {
  collectionGroup: string;
  queryScope: string;
  fields: ReadonlyArray<{ fieldPath: string; order?: string }>;
};

/**
 * Une Firestore en mémoire pour les adaptateurs d'Akari. Elle ne reproduit de la vraie que ce dont ils
 * dépendent : `create` refuse un document qui existe déjà, et une requête qui filtre à la fois par
 * égalité et par plage est refusée sans l'index composite qui la sert. Sans `indexes`, c'est un projet
 * neuf : seuls les index automatiques, champ par champ, existent.
 */
export class FakeFirestore {
  private readonly documents = new Map<string, Document>();
  private readonly indexes: readonly CompositeIndex[];
  private outage: Error | null = null;

  constructor(options: { indexes?: readonly CompositeIndex[] } = {}) {
    this.indexes = options.indexes ?? [];
  }

  /** Poser ou remplacer un document, comme à la main dans la console. */
  put(path: string, data: Document): void {
    this.documents.set(path, structuredClone(data));
  }

  /** Supprimer un document, comme à la main dans la console. */
  remove(path: string): void {
    this.documents.delete(path);
  }

  /** Lire un document, comme dans la console. */
  read(path: string): Document | undefined {
    const data = this.documents.get(path);
    return data ? structuredClone(data) : undefined;
  }

  /** Firestore ne répond plus : chaque appel échoue avec cette erreur. */
  goDown(error: Error): void {
    this.outage = error;
  }

  collection(name: string) {
    return {
      ...this.query(name, []),
      doc: (id: string) => ({
        get: async () => {
          this.answer();
          const data = this.read(`${name}/${id}`);
          return { exists: data !== undefined, data: () => data };
        },
        // Comme la vraie : `create` échoue quand le document existe déjà (gRPC ALREADY_EXISTS).
        create: async (data: Document) => {
          this.answer();
          if (this.documents.has(`${name}/${id}`)) {
            throw Object.assign(new Error(`6 ALREADY_EXISTS: Document already exists: ${name}/${id}`), {
              code: 6,
            });
          }
          this.put(`${name}/${id}`, data);
        },
      }),
    };
  }

  private query(collection: string, filters: Filter[]) {
    return {
      where: (field: string, op: Filter['op'], value: unknown) =>
        this.query(collection, [...filters, { field, op, value }]),
      count: () => ({
        get: async () => {
          this.answer();
          this.requireIndex(collection, filters);
          const count = [...this.documents]
            .filter(([path]) => path.startsWith(`${collection}/`))
            .filter(([, data]) => filters.every((filter) => matches(data[filter.field], filter))).length;
          return { data: () => ({ count }) };
        },
      }),
    };
  }

  private answer(): void {
    if (this.outage) throw this.outage;
  }

  /**
   * Comme la vraie : une égalité sur un champ et une plage sur un autre demandent un index composite,
   * les champs d'égalité d'abord, puis celui de la plage (gRPC FAILED_PRECONDITION sinon). Une requête
   * faite seulement d'égalités se contente des index automatiques.
   */
  private requireIndex(collection: string, filters: Filter[]): void {
    const equalities = new Set(filters.filter(({ op }) => op === '==').map(({ field }) => field));
    const ranges = new Set(filters.filter(({ op }) => op !== '==').map(({ field }) => field));
    if (equalities.size === 0 || ranges.size === 0) return;

    const served = this.indexes.some(({ collectionGroup, queryScope, fields }) => {
      const leading = fields.slice(0, equalities.size).map(({ fieldPath }) => fieldPath);
      const trailing = fields.slice(equalities.size);
      return (
        collectionGroup === collection &&
        queryScope === 'COLLECTION' &&
        leading.every((field) => equalities.has(field)) &&
        trailing.length === ranges.size &&
        trailing.every(({ fieldPath, order }) => ranges.has(fieldPath) && order === 'ASCENDING')
      );
    });

    if (!served) {
      throw Object.assign(new Error('9 FAILED_PRECONDITION: The query requires an index.'), { code: 9 });
    }
  }
}

function matches(stored: unknown, { op, value }: Filter): boolean {
  if (op === '==') return stored === value;
  // Un champ absent ou d'un autre type n'entre jamais dans un filtre de plage.
  return stored instanceof Date && value instanceof Date && stored.getTime() >= value.getTime();
}
