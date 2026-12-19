import { Logger } from '@nestjs/common';
import type { WorkflowLogger } from '@org/workflow-runtime';

/** Les journaux d'un workflow, dans ceux de Nest, sous ce nom. */
export function nestWorkflowLogger(context: string): WorkflowLogger {
  const logger = new Logger(context);

  return {
    error: (message, error) =>
      error === undefined
        ? logger.error(message)
        : logger.error(message, error instanceof Error ? error.stack : String(error)),
    warn: (message) => logger.warn(message),
  };
}
