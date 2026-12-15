import { BusEvent } from './bus-event';

/**
 * Le contrat de publication
 * ([ADR 0010](../../../../docs/adr/0010-runtime-des-workflows-et-bus-d-evenements.md)) : qui a un fait à
 * annoncer construit son événement et le publie ici. Il ne sait ni qui le consomme, ni comment il est
 * transporté.
 */
export abstract class EventPublisher {
  /**
   * Publier un événement : résout quand il a été pris en charge, sans attendre ce que ses consommateurs en
   * font. Rejette s'il n'a pas pu l'être.
   */
  abstract publish(event: BusEvent): Promise<void>;
}
