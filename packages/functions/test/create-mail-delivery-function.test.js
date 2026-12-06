const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const firestore = require('firebase-admin/firestore');
const { Timestamp } = firestore;
const {
  createMailDeliveryFunction,
  createMailDeliveryRecoverySchedule,
  parseQueuedMail,
  resolveMailDeliveryMode,
  RetryableMailDeliveryError,
} = require('../dist/index.js');

const previousMode = process.env.MAIL_DELIVERY_MODE;
const previousEmulator = process.env.FUNCTIONS_EMULATOR;

beforeEach(() => {
  delete process.env.MAIL_DELIVERY_MODE;
  delete process.env.FUNCTIONS_EMULATOR;
});

afterEach(() => {
  if (previousMode === undefined) delete process.env.MAIL_DELIVERY_MODE;
  else process.env.MAIL_DELIVERY_MODE = previousMode;
  if (previousEmulator === undefined) delete process.env.FUNCTIONS_EMULATOR;
  else process.env.FUNCTIONS_EMULATOR = previousEmulator;
});

function validMail(overrides = {}) {
  return {
    to: ' user@example.com ',
    from: ' App <no-reply@example.com> ',
    message: { subject: '件名', text: '本文' },
    meta: { formId: 'form-1' },
    ...overrides,
  };
}

function clone(value) {
  if (value == null || typeof value !== 'object') return value;
  if (value instanceof Timestamp) return value;
  const name = value.constructor?.name;
  if (name === 'DeleteTransform' || name === 'ServerTimestampTransform') return value;
  if (Array.isArray(value)) return value.map(clone);
  const copy = {};
  for (const [key, nested] of Object.entries(value)) copy[key] = clone(nested);
  return copy;
}

function getPath(data, path) {
  return path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), data);
}

function setPath(data, path, value) {
  const parts = path.split('.');
  let cursor = data;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const key = parts[index];
    cursor[key] = { ...(cursor[key] ?? {}) };
    cursor = cursor[key];
  }
  cursor[parts[parts.length - 1]] = value;
}

function apply(data, patch) {
  const next = { ...(data ?? {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (value?.constructor?.name === 'DeleteTransform') {
      const parts = key.split('.');
      if (parts.length === 1) delete next[key];
      else setPath(next, key, undefined);
    } else {
      setPath(next, key, value);
    }
  }
  return next;
}

function harness({ before = null, after = null, mailId = 'mail-1' } = {}) {
  let current = clone(after);
  let writes = 0;
  const ref = {
    id: mailId,
    firestore: {
      async runTransaction(fn) {
        return fn({
          async get() {
            return snapshot(current);
          },
          update(_ref, patch) {
            writes += 1;
            current = apply(current, patch);
          },
        });
      },
    },
    update(patch) {
      writes += 1;
      current = apply(current, patch);
      return Promise.resolve();
    },
  };

  function snapshot(data) {
    const exists = data != null;
    return {
      exists,
      get(path) {
        if (!exists) throw new Error(`missing ${path}`);
        return getPath(data, path);
      },
      data() {
        return exists ? data : undefined;
      },
      ref,
    };
  }

  return {
    event: {
      data: {
        before: snapshot(clone(before)),
        after: snapshot(clone(after)),
      },
      params: { mailId },
    },
    read: () => current,
    replace: (value) => { current = clone(value); },
    writes: () => writes,
  };
}

function deliveryOf(stored) {
  return stored.delivery;
}

describe('parseQueuedMail', () => {
  it('trims addresses and keeps a text or html body', () => {
    const text = parseQueuedMail(validMail());
    assert.equal(text.to, 'user@example.com');
    assert.equal(text.from, 'App <no-reply@example.com>');
    assert.equal(text.subject, '件名');
    assert.equal(text.text, '本文');
    assert.equal(text.connectivityCheck, false);

    const html = parseQueuedMail(validMail({ message: { subject: '件名', html: '<p>本文</p>' } }));
    assert.equal(html.html, '<p>本文</p>');
    assert.equal(html.text, undefined);
  });

  it('rejects a document that cannot be sent', () => {
    assert.equal(parseQueuedMail(undefined), undefined);
    assert.equal(parseQueuedMail(validMail({ to: '  ' })), undefined);
    assert.equal(parseQueuedMail(validMail({ from: '' })), undefined);
    assert.equal(parseQueuedMail(validMail({ message: { subject: '   ', text: '本文' } })), undefined);
    assert.equal(parseQueuedMail(validMail({ message: { subject: '件名' } })), undefined);
    assert.equal(parseQueuedMail(validMail({ message: { subject: '件名', text: 1 } })), undefined);
    assert.equal(parseQueuedMail(validMail({ message: null })), undefined);
    assert.equal(resolveMailDeliveryMode(' live '), 'live');
    assert.equal(resolveMailDeliveryMode('stub'), 'stub');
    assert.equal(resolveMailDeliveryMode(undefined), 'missing');
    assert.equal(resolveMailDeliveryMode('nope'), 'missing');
    process.env.FUNCTIONS_EMULATOR = 'true';
    assert.equal(resolveMailDeliveryMode(undefined), 'stub');
  });
});

describe('createMailDeliveryFunction', () => {
  it('registers a retrying trigger on mails/{mailId}', () => {
    const fn = createMailDeliveryFunction(async () => ({ messageId: 'id' }));
    assert.equal(fn.__endpoint.eventTrigger.eventFilterPathPatterns.document, 'mails/{mailId}');
    assert.equal(fn.__endpoint.eventTrigger.retry, true);
    assert.deepEqual(fn.__endpoint.region, ['asia-northeast1']);
    assert.equal(fn.__endpoint.timeoutSeconds, 60);
    assert.equal(fn.__endpoint.availableMemoryMb, 256);

    const custom = createMailDeliveryFunction(async () => {}, { collection: 'sesMails', retry: false });
    assert.equal(custom.__endpoint.eventTrigger.eventFilterPathPatterns.document, 'sesMails/{mailId}');
    assert.equal(custom.__endpoint.eventTrigger.retry, false);
    assert.throws(() => createMailDeliveryFunction(undefined), /Mail sender is required/);
    assert.throws(() => createMailDeliveryFunction(async () => {}, { collection: 'a/b' }), /collection id/);
  });

  it('records ERROR and does not send when the delivery mode is missing', async () => {
    let called = 0;
    const fn = createMailDeliveryFunction(async () => {
      called += 1;
      throw new Error('should not send');
    });
    const stored = harness({ after: validMail() });
    await fn.run(stored.event);
    assert.equal(called, 0);
    assert.equal(deliveryOf(stored.read()).state, 'ERROR');
    assert.equal(deliveryOf(stored.read()).error, 'MailDeliveryModeMissing');
    assert.equal(deliveryOf(stored.read()).startTime.constructor.name, 'ServerTimestampTransform');
    assert.equal(deliveryOf(stored.read()).endTime.constructor.name, 'ServerTimestampTransform');
    assert.equal(stored.read().meta.formId, 'form-1');
    assert.equal(stored.writes(), 1);

    await fn.run(harness({
      before: validMail(),
      after: stored.read(),
    }).event);
    assert.equal(called, 0);
  });

  it('records STUB in the emulator when the delivery mode is omitted', async () => {
    process.env.FUNCTIONS_EMULATOR = 'true';
    let called = 0;
    const fn = createMailDeliveryFunction(async () => {
      called += 1;
    });
    const stored = harness({ after: validMail() });
    await fn.run(stored.event);
    assert.equal(called, 0);
    assert.equal(deliveryOf(stored.read()).state, 'STUB');
  });

  it('sends when the mode is live and stores the message id', async () => {
    let seen;
    const fn = createMailDeliveryFunction(async (mail) => {
      seen = mail;
      return { messageId: 'mid-1' };
    }, { mode: () => 'live' });
    const stored = harness({ after: validMail() });
    await fn.run(stored.event);
    assert.equal(seen.id, 'mail-1');
    assert.equal(seen.to, 'user@example.com');
    assert.equal(seen.subject, '件名');
    assert.equal(seen.text, '本文');
    assert.equal(typeof seen.attemptId, 'string');
    assert.ok(seen.attemptId);
    assert.equal(deliveryOf(stored.read()).state, 'SUCCESS');
    assert.equal(deliveryOf(stored.read()).messageId, 'mid-1');
    assert.equal(deliveryOf(stored.read()).startTime.constructor.name, 'ServerTimestampTransform');
    assert.equal(stored.writes(), 2);

    const again = harness({ before: validMail(), after: stored.read() });
    await fn.run(again.event);
    assert.equal(again.writes(), 0);
  });

  it('reads MAIL_DELIVERY_MODE when mode is omitted', async () => {
    process.env.MAIL_DELIVERY_MODE = 'live';
    let called = 0;
    const fn = createMailDeliveryFunction(async () => {
      called += 1;
      return { messageId: '' };
    });
    const stored = harness({ after: validMail({ message: { subject: '件名', html: '<p>本文</p>' } }) });
    await fn.run(stored.event);
    assert.equal(called, 1);
    assert.equal(deliveryOf(stored.read()).state, 'SUCCESS');
    assert.equal(deliveryOf(stored.read()).messageId, null);
  });

  it('records ERROR for an invalid document', async () => {
    let called = 0;
    const fn = createMailDeliveryFunction(async () => {
      called += 1;
    }, { mode: 'live' });
    const stored = harness({ after: { to: 'user@example.com' } });
    await fn.run(stored.event);
    assert.equal(called, 0);
    assert.equal(deliveryOf(stored.read()).state, 'ERROR');
    assert.equal(deliveryOf(stored.read()).error, 'InvalidQueuedMail');
  });

  it('ignores updates, deletes, and documents that already have delivery', async () => {
    let called = 0;
    const fn = createMailDeliveryFunction(async () => {
      called += 1;
    }, { mode: 'live' });
    const updated = harness({
      before: validMail(),
      after: validMail({ message: { subject: '変更', text: '本文' } }),
    });
    await fn.run(updated.event);
    const removed = harness({ before: validMail(), after: null });
    await fn.run(removed.event);
    const claimed = harness({
      after: validMail({ delivery: { state: 'SUCCESS', messageId: 'already' } }),
    });
    await fn.run(claimed.event);
    assert.equal(called, 0);
    assert.equal(updated.writes(), 0);
    assert.equal(removed.writes(), 0);
    assert.equal(claimed.writes(), 0);
    assert.equal(claimed.read().delivery.messageId, 'already');
  });

  it('sends a connectivity check in stub mode, including an update of STUB', async () => {
    const seen = [];
    const fn = createMailDeliveryFunction(async (mail) => {
      seen.push(mail.id);
      return { messageId: `ok-${mail.id}` };
    }, { mode: 'stub' });

    const created = harness({ after: validMail({ connectivityCheck: true }), mailId: 'check-new' });
    await fn.run(created.event);
    assert.deepEqual(seen, ['check-new']);
    assert.equal(deliveryOf(created.read()).state, 'SUCCESS');

    const stub = validMail({ delivery: { state: 'STUB' } });
    const updated = harness({
      before: stub,
      after: { ...stub, connectivityCheck: true },
      mailId: 'check-stub',
    });
    await fn.run(updated.event);
    assert.deepEqual(seen, ['check-new', 'check-stub']);
    assert.equal(deliveryOf(updated.read()).state, 'SUCCESS');
    assert.equal(deliveryOf(updated.read()).messageId, 'ok-check-stub');
  });

  it('keeps ERROR when the sender fails, and retries only a retryable failure', async () => {
    const rejected = new Error('rejected');
    rejected.name = 'SesRejected';
    const fail = createMailDeliveryFunction(async () => {
      throw rejected;
    }, { mode: 'live' });
    const failed = harness({ after: validMail() });
    await fail.run(failed.event);
    assert.equal(deliveryOf(failed.read()).state, 'ERROR');
    assert.equal(deliveryOf(failed.read()).error, 'SesRejected');
    assert.equal(deliveryOf(failed.read()).startTime.constructor.name, 'ServerTimestampTransform');

    const unknown = createMailDeliveryFunction(async () => {
      throw 'boom';
    }, { mode: 'live' });
    const unknownStored = harness({ after: validMail() });
    await unknown.run(unknownStored.event);
    assert.equal(deliveryOf(unknownStored.read()).error, 'UnknownError');

    const retry = createMailDeliveryFunction(async () => {
      throw new RetryableMailDeliveryError('throttled', { rejected: true });
    }, { mode: 'live' });
    const throttled = harness({ after: validMail() });
    await assert.rejects(() => retry.run(throttled.event), RetryableMailDeliveryError);
    assert.equal(throttled.read().delivery, undefined);
    assert.equal(throttled.read().to, ' user@example.com ');

    const stub = validMail({ delivery: { state: 'STUB', error: 'keep' } });
    const restored = harness({
      before: stub,
      after: { ...stub, connectivityCheck: true },
    });
    await assert.rejects(() => retry.run(restored.event), /throttled/);
    assert.equal(deliveryOf(restored.read()).state, 'STUB');
    assert.equal(deliveryOf(restored.read()).error, 'keep');

    let calls = 0;
    const lost = createMailDeliveryFunction(async () => {
      calls += 1;
      throw new RetryableMailDeliveryError('response lost');
    }, { mode: 'live' });
    const lostStored = harness({ after: validMail() });
    await lost.run(lostStored.event);
    assert.equal(calls, 1);
    assert.equal(deliveryOf(lostStored.read()).state, 'UNKNOWN');
    assert.equal(deliveryOf(lostStored.read()).error, 'MailDeliveryOutcomeUnknown');
  });

  it('marks an expired legacy claim UNKNOWN on redelivery without sending', async () => {
    const startTime = Timestamp.fromMillis(Date.now() - 180_000);
    const stored = harness({ after: validMail({ delivery: { state: 'PROCESSING', startTime } }) });
    const fn = createMailDeliveryFunction(async () => assert.fail('expired claim was resent'), { mode: 'live' });
    await fn.run(stored.event);
    await fn.run(stored.event);

    assert.equal(stored.writes(), 1);
    assert.equal(stored.read().delivery.state, 'UNKNOWN');
    assert.equal(stored.read().delivery.error, 'MailDeliveryOutcomeUnknown');
    assert.equal(stored.read().delivery.startTime, startTime);
    assert.equal(stored.read().delivery.endTime.constructor.name, 'ServerTimestampTransform');
  });

  it('respects the stored deadline and preserves a newer delivery result', async () => {
    const active = harness({ after: validMail({
      delivery: {
        state: 'PROCESSING',
        startTime: Timestamp.fromMillis(Date.now() - 180_000),
        expiresAt: Timestamp.fromMillis(Date.now() + 60_000),
      },
    }) });
    const fn = createMailDeliveryFunction(async () => assert.fail('active claim was resent'), { mode: 'live' });
    await fn.run(active.event);
    assert.equal(active.writes(), 0);

    const stored = harness({ after: validMail() });
    const lateSender = createMailDeliveryFunction(async () => {
      stored.replace({ ...stored.read(), delivery: { state: 'UNKNOWN', error: 'MailDeliveryOutcomeUnknown' } });
      return { messageId: 'late-message-id' };
    }, { mode: 'live' });
    await lateSender.run(stored.event);
    assert.deepEqual(stored.read().delivery, { state: 'UNKNOWN', error: 'MailDeliveryOutcomeUnknown' });
    assert.equal(stored.writes(), 1);
  });

  it('does not restore the original delivery state when a different attempt has taken ownership', async () => {
    const stored = harness({ after: validMail() });
    const newer = { state: 'PROCESSING', attemptId: 'new-attempt' };
    const fn = createMailDeliveryFunction(async () => {
      stored.replace({ ...stored.read(), delivery: newer });
      throw new RetryableMailDeliveryError('earlier attempt was rejected', { rejected: true });
    }, { mode: 'live' });

    await fn.run(stored.event);
    assert.deepEqual(stored.read().delivery, newer);
    assert.equal(stored.writes(), 1);
  });
});

it('the recovery schedule checks the latest state before marking a claim UNKNOWN', async () => {
  const expired = Timestamp.fromMillis(Date.now() - 1000);
  const fresh = Timestamp.fromMillis(Date.now() + 60_000);
  const staleDelivery = { state: 'PROCESSING', expiresAt: expired };
  const stale = harness({ after: validMail({ delivery: staleDelivery }), mailId: 'expired' });
  const active = harness({ after: validMail({ delivery: { state: 'PROCESSING', expiresAt: fresh } }), mailId: 'active' });
  const finished = harness({ after: validMail({ delivery: staleDelivery }), mailId: 'finished' });
  const docs = [stale, active, finished].map(store => ({
    ...store.event.data.after,
    id: store.event.params.mailId,
  }));
  finished.replace({ ...finished.read(), delivery: { state: 'SUCCESS', messageId: 'sent' } });
  const previous = firestore.getFirestore;
  firestore.getFirestore = (database) => {
    assert.equal(database, 'custom-db');
    return {
      collection(name) {
        assert.equal(name, 'custom-mails');
        return {
          where(field, operator, value) {
            assert.deepEqual([field, operator, value], ['delivery.state', '==', 'PROCESSING']);
            return { limit: () => ({ get: async () => ({ empty: false, size: docs.length, docs }) }) };
          },
        };
      },
      runTransaction: (fn) => fn({
        get: (ref) => ref.firestore.runTransaction(tx => tx.get(ref)),
        update: (ref, patch) => ref.firestore.runTransaction(tx => tx.update(ref, patch)),
      }),
    };
  };
  try {
    const schedule = createMailDeliveryRecoverySchedule({ collection: 'custom-mails', database: 'custom-db' });
    await schedule.run({ scheduleTime: new Date().toISOString(), jobName: 'recovery' });
    assert.equal(stale.read().delivery.state, 'UNKNOWN');
    assert.equal(active.read().delivery.state, 'PROCESSING');
    assert.deepEqual(finished.read().delivery, { state: 'SUCCESS', messageId: 'sent' });
  } finally {
    firestore.getFirestore = previous;
  }
});
