import { Task } from '../models/task';
import { TaskChanges } from '../protocols/task.repository';

/** Déplacer un pas a ses propres règles (ADR 0011) : son porteur ne se change pas ici. */
export type EditTaskCommandInput = { taskId: string; changes: Omit<TaskChanges, 'objectiveId'> };

/**
 * N'écrire que les champs reçus d'un pas, en une écriture sur sa ligne, et le rendre tel qu'il est enregistré
 * ensuite. `null` si le pas n'existe pas (rien n'est créé) ; une panne lève une erreur.
 *
 * Elle ne prend pas de propriétaire et ne protège rien : que la personne ait le droit d'écrire dans l'arbre du pas
 * se vérifie avant, auprès d'OpenFGA. Le pas reste au propriétaire de l'arbre, quelle que soit la personne qui écrit.
 */
export abstract class EditTaskCommand {
  abstract execute(input: EditTaskCommandInput): Promise<Task | null>;
}
