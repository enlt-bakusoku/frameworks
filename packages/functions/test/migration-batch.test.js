const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const firestore = require('firebase-admin/firestore');
const { migrateByPage } = require('../dist/index.js');

function docs(ids) {
  return ids.map((id) => ({ id, ref: { id } }));
}

describe('migrateByPage', () => {
  it('writes each page and waits for that page before reading the next', async () => {
    const written = [];
    const events = [];
    firestore.getFirestore = () => ({
      bulkWriter() {
        return {
          onWriteError() {},
          set(ref, data) {
            written.push({ id: ref.id, data });
          },
          async flush() {
            events.push(`flush:${written.length}`);
          },
          async close() {
            events.push('close');
          },
        };
      },
    });
    const all = docs(['a', 'b', 'c']);
    const query = {
      after: '',
      limit() {
        return this;
      },
      startAfter(doc) {
        this.after = doc.id;
        return this;
      },
      async get() {
        events.push(`read:${this.after}`);
        const start = this.after ? all.findIndex((doc) => doc.id === this.after) + 1 : 0;
        const page = all.slice(start, start + 2);
        return { empty: page.length === 0, size: page.length, docs: page };
      },
    };
    const result = await migrateByPage({
      query,
      pageSize: 2,
      write(doc, writer) {
        writer.set(doc.ref, { ok: true });
      },
    });
    assert.equal(result.processedCount, 3);
    assert.deepEqual(written.map((item) => item.id), ['a', 'b', 'c']);
    assert.deepEqual(events, ['read:', 'flush:2', 'read:b', 'flush:3', 'close']);
  });

  it('fails when a write is not confirmed', async () => {
    firestore.getFirestore = () => ({
      bulkWriter() {
        let onError = () => false;
        return {
          onWriteError(callback) {
            onError = callback;
          },
          set() {},
          async flush() {
            onError({ message: 'write failed' });
          },
          async close() {},
        };
      },
    });
    await assert.rejects(() => migrateByPage({
      query: {
        limit() {
          return this;
        },
        async get() {
          return { empty: false, size: 1, docs: [{ id: 'a', ref: { id: 'a' } }] };
        },
      },
      write(_doc, writer) {
        writer.set({ id: 'a' }, { ok: true });
      },
    }), /write failed/);
  });
});
