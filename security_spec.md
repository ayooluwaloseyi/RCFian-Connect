# RCFian Connect — Security Specification

## 1. Data Invariants
1. **PII Isolation**: Email, normalized `+234` phone number, 19-character VIN, and PVC upload paths live solely under `/users/{userId}` and are readable only by the document owner or a verified administrator (`Ayozbam@gmail.com` with `email_verified == true` or listed in `/admins/{uid}`).
2. **Global Verification Gating**: Only authenticated users whose `/users/{uid}` document has `verificationStatus == 'verified'` may create forum posts, toggle upvotes, submit comments, or send chat messages.
3. **No Self-Verification**: A user creating or updating their own `/users/{uid}` document can only transition between `'unverified'` and `'pending'` (or keep their current status while editing profile location/phone). Transitioning to `'verified'` or `'rejected'` and writing `rejectionReason` is strictly reserved for admins.
4. **Public Profile Sync**: `/publicProfiles/{uid}.verificationStatus` must match `/users/{uid}.verificationStatus` after every write (enforced via `getAfter()`).
5. **Private PVC Storage**: Files in `pvc_uploads/{uid}/{fileName}` are strictly private to `uid` and verified admins, limited to image MIME types under 5 MB.
6. **Immutable Author & Timestamps**: `authorId`/`senderId` must equal `request.auth.uid`, and `createdAt`/`updatedAt` must equal `request.time` on creation/update.

## 2. The Dirty Dozen Rejection Payloads
1. Self-assigning `verificationStatus: "verified"` during user profile signup (`PERMISSION_DENIED`).
2. Self-assigning `role: "admin"` during user profile signup (`PERMISSION_DENIED`).
3. Updating own `users/{uid}` to flip `verificationStatus` from `"pending"` to `"verified"` (`PERMISSION_DENIED`).
4. Updating another user's `users/{uid}` or reading their `phone` / `vin` / `pvcUrl` (`PERMISSION_DENIED`).
5. Spoofing admin access with `email: "ayozbam@gmail.com"` when `email_verified == false` (`PERMISSION_DENIED`).
6. Creating a `/forumPosts` document while `verificationStatus == "unverified"` (`PERMISSION_DENIED`).
7. Creating a `/forumPosts` document while `verificationStatus == "pending"` or `"rejected"` (`PERMISSION_DENIED`).
8. Creating a `/forumPosts/{postId}/comments` reply with a forged `authorId` (`PERMISSION_DENIED`).
9. Creating a `/chatChannels/{channelId}/messages` message with text exceeding 1,000 characters (`PERMISSION_DENIED`).
10. Injecting a shadow/unknown field (`"isSuperAdmin": true`) on `/users/{uid}` or `/forumPosts/{postId}` (`PERMISSION_DENIED`).
11. Passing a malformed phone number (`"08031234567"` without `+234`) on `/users/{uid}` (`PERMISSION_DENIED`).
12. Creating a `/publicProfiles/{uid}` document claiming `verificationStatus: "verified"` when `/users/{uid}` is `"pending"` (`PERMISSION_DENIED`).
