import {
  getFirestore,
  type BulkWriter,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';

const DEFAULT_PAGE_SIZE = 200;
const MAX_PAGE_SIZE = 500;

/**
 * 対象をページ単位で読み、独立した書き込みを BulkWriter で並列化する。
 * ページごとに書き込み結果を確認してから次を読む。
 * 途中から再試行しても安全なように、書き込み側で更新済みの対象をそのまま処理できる形にする。
 */
export async function migrateByPage(input: {
  query: Query;
  pageSize?: number;
  write: (doc: QueryDocumentSnapshot, writer: BulkWriter) => void;
}): Promise<{ processedCount: number }> {
  const pageSize = input.pageSize ?? DEFAULT_PAGE_SIZE;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw new Error(`pageSize must be an integer from 1 to ${MAX_PAGE_SIZE}`);
  }

  const writer = getFirestore().bulkWriter();
  const failures: string[] = [];
  writer.onWriteError((error) => {
    failures.push(error.message || 'BulkWriter write failed');
    return false;
  });

  let processedCount = 0;
  let last: QueryDocumentSnapshot | undefined;
  try {
    for (;;) {
      let page = input.query.limit(pageSize);
      if (last) {
        page = page.startAfter(last);
      }
      const snap = await page.get();
      if (snap.empty) {
        break;
      }
      for (const doc of snap.docs) {
        input.write(doc, writer);
        processedCount += 1;
      }
      last = snap.docs[snap.docs.length - 1];
      await writer.flush();
      if (failures.length > 0) {
        throw new Error(failures[0]);
      }
      if (snap.size < pageSize) {
        break;
      }
    }
  } finally {
    await writer.close();
  }
  if (failures.length > 0) {
    throw new Error(failures[0]);
  }
  return { processedCount };
}
