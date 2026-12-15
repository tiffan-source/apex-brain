import { Role } from '@org/user';
import { AkariRule, AkariRuleSource, AkariWindow } from './protocols/akari-rule-source';
import { AkariUsageJournal } from './protocols/akari-usage-journal';
import { Clock } from './protocols/clock';

/** La personne qui écrit à Akari : son id et ses rôles. */
export type AkariPerson = {
  id: string;
  roles: readonly Role[];
};

/** Un tour qui s'est terminé par une réponse d'Akari. */
export type AkariTurn = {
  ownerId: string;
  objectiveId: string;
  /** L'id du message réservé pour la réponse d'Akari : un tour rejoué ne compte pas deux fois. */
  replyMessageId: string;
};

/** Le quota épuisé, tel que la personne le voit. */
export type AkariQuota = {
  limit: number;
  used: number;
  window: AkariWindow;
  /** Le début de la fenêtre suivante : elle peut de nouveau écrire à cet instant. `null` pour `total`. */
  resetsAt: Date | null;
};

export type AkariAccessDecision =
  | { type: 'allowed' }
  /** Aucun des rôles de la personne n'a de règle. */
  | { type: 'no-rule' }
  | { type: 'quota-exceeded'; quota: AkariQuota };

/**
 * L'accès à Akari : vérifier qu'une personne peut lui écrire, compter ses tours réussis.
 *
 * Un mécanisme du système, comme l'authentification, et non un cas d'usage : la personne ne fait
 * rien ici, on décide si elle peut, puis on compte ce qu'elle a fait. Un refus est une décision
 * rendue telle quelle, pas une erreur ; seule une panne des règles ou du journal est lancée, et
 * Akari reste alors fermé.
 */
export class AkariAccess {
  constructor(
    private readonly rules: AkariRuleSource,
    private readonly journal: AkariUsageJournal,
    private readonly clock: Clock,
  ) {}

  /**
   * Peut-elle envoyer un message à Akari maintenant ? Les règles sont relues à chaque fois. Avec
   * plusieurs rôles, la règle la plus généreuse parmi ceux qui ont une règle l'emporte : illimité bat
   * tout, sans consulter le journal ; sinon celle qui laisse le plus de messages. On vérifie à
   * l'envoi et on compte à la fin du tour : des tours simultanés peuvent dépasser un peu le quota.
   */
  async check({ id, roles }: AkariPerson): Promise<AkariAccessDecision> {
    const found = await this.rules.forRoles(roles);
    const rules = roles.flatMap((role) => found[role] ?? []);

    if (rules.length === 0) return { type: 'no-rule' };
    if (rules.some((rule) => rule.messageLimit === null)) return { type: 'allowed' };

    const now = this.clock.now();
    const quotas: AkariQuota[] = [];
    for (const rule of rules) quotas.push(await this.quotaOf(id, rule, now));
    const best = quotas.reduce((a, b) => (b.limit - b.used > a.limit - a.used ? b : a));

    return best.used < best.limit ? { type: 'allowed' } : { type: 'quota-exceeded', quota: best };
  }

  /** Compter un tour réussi : Akari a répondu, sa réponse est écrite. */
  async record({ ownerId, objectiveId, replyMessageId }: AkariTurn): Promise<void> {
    await this.journal.record(replyMessageId, { ownerId, objectiveId, at: this.clock.now() });
  }

  /** Où en est la personne sur une règle limitée : ce qu'elle a déjà envoyé dans la fenêtre. */
  private async quotaOf(ownerId: string, rule: AkariRule, now: Date): Promise<AkariQuota> {
    const { since, resetsAt } = windowBounds(rule.window, now);

    return {
      limit: rule.messageLimit as number,
      used: await this.journal.countSince(ownerId, since),
      window: rule.window,
      resetsAt,
    };
  }
}

/**
 * Les bornes de la fenêtre qui contient `now` : son début (`null` : tout l'historique compte) et sa
 * remise à zéro, qui est le début de la fenêtre suivante (`null` : jamais). Les fenêtres sont
 * calendaires, en UTC, quel que soit le fuseau du serveur ou de la personne : `day` va de minuit à
 * minuit, `month` du 1ᵉʳ au 1ᵉʳ. Le début est compris, la remise à zéro exclue.
 */
function windowBounds(window: AkariWindow, now: Date): { since: Date | null; resetsAt: Date | null } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();

  // `Date.UTC` reporte ce qui dépasse : le lendemain du 31 est le 1ᵉʳ, le mois d'après décembre est janvier.
  switch (window) {
    case 'total':
      return { since: null, resetsAt: null };
    case 'day':
      return {
        since: new Date(Date.UTC(year, month, day)),
        resetsAt: new Date(Date.UTC(year, month, day + 1)),
      };
    case 'month':
      return {
        since: new Date(Date.UTC(year, month, 1)),
        resetsAt: new Date(Date.UTC(year, month + 1, 1)),
      };
  }
}
