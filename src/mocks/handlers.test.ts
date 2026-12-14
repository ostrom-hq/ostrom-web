// SPDX-License-Identifier: Apache-2.0
import { applied } from '@/shared/api/applied';
import {
  answerApproval,
  bulkUpdateRules,
  createRule,
  createWorkflow,
  deleteWorkflow,
  deleteRule,
  getGateCatalog,
  createCloudSession,
  createMcpServer,
  createSecret,
  deleteMcpServer,
  deleteSecret,
  cancelAutomationRun,
  disableAutomation,
  enableAutomation,
  getApproval,
  getApprovalQueue,
  getApprovalView,
  getGatePolicy,
  getMcpUsage,
  getMe,
  getReceipt,
  getReceiptBundle,
  getLaunchLimits,
  getSession,
  getSpending,
  getWorkflow,
  listApprovals,
  listAutomationRuns,
  listAutomations,
  listBudgets,
  listCloudSessions,
  listDecisions,
  listMcpCalls,
  listMcpServers,
  listReceipts,
  listRules,
  listRunners,
  listSecrets,
  listSessions,
  setLaunchLimits,
  listWorkflows,
  saveWorkflow,
  rotateAutomationSecret,
  rotateSecret,
  saveMcpServer,
  setBudget,
  setGatePolicy,
  stopCloudSession,
  testAutomation,
  updateRule,
  verifyReceipt,
  verifySignInEmail,
} from '@gen/api/sdk.gen';
import type { Approval, CloudSessionApproval, CloudSessionResponse } from '@gen/api/types.gen';
import { zPublicKeyResponse, zReceipt } from '@gen/api/zod.gen';
import { z } from 'zod/mini';
import { isApiFailure } from '@/shared/api/ApiFailure';
import { readWorkflow, type Workflow } from '@/shared/api/workflowDocument';
import { configureApiClient } from '@/shared/api/apiClient';
import { approvalContext, initialApprovals } from '@/mocks/fixtures/approvals';
import { MEMBER_IDS } from '@/mocks/fixtures/organization';
import {
  callerViewOf,
  createHandlers,
  DEMO_EMAIL_TOKEN,
  GITHUB_LINK_REQUIRED,
  FRESH_SIGN_IN_MS,
  resetMockDb,
  selfApprovalRefusal,
} from '@/mocks/handlers';
import { createMockServer } from '@/mocks/node';
import { setDemoRole } from '@/mocks/orgs';

// POST /cloud/sessions answers a session, or, for a session's own request to start another, the owner's wait
// (CloudSessionApproval, openapi 0.1.3697). A member's request, as here, always gets the session.
const asSession = (data: CloudSessionResponse | CloudSessionApproval): CloudSessionResponse => {
  if ('waitId' in data) throw new Error(`expected a session, got the owner's wait ${data.waitId}`);
  return data;
};

const { server, db } = createMockServer();
const NOW = new Date('2026-10-30T08:00:00.000Z');

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  configureApiClient({ baseUrl: 'http://ostrom.test' });
});
afterEach(() => {
  server.resetHandlers();
  resetMockDb(db);
});
afterAll(() => {
  server.close();
});

async function failureOf(call: () => Promise<unknown>): Promise<unknown> {
  try {
    await call();
  } catch (error) {
    return error;
  }
  throw new Error('the call did not fail');
}

const zKeys = z.array(zPublicKeyResponse);
const zCatalogue = z.object({ actions: z.array(z.object({ class: z.string() })) });
const zItems = z.object({ items: z.array(z.unknown()) });

/** The receipt a free JSON field holds, read with the generated schema. */
function receiptOf(document: unknown): z.infer<typeof zReceipt> | undefined {
  return document === undefined || document === null ? undefined : zReceipt.parse(document);
}

/** The workflow a free JSON document holds. */
function workflowOf(document: unknown): Workflow {
  const workflow = readWorkflow(document);
  if (workflow === undefined) throw new Error('not a workflow');
  return workflow;
}

function fixture(id: string): Approval {
  const found = initialApprovals().find((approval) => approval.id === id);
  if (found === undefined) throw new Error(`no fixture ${id}`);
  return found;
}

const merge = { path: { id: 'apr-merge-412' } };
const deploy = { path: { id: 'apr-deploy-88' } };

describe('the context of an approval view', () => {
  it('names the action and the pull request of a demo approval, and falls back for one it does not know', () => {
    expect(approvalContext(fixture('apr-merge-412'))).toMatchObject({
      who: { dev: 'theo' },
      what: { action: 'merge', repo: 'acme/billing-api' },
      pr: { number: '412' },
      askedVia: ['console'],
    });
    const unknown = {
      id: 'apr-x',
      title: 'Something',
      requestedFrom: 'owners',
      channel: 'slack',
      status: 'pending',
      shownDigest: 'sha256:x',
    };
    expect(approvalContext(unknown)).toEqual({
      who: { dev: null },
      what: { action: 'gate', repo: null },
      askedVia: ['slack'],
    });
  });
});

describe('mock API', () => {
  it('says who is signed in', async () => {
    const { data } = await getMe({ throwOnError: true });
    expect(data).toMatchObject({ dev: { login: 'maya' } });
  });

  it('lists what waits for the caller, by status, or everything', async () => {
    const mine = await listApprovals({ query: { mine: true }, throwOnError: true });
    const approved = await listApprovals({ query: { status: 'approved' }, throwOnError: true });
    const decided = await fetch('http://ostrom.test/api/v1/approvals?status=approved,rejected,expired');
    const body: unknown = await decided.json();
    expect(body).toMatchObject({ items: [{ id: 'apr-migration-7' }] });
    const all = await listApprovals({ throwOnError: true });
    expect(mine.data.items.map((approval) => approval.id)).toEqual(['apr-merge-412', 'apr-deploy-88']);
    expect(approved.data.items.map((approval) => approval.id)).toEqual(['apr-migration-7']);
    expect(all.data.items).toHaveLength(3);
  });

  it('pages the list as the server does: 50 lines, then `next`, read back as `before`', async () => {
    db.sessions.push(
      ...Array.from({ length: 50 }, (_, index) => ({
        id: `ses-old-${String(index)}`,
        agent: 'shell',
        dev: 'lena',
        startedAt: '2026-10-01T08:00:00.000Z',
        endedAt: '2026-10-01T09:00:00.000Z',
      })),
    );
    const first = await listSessions({ query: { open: false }, throwOnError: true });
    expect(first.data.items).toHaveLength(50);
    expect(first.data.next).toBe('ses-old-48');
    const second = await listSessions({ query: { open: false, before: 'ses-old-48' }, throwOnError: true });
    expect(second.data.items.map((session) => session.id)).toEqual(['ses-old-49']);
    expect(second.data).not.toHaveProperty('next');
  });

  it('leaves out of "mine" what the caller cannot answer', async () => {
    db.approvers['apr-deploy-88'] = ['samir'];
    const mine = await listApprovals({ query: { mine: true }, throwOnError: true });
    expect(mine.data.items.map((approval) => approval.id)).toEqual(['apr-merge-412']);
  });

  it('returns one approval, or 404', async () => {
    const { data } = await getApproval({ ...merge, throwOnError: true });
    expect(data.title).toBe('Merge PR #412 into main');
    const error = await failureOf(async () => getApproval({ path: { id: 'nope' }, throwOnError: true }));
    expect(isApiFailure(error) && [error.status, error.code]).toEqual([404, 'not_found']);
  });

  it('approves as the caller, signs a receipt, and moves the approval out of the queue', async () => {
    const { data } = await answerApproval({
      ...merge,
      body: { answer: 'approve', shownDigest: 'sha256:5b0c2f8e' },
      throwOnError: true,
    });
    expect([data.approval.status, data.approval.decidedBy]).toEqual(['approved', 'maya']);
    expect(receiptOf(data.receipt)?.decisions[0]).toMatchObject({
      approvalId: 'apr-merge-412',
      by: 'maya',
      result: 'approved',
    });
    expect(receiptOf(data.receipt)?.subject.digest).toBe('sha256:5b0c2f8e');
    const mine = await listApprovals({ query: { mine: true }, throwOnError: true });
    expect(mine.data.items.map((approval) => approval.id)).toEqual(['apr-deploy-88']);
  });

  it('stamps the answer with the injected clock', async () => {
    server.use(...createHandlers(db, () => NOW));
    const { data } = await answerApproval({
      ...merge,
      body: { answer: 'reject', shownDigest: 'sha256:5b0c2f8e', comment: 'Wait for the migration.' },
      throwOnError: true,
    });
    expect([data.approval.status, data.approval.decidedAt]).toEqual(['rejected', NOW.toISOString()]);
  });

  it('asks for a fresh sign-in before a yes once the sign-in is more than five minutes old, never before a no', async () => {
    let clock = NOW.getTime();
    db.signedInAt = clock;
    server.use(...createHandlers(db, () => new Date(clock)));
    clock += FRESH_SIGN_IN_MS + 1;
    const stale = await failureOf(async () =>
      answerApproval({
        ...merge,
        body: { answer: 'approve', shownDigest: 'sha256:5b0c2f8e' },
        throwOnError: true,
      }),
    );
    expect(isApiFailure(stale) && [stale.status, stale.code]).toEqual([403, 'step_up_required']);
    await verifySignInEmail({ body: { token: DEMO_EMAIL_TOKEN }, throwOnError: true });
    clock += FRESH_SIGN_IN_MS;
    const { data } = await answerApproval({
      ...merge,
      body: { answer: 'approve', shownDigest: 'sha256:5b0c2f8e' },
      throwOnError: true,
    });
    expect(data.approval.status).toBe('approved');
    clock += 1;
    const no = await answerApproval({
      ...deploy,
      body: { answer: 'reject', shownDigest: 'sha256:a91d0e44' },
      throwOnError: true,
    });
    expect(no.data.approval.status).toBe('rejected');
  });

  it('refuses the asker’s own approval while another approver exists, and lets their refusal through', async () => {
    db.selfApproval = 'sole-approver';
    const error = await failureOf(async () =>
      answerApproval({
        ...deploy,
        body: { answer: 'approve', shownDigest: 'sha256:a91d0e44' },
        throwOnError: true,
      }),
    );
    expect(isApiFailure(error) && [error.status, error.code, error.message]).toEqual([
      403,
      'self_approval_refused',
      'You asked for this: samir has to approve it.',
    ]);
    const { data } = await answerApproval({
      ...deploy,
      body: { answer: 'reject', shownDigest: 'sha256:a91d0e44' },
      throwOnError: true,
    });
    expect(data.approval.status).toBe('rejected');
  });

  it('marks the approval of the only approver as self-approved, on the approval and its receipt', async () => {
    db.selfApproval = 'sole-approver';
    db.approvers['apr-deploy-88'] = ['maya'];
    const { data } = await answerApproval({
      ...deploy,
      body: { answer: 'approve', shownDigest: 'sha256:a91d0e44' },
      throwOnError: true,
    });
    expect([data.approval.selfApproved, receiptOf(data.receipt)?.decisions[0]?.selfApproved]).toEqual([
      true,
      true,
    ]);
  });

  it('refuses someone who is not an approver', async () => {
    db.approvers['apr-merge-412'] = ['samir'];
    const error = await failureOf(async () =>
      answerApproval({
        ...merge,
        body: { answer: 'approve', shownDigest: 'sha256:5b0c2f8e' },
        throwOnError: true,
      }),
    );
    expect(isApiFailure(error) && error.code).toBe('forbidden');
  });

  it('answers 409 when what was shown changed, or when the approval is already decided', async () => {
    const changed = await failureOf(async () =>
      answerApproval({
        ...merge,
        body: { answer: 'approve', shownDigest: 'sha256:old' },
        throwOnError: true,
      }),
    );
    const decided = await failureOf(async () =>
      answerApproval({
        path: { id: 'apr-migration-7' },
        body: { answer: 'reject', shownDigest: 'sha256:0c77aa19' },
        throwOnError: true,
      }),
    );
    expect(isApiFailure(changed) && [changed.kind, changed.code]).toEqual([
      'conflict',
      'shown_digest_mismatch',
    ]);
    expect(isApiFailure(decided) && decided.code).toBe('already_decided');
  });

  it('handles an approval nobody was named for, and one without an asker', async () => {
    const orphan: Approval = { ...fixture('apr-merge-412'), id: 'apr-orphan' };
    delete orphan.askedBy;
    db.approvals.push(orphan);
    const mine = await listApprovals({ query: { mine: true }, throwOnError: true });
    expect(mine.data.items.map((approval) => approval.id)).not.toContain('apr-orphan');
    const refused = await failureOf(async () =>
      answerApproval({
        path: { id: 'apr-orphan' },
        body: { answer: 'approve', shownDigest: 'sha256:5b0c2f8e' },
        throwOnError: true,
      }),
    );
    expect(isApiFailure(refused) && refused.code).toBe('forbidden');

    db.approvers['apr-orphan'] = ['maya'];
    const { data } = await answerApproval({
      path: { id: 'apr-orphan' },
      body: { answer: 'approve', shownDigest: 'sha256:5b0c2f8e' },
      throwOnError: true,
    });
    expect([receiptOf(data.receipt)?.initiator, data.approval.selfApproved]).toEqual(['maya', undefined]);
  });

  it('answers 404 to an unknown approval and 400 to a body that is not an answer', async () => {
    const missing = await failureOf(async () =>
      answerApproval({
        path: { id: 'nope' },
        body: { answer: 'approve', shownDigest: 'x' },
        throwOnError: true,
      }),
    );
    const notJson = await fetch('http://ostrom.test/api/v1/approvals/apr-merge-412/answer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not json',
    });
    expect(isApiFailure(missing) && missing.status).toBe(404);
    expect(notJson.status).toBe(400);
  });
});

describe('mock approval views (Q-GATES-G1 a)', () => {
  it('reads a request with what the caller may do, by its id or its gate, or 404', async () => {
    db.approvals = db.approvals.map((approval) =>
      approval.id === 'apr-deploy-88' ? { ...approval, group: 'gate-deploy-88' } : approval,
    );
    const { data } = await getApprovalView({ ...merge, throwOnError: true });
    expect([data.approval.id, data.you]).toEqual([
      'apr-merge-412',
      { login: 'maya', self: false, canApprove: true },
    ]);
    const byGate = await getApprovalView({ path: { id: 'gate-deploy-88' }, throwOnError: true });
    expect(byGate.data.approval.id).toBe('apr-deploy-88');
    const error = await failureOf(async () => getApprovalView({ path: { id: 'nope' }, throwOnError: true }));
    expect(isApiFailure(error) && [error.status, error.code]).toEqual([404, 'not_found']);
  });

  it('holds a yes on a pull request of an unlinked author until the approver links GitHub, never a no', async () => {
    db.providers = ['email'];
    const { data } = await getApprovalView({ ...merge, throwOnError: true });
    expect(data.you).toEqual({
      login: 'maya',
      self: false,
      canApprove: false,
      reason: GITHUB_LINK_REQUIRED,
      reasonType: 'github_link_required',
    });
    const refused = await failureOf(async () =>
      answerApproval({
        ...merge,
        body: { answer: 'approve', shownDigest: 'sha256:5b0c2f8e' },
        throwOnError: true,
      }),
    );
    expect(isApiFailure(refused) && [refused.status, refused.code]).toEqual([403, 'github_link_required']);

    db.providers = ['email', 'github'];
    const linked = await getApprovalView({ ...merge, throwOnError: true });
    expect(linked.data.you.canApprove).toBe(true);
    db.providers = ['email'];
    const no = await answerApproval({
      ...merge,
      body: { answer: 'reject', shownDigest: 'sha256:5b0c2f8e' },
      throwOnError: true,
    });
    expect([no.data.approval.status, no.data.you.canApprove]).toEqual(['rejected', false]);
  });

  it('asks no link under the sole-approver policy, nor of a request whose author is linked', () => {
    db.providers = ['email'];
    const merge412 = fixture('apr-merge-412');
    db.selfApproval = 'sole-approver';
    expect(callerViewOf(db, merge412).canApprove).toBe(true);
    db.selfApproval = 'never';
    db.unlinkedAuthors = [];
    expect(callerViewOf(db, merge412).canApprove).toBe(true);
  });

  it('names a self-approval refusal, and says no to a request decided or not theirs', () => {
    expect(callerViewOf(db, fixture('apr-deploy-88'))).toMatchObject({
      self: true,
      canApprove: false,
      reasonType: 'self_approval_refused',
    });
    const decided = callerViewOf(db, fixture('apr-migration-7'));
    expect([decided.canApprove, decided.reasonType]).toEqual([false, undefined]);
    expect(callerViewOf(db, { ...fixture('apr-merge-412'), id: 'apr-nobody' }).canApprove).toBe(false);
  });

  it('serves the queue: what waits for the caller and what was decided, each with what they may do', async () => {
    db.providers = ['email'];
    db.approvals.push({ ...fixture('apr-merge-412'), id: 'apr-nobody' });
    const { data } = await getApprovalQueue({ throwOnError: true });
    expect([data.operator, data.you]).toEqual(['maya', { login: 'maya', via: 'console' }]);
    expect(data.pending.map((view) => [view.approval.id, view.you.reasonType])).toEqual([
      ['apr-merge-412', 'github_link_required'],
      ['apr-deploy-88', 'self_approval_refused'],
    ]);
    expect(data.recent.map((view) => [view.approval.id, view.you.canApprove])).toEqual([
      ['apr-migration-7', false],
    ]);
  });
});

describe('selfApprovalRefusal', () => {
  it('lets through someone who did not ask', () => {
    expect(selfApprovalRefusal(fixture('apr-merge-412'), ['maya', 'samir'], 'maya')).toBeUndefined();
  });

  it('refuses the asker, case-insensitively, and names the other approvers', () => {
    expect(
      selfApprovalRefusal(fixture('apr-deploy-88'), ['maya', 'samir', 'lena'], 'MAYA', 'sole-approver'),
    ).toBe('You asked for this: samir or lena has to approve it.');
  });

  it('refuses the asker even as the only approver when the policy says never', () => {
    expect(selfApprovalRefusal(fixture('apr-deploy-88'), ['maya'], 'maya', 'never')).toMatch(
      /never lets the asker/,
    );
    expect(selfApprovalRefusal(fixture('apr-merge-412'), ['maya'], 'maya', 'never')).toBeUndefined();
  });

  it('lets the asker through as the only approver when the organization chose it, and treats a missing asker list as nobody', () => {
    expect(selfApprovalRefusal(fixture('apr-deploy-88'), ['maya'], 'maya', 'sole-approver')).toBeUndefined();
    const anonymous = fixture('apr-deploy-88');
    delete anonymous.askedBy;
    expect(selfApprovalRefusal(anonymous, ['maya'], 'maya')).toBeUndefined();
  });

  it('refuses the asker by default, as the server does (never)', () => {
    expect(selfApprovalRefusal(fixture('apr-deploy-88'), ['maya'], 'maya')).toMatch(/never lets the asker/);
  });
});

describe('mock sessions', () => {
  it('lists open sessions, ended ones, or all', async () => {
    const open = await listSessions({ query: { open: true }, throwOnError: true });
    const ended = await listSessions({ query: { open: false }, throwOnError: true });
    const all = await listSessions({ throwOnError: true });
    expect(open.data.items.map((session) => session.id)).toEqual(['ses-7f3a', 'ses-51c0']);
    expect(ended.data.items.map((session) => session.id)).toEqual(['ses-2b9e']);
    expect(all.data.items).toHaveLength(3);
  });

  it('returns a session with its receipt once it has one, or 404', async () => {
    const ended = await getSession({ path: { id: 'ses-2b9e' }, throwOnError: true });
    const open = await getSession({ path: { id: 'ses-7f3a' }, throwOnError: true });
    expect(ended.data.receipt?.['id']).toBe('rcpt-ses-2b9e');
    expect(open.data).not.toHaveProperty('receipt');
    const error = await failureOf(async () => getSession({ path: { id: 'nope' }, throwOnError: true }));
    expect(isApiFailure(error) && error.message).toBe('session not found');
  });
});

describe('mock labels and launch limits', () => {
  it('lists the sessions whose launch carries every label asked for', async () => {
    // The label is repeatable on the wire; the generated client takes one, so the repeated ones go by hand.
    const labelled = async (...labels: string[]): Promise<unknown> =>
      (
        await fetch(
          `http://ostrom.test/api/v1/sessions?${labels.map((label) => `label=${encodeURIComponent(label)}`).join('&')}`,
        )
      ).json();
    expect(await labelled('team=billing', 'env=ci')).toMatchObject({ items: [{ id: 'ses-7f3a' }] });
    expect(await labelled('team=billing', 'env=prod')).toEqual({ items: [] });
    const one = await listSessions({ query: { label: ['team=billing'] }, throwOnError: true });
    expect(one.data.items.map((session) => session.id)).toEqual(['ses-7f3a']);
  });

  it('reads the limits of a launch, zeros until given, and writes them', async () => {
    const path = { launchId: 'lch-7f3a' };
    const read = await getLaunchLimits({ path, throwOnError: true });
    expect(read.data).toEqual({ budgetMicros: 0, maxConcurrent: 0, paused: false, spentMicros: 0 });
    const body = { budgetMicros: 2_000_000, maxConcurrent: 3, paused: true };
    const saved = await setLaunchLimits({ path, body, throwOnError: true });
    expect(saved.data).toEqual({ ...body, spentMicros: 0 });
    expect((await getLaunchLimits({ path, throwOnError: true })).data).toEqual({ ...body, spentMicros: 0 });
  });

  it('says 404 for a launch no session names or a person who does not administer, and 400 for a bad body', async () => {
    const gone = { launchId: 'lch-none' };
    const body = { budgetMicros: 0, maxConcurrent: 0, paused: false };
    const read = await failureOf(async () => getLaunchLimits({ path: gone, throwOnError: true }));
    const write = await failureOf(async () => setLaunchLimits({ path: gone, body, throwOnError: true }));
    expect(isApiFailure(read) && read.kind).toBe('not-found');
    expect(isApiFailure(write) && write.kind).toBe('not-found');
    // The client checks a body against the contract before it leaves: a raw request reaches the handler.
    const bad = await fetch('http://ostrom.test/api/v1/launches/lch-7f3a/limits', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, maxConcurrent: 33 }),
    });
    expect(bad.status).toBe(400);
    setDemoRole(db, 'member');
    const member = await failureOf(async () =>
      getLaunchLimits({ path: { launchId: 'lch-7f3a' }, throwOnError: true }),
    );
    const memberWrite = await failureOf(async () =>
      setLaunchLimits({ path: { launchId: 'lch-7f3a' }, body, throwOnError: true }),
    );
    expect(isApiFailure(member) && member.kind).toBe('not-found');
    expect(isApiFailure(memberWrite) && memberWrite.kind).toBe('not-found');
  });
});

describe('mock receipts', () => {
  it('lists receipts, by subject kind and id', async () => {
    const all = await listReceipts({ throwOnError: true });
    const gates = await listReceipts({ query: { subjectKind: 'gate' }, throwOnError: true });
    const one = await listReceipts({
      query: { subjectKind: 'session', subjectId: 'ses-2b9e' },
      throwOnError: true,
    });
    expect(all.data.items).toHaveLength(3);
    expect(gates.data.items.map((receipt) => receipt.id)).toEqual(['rcpt-apr-migration-7']);
    expect(one.data.items.map((receipt) => receipt.id)).toEqual(['rcpt-ses-2b9e']);
  });

  it('puts the receipt of an answer at the top', async () => {
    await answerApproval({
      ...merge,
      body: { answer: 'approve', shownDigest: 'sha256:5b0c2f8e' },
      throwOnError: true,
    });
    const { data } = await listReceipts({ throwOnError: true });
    expect(data.items[0]?.id).toBe('rcpt-apr-merge-412');
  });

  it('returns, verifies and bundles a receipt', async () => {
    const receipt = await getReceipt({ path: { id: 'rcpt-ses-2b9e' }, throwOnError: true });
    const good = await verifyReceipt({ path: { id: 'rcpt-ses-2b9e' }, throwOnError: true });
    const bad = await verifyReceipt({ path: { id: 'rcpt-tampered' }, throwOnError: true });
    const bundle = await getReceiptBundle({ path: { id: 'rcpt-ses-2b9e' }, throwOnError: true });
    expect(receipt.data.subject.kind).toBe('session');
    expect(good.data).toEqual({ ok: true, digest: 'sha256:7d01e5b2', kid: '4f2a9c1b' });
    expect(bad.data.ok).toBe(false);
    expect(bad.data.reason).toMatch(/does not match/);
    expect([receiptOf(bundle.data['receipt'])?.id, zKeys.parse(bundle.data['keys'])[0]?.kid]).toEqual([
      'rcpt-ses-2b9e',
      '4f2a9c1b',
    ]);
  });

  const calls: readonly (readonly [string, (id: string) => Promise<unknown>])[] = [
    ['get', async (id) => getReceipt({ path: { id }, throwOnError: true })],
    ['verify', async (id) => verifyReceipt({ path: { id }, throwOnError: true })],
    ['bundle', async (id) => getReceiptBundle({ path: { id }, throwOnError: true })],
  ];

  it.each(calls)('answers 404 to %s an unknown receipt', async (_name, call) => {
    const error = await failureOf(async () => call('nope'));
    expect(isApiFailure(error) && error.message).toBe('receipt not found');
  });
});

describe('mock workflows and policy', () => {
  it('serves one workflow, or says it does not exist', async () => {
    expect(
      workflowOf((await getWorkflow({ path: { id: 'wf-backend' }, throwOnError: true })).data).name,
    ).toBe('Backend changes');
    const missing = await failureOf(async () => getWorkflow({ path: { id: 'nope' }, throwOnError: true }));
    expect(isApiFailure(missing) && missing.status).toBe(404);
  });

  it('writes workflows as the server does: owners and admins, a schema, one id, the version read', async () => {
    const base = workflowOf((await getWorkflow({ path: { id: 'wf-backend' }, throwOnError: true })).data);
    const status = async (call: () => Promise<unknown>): Promise<number | false | undefined> => {
      const failure = await failureOf(call);
      return isApiFailure(failure) && failure.status;
    };
    const raw = async (method: string, path: string, body: unknown): Promise<Response> =>
      fetch(`http://ostrom.test/api/v1/${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await raw('POST', 'workflows', { id: 'x' })).status).toBe(400);
    expect((await raw('PUT', 'workflows/wf-backend', { workflow: { id: 'x' } })).status).toBe(400);
    expect((await raw('PUT', 'workflows/wf-backend', {})).status).toBe(400);
    expect(await status(async () => createWorkflow({ body: base, throwOnError: true }))).toBe(409);
    expect(
      await status(async () =>
        saveWorkflow({ path: { id: 'wf-other' }, body: { workflow: base }, throwOnError: true }),
      ),
    ).toBe(400);
    expect(
      await status(async () =>
        saveWorkflow({
          path: { id: 'nope' },
          body: { workflow: { ...base, id: 'nope' } },
          throwOnError: true,
        }),
      ),
    ).toBe(404);
    expect(
      await status(async () =>
        saveWorkflow({
          path: { id: 'wf-backend' },
          body: { workflow: base, expectedVersion: 1 },
          throwOnError: true,
        }),
      ),
    ).toBe(409);
    // Without a version read, the save goes through; a workflow without a version gets its first.
    const migrations = workflowOf(
      (await getWorkflow({ path: { id: 'wf-migrations' }, throwOnError: true })).data,
    );
    const saved = await saveWorkflow({
      path: { id: 'wf-migrations' },
      body: { workflow: migrations },
      throwOnError: true,
    });
    expect(workflowOf(saved.data).version).toBe(1);
    expect(await status(async () => deleteWorkflow({ path: { id: 'nope' }, throwOnError: true }))).toBe(404);
    db.members = db.members.map((member) =>
      member.login === 'maya' ? { ...member, role: 'member' } : member,
    );
    expect(await status(async () => createWorkflow({ body: base, throwOnError: true }))).toBe(403);
    expect(
      await status(async () =>
        saveWorkflow({ path: { id: 'wf-backend' }, body: { workflow: base }, throwOnError: true }),
      ),
    ).toBe(403);
    expect(await status(async () => deleteWorkflow({ path: { id: 'wf-backend' }, throwOnError: true }))).toBe(
      403,
    );
  });

  it('lists workflows, by status', async () => {
    const all = await listWorkflows({ throwOnError: true });
    const proposed = await listWorkflows({ query: { status: 'proposed' }, throwOnError: true });
    expect(all.data.items).toHaveLength(4);
    expect(all.data.next).toBeUndefined();
    expect(proposed.data.items.map((workflow) => workflowOf(workflow).id)).toEqual(['wf-migrations']);
  });

  it('pages workflows as the server does: after, limit and next', async () => {
    const ids = db.workflows.map((workflow) => workflow.id);
    const first = await listWorkflows({ query: { limit: 2 }, throwOnError: true });
    expect(first.data.items.map((workflow) => workflowOf(workflow).id)).toEqual(ids.slice(0, 2));
    expect(first.data.next).toBe(ids[1]);
    const after = first.data.next ?? '';
    const second = await listWorkflows({ query: { limit: 100, after }, throwOnError: true });
    expect(second.data.items.map((workflow) => workflowOf(workflow).id)).toEqual(ids.slice(2));
    const refused = async (call: () => Promise<unknown>): Promise<number | false | undefined> => {
      const failure = await failureOf(call);
      return isApiFailure(failure) && failure.status;
    };
    // The client refuses a limit below 1 before sending it: sent as is, the demo server refuses it as the server does.
    expect((await fetch('http://ostrom.test/api/v1/workflows?limit=0')).status).toBe(400);
    expect(await refused(async () => listWorkflows({ query: { after: 'nope' }, throwOnError: true }))).toBe(
      400,
    );
  });

  it('reads and sets the self-approval policy, for owners and admins only', async () => {
    // Never by default, as the server (S2-15); sole-approver is the organization's choice.
    expect((await getGatePolicy({ throwOnError: true })).data.selfApproval).toBe('never');
    const set = await setGatePolicy({ body: { selfApproval: 'sole-approver' }, throwOnError: true });
    expect(applied(set.data).selfApproval).toBe('sole-approver');
    const bad = await failureOf(async () =>
      setGatePolicy({ body: { selfApproval: 'always' }, throwOnError: true }),
    );
    expect(isApiFailure(bad) && bad.status).toBe(400);
    db.members = db.members.map((member) =>
      member.login === 'maya' ? { ...member, role: 'member' } : member,
    );
    const refused = await failureOf(async () =>
      setGatePolicy({ body: { selfApproval: 'never' }, throwOnError: true }),
    );
    expect(isApiFailure(refused) && refused.status).toBe(403);
  });
});

describe('mock rules and decisions', () => {
  it('lists rules by status and group', async () => {
    expect((await listRules({ throwOnError: true })).data.items).toHaveLength(4);
    const proposed = await listRules({ query: { status: 'proposed' }, throwOnError: true });
    expect(proposed.data.items.map((rule) => rule.id)).toEqual(['R-12', 'R-3']);
    const tests = await listRules({ query: { group: 'Tests' }, throwOnError: true });
    expect(tests.data.items.map((rule) => rule.id)).toEqual(['R-3']);
  });

  it('decides a rule, signs the decision, and reopens it', async () => {
    const accepted = await updateRule({
      path: { id: 'R-12' },
      body: { status: 'accepted' },
      throwOnError: true,
    });
    expect(accepted.data).toMatchObject({ status: 'accepted', decidedBy: 'maya' });
    expect(db.decisions[0]).toMatchObject({ subject: { kind: 'rule', id: 'R-12' }, action: 'accepted' });
    expect(db.receipts[0]?.id).toBe(db.decisions[0]?.receiptId);
    const reopened = await updateRule({
      path: { id: 'R-12' },
      body: { status: 'proposed' },
      throwOnError: true,
    });
    expect(applied(reopened.data).status).toBe('proposed');
    expect(applied(reopened.data).decidedBy).toBeUndefined();
  });

  it('marks an edited statement as edited, and keeps a strength change without a new decision', async () => {
    const before = db.decisions.length;
    const strength = await updateRule({
      path: { id: 'R-3' },
      body: { strength: 'required' },
      throwOnError: true,
    });
    expect(strength.data).toMatchObject({ strength: 'required', status: 'proposed' });
    expect(db.decisions).toHaveLength(before);
    const edited = await updateRule({
      path: { id: 'R-3' },
      body: { statement: 'Run `pnpm test` and `pnpm lint` before pushing.' },
      throwOnError: true,
    });
    expect(edited.data).toMatchObject({ status: 'edited', decidedBy: 'maya' });
    const again = await updateRule({
      path: { id: 'R-3' },
      body: { statement: 'Run the tests.' },
      throwOnError: true,
    });
    expect(applied(again.data).status).toBe('edited');
    expect(db.decisions).toHaveLength(before + 2);
    // A rejected rule reworded stays rejected: rewording is not accepting.
    const rejected = await updateRule({
      path: { id: 'R-9' },
      body: { statement: 'Commit messages are in English.' },
      throwOnError: true,
    });
    expect(applied(rejected.data).status).toBe('rejected');
    expect(db.decisions[0]).toMatchObject({ subject: { id: 'R-9' }, action: 'rejected' });
  });

  it('refuses an unknown rule, a bad change, and someone who does not decide', async () => {
    const missing = await failureOf(async () =>
      updateRule({ path: { id: 'R-0' }, body: {}, throwOnError: true }),
    );
    expect(isApiFailure(missing) && missing.status).toBe(404);
    const bad = await fetch('http://ostrom.test/api/v1/rules/R-3', {
      method: 'PATCH',
      body: '{"status":"maybe"}',
    });
    expect(bad.status).toBe(400);
    db.members = db.members.map((member) =>
      member.login === 'maya' ? { ...member, role: 'approver' } : member,
    );
    const refused = await failureOf(async () =>
      updateRule({ path: { id: 'R-3' }, body: { status: 'accepted' }, throwOnError: true }),
    );
    expect(isApiFailure(refused) && refused.status).toBe(403);
    const bulk = await failureOf(async () =>
      bulkUpdateRules({ body: { ids: ['R-3'], status: 'accepted' }, throwOnError: true }),
    );
    expect(isApiFailure(bulk) && bulk.status).toBe(403);
  });

  it('decides several rules at once, skipping those already there', async () => {
    const { data } = await bulkUpdateRules({
      body: { ids: ['R-12', 'R-3', 'R-7'], status: 'accepted' },
      throwOnError: true,
    });
    expect(applied(data).updated).toBe(2);
    const bad = await fetch('http://ostrom.test/api/v1/rules/bulk', { method: 'POST', body: '{"ids":[]}' });
    expect(bad.status).toBe(400);
  });

  it('writes a rule accepted by default, signed, with its gate', async () => {
    const gate = {
      actions: [{ class: 'deploy', label: 'Deploy', patterns: ['helm upgrade'], repos: [] }],
      approvers: ['samir'],
    };
    const { data, response } = await createRule({
      body: { statement: 'Deploys wait for a yes.', group: 'Releases', output: 'gate', gate },
      throwOnError: true,
    });
    expect(response.status).toBe(201);
    expect(data).toMatchObject({ id: 'R-13', status: 'accepted', decidedBy: 'maya', origin: 'team', gate });
    expect(db.rules[0]?.id).toBe('R-13');
    expect(db.decisions[0]).toMatchObject({ subject: { id: 'R-13' }, action: 'accepted' });
    const full = await createRule({
      body: {
        statement: 'Read the runbook.',
        group: 'Ops',
        status: 'proposed',
        strength: 'recommended',
        why: 'It saves time.',
        scope: ['acme/web'],
        reviewBy: '2027-01-01',
        gate: {
          // No `repos`: the contract leaves it out for every repository of the organization.
          actions: [{ class: 'x', label: 'X', patterns: [], tools: ['Bash'] }],
          reason: 'because',
          checks: [{ check: 'n-a' }, { check: 'n-b', attested: true }],
        },
      },
      throwOnError: true,
    });
    expect(full.data).toMatchObject({
      id: 'R-14',
      status: 'proposed',
      output: 'note',
      strength: 'recommended',
    });
    expect(applied(full.data).decidedBy).toBeUndefined();
    expect(applied(full.data).gate?.checks).toEqual([{ check: 'n-a' }, { check: 'n-b', attested: true }]);
    expect(applied(full.data).gate?.actions).toEqual([
      { class: 'x', label: 'X', patterns: [], tools: ['Bash'] },
    ]);
  });

  it('refuses a rule without its words, a status it cannot start with, and someone who does not decide', async () => {
    const bad = await fetch('http://ostrom.test/api/v1/rules', { method: 'POST', body: '{"group":"x"}' });
    expect(bad.status).toBe(400);
    const rejected = await failureOf(async () =>
      createRule({ body: { statement: 's', group: 'g', status: 'rejected' }, throwOnError: true }),
    );
    expect(isApiFailure(rejected) && rejected.status).toBe(400);
    db.members = db.members.map((member) =>
      member.login === 'maya' ? { ...member, role: 'approver' } : member,
    );
    const refused = await failureOf(async () =>
      createRule({ body: { statement: 's', group: 'g' }, throwOnError: true }),
    );
    expect(isApiFailure(refused) && refused.status).toBe(403);
    const remove = await failureOf(async () => deleteRule({ path: { id: 'R-3' }, throwOnError: true }));
    expect(isApiFailure(remove) && remove.status).toBe(403);
  });

  it('deletes a rule with a signed decision, and refuses one it does not know', async () => {
    const { response } = await deleteRule({ path: { id: 'R-3' }, throwOnError: true });
    expect(response.status).toBe(204);
    expect(db.rules.map((rule) => rule.id)).not.toContain('R-3');
    expect(db.decisions[0]).toMatchObject({ subject: { id: 'R-3' }, action: 'deleted' });
    const missing = await failureOf(async () => deleteRule({ path: { id: 'R-3' }, throwOnError: true }));
    expect(isApiFailure(missing) && missing.status).toBe(404);
  });

  it('edits where a rule holds and what it does, and takes its gate off with null', async () => {
    const before = db.decisions.length;
    const moved = await updateRule({
      path: { id: 'R-7' },
      body: { group: 'Deploys', why: 'Two outages.', scope: ['acme/web'], output: 'gate' },
      throwOnError: true,
    });
    expect(moved.data).toMatchObject({ group: 'Deploys', why: 'Two outages.', scope: ['acme/web'] });
    expect(applied(moved.data).gate?.approvers).toEqual(['lena']);
    const gated = await updateRule({
      path: { id: 'R-7' },
      body: { gate: { actions: [], approvers: ['samir'] } },
      throwOnError: true,
    });
    expect(applied(gated.data).gate).toEqual({ actions: [], approvers: ['samir'] });
    const off = await updateRule({
      path: { id: 'R-7' },
      body: { output: 'note', gate: null },
      throwOnError: true,
    });
    expect(applied(off.data).gate).toBeUndefined();
    expect(applied(off.data).output).toBe('note');
    expect(db.decisions).toHaveLength(before + 3);
    expect(db.decisions[0]).toMatchObject({ subject: { id: 'R-7' }, action: 'edited' });
    // A rejected rule reworded stays rejected, and is signed so.
    await updateRule({ path: { id: 'R-9' }, body: { group: 'Tone' }, throwOnError: true });
    expect(db.decisions[0]).toMatchObject({ subject: { id: 'R-9' }, action: 'rejected' });
  });

  it('serves the catalogue of the actions the gates of the workflows and of the decided rules cover', async () => {
    // An accepted rule without a gate adds nothing.
    db.rules = db.rules.map((rule) => (rule.id === 'R-12' ? { ...rule, status: 'accepted' } : rule));
    const { data } = await getGateCatalog({ throwOnError: true });
    expect(zCatalogue.parse(data).actions.map((action) => action.class)).toEqual([
      'merge-main',
      'deploy',
      'migrate',
      'drop-table',
    ]);
    db.workflows = [];
    db.rules = db.rules.map((rule) => ({ ...rule, status: 'proposed' }));
    expect((await getGateCatalog({ throwOnError: true })).data).toEqual({ gates: [], actions: [] });
  });

  it('lists signed decisions by subject', async () => {
    expect((await listDecisions({ throwOnError: true })).data.items.map((item) => item.id)).toEqual([
      'dec-2',
      'dec-1',
    ]);
    const one = await listDecisions({ query: { subjectKind: 'rule', subjectId: 'R-7' }, throwOnError: true });
    expect(one.data.items.map((item) => item.id)).toEqual(['dec-1']);
  });
});

describe('mock MCP servers and secrets', () => {
  const notion = {
    name: 'notion',
    url: 'https://mcp.notion.com/mcp',
    transport: 'http',
    secretNames: [],
    enabled: true,
    scope: 'shared',
  };
  const demote = (): void => {
    db.members = db.members.map((member) =>
      member.login === 'maya' ? { ...member, role: 'member' } : member,
    );
  };
  const status = async (call: () => Promise<unknown>): Promise<number | false | undefined> => {
    const error = await failureOf(call);
    return isApiFailure(error) && error.status;
  };
  const send = async (method: string, path: string, body: string): Promise<number> =>
    (await fetch(`http://ostrom.test/api/v1${path}`, { method, body })).status;

  it('adds, saves and removes an MCP server, refusing a duplicate, a bad URL and an unknown name', async () => {
    expect((await listMcpServers({ throwOnError: true })).data.items.map((server) => server.name)).toEqual([
      'linear',
      'sentry',
      'figma',
      'ledger',
    ]);
    expect((await createMcpServer({ body: notion, throwOnError: true })).response.status).toBe(201);
    expect(await status(async () => createMcpServer({ body: notion, throwOnError: true }))).toBe(409);
    expect(
      await send('POST', '/mcp/servers', JSON.stringify({ ...notion, name: 'x2', url: 'http://a.b' })),
    ).toBe(400);
    // The relay knows two scopes only.
    expect(await send('POST', '/mcp/servers', JSON.stringify({ ...notion, name: 'x3', scope: 'org' }))).toBe(
      400,
    );
    const saved = await saveMcpServer({
      path: { name: 'notion' },
      body: { ...notion, enabled: false },
      throwOnError: true,
    });
    expect(saved.data.enabled).toBe(false);
    expect(saved.data).not.toHaveProperty('tools');
    const plain = await createMcpServer({
      body: { name: 'plain', url: notion.url, transport: 'http', enabled: true, scope: 'per-member' },
      throwOnError: true,
    });
    expect(plain.data).not.toHaveProperty('secretNames');
    const bare = await createMcpServer({
      body: { name: 'bare', url: notion.url, transport: 'http', scope: 'per-member' },
      throwOnError: true,
    });
    expect(bare.data).not.toHaveProperty('enabled');
    const listed = await saveMcpServer({
      path: { name: 'notion' },
      body: { ...notion, tools: ['search'] },
      throwOnError: true,
    });
    expect(listed.data.tools).toEqual(['search']);
    expect(await send('PUT', '/mcp/servers/notion', JSON.stringify({ ...notion, url: 'ftp://x' }))).toBe(400);
    expect(
      await status(async () => saveMcpServer({ path: { name: 'nope' }, body: notion, throwOnError: true })),
    ).toBe(404);
    await deleteMcpServer({ path: { name: 'notion' }, throwOnError: true });
    expect(await status(async () => deleteMcpServer({ path: { name: 'notion' }, throwOnError: true }))).toBe(
      404,
    );
  });

  it('lets only owners and admins change the MCP servers', async () => {
    demote();
    expect(await status(async () => createMcpServer({ body: notion, throwOnError: true }))).toBe(403);
    expect(
      await status(async () => saveMcpServer({ path: { name: 'linear' }, body: notion, throwOnError: true })),
    ).toBe(403);
    expect(await status(async () => deleteMcpServer({ path: { name: 'linear' }, throwOnError: true }))).toBe(
      403,
    );
  });

  it('lists the calls, by server, and counts them by server and tool', async () => {
    expect((await listMcpCalls({ throwOnError: true })).data.items).toHaveLength(3);
    db.mcpCalls = db.mcpCalls.map((call) => {
      if (call.id === 'call-1') return { ...call, ok: false, outcome: 'denied' };
      return call.id === 'call-3' ? { ...call, server: 'sentry' } : call;
    });
    expect((await listMcpCalls({ query: { server: 'sentry' }, throwOnError: true })).data.items).toHaveLength(
      1,
    );
    const usage = (await getMcpUsage({ throwOnError: true })).data;
    expect(usage).toMatchObject({
      byServer: { sentry: 1, linear: 2 },
      byTool: { 'sentry/create_issue': 1, 'linear/list_issues': 2 },
    });
    expect(usage.rows).toEqual([
      {
        dev: 'theo',
        server: 'sentry',
        calls: 1,
        lists: 0,
        errors: 0,
        denied: 0,
        bytes: 2048,
        durationMs: 412,
      },
      { dev: 'maya', server: 'linear', calls: 1, lists: 0, errors: 1, denied: 0, bytes: 0, durationMs: 0 },
      { dev: 'theo', server: 'linear', calls: 1, lists: 0, errors: 0, denied: 1, bytes: 512, durationMs: 98 },
    ]);
  });

  it('creates and rotates a secret without ever giving its value back', async () => {
    const created = await createSecret({ body: { name: 'NPM_TOKEN', value: 's3cret' }, throwOnError: true });
    expect(created.response.status).toBe(201);
    expect(created.data).toMatchObject({ name: 'NPM_TOKEN', scope: 'org', updatedBy: 'maya' });
    expect(JSON.stringify(created.data)).not.toContain('s3cret');
    const scoped = await createSecret({
      body: { name: 'TEAM_KEY', value: 'v', scope: 'team:billing' },
      throwOnError: true,
    });
    expect(scoped.data.scope).toBe('team:billing');
    expect(
      await status(async () => createSecret({ body: { name: 'NPM_TOKEN', value: 'x' }, throwOnError: true })),
    ).toBe(409);
    expect(await send('POST', '/secrets', JSON.stringify({ name: 'lower', value: 'x' }))).toBe(400);
    expect(await send('POST', '/secrets', JSON.stringify({ name: 'EMPTY', value: '' }))).toBe(400);
    expect(await send('POST', '/secrets', 'nope')).toBe(400);
    const rotated = await rotateSecret({
      path: { name: 'STRIPE_TEST_KEY' },
      body: { name: 'STRIPE_TEST_KEY', value: 'new' },
      throwOnError: true,
    });
    expect(rotated.data.updatedBy).toBe('maya');
    expect(rotated.data.createdAt).toBe('2026-10-22T10:00:00.000Z');
    expect(
      await send('PUT', '/secrets/STRIPE_TEST_KEY', JSON.stringify({ name: 'STRIPE_TEST_KEY', value: '' })),
    ).toBe(400);
    expect(
      await status(async () =>
        rotateSecret({ path: { name: 'NOPE' }, body: { name: 'NOPE', value: 'x' }, throwOnError: true }),
      ),
    ).toBe(404);
    expect((await listSecrets({ throwOnError: true })).data.items).toHaveLength(6);
  });

  it('refuses to delete a secret an MCP server uses, or one that does not exist', async () => {
    expect(
      await status(async () => deleteSecret({ path: { name: 'LINEAR_TOKEN' }, throwOnError: true })),
    ).toBe(409);
    await deleteSecret({ path: { name: 'STRIPE_TEST_KEY' }, throwOnError: true });
    expect(
      await status(async () => deleteSecret({ path: { name: 'STRIPE_TEST_KEY' }, throwOnError: true })),
    ).toBe(404);
  });

  it('lets only owners and admins change the secrets', async () => {
    demote();
    expect(
      await status(async () => createSecret({ body: { name: 'A', value: 'x' }, throwOnError: true })),
    ).toBe(403);
    expect(
      await status(async () =>
        rotateSecret({
          path: { name: 'LINEAR_TOKEN' },
          body: { name: 'LINEAR_TOKEN', value: 'x' },
          throwOnError: true,
        }),
      ),
    ).toBe(403);
    expect(
      await status(async () => deleteSecret({ path: { name: 'STRIPE_TEST_KEY' }, throwOnError: true })),
    ).toBe(403);
  });
});

describe('mock spending and budgets', () => {
  const send = async (body: unknown): Promise<number> =>
    (await fetch('http://ostrom.test/api/v1/budgets', { method: 'PUT', body: JSON.stringify(body) })).status;

  it('serves the month by default, the week on request, and refuses another period', async () => {
    const month = (await getSpending({ throwOnError: true })).data;
    expect(month).toMatchObject({ period: 'month', budgetUsd: 1_200 });
    expect(month.daily).toHaveLength(7);
    expect(month.daily[6]?.date).toBe('2026-10-30');
    const week = (await getSpending({ query: { period: 'week' }, throwOnError: true })).data;
    expect(week.budgetUsd).toBeUndefined();
    expect(week.byAgent[0]).toEqual({ key: 'claude-code', label: 'Claude Code', usd: 201.4, sessions: 38 });
    const bad = await failureOf(async () => getSpending({ query: { period: 'year' }, throwOnError: true }));
    expect(isApiFailure(bad) && bad.status).toBe(400);
  });

  it('adds a budget or replaces the one with the same scope and subject', async () => {
    expect((await listBudgets({ throwOnError: true })).data.items).toHaveLength(2);
    await setBudget({ body: { scope: 'org', usdPerMonth: 1_500, hardStop: true }, throwOnError: true });
    await setBudget({ body: { scope: 'member', usdPerDay: 10, hardStop: false }, throwOnError: true });
    expect(db.budgets).toEqual([
      { scope: 'org', usdPerMonth: 1_500, hardStop: true },
      { scope: 'member', subject: MEMBER_IDS.theo, usdPerDay: 25, hardStop: true },
      { scope: 'member', usdPerDay: 10, hardStop: false },
    ]);
  });

  it('removes the subject’s limits for a budget without an amount, as the server', async () => {
    expect(await send({ scope: 'member', subject: MEMBER_IDS.theo, hardStop: true })).toBe(200);
    expect(db.budgets).toEqual([{ scope: 'org', usdPerMonth: 1_200, hardStop: false }]);
  });

  it('refuses a budget with a wrong subject or scope, and from a member', async () => {
    expect(await send({ scope: 'org', subject: 'x', usdPerDay: 1, hardStop: false })).toBe(400);
    expect(await send({ scope: 'workflow', subject: 'x', usdPerDay: 1, hardStop: false })).toBe(400);
    expect(await send({ scope: 'team', subject: 'x', usdPerDay: 1, hardStop: false })).toBe(400);
    expect(await send({ scope: 'org', usdPerDay: -1, hardStop: false })).toBe(400);
    db.members = db.members.map((member) =>
      member.login === 'maya' ? { ...member, role: 'member' } : member,
    );
    expect(await send({ scope: 'org', usdPerDay: 1, hardStop: false })).toBe(403);
  });
});

describe('mock cloud agents and automations', () => {
  const statusOf = async (call: () => Promise<unknown>): Promise<number | false | undefined> => {
    const error = await failureOf(call);
    return isApiFailure(error) && error.status;
  };
  const demote = (): void => {
    db.members = db.members.map((member) =>
      member.login === 'maya' ? { ...member, role: 'member' } : member,
    );
  };

  it('starts a cloud session as the viewer, queued, interactive without a prompt, and refuses an unknown agent', async () => {
    const started = await createCloudSession({
      body: { agent: 'codex', prompt: 'Fix it', name: '  Fix  ', model: 'gpt-6' },
      throwOnError: true,
    });
    expect(started.data).toMatchObject({
      owner: 'maya',
      agent: 'codex',
      status: 'queued',
      name: 'Fix',
      model: 'gpt-6',
    });
    const bare = await createCloudSession({
      body: { agent: 'claude', prompt: 'x', name: ' ' },
      throwOnError: true,
    });
    expect(asSession(bare.data).name).toMatch(/^claude · cs-\d+$/);
    const interactive = await createCloudSession({ body: { agent: 'codex' }, throwOnError: true });
    expect(interactive.data.status).toBe('queued');
    const bad = await fetch('http://ostrom.test/api/v1/cloud/sessions', { method: 'POST', body: '{}' });
    expect(bad.status).toBe(400);
    // A name outside the contract's CloudAgentKind is refused in the server's words (AgentKind.fromWire).
    const unknown = await fetch('http://ostrom.test/api/v1/cloud/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agent: 'claude-code', prompt: 'x' }),
    });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toEqual({
      error: {
        type: 'invalid_request',
        message: 'Unknown agent claude-code: use claude, codex, opencode, gemini, shell.',
      },
    });
    expect(
      asSession((await createCloudSession({ body: { agent: 'shell' }, throwOnError: true })).data).agent,
    ).toBe('shell');
    // The document has no status filter; the demo still honours it, for a console that sends it.
    const queued = zItems.parse(
      await (await fetch('http://ostrom.test/api/v1/cloud/sessions?status=queued')).json(),
    );
    expect(queued.items).toHaveLength(5);
    expect((await listCloudSessions({ throwOnError: true })).data.items).toHaveLength(9);
  });

  it('keeps the recipe and the repository of a session, and never takes both', async () => {
    const environment = {
      repositories: [{ url: 'https://github.com/acme/web' }],
      setup: { start: ['make dev'] },
    };
    const recipe = await createCloudSession({ body: { agent: 'claude', environment }, throwOnError: true });
    expect(asSession(recipe.data).environment).toEqual(environment);
    const legacy = await createCloudSession({
      body: { agent: 'claude', repo: 'https://github.com/acme/web', ref: 'main' },
      throwOnError: true,
    });
    expect(legacy.data).toMatchObject({ repo: 'https://github.com/acme/web', ref: 'main' });
    expect(asSession(legacy.data).environment).toBeUndefined();
    // A recipe without repositories goes with the older repository.
    const together = await createCloudSession({
      body: {
        agent: 'claude',
        repo: 'https://github.com/acme/web',
        environment: { requireGitHub: true, setup: { create: ['make deps'] } },
      },
      throwOnError: true,
    });
    expect(asSession(together.data).environment).toEqual({
      requireGitHub: true,
      setup: { create: ['make deps'] },
    });
    const named = await createCloudSession({
      body: { agent: 'claude', environment: { requiredVariables: ['NPM_TOKEN'] } },
      throwOnError: true,
    });
    expect(asSession(named.data).environment).toEqual({ requiredVariables: ['NPM_TOKEN'] });
    const both = await fetch('http://ostrom.test/api/v1/cloud/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agent: 'claude', repo: 'https://github.com/acme/api', environment }),
    });
    expect(both.status).toBe(400);
    expect(await both.json()).toEqual({
      error: {
        type: 'invalid_request',
        message: 'Name the repositories in the environment, or repo, not both.',
      },
    });
  });

  it('stops a live session for its owner or a manager, not an ended one or another member', async () => {
    await stopCloudSession({ path: { id: 'cs-31' }, throwOnError: true });
    expect(db.cloudSessions.find((session) => session.id === 'cs-31')?.status).toBe('stopped');
    expect(await statusOf(async () => stopCloudSession({ path: { id: 'cs-27' }, throwOnError: true }))).toBe(
      409,
    );
    expect(await statusOf(async () => stopCloudSession({ path: { id: 'nope' }, throwOnError: true }))).toBe(
      404,
    );
    demote();
    expect(await statusOf(async () => stopCloudSession({ path: { id: 'cs-30' }, throwOnError: true }))).toBe(
      403,
    );
  });

  it('changes the GitHub access of the owner’s session; off only once paused, never for another’s', async () => {
    const set = async (id: string, access: string): Promise<number> =>
      (
        await fetch(`http://ostrom.test/api/v1/cloud/sessions/${id}/github`, {
          method: 'PUT',
          body: JSON.stringify({ access }),
        })
      ).status;
    expect(await set('cs-31', 'shared')).toBe(200);
    expect(db.cloudSessions.find((session) => session.id === 'cs-31')?.githubAccess).toBe('shared');
    expect(await set('cs-31', 'none')).toBe(409);
    expect(await set('cs-31', 'everyone')).toBe(400);
    expect(await set('cs-30', 'shared')).toBe(404);
    expect(await set('nope', 'shared')).toBe(404);
    db.cloudSessions = db.cloudSessions.map((session) =>
      session.id === 'cs-31' ? { ...session, status: 'paused' } : session,
    );
    expect(await set('cs-31', 'none')).toBe(200);
  });

  it('lists the runners and the automations, and an automation’s runs', async () => {
    expect((await listRunners({ throwOnError: true })).data.items).toHaveLength(2);
    expect((await listAutomations({ throwOnError: true })).data.items).toHaveLength(2);
    expect(
      (await listAutomationRuns({ path: { id: 'au-nightly' }, throwOnError: true })).data.items,
    ).toHaveLength(2);
    expect(
      (await listAutomationRuns({ path: { id: 'au-sentry' }, throwOnError: true })).data.items,
    ).toHaveLength(2);
  });

  it('cancels a queued run for whoever may change the automation, and only a run that is not over', async () => {
    const path = { id: 'au-sentry', runId: 'run-91' };
    expect(
      await statusOf(async () =>
        cancelAutomationRun({ path: { id: 'nope', runId: 'run-91' }, throwOnError: true }),
      ),
    ).toBe(404);
    expect(
      await statusOf(async () =>
        cancelAutomationRun({ path: { id: 'au-sentry', runId: 'nope' }, throwOnError: true }),
      ),
    ).toBe(404);
    demote();
    expect(
      await statusOf(async () =>
        cancelAutomationRun({ path: { id: 'au-nightly', runId: 'run-88' }, throwOnError: true }),
      ),
    ).toBe(403);
    const done = await cancelAutomationRun({ path, throwOnError: true });
    expect(done.data).toMatchObject({ id: 'run-91', status: 'cancelled', reason: 'cancelled' });
    expect(db.automationRuns.find((run) => run.id === 'run-91')?.status).toBe('cancelled');
    expect(await statusOf(async () => cancelAutomationRun({ path, throwOnError: true }))).toBe(409);
    expect(
      (await cancelAutomationRun({ path: { id: 'au-sentry', runId: 'run-92' }, throwOnError: true })).data
        .status,
    ).toBe('cancelled');
  });

  it('turns an automation on and off for its owner, and refuses another member or an unknown one', async () => {
    expect((await enableAutomation({ path: { id: 'au-sentry' }, throwOnError: true })).data.enabled).toBe(
      true,
    );
    expect((await disableAutomation({ path: { id: 'au-sentry' }, throwOnError: true })).data.enabled).toBe(
      false,
    );
    expect(await statusOf(async () => enableAutomation({ path: { id: 'nope' }, throwOnError: true }))).toBe(
      404,
    );
    demote();
    expect(
      await statusOf(async () => enableAutomation({ path: { id: 'au-nightly' }, throwOnError: true })),
    ).toBe(403);
    expect((await enableAutomation({ path: { id: 'au-sentry' }, throwOnError: true })).data.enabled).toBe(
      true,
    );
  });

  it('runs an automation now or dry, keeping only the real run', async () => {
    const once = { 'Idempotency-Key': 'key-1' };
    const dry = await testAutomation({
      path: { id: 'au-sentry' },
      body: { dryRun: true },
      throwOnError: true,
    });
    expect(dry.data).toEqual({ renderedPrompt: '', variables: [], problems: [], nextRuns: [] });
    const misfit = await testAutomation({
      path: { id: 'au-nightly' },
      body: { dryRun: true, payload: { issue: { id: 7 } } },
      throwOnError: true,
    });
    expect(misfit.data).toMatchObject({
      renderedPrompt: 'Upgrade the dependencies that have a patch release and open one PR.',
      problems: [{ path: '$', rule: 'not_scalar' }],
    });
    expect(
      await statusOf(async () =>
        testAutomation({ path: { id: 'au-nightly' }, body: {}, throwOnError: true }),
      ),
    ).toBe(400);
    const real = await testAutomation({
      path: { id: 'au-nightly' },
      body: {},
      headers: once,
      throwOnError: true,
    });
    expect(real.response.status).toBe(202);
    expect(real.data).toMatchObject({
      status: 'queued',
      source: 'test',
      automationId: 'au-nightly',
      version: 4,
    });
    expect(db.automationRuns).toHaveLength(5);
    const replay = await testAutomation({
      path: { id: 'au-nightly' },
      body: {},
      headers: once,
      throwOnError: true,
    });
    expect(replay.data).toEqual(real.data);
    expect(db.automationRuns).toHaveLength(5);
    // The same key on another automation is another gesture.
    const elsewhere = await testAutomation({
      path: { id: 'au-sentry' },
      body: {},
      headers: once,
      throwOnError: true,
    });
    expect(elsewhere.data).toMatchObject({ automationId: 'au-sentry' });
    expect(db.automationRuns).toHaveLength(6);
    expect(
      await statusOf(async () =>
        testAutomation({ path: { id: 'nope' }, body: {}, headers: once, throwOnError: true }),
      ),
    ).toBe(404);
    const bad = await fetch('http://ostrom.test/api/v1/automations/au-nightly/run', {
      method: 'POST',
      body: '{"dryRun":"yes"}',
    });
    expect(bad.status).toBe(400);
    demote();
    expect(
      await statusOf(async () =>
        testAutomation({ path: { id: 'au-nightly' }, body: {}, throwOnError: true }),
      ),
    ).toBe(403);
  });

  it('gives a new webhook secret once, only for a webhook automation', async () => {
    expect(
      (await rotateAutomationSecret({ path: { id: 'au-sentry' }, throwOnError: true })).data.secret,
    ).toMatch(/^whsec_mock_1/);
    expect(
      await statusOf(async () => rotateAutomationSecret({ path: { id: 'au-nightly' }, throwOnError: true })),
    ).toBe(409);
    expect(
      await statusOf(async () => rotateAutomationSecret({ path: { id: 'nope' }, throwOnError: true })),
    ).toBe(404);
    demote();
    expect(
      await statusOf(async () => rotateAutomationSecret({ path: { id: 'au-nightly' }, throwOnError: true })),
    ).toBe(403);
  });
});

describe('the optional parts of a write, left out as sent', () => {
  it('keeps a gate with a bare action as it was written', async () => {
    const { data } = await createRule({
      body: { statement: 'Bare gate.', group: 'Ops', gate: { actions: [{ class: 'bare' }] } },
      throwOnError: true,
    });
    expect(applied(data).gate).toEqual({ actions: [{ class: 'bare' }] });
    expect(applied(data).scope).toEqual([]);
  });

  it('stores a budget without a hard stop as sent', async () => {
    const { data } = await setBudget({ body: { scope: 'org', usdPerMonth: 10 }, throwOnError: true });
    expect(data).toEqual({ scope: 'org', usdPerMonth: 10 });
  });
});
