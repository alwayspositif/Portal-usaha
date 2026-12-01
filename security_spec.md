# Security Specification: WarungNiaga Multi-Role Platform

## 1. Data Invariants
1. **Role Integrity**: A user cannot self-assign `super_admin` or `pemilik_warung` on `/users/{userId}` creation unless `request.auth.token.email == 'always.positif@gmail.com'` (with `email_verified == true`) OR they present a valid, matching `account_invites/{inviteId}` document whose `email` matches `request.auth.token.email` and `role` matches the requested role.
2. **Invite Authority**: Only `super_admin` can create `account_invites` with `role == 'pemilik_warung'`. A `pemilik_warung` can only create `account_invites` with `role == 'member'`. A `member` cannot create `account_invites`.
3. **Product Ownership**: A `product` cannot exist without a valid parent `warungs/{warungId}` document (`exists()`), and only the warung's `ownerUid` or `super_admin` may create, update, or delete products for that warung.
4. **Order Integrity**: An `order` must reference an existing `warungs/{warungId}`, must set `buyerUid == request.auth.uid`, must start in `status == 'menunggu_pembayaran'`, and cannot skip directly to `'sudah_bayar'` on creation.
5. **Terminal State Locking**: Once an `order` reaches `status == 'sudah_bayar'`, neither the buyer nor any non-super-admin user can mutate it back to unpaid or alter items/totals.
6. **PII Isolation**: User profiles (`/users/{userId}`) and invitations (`/account_invites/{inviteId}`) containing emails and phone numbers can only be read by the document owner, the inviting warung owner, or `super_admin`.
7. **Timestamp & ID Integrity**: All document IDs in single-doc operations match `^[a-zA-Z0-9_\-]+$` (<= 128 chars), and `createdAt` / `updatedAt` are strictly validated against `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Privilege Escalation (Self-Admin)**: Member creates `/users/{uid}` with `role: "super_admin"` and no bootstrapped email. -> **DENIED**
2. **Privilege Escalation (Self-Warung-Owner)**: Member creates `/users/{uid}` with `role: "pemilik_warung"` without a valid `account_invites` record. -> **DENIED**
3. **Unauthorized Invite Creation**: Member tries to create `/account_invites/inv1` to invite another `pemilik_warung` or `member`. -> **DENIED**
4. **Pemilik Warung Escalated Invite**: Pemilik Warung tries to create `/account_invites/inv2` with `role: "pemilik_warung"`. -> **DENIED**
5. **Email Spoofing**: Request with `email: "always.positif@gmail.com"` but `email_verified: false` attempts Super Admin action. -> **DENIED**
6. **Orphaned / Hijacked Product**: Member creates `/products/prod1` pointing to someone else's `warungId`. -> **DENIED**
7. **Order Status Shortcutting**: Buyer creates `/orders/ord1` with initial `status: "sudah_bayar"`. -> **DENIED**
8. **Buyer Self-Confirming Payment**: Buyer updates `/orders/ord1` setting `status: "sudah_bayar"` instead of `"menunggu_konfirmasi"`. -> **DENIED**
9. **Terminal State Tampering**: Buyer tries to update `/orders/ord1` after it reached `status: "sudah_bayar"`. -> **DENIED**
10. **Shadow / Ghost Field Injection**: User includes `isVerifiedAdmin: true` in `/orders/ord1` or `/products/prod1`. -> **DENIED** (`hasOnly` check)
11. **PII Blanket Read**: Member tries to `get` or `list` `/users` belonging to another user. -> **DENIED**
12. **Resource / ID Poisoning**: Attacker creates `/products/<1500-char-id>` or injects `price: -5000` or > 30 items in `/orders`. -> **DENIED**
