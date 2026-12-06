import { logger } from 'firebase-functions/v2';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';

/** Firestore の作成・更新・削除を同じパスで受け取る。 */
export const documentExample = onDocumentWritten('playgroundDocuments/{documentId}', (event) => {
  const change = event.data;
  if (!change) {
    return;
  }
  const operation = !change.before.exists ? 'created' : change.after.exists ? 'updated' : 'deleted';
  logger.info('Playground document written', {
    documentId: event.params.documentId,
    eventId: event.id,
    operation,
  });
});
