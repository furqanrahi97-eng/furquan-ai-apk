/**
 * FURQUAN AI Firestore Rules Security Test Specification
 * Verifies the "Dirty Dozen" adversarial payloads against firestore.rules.
 * Run against the Firebase Emulator Suite (`@firebase/rules-unit-testing`) when testing locally.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actorUid: string | null;
  emailVerified: boolean;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read on user memories',
    actorUid: null,
    emailVerified: false,
    operation: 'get',
    path: '/users/alice/memories/mem_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email user creating profile',
    actorUid: 'alice',
    emailVerified: false,
    operation: 'create',
    path: '/users/alice',
    payload: {
      uid: 'alice',
      displayName: 'Alice',
      greetingLine: 'Welcome back',
      persona: 'jarvis',
      voiceLanguage: 'en-IN',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-tenant read by non-owner',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'get',
    path: '/users/alice/memories/mem_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Identity spoofing via mismatched ownerId',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'create',
    path: '/users/bob/memories/mem_spoof',
    payload: {
      ownerId: 'alice',
      category: 'preference',
      title: 'Spoofed',
      content: 'Bad owner',
      tags: ['test'],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow field injection (isAdmin ghost key)',
    actorUid: 'alice',
    emailVerified: true,
    operation: 'create',
    path: '/users/alice',
    payload: {
      uid: 'alice',
      displayName: 'Alice',
      greetingLine: 'Hi',
      persona: 'jarvis',
      voiceLanguage: 'en-IN',
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Document ID poisoning with invalid characters',
    actorUid: 'alice',
    emailVerified: true,
    operation: 'create',
    path: '/users/alice/memories/invalid$id!bad',
    payload: {
      ownerId: 'alice',
      category: 'coding',
      title: 'Test',
      content: 'Payload',
      tags: ['tag'],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Client-forged createdAt timestamp',
    actorUid: 'alice',
    emailVerified: true,
    operation: 'create',
    path: '/users/alice/memories/mem_past',
    payload: {
      ownerId: 'alice',
      category: 'coding',
      title: 'Past',
      content: 'Forged time',
      tags: ['tag'],
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Immutable ownerId mutation on update',
    actorUid: 'alice',
    emailVerified: true,
    operation: 'update',
    path: '/users/alice/memories/mem_1',
    payload: { ownerId: 'bob' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Orphaned chat message without parent conversation',
    actorUid: 'alice',
    emailVerified: true,
    operation: 'create',
    path: '/users/alice/conversations/nonexistent_conv/messages/msg_1',
    payload: {
      ownerId: 'alice',
      conversationId: 'nonexistent_conv',
      role: 'user',
      text: 'Hello',
      modelUsed: '',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Oversized tags array (> 10 elements)',
    actorUid: 'alice',
    emailVerified: true,
    operation: 'create',
    path: '/users/alice/memories/mem_tags',
    payload: {
      ownerId: 'alice',
      category: 'coding',
      title: 'Overflow',
      content: 'Too many tags',
      tags: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal state bypass on exported content project',
    actorUid: 'alice',
    emailVerified: true,
    operation: 'update',
    path: '/users/alice/contentProjects/cnt_exported',
    payload: { approvalStatus: 'draft' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Tampering with append-only audit log',
    actorUid: 'alice',
    emailVerified: true,
    operation: 'delete',
    path: '/users/alice/auditLogs/aud_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Shadow field or owner spoof on videoJobs',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'create',
    path: '/users/alice/videoJobs/vid_spoof1',
    payload: {
      ownerId: 'alice',
      jobId: 'vid_spoof1',
      provider: 'ltx',
      spaceId: 'Lightricks/ltx-video-distilled',
      mode: 't2v',
      prompt: 'City at sunset',
      aspectRatio: '16:9',
      durationSec: 2,
      resolution: '512p',
      status: 'queued',
      errorMessage: '',
    },
    expected: 'PERMISSION_DENIED',
  },
];
