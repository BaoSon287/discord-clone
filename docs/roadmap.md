# Discord Clone — Implementation Roadmap

**Version:** 1.1 — Slice 1 plan finalized

**Status:** SRV-1 through CHAT-4 are merged into `main` in PRs #65–#68. CHAT-4 migration is applied to dedicated test and local development. VOICE-5 is on its feature branch. Production migration is pending.

**Requirements baseline:** `docs/requirements.md` (SRS v2.1)

**Database design source:** `docs/database/data-model-plan.md`
**Project priority:** An operational small-group Discord-like MVP supporting a rigorous research evaluation of synchronized YouTube playback.

> **Status discipline:** `IMPLEMENTED` only after verifying source code and passing the relevant tests. `REPORTED COMPLETE` denotes earlier project status reports, not an independent live verification. `PLANNED` means no implementation claim. Slice 1 scope is approved, but its remaining OPEN technical choices still require owner approval before schema/code changes.

## 1. Scope guardrails

1. **Depth belongs to the research problem:** invest engineering complexity in watch-party state consistency, synchronization, reconnect, measurement, and network experimentation.
2. **Supporting features are basic:** account, server, invitation, membership, permissions, text chat and LiveKit voice/video need to function correctly and safely, not replicate all Discord features.
3. **No scope creep:** the Q110–Q124 MVP baseline uses fixed membership roles, static templates, and basic TEXT/VOICE Categories. Dynamic roles, multiple roles, permission bitfields/advanced overwrites, Community onboarding, and unrelated enhanced UX remain later work.
4. **Security is never optional:** authentication, server/channel permission checks, safe handling of secrets, storage access restrictions and PostgreSQL migration safety apply to every slice.
5. **Vertical slices:** each slice delivers a user-observable flow end-to-end (UI → API/events → PostgreSQL or LiveKit → tests). Add only models/components needed for that slice.
6. **No invented results:** proposed parameters (30-second voice grace, 3-second heartbeat, 1.5-second drift threshold) are design decisions, not measured performance claims.
7. **No production database reset:** validate migrations against an isolated PostgreSQL database with integration tests.

## 2. Existing baseline (reported; verify in checkout)

| Baseline | Reported condition | Next action |
|---|---|---|
| Authentication | Register/login/me, JWT; basic tests | Regression-check before feature work |
| Code structure | Express modular monolith, React feature-based, shared TypeScript/Zod contracts | Preserve conventions |
| Database | PostgreSQL + Prisma | Keep provider and existing migrations |
| CI | Backend, frontend and security checks reported SUCCESS after PR #64 | Verify on current `main` |
| Agent guidance | Root `AGENTS.md`, architecture documentation | Link approved SRS/roadmap when docs are committed |
| Core Discord features | SRV-1 through WATCH-6 are merged. LiveKit Cloud acceptance is pending. | Use WATCH-6 as the pilot baseline |

### Preparation gate — DOC-0: Review persistence safety

**Outcome:** the approved Q110–Q124 baseline is discoverable and the implemented Slice 1 schema/API has been reviewed for test and development migration.

- Review the implemented FK policy: RESTRICT User references and CASCADE Server-owned Membership/Category/Channel rows.
- Use the approved six-template catalog exactly as recorded in `docs/requirements.md`; template seed content is no longer OPEN.
- Keep `docs/database/data-model-plan.md` as the single database design source.
- Keep PostgreSQL, Prisma, current JWT behavior, and the modular-monolith conventions unchanged.
- Use a short-lived branch such as `docs/requirements-roadmap`; review and merge after checks. No implicit push/merge.

**Acceptance:** requirements are traceable through Q124; links are valid; the three primary documents agree; `git diff --check` passes; documentation finalization does not change schema/source.

## 3. MVP vertical slices

### Slice 1 — SRV-1: Server Management foundation

**User outcome:** an authenticated user chooses one of six templates, creates a named Server, enters the new Server immediately, and sees its seeded TEXT/VOICE sidebar. The Server also appears in the user's server list.

**Verification (24/11/2026):** PostgreSQL migration VERIFIED on isolated test and local development. PostgreSQL integration PASS 7/7, SKIP 0. Browser walkthrough PASS for all six templates. Production migration has not been run.

**In scope**
- `POST /api/servers` with authenticated `templateKey` + trimmed Unicode server name (2–100 characters). Never accept ownerId, inviteCode, role, or imageUrl from the client in Slice 1.
- `GET /api/servers` returns only Servers for which the authenticated user has a membership; `GET /api/servers/:serverId` returns ordered Category/Channel detail with the same membership scope.
- Exactly six static TypeScript template definitions: GAMING, FRIENDS, STUDY_GROUP, COMMUNITY, CREATOR, CREATE_MY_OWN.
- Each template creates `Text Channels` (position 0), `Voice Channels` (position 1), and its approved ordered TEXT/VOICE Channels.
- Atomically persist Server + cryptographically random 12-character unique inviteCode + owner ADMIN membership + Categories + Channels. Slice 1 invite support ends at code generation and persistence.
- Separate `Category` and `Channel` models. PostgreSQL must prevent a Channel from referencing a Category belonging to another Server.
- Three-step frontend wizard, default avatar derived from name, loading/error/success states, basic server list/sidebar, and navigation into the created Server.
- Shared Zod contract, backend unit/HTTP tests, isolated-PostgreSQL constraint/transaction tests, and frontend behavior tests.

**Acceptance**
- Missing/invalid JWT is rejected using existing Auth behavior; owner ID always comes from JWT `sub`.
- Unknown template, whitespace-only name, or normalized name outside 2–100 characters is rejected through Zod/server validation.
- Every template produces the exact approved names, types, Category assignment, and positions.
- Owner has both `Server.ownerId` and one `ServerMembership(role=ADMIN)`; regular fixed roles are ADMIN/MODERATOR/MEMBER and no dynamic Role rows exist.
- A forced failure at any write leaves no partial Server, membership, Category, or Channel.
- Invite codes are secure, URL-safe, 12 characters, unique, and collision retries are bounded.
- A database constraint rejects cross-server Category assignment; list/detail access is membership scoped.
- Isolated PostgreSQL integration tests confirm real constraints; existing Auth regressions and root checks pass.

**Dependencies:** current Auth/JWT, approved static seeds, and a dedicated PostgreSQL test database for migration/integration verification. No new external service is needed; invite generation uses the Node.js cryptographic runtime.

**Do not build now:** join by invite, approval, kick/ban, upload, edit/delete/soft-delete, invite regeneration, drag/drop reordering, messaging/realtime voice, dynamic roles, permission bitfields/advanced overwrites, advanced Channel types, or Community onboarding.

### Slice 2 — MEM-2: Invite, join, leave, minimum access control

**Status:** IMPLEMENTED and merged into `main` in PR #66. Owner manages the current invite and approval setting. Signed-in users join from `/invite#<code>`, list members and can leave unless they are the Owner. Moderation and approval follow fixed roles.

**Verification (28/11/2026):** PostgreSQL integration PASS 15/15, SKIP 0 on isolated `discord_clone_test`. The MEM-2 migration has been verified on that database. Production migration is pending.

**User outcome:** a second user can join a server using its persistent invite and lose access on removal.

**In scope**
- Let the Owner view, copy and regenerate the Server invite code. A valid `/invite#<code>` link is the only join entry point. Regeneration replaces the code and invalidates the old value. The Server List shows only joined servers.
- Resume the same invitation after Login or Register. Show a read-only server preview, then wait for explicit confirmation before sending the invite code to the join endpoint.
- Member joins, sees their membership, leaves; kick vs ban enforced; no role restoration on rejoin.
- Optional approval flag: applicant enters `PENDING`, sees only server name/image and application status until approved.
- Enforce the fixed ADMIN/MODERATOR/MEMBER policy; new regular members receive MEMBER and owner authority remains separate from ADMIN.
- Apply membership and ban checks to REST. CHAT-4 uses these checks for Socket.IO and VOICE-5 uses them for LiveKit tickets. System Admin moderation and dynamic permissions remain planned.

**Acceptance**
- Join by server ID, an invalid or revoked invite, or a banned account all fail. Preview alone creates neither membership nor a join request.
- A pending applicant cannot retrieve channel data or messages.
- Permission to approve, kick or ban is checked on backend; unauthorized actions fail.
- Join requests and membership transitions withstand concurrency without duplicate active memberships.

**Dependencies:** SRV-1.

**Do not build now:** manual code entry, direct join by server ID, public discovery, role assignment, dynamic/custom roles, permission bitfields, unban, ownership transfer, invite expiration/history/multiple active codes or realtime membership events.

### Slice 3 — CHAN-3: Category and TEXT/VOICE Channel management

**Verification:** PostgreSQL integration on isolated `discord_clone_test` passed 21/21 before the lock-timeout regression test and 22/22 after, with SKIP 0 in both runs.

**User outcome:** current members can browse and select server channels. Owner and Admin can maintain the sidebar layout.

**In scope**
- Owner and ADMIN create, rename, delete and reorder Categories and TEXT/VOICE Channels using the existing schema. Channel type stays fixed after creation. Category deletion requires an empty Category.
- Current membership gates reads. MODERATOR and MEMBER can view and select Channels. The sidebar reloads after successful mutations and preserves selection when possible.
- Up/Down controls reorder Categories within a Server and Channels within their current Category.

**Acceptance**
- Requests without current membership return `404`. Read-only members receive `403` on writes. Wrong Server/Category/Channel relationships return `404`.
- Positions remain contiguous and ordered per sibling list after mutations. A nonempty Category returns `409`. Concurrent writes preserve the Channel-to-Category relationship.
- Owner/Admin controls update the sidebar; an existing selected Channel remains selected after reload.

**Dependencies:** MEM-2.

**Deferred:** private Channels, dynamic roles/permissions, moving Channels between Categories, drag and drop, and permission sync (**OPEN-02 / Q77**). `SEND_MESSAGES` and `CONNECT` enforcement belongs to chat and voice respectively. Messaging, Socket.IO, LiveKit, Watch Party and advanced Channel types remain outside CHAN-3.

### Slice 4 — CHAT-4: Persistent real-time text messaging

**Status:** merged in PR #68. The migration was applied on isolated PostgreSQL test and local development.

**User outcome:** two authorized members exchange messages in the same TEXT channel and see history after refreshing.

**In scope**
- Paginated message history from PostgreSQL; send/receive via Socket.IO.
- Authenticate socket connections; authorize every join/send/event; revoke all subscribed tabs after leave, kick or ban.
- Persist before broadcast; client nonce/idempotency for safe retry; clear pending/error UI.
- Enforce a 2,000-code-point limit. Keep history after authors leave and reject hard deletion of channels with messages.

**Acceptance**
- Two client sessions exchange a message; refresh restores the persisted history.
- Unauthorized socket event or HTTP request cannot read/write a channel.
- Repeated send with same nonce produces a single persisted message and consistent acknowledgement.
- Client reconnect can recover missing history without duplication.

**Dependencies:** CHAN-3.

**Deferred:** message edit/delete, DM, attachments, reactions, threads, voice messages, rich embeds, dynamic Channel permissions and multi-instance Socket.IO.

### Slice 5 — VOICE-5: Basic LiveKit voice/video

**Status:** code on `feature/voice-video-slice-5`. The additive migration was verified on isolated PostgreSQL test. LiveKit Cloud acceptance is pending.

**Verification (30/11/2026):** PostgreSQL/Socket.IO suite PASS 47/47 with no skips. The regression suite holds an old participant lookup open while a new session joins the same room and verifies the target of removal after timeout and retry. Four Chrome sessions joined one local LiveKit room using fake media devices. The walkthrough observed incoming audio RTP, remote video, signaling reconnect, active sessions surviving an Express restart, room and tab switches, and removal on leave, kick, ban and channel deletion.

**User outcome:** 4–6 authorized people can join a VOICE channel, hear each other and optionally enable camera.

**In scope**
- Check `CONNECT` before issuing short-lived LiveKit token; join/leave; participant list; mic/camera toggle.
- Mic on unless remembered self-mute, camera off by default; preserve distinct self/server mute and deafen semantics as relevant.
- User is in only one voice channel at a time. Switching abandons old channel; failure in new channel does not auto-return.
- Reconnect with a 30-second application grace period. LiveKit reports connected participants.

**Acceptance**
- Authorized test accounts connect; unauthorized, banned, kicked members cannot join or retain unauthorized participation.
- Selected mic/camera defaults are honored; moderator removal does not override self-mute.
- Disconnect/reconnect and 30-second timeout can be exercised and logged.
- Test the planned small-group load (4–6); do not infer capability for 99 users from the UI limit.

**Dependencies:** CHAN-3, membership checks.

**Do not build now:** four simultaneous screen-shares, push-to-talk, advanced audio processing, full moderator controls, complex video layouts.

### Slice 6 — WATCH-6: Watch Party research-ready functional core

**User outcome:** authorized members in one VOICE channel watch the same embeddable YouTube video together.

**In scope**
- One Watch Party per VOICE Channel and one embeddable YouTube video at a time. Player uses the YouTube IFrame API.
- In-memory authoritative state, revision, command deduplication, server anchor and reconnect snapshot. Backend restart ends the party.
- Everyone Controls allows authorized Watch participants to Play/Pause/Seek. Check current membership, ban, VoiceSession generation and LiveKit ACTIVE presence on join, commands and sync.
- Host can manually replace the video or end the party. On explicit departure or revocation, elect the earliest eligible Moderator, else earliest eligible participant. Owner/Admin have no special priority. A transient loss gives at most 30 seconds after detection.
- Heartbeat every 3 seconds, hard seek above 1.5 seconds, and pause/retain an empty party for five minutes. Handle browser autoplay, buffering and embed errors without affecting Voice.
- Local study capture and CSV/JSON export with pseudonymous run/client identifiers.

**Acceptance**
- Late join and reconnect converge to the current video, play state and revision.
- Duplicate/stale actions and old party IDs cannot overwrite the current state.
- Revoked members, inactive participants and stale VoiceSessions cannot control or sync playback.

**DEFERRED:** Queue, queue auto-advance, Host-only mode, dynamic `USE_ACTIVITIES` permissions, playback-rate-based synchronization, multi-instance operation and persistence across restart.

**Dependencies:** VOICE-5, CHAT-4 transport patterns, member/channel authorization.

**Do not build now:** YouTube Data API search, advanced recommendations, large-scale party management.

## 4. Research track — NCKH-7 (primary technical deliverable)

**Research question:** how accurately and quickly can clients converge to shared playback under variable network conditions using event synchronization and periodic correction?

**Slice 7 pilot:** the merged Hard Seek strategy is evaluated with real YouTube IFrames and local LiveKit on one host. The [protocol](research/experiments/slice-7-protocol.md) defines the repetitions and convergence window. The [pilot report](research/experiments/slice-7-pilot/README.md) links the raw data, analysis and figures. The broader strategy comparison and multi-host validation remain future work.

**Instrument before experiments**
- Log pseudonymous `clientId`, session/room revision, action, client/server timestamps, player position, expected position, `driftMs`, `syncMethod`, `rttMs`, reconnect/convergence event; export CSV/JSON.
- Define precisely how expected position is calculated from authoritative room state and server time, what constitutes convergence, and how clock offset/measurement error is handled.

**Experiment matrix (proposed; refine in research protocol)**
- 4–6 participant clients.
- RTT 50, 150, 300 ms; packet loss 1–5%; jitter; pause/seek bursts; late join; disconnect/reconnect.
- Compare Hard Seek (`seekTo`) against playback-rate-based Soft Sync **only if** YouTube returns an appropriate supported playback rate via `getAvailablePlaybackRates()`. Do not assume `0.95x` and `1.05x` work.
- Repeat scenarios and report average, median, maximum, percentile drift, and convergence times. Repetition counts and quantitative pass/fail thresholds remain **OPEN-10**.

**Research acceptance**
- At least one reproducible experiment log and a documented environment/procedure for each selected scenario.
- CSV/JSON exports can be independently analyzed in Python/Excel; plots compare conditions, not fabricated outcomes.
- Document failures, API restrictions and measurement uncertainty; distinguish observed outcomes from targets.
- Provide report sections: problem, system model, algorithm, hypotheses, apparatus, scenarios, results, limitations, conclusions.

**Dependencies:** WATCH-6; research instrumentation should begin during WATCH-6, not be retrofitted afterward.

## 5. Phase 2 / backlog (no required MVP commitment)

- Server: image upload, richer template editor, Community mode conversion/onboarding, drag/drop permission sync, soft-delete/restore, and account/server lifecycle extras.
- Roles/permissions: dynamic/custom roles, multiple roles per member, permission bitfields, advanced overwrites, and fully detailed hierarchy UI.
- Channels: ANNOUNCEMENT/FORUM/STAGE/MEDIA, full Channel/Category permission overwrite editor.
- Messages: DMs/groups, rich Markdown, custom emoji/reactions, reply/thread, file uploads/scanning/CDN, voice messages, Tenor GIF, pin, search, forwarded messages and notification options.
- Voice: screen-share (including four streams cap), sound processing, device preferences/PTT, advanced moderation, layouts, greater load.
- Account/platform: friends, profiles/themes, email verification and recovery, 2FA, devices, privacy controls, system administration, PWA.
- Watch Party: integrated YouTube search and enhanced queue experience.

**Exception:** move a Phase 2 feature into an earlier slice only with explicit product-owner approval and documented dependency/research justification.

## 6. Outstanding decisions register

| ID | Decision / reference | Earliest blocking slice | Handling |
|---|---|---|---|
| OPEN-01 | Community mode switch and onboarding (Q66) | Phase 2 | Do not implement unsupported details |
| OPEN-02 | Moving channels between categories: always sync vs prompt (Q77) | Channel permission editing | Deferred in CHAN-3; ask owner before implementation |
| OPEN-04 | 30-day server soft-delete purge/restoration edge cases | Later server lifecycle slice | Define retention and recovery behavior before coding |
| OPEN-05 | Thread auto-archive defaults | Phase 2 | Defer |
| OPEN-06 | Upload scanning/object-storage/signed URLs/cleanup grace | Phase 2 | Defer; enforce security before any upload ships |
| OPEN-07 | Group DM creator replacement | Phase 2 | Defer |
| OPEN-08 [DECIDED] | Empty Watch Party pauses and retains the position for five minutes | WATCH-6 | Approved for MVP |
| OPEN-10 | Experiment repetition counts, drift baseline, exact success thresholds | NCKH-7 | Pilot protocol fixed. Full study thresholds and statistical power remain open. |
| REVIEW-13 | FK delete actions use RESTRICT for User references and CASCADE for Server-owned children | Production migration / later server lifecycle | VERIFIED on test and development. Review production and soft-delete impact separately. |

## 7. Slice 1 implementation and verification

| Step | Files | Status or dependency | Acceptance |
|---|---|---|---|
| 1. Shared contracts / Zod | `shared/src/contracts/server.ts`, `shared/src/index.ts`; focused contract tests | DONE IN SOURCE | Only templateKey/name are accepted; name trim/Unicode length and six template values are shared by client/server. |
| 2. Prisma schema | `server/prisma/schema.prisma` | DONE IN SOURCE; REVIEW-13 | UUID Membership PK, Prisma ServerTemplate enum, MembershipRole, ChannelType, Server, ServerMembership, Category, and Channel; User/Auth fields preserved. |
| 3. Review SQL migration | `server/prisma/migrations/20261124090000_add_server_management/migration.sql` | VERIFIED on isolated test and local development | Additive SQL only; reviewed enums/tables/FKs/unique/indexes; composite Category FK prevents cross-server Channel assignment; historical migration unchanged. |
| 4. Static templates | `server/src/modules/server/server.templates.ts` and focused test | Shared template values and approved catalog | All six templates resolve deterministically to the exact Category/Channel names, types, and zero-based positions; no Template table or dynamic roles. |
| 5. Repository | `server/src/modules/server/server.repository.ts` | Generated Prisma client | Explicit selects omit sensitive User fields; list is membership scoped; transaction operations accept a Prisma transaction client rather than controlling HTTP behavior. |
| 6. Service / transaction | `server/src/modules/server/server.service.ts`, invite generator in the owning module | DONE IN SOURCE | JWT-derived owner only; secure 12-character URL-safe code; at most five inviteCode P2002 attempts; one Prisma transaction writes the complete aggregate. |
| 7. Schema/controller/route/composition | `server/src/modules/server/server.schema.ts`, `server.controller.ts`, `server.routes.ts`, `server/src/app.ts` | DONE IN SOURCE | POST/list/detail routes use requireAuth and existing JSON/error conventions; detail not-found and non-member both return 404. |
| 8. Backend tests | focused tests beside `server/src/modules/server/` | PostgreSQL integration PASS 7/7, SKIP 0 on dedicated test database | Cover auth, validation, six seeds, owner ADMIN membership, collision retry/exhaustion, rollback, uniqueness, composite FK, membership-scoped reads, and Auth regression. |
| 9. Frontend wizard/sidebar | `client/src/features/server/` (pages, API and tests), `client/src/app/App.tsx` | Component tests and six-template browser walkthrough | Three-step flow, derived avatar preview, validation/loading/error/success, navigate to new Server, refreshable basic sidebar; no upload or management controls. |
| 10. Regression and delivery checks | root scripts; generated Prisma client only through `npm run generate` | All focused checks green | Review migration/diff, run Prisma validate/generate, focused tests, `npm run check`, isolated PostgreSQL suite, and report PASS/FAIL/NOT RUN honestly. |

The implementation followed this order: contract → persistence → template/domain logic → HTTP → frontend.

## 8. Release and verification rules

**For every slice**

1. Update the relevant functional requirements and database plan only for the slice's needs.
2. Implement backend validation, authorization and database constraints before declaring UI flow complete.
3. Add unit tests for business logic, integration tests on isolated PostgreSQL for persistence and permission checks, and an end-to-end happy path where practical.
4. Run `npm ci`, `npm run check`, Prisma generate/validate and relevant isolated-db integration tests; do not report PASS for skipped commands.
5. Review changes, open PR from a short-lived `feature/...` branch; merge only after CI/review. Keep `main` stable.
6. Record `IMPLEMENTED`, `PASS`, `NOT RUN`, `PLANNED`, and empirical findings honestly.

**Definition of MVP done:** authorized users create/join a server, enter TEXT/VOICE, exchange persistent text, communicate by voice, start and synchronize an embeddable YouTube video, and recover from late join/reconnect; essential permissions and PostgreSQL integrity are tested.

**Definition of research done:** the synchronization mechanism has reproducible tests under selected network disturbances; telemetry and analysis are documented and provide measured evidence, including API limitations.

**Next actionable work:** verify VOICE-5 on a configured LiveKit Cloud project, including rejection of old tickets after removal. Run the PostgreSQL integration suite only on verified `discord_clone_test`.
