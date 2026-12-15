# Discord Clone — Software Requirements Specification (SRS)

**Version:** 2.1 — Slice 1 baseline approved

**Status:** SRV-1 through CHAT-4 are merged into `main` in PRs #65–#68. MEM-2 and CHAT-4 migrations are applied on local development and the dedicated test database. VOICE-5 is on its feature branch.

**Verification (24/11/2026):** Slice 1 PostgreSQL migration VERIFIED on isolated test and local development. PostgreSQL integration PASS 7/7, SKIP 0. Browser walkthrough PASS for all six templates. Production migration has not been run.

**Verification (28/11/2026):** MEM-2 PostgreSQL integration PASS 15/15, SKIP 0 on isolated `discord_clone_test`. The MEM-2 migration has been verified on that database. Production migration is pending.

**CHAN-3 verification:** PostgreSQL integration passed 21/21 before the lock-timeout regression test and 22/22 after, with SKIP 0 in both runs. CHAN-3 uses the existing schema. No production deployment or migration was performed for this change.

**Scope decision:** Complex engineering is concentrated in YouTube Watch Party synchronization and experiments; other Discord-like functions are implemented at a practical basic level.

**Technical baseline:** React + Vite + TypeScript; Node.js + Express + TypeScript; PostgreSQL + Prisma; Socket.IO; LiveKit; YouTube IFrame Player API.
**Decision provenance:** User decisions Q1–Q109, with Q23–Q32 supplied after Q109, plus the approved Slice 1 decision batch Q110–Q124. The latest explicit decision overrides earlier assumptions that all Discord-like functionality or dynamic permission machinery must be built in the MVP.

> **Status key:** `DECIDED` = intended behavior confirmed by the project owner; `MVP` = approved minimum needed for the research-supporting product; `PHASE_2` = preserved target behavior deferred beyond the MVP; `RESEARCH` = technical experiment; `OPEN` = do not invent a decision; `IMPLEMENTED` requires verified code and tests, not merely this document.

### Approved Slice 1 baseline — Q110–Q124

The Q110–Q124 approval batch establishes the following baseline as a whole; the source decision record does not provide a safe one-to-one mapping from each individual Q number to each bullet, so this document does not invent that mapping:

- MVP membership uses fixed `ADMIN`, `MODERATOR`, and `MEMBER` roles. Owner identity remains `Server.ownerId`; the owner membership is `ADMIN`, but owner authority is higher than ordinary ADMIN.
- Category and Channel are separate models. Every seeded Channel belongs to its corresponding Category, and PostgreSQL must prevent cross-server Category assignment.
- Each Server stores one unique, cryptographically random, URL-safe 12-character `inviteCode`; Slice 1 does not create a `ServerInvite` table.
- All six static templates and their exact default Category/Channel seeds are part of Slice 1.
- The wizard is template → server name/default avatar → create and navigate. It has no Friends/Community-purpose step and no image upload in Slice 1.
- Server name is trimmed, supports Unicode, and must contain 2–100 characters after trimming.
- Server, owner membership, two Categories, all seeded Channels, and invite code are created atomically.
- Dynamic roles, multiple roles per member, permission bitfields/advanced overwrites, Community onboarding, and other advanced Discord behavior are deferred while their long-term intent remains recorded.

## 1. Purpose, actors, scope

Build a small-group web platform supporting accounts, servers, text/voice channels, text chat, voice/video, and synchronized watching of embeddable YouTube videos. The principal NCKH contribution is to design, implement, measure, and evaluate synchronization under network delay, jitter, packet loss, late join, and reconnection. Target research trial: **4–6 participants**. No payment, paid Nitro equivalent, or general-purpose Discord parity is required.

Actors: Guest, authenticated User, Server Owner (special ownership status), server Admin/Moderator (roles/permissions), System Admin (platform administration). Authorization is server-side for REST, Socket.IO, and voice tokens.

## 2. MVP — functional requirements

### 2.1 Authentication and minimal account

- **FR-AUTH-01 [DECIDED]** Register, login and fetch current user using email/password and JWT. Preserve existing API contracts during further development (Q54).
- **FR-AUTH-02 [MVP proposal]** Edit basic display name/avatar and logout. Advanced identity providers, passkey, 2FA, device management and deletion workflows are deferred unless essential for safety.

### 2.2 Server and membership

- **FR-SRV-01 [DECIDED; Q110–Q124]** Slice 1 provides exactly six static template choices: `GAMING`, `FRIENDS`, `STUDY_GROUP`, `COMMUNITY`, `CREATOR`, and `CREATE_MY_OWN`. Template definitions are application configuration, not database rows.
- **FR-SRV-02 [DECIDED; Q110–Q124]** The create wizard has three steps: choose a template; enter a server name while showing a default avatar derived from that name; create the server and navigate directly to it. There is no Friends/Community-purpose step and no image upload in Slice 1.
- **FR-SRV-03 [DECIDED; Q110–Q124]** A server name is trimmed at its boundaries, accepts Unicode including Vietnamese, rejects whitespace-only input, and contains 2–100 characters after trimming.
- **FR-SRV-04 [DECIDED; Q110–Q124]** The authenticated JWT subject is the owner. The create request must not accept `ownerId`, `inviteCode`, or membership role. One transaction creates the Server, its unique invite code, owner membership, two Categories, and all template Channels; any failure rolls back the complete aggregate.
- **FR-SRV-05 [DECIDED MVP]** Slice 1 creates and lists only Servers for which the current user has a membership. It includes a basic sidebar and navigation into the newly created Server. Join, edit/delete, soft delete, invite regeneration, and channel reordering are later work.
- **FR-SRV-06 [PHASE_2 target; Q3–Q4, Q68–Q69, Q74]** Ownership transfer and the 30-day soft-delete/restore/purge lifecycle remain desired behavior but are not part of Slice 1. Their re-authentication, retention, and FK semantics remain OPEN until their owning slice.
- **FR-INV-01 [DECIDED; Q110–Q124]** Each Server stores one non-expiring `inviteCode`, unique across Servers, generated from cryptographically secure randomness as exactly 12 URL-safe characters. Creation retries unique collisions a bounded number of times. Later regeneration replaces the value and immediately invalidates the old code; regeneration and joining are not part of Slice 1.
- **FR-INV-02 [DECIDED MEM-2]** Only the Owner can read or replace the current invite code. Links use `/invite#<code>`. The client removes the fragment and posts the code in a JSON body. Code responses use `Cache-Control: no-store`. Create/list/detail continue to omit the code. The previous code stops being current on regeneration. MEM-2 keeps no invite history, expiration or additional links.
- **FR-MEM-01 [DECIDED MVP; Q110–Q124]** `MembershipRole` is the fixed set `ADMIN | MODERATOR | MEMBER`. Owner identity is separate in `Server.ownerId`; the owner also has an ADMIN membership and retains authority above ordinary ADMIN. Joining or approving a regular member grants MEMBER.
- **FR-MEM-02 [PHASE_2 target; Q7, Q10–Q12, Q21, Q73, Q75]** Dynamic/custom roles, multiple roles per member, editable role hierarchy, permission bitfields, and self-grant prevention remain recorded long-term behavior but are not implemented in the MVP. The MVP does not create `Role` or `MemberRole` tables or template-specific roles.
- **FR-MEM-03 [DECIDED MEM-2]** A signed-in user with a current invite joins as MEMBER when approval is off, otherwise files one pending request. An existing member or applicant receives their current state. Bans prevent joining. Owner and Admin can approve or reject. Only Owner can change `requiresApproval`, which defaults to false. Pending requests survive code rotation and settings changes and require an explicit decision. A rejected applicant can reapply with a current code after a 60-second cooldown. The join endpoint accepts up to 12 attempts per account per API process in a sliding 60-second window.
- **FR-MEM-04 [DECIDED MEM-2]** Current members can list members and roles. Owner > Admin > Moderator > Member. Kick and ban require strictly higher authority and a different target. Owner cannot leave. Leave and kick remove membership. Ban records the ban and removes membership in one transaction. Role assignment, unban, ownership transfer and realtime membership events are outside MEM-2.
- **FR-MEM-05 [DECIDED MEM-2, INVITE-ONLY]** Opening a valid `/invite#<code>` link is the only user-facing path to join. The client scrubs the fragment, sends guests through Login or Register, and returns to the same invite for confirmation. The signed-in user sees only the server name, image and whether approval is required before confirming. The client has no manual code entry, join by server ID or server discovery. The server list is membership-only. `POST /api/servers/invite/preview` requires JWT and the code in the JSON body, applies its own per-process rate limit, and performs no writes. `POST /api/servers/join` validates the current code at confirmation, regardless of how the caller obtained it. Membership can be created only when an Owner creates a server, a valid invite is confirmed without approval, or an authorized reviewer approves an invite-based request.
- **FR-COMMUNITY-01 [PHASE_2; Q66, Q110–Q124]** The COMMUNITY template in Slice 1 is only a static Category/Channel seed. Community onboarding, conversion, special moderation, and advanced channel types are outside Slice 1.

#### 2.2.1 Approved static template catalog

Every template creates `Text Channels` at position 0 and `Voice Channels` at position 1. Channel positions start at 0 within their Category and follow the listed order.

| Template | TEXT Channels | VOICE Channels |
|---|---|---|
| `GAMING` | `general`, `game-chat`, `clips` | `General Voice`, `Team 1`, `Team 2` |
| `FRIENDS` | `general`, `media` | `Hangout`, `Watch Together` |
| `STUDY_GROUP` | `general`, `questions`, `resources` | `Study Room`, `Discussion` |
| `COMMUNITY` | `rules`, `announcements`, `general`, `introductions` | `General Voice` |
| `CREATOR` | `announcements`, `general`, `feedback` | `Community Lounge` |
| `CREATE_MY_OWN` | `general` | `General Voice` |

Names such as `announcements`, `resources`, `media`, and `clips` are ordinary `TEXT` Channels in Slice 1; `ANNOUNCEMENT`, `FORUM`, `MEDIA`, and `STAGE` types are not introduced.

### 2.3 Channels and permission

- **FR-CHAN-01 [DECIDED MVP; Q110–Q124]** Category and Channel are separate concepts. A Server has ordered Categories; a Category has ordered Channels. Slice 1 Channel type is only `TEXT` or `VOICE`, and every seeded Channel must belong to a Category in the same Server.
- **FR-CHAN-02 [DECIDED CHAN-3]** Owner and ADMIN can create, rename, delete and reorder Categories and TEXT/VOICE Channels. MODERATOR and MEMBER can view and select Channels. Use Up/Down controls within the current sibling list. Channel type is set at creation. Deleting a nonempty Category returns `409`. The sidebar reloads after writes and preserves the selected Channel by ID if it still exists.
- **FR-PERM-01 [DEFERRED; Q16–Q17, Q110–Q124]** Dynamic roles, permission bitfields and Category/Channel overwrites remain long-term targets. Private Channels and per-Channel `VIEW_CHANNEL` checks are deferred. CHAN-3 scopes reads to current Server members.
- **FR-PERM-02 [DEFERRED]** Channel/Category synced permissions follow Category changes; unsynced children retain own overwrites (Q14, Q76). `MANAGE_CHANNELS` scopes management of its Category and children (Q18, Q78), subject to backend privilege validation.
- **FR-PERM-03 [DEFERRED, decision OPEN; Q77]** Moving a Channel to another Category is deferred. Option B said always sync; the user explanation says prompt to sync or retain current permissions. The decision stays open until the owning slice.
- **FR-PERM-04 [IMPLEMENTED MEM-2 REST]** The backend enforces the fixed Owner/ADMIN/MODERATOR/MEMBER hierarchy for the MEM-2 REST endpoints. CHAT-4 and VOICE-5 check current membership for chat and voice respectively. System Admin moderation and dynamic permissions remain planned.

### 2.4 Messaging (minimal MVP + deferred target behavior)

- **FR-MSG-01 [IMPLEMENTED CHAT-4]** Current members can send and read TEXT messages, including history from before they joined. Socket.IO authenticates JWTs and checks membership and bans in PostgreSQL. Leave, kick and ban revoke REST access and subscribed tabs. Packets already queued can arrive late. A kicked user can regain history access by rejoining through a valid invite.
- **FR-MSG-02 [CHAT-4 persistence and idempotency implemented; edit/delete deferred]** Author may edit/delete own messages anytime; edits show `(edited)`; `MANAGE_MESSAGES` may delete or pin others' messages, never edit their text. Deleted messages disappear from UI without placeholder (Q24–Q25). Broadcast only after commit. A retry with the same client message ID returns the stored message. A different body with that ID conflicts (Q31). History uses exclusive sequence cursors, and reconnect fills gaps before advancing the contiguous cursor. Keep messages after the author leaves. Deleting a Channel with messages returns `409 CHANNEL_HAS_MESSAGES`.
- **FR-MSG-03 [DECIDED]** Standard user message length <= **2,000 characters**; no Nitro plan implied by reference to higher limits (Q81).
- **FR-MSG-04 [DEFERRED from CHAT-4]** Basic direct message 1:1 if time allows after server chat. Group DM, file upload, custom emoji/GIF, voice notes, reactions, threaded replies, advanced search/forward, desktop notifications and rich message formatting are **PHASE_2** despite approved long-term behavior (Q23, Q26–Q30).
- **FR-MSG-05 [DECIDED target behavior]** No read receipts; basic typing/unread markers may be added after reliable real-time text delivery (Q32).

### 2.5 Voice/video (supporting research)

- **FR-VOICE-01 [DECIDED]** Click eligible VOICE channel to join, one channel at a time; switching immediately leaves old channel, and connection failure to new one does not auto-return to old (Q33, Q36, Q96).
- **FR-VOICE-02 [DECIDED]** Microphone initially on unless remembered self mute; camera off until explicitly turned on. SelfMute/ServerMute/SelfDeaf/ServerDeaf stored distinctly; deafen implies mute, and un-server-mute must not override self-mute (Q34, Q37, Q97).
- **FR-VOICE-03 [DECIDED]** Reconnect automatically on transient network outage and retain the application session for up to 30s (Q40, Q95). LiveKit reports actual participant and media state. Backend validates `CONNECT` from current membership and ban state before issuing a ticket. Leave, kick, ban and channel deletion trigger provider disconnection. Self-host can still accept a cached LiveKit credential during its remaining validity.
- **FR-VOICE-04 [MVP proposal]** Join, leave, mic on/off, camera on/off, participant list and basic connection status are sufficient for first usable room. Recording calls is out of scope (Q42).
- **FR-VOICE-05 [PHASE_2 target]** Multiple concurrent screen-shares with `STREAM` permission, max four streams in the target MVP design but deferred by latest scope decision unless needed for demonstration; advanced controls, volume 0–200%, device selection, noise suppression/PTT, moderator move/mute/deafen and elaborate Grid/Focus/Spotlight/Fullscreen (Q35, Q37–Q39, Q41, Q98–Q99). Keep channel user-limit config 0–99 as target, while research load remains 4–6.

### 2.6 YouTube Watch Party (mandatory core)

- **FR-WATCH-01 [DECIDED]** Join a Watch Party in an authorized voice channel, embedding YouTube video by URL through YouTube IFrame Player API. No downloading/re-streaming of YouTube media through backend (Q43, Q52, Q104).
- **FR-WATCH-02 [APPROVED MVP]** Participants with a current, authorized VoiceSession and server-verified LiveKit ACTIVE presence can create/join and Play/Pause/Seek. Everyone Controls is the only MVP mode. The Host can end the party. Queue (add/reorder/remove), Host-only and dynamic `USE_ACTIVITIES` permission configuration are **DEFERRED**.
- **FR-WATCH-03 [APPROVED MVP]** Late join and reconnect fetch the authoritative snapshot. Each VOICE Channel has at most one active party and one video at a time. State lives in RAM on one backend instance. Restart ends the party. Monotonic revision and command IDs handle stale and duplicate operations. Multi-instance operation and persistence across restart are **DEFERRED**.
- **FR-WATCH-04 [APPROVED MVP]** After the Host leaves, is kicked or is banned, elect the earliest eligible Moderator, else the earliest eligible participant in server-assigned join order. Admin and Owner have no extra priority. A temporary disconnect gives the Host at most 30 seconds after detection. Pause an empty party at its current position and expire it after five minutes. Queue auto-advance is **DEFERRED**.
- **FR-WATCH-05 [DECIDED design targets]** Send PLAY/PAUSE/SEEK over Socket.IO and heartbeat every **3s**. Correct stable playback with Hard Seek when drift exceeds **1.5s** (Q50, Q102–Q103). These are initial research parameters. Playback-rate-based synchronization is **DEFERRED**.
- **FR-WATCH-06 [DECIDED]** If video cannot be embedded or is region-restricted, display an error, let Host manually replace; no backend video proxy (Q52).
- **FR-WATCH-07 [PHASE_2]** Integrated YouTube search (possible YouTube Data API/quota), richer Queue UI and enhancements beyond what experimentation requires (Q104).

## 3. Phase 2 — approved target UX, deferred implementation

These were chosen as desired behavior, **not mandatory MVP delivery** after the latest scope correction:

- Dynamic/custom roles, multiple roles per member, permission bitfields, advanced permission overwrites and role hierarchy editing.
- Rich server templates and Community onboarding/conversion; ANNOUNCEMENT/FORUM/STAGE/MEDIA channel types; sophisticated permission editing UI and draggable category management.
- Rich messaging: Markdown; standard/custom emoji; images, files, video, link embeds, Tenor GIF, voice messages <=5 min, reaction (<=20 distinct emojis/message; user reaction unique per emoji), quote reply with mention toggle, threads with auto-archive, group DM <=10, friends/privacy/block/message requests, search filters, forward without leaking private source info, pin <=50/channel, saved messages, notification options and typing/unread treatment (Q23–Q32, Q81–Q94).
- Upload target: <=10 MB/file; external object storage with metadata in PostgreSQL; security scanning before distribution; after delete revoke access immediately and queue storage cleanup. **OPEN:** for MVP block executable files instead of claiming antivirus; storage provider, URL auth, deletion retention schedule (Q82–Q84).
- Group DM management: members may invite, creator may remove; creator's replacement when leaving is **OPEN** (Q87). Block suspends incoming DM/call/friend requests and collapses content from blocked user in shared servers (Q88–Q90).
- Account enhancement: user bio/banner/pronouns/theme, per-server profiles, friends, custom status, privacy settings, email verification/forgot password, 2FA, passkey/device sessions, account disable/delete and anonymized `Deleted User` authorship, System Admin tools, PWA, localization, keyboard shortcuts (Q55–Q63).
- No Nitro billing/subscription feature has been approved. Mentions of official Discord behavior are **comparison notes**, not statements that this project implements them.

## 4. Research workstream — primary deep-engineering investment

### 4.1 Questions and methods

- **R-01:** Quantify playback drift across 4–6 clients and changes around Play/Pause/Seek (Q53, Q107).
- **R-02:** Measure time-to-converge after a seek, RTT, and behavior under artificial RTT **50/150/300ms**, packet loss **1–5%**, jitter, disconnect/reconnect and late join (Q108).
- **R-03:** Compare **Hard Seek (`seekTo`)** to **Soft Sync using a supported playback rate** if YouTube IFrame API offers suitable rates. Do **not** assume 0.95x/1.05x is always accepted; probe supported rates and document limitations/fallback (Q106).
- **R-04:** Standardize telemetry fields `timestamp`, `clientId`/pseudonymous session ID, `driftMs`, `syncMethod`, `rttMs`, action/room/revision, then export **CSV/JSON** for Python/Excel analysis (Q109). Avoid sensitive identifiers where unnecessary.
- **R-05:** State experiment conditions, clocks/measurement assumptions, sample size/repetitions and summary statistics (mean, median, maximum, percentile, convergence). Do not present proposed targets as observed results.

### 4.2 Acceptance for research (not promised performance)

- Reproducible cases for live sync, out-of-order/duplicate commands, late join, reconnect, YouTube embed denial and autoplay restriction.
- Logs enable calculation of mean/max drift and convergence. Hard vs Soft can only be compared when API supports at least one appropriate alternate playback rate.
- Record failures and limitations; hypotheses are distinct from confirmed outcomes.

## 5. Cross-cutting constraints and acceptance criteria

- Backend checks authorization on REST, WebSocket rooms/events, LiveKit token issuance, file access and queued deletion. Private channels must not leak through UI/sidebar, history, search, forwarded source metadata or notifications.
- Prisma schema and migrations use **PostgreSQL**; do not reset production/user data or change provider. Server creation atomically persists Server + unique inviteCode + owner ADMIN membership + two Categories + all template Channels.
- `AC-01`: Guest cannot create a Server. The authenticated JWT subject becomes owner without accepting an owner ID from the request. Transaction failure leaves no partial Server, membership, Category, or Channel.
- `AC-01A`: Every created template matches the approved seed names/types/positions, and PostgreSQL prevents a Channel from referencing a Category in another Server.
- `AC-02`: User lists only joined servers. Joining requires confirmation after opening a valid invitation link in the UI. The API rejects join by server ID and invalid or revoked codes. Pending application grants no channel access.
- `AC-03`: MEM-2 enforces role-based REST authorization. CHAT-4 revokes subscribed Socket.IO tabs after leave, kick or ban. VOICE-5 also removes affected LiveKit participants and requires current membership before issuing new tickets.
- `AC-04`: Chat message persists before broadcast. Retry is idempotent, reconnect recovers missing sequences and channels with history cannot be hard-deleted. Edit/delete permissions are deferred.
- `AC-05`: Voice join requires CONNECT; reconnect behavior respects 30-second policy; previous room left on channel switch.
- `AC-06`: Watch Party late join/reconnect obtains latest revision, synchronizes to expected position and rejects stale room control events.
- `AC-07`: Relevant GitHub CI tests/checks must pass. Integration tests with isolated PostgreSQL validate real constraints; in-memory tests alone are insufficient.

## 6. Open decisions and conflicts requiring explicit approval

| ID | Subject | Decision needed | Blocks |
|---|---|---|---|
| OPEN-01 | Community mode details Q66 | Conversion, onboarding and advanced moderation semantics; the feature is confirmed outside Slice 1 | Community Phase 2 |
| OPEN-02 | Channel move Q77 | Option B says always sync, free text says ask Sync vs Keep permissions; choose one | Channel permission editing |
| OPEN-04 | Soft-delete retention | Purge scheduling, foreign keys, restoration after account deletion, and admin exceptions | Server deletion |
| OPEN-05 | Thread | Default auto-archive interval and reopening authority | Threads Phase 2 |
| OPEN-06 | Upload scanning/storage | AV requirement, blocked types, object storage provider, signed URL policy, cleanup grace period | Attachments Phase 2 |
| OPEN-07 | Group DM | How new group owner is chosen when creator leaves | Group DM Phase 2 |
| OPEN-08 [DECIDED] | Watch room empty | Pause at the current position, retain for five minutes | Watch Party |
| OPEN-10 | Research acceptance | Repetition count, drift measurement baseline, exact test instrumentation, success criteria | Experiments |
| REVIEW-13 | FK delete behavior | RESTRICT for User references and CASCADE for Server-owned children verified on PostgreSQL test/development. Review production impact and soft-delete behavior separately. | Production migration / later server lifecycle |

## 7. Implementation sequence (proposed)

1. **Slice 1 verification gate [VERIFIED]:** FK behavior and additive migration verified on dedicated PostgreSQL test and local development. Integration suite runs only on the dedicated test database.
2. **Slice 1 [IMPLEMENTED, merged in PR #65]:** Create/list/detail Server → owner ADMIN membership → two Categories and static Channels → unique inviteCode with five attempts → wizard/sidebar/navigation.
3. **Slice 2 [IMPLEMENTED, merged in PR #66]:** Owner invite management → authenticated join and approval → member list and leave → role-scoped kick/ban.
4. **Slice 3 [MERGED]:** Manage Categories and TEXT/VOICE Channels with fixed roles and a membership-scoped sidebar. Private Channels, inter-Category moves and advanced permissions are deferred.
5. **Slice 4 [MERGED in PR #68]:** Durable TEXT messaging, Socket.IO delivery, reconnect catch-up and idempotent send. The additive migration is applied to dedicated test and local development. Production migration is pending.
6. **Slice 5:** Basic LiveKit voice/video with access control.
7. **Slice 6:** Watch Party: authoritative state/revisions, join/reconnect, Everyone Controls and telemetry. Queue, Host-only and dynamic activities permissions are deferred.
8. **Research and Phase 2:** run experiments, document measured results, then consider deferred Discord-style features.

> **Important:** This document describes desired behavior and proposed phasing; it does not certify that features are implemented. Check repository source/tests before changing statuses to `IMPLEMENTED`.
