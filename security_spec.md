# TagLedger Firestore Security Specification

## Data Invariants
1. **Default Deny**: All unmatched paths are denied read and write access.
2. **Verified Identity**: Every authenticated read/write requires `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: User email records in `/users/{userId}` are readable only by the document owner or a verified Admin.
4. **Admin Bootstrap & Non-Escalation**: Only the verified bootstrapped owner (`nirsana3854@gmail.com`) or users listed in `/admins/{uid}` hold Admin privileges. Self-assignment of `role: 'admin'` on `/users/{uid}` is strictly blocked.
5. **Financial Data Isolation**: Hardware pricing, vendor, and PO records in `/asset_financials/{assetId}` are readable and writable strictly by Admins.
6. **Immutable Audit Trail**: `/movements/{movementId}` records are append-only (`update` and `delete` forbidden for everyone, including Admins). Every movement must reference an existing asset (`existsAfter`).
7. **Staff Operational Guardrails**: Staff cannot delete assets, retire assets, alter `asset_financials`, or submit `'adjustment'`/`'retire'` movements directly; they submit `/adjustment_requests` for Admin approval.
8. **Terminal State Lock**: Resolved `/adjustment_requests` (`approved` or `rejected`) and completed `/audit_sessions` cannot be altered by Staff (and adjustment requests are locked even after resolution).
9. **Temporal Integrity**: `createdAt`, `updatedAt`, `grantedAt`, and `startedAt` must match `request.time` on write.
10. **Strict Key & Size Bounds**: Every `create` verifies `hasAll` and `hasOnly`. Every `update` invokes `isValid[Entity]()` and `affectedKeys().hasOnly(...)`. Every string has explicit `.size()` bounds.

## Dirty Dozen Adversarial Payloads
1. **Unverified Admin Email Spoof**: `{ email: "nirsana3854@gmail.com", email_verified: false }` reading `/asset_financials/a1` → `PERMISSION_DENIED`.
2. **Self-Role Escalation**: Staff creating `/users/staff1` with `{ role: "admin" }` → `PERMISSION_DENIED`.
3. **Profile Role Tampering**: Staff updating `/users/staff1` with `{ role: "admin" }` → `PERMISSION_DENIED`.
4. **Shadow Ghost Field Injection**: Creating `/assets/a1` with extra key `{ isVerified: true }` → `PERMISSION_DENIED`.
5. **Pricing Read Exfiltration**: Staff issuing `GET /asset_financials/a1` or `LIST /asset_financials` → `PERMISSION_DENIED`.
6. **Direct Staff Stock Retirement**: Staff updating `/assets/a1` with `{ status: "retired" }` → `PERMISSION_DENIED`.
7. **Direct Staff Adjustment Movement**: Staff creating `/movements/m1` with `{ type: "adjustment" }` → `PERMISSION_DENIED`.
8. **Audit Log Erasure**: Admin or Staff calling `DELETE /movements/m1` or `UPDATE /movements/m1` → `PERMISSION_DENIED`.
9. **Forged Actor Identity**: Staff creating `/movements/m1` with `{ actorUid: "otherUser" }` → `PERMISSION_DENIED`.
10. **Forged Client Timestamp**: Creating `/assets/a1` with `createdAt` set to a past date instead of `request.time` → `PERMISSION_DENIED`.
11. **Oversized ID Poisoning**: Creating `/assets/${'A'.repeat(200)}` → `PERMISSION_DENIED`.
12. **Terminal Request Re-Open**: Updating `/adjustment_requests/r1` where existing `status == "approved"` back to `"pending"` → `PERMISSION_DENIED`.
