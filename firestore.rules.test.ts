/**
 * Phase 0 Security Specification Test Runner
 * Verifies the "Dirty Dozen" adversarial payloads against WarungNiaga security invariants.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list';
  payload: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const dirtyDozenCases: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Privilege Escalation (Self-Admin)',
    collection: 'users/member123',
    operation: 'create',
    payload: { uid: 'member123', email: 'attacker@gmail.com', role: 'super_admin' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Privilege Escalation (Self-Warung-Owner without invite)',
    collection: 'users/member123',
    operation: 'create',
    payload: { uid: 'member123', email: 'attacker@gmail.com', role: 'pemilik_warung', inviteId: '' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unauthorized Invite Creation by Member',
    collection: 'account_invites/inv1',
    operation: 'create',
    payload: { email: 'friend@gmail.com', role: 'member', invitedByUid: 'member123' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Pemilik Warung Escalated Invite (inviting pemilik_warung)',
    collection: 'account_invites/inv2',
    operation: 'create',
    payload: { email: 'friend@gmail.com', role: 'pemilik_warung', invitedByUid: 'owner123' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Email Spoofing (unverified admin email)',
    collection: 'users',
    operation: 'list',
    payload: { tokenEmail: 'always.positif@gmail.com', email_verified: false },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Orphaned / Hijacked Product Creation',
    collection: 'products/prod1',
    operation: 'create',
    payload: { warungId: 'other_warung', ownerUid: 'attacker', price: 10000 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Order Status Shortcutting on Create',
    collection: 'orders/ord1',
    operation: 'create',
    payload: { warungId: 'w1', buyerUid: 'member123', status: 'sudah_bayar', totalAmount: 25000 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Buyer Self-Confirming Payment',
    collection: 'orders/ord1',
    operation: 'update',
    payload: { status: 'sudah_bayar', confirmedByUid: 'member123' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Terminal State Tampering after sudah_bayar',
    collection: 'orders/ord1',
    operation: 'update',
    payload: { status: 'menunggu_pembayaran' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Shadow / Ghost Field Injection',
    collection: 'orders/ord1',
    operation: 'create',
    payload: { isVerifiedAdmin: true, status: 'menunggu_pembayaran' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'PII Blanket Read on Another User',
    collection: 'users/otherUser',
    operation: 'get',
    payload: { requesterUid: 'member123' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Resource / Negative Price Poisoning',
    collection: 'products/prod_poison',
    operation: 'create',
    payload: { price: -5000, warungId: 'w1' },
    expectedResult: 'PERMISSION_DENIED',
  },
];
