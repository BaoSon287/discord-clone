ALTER TABLE "VoiceSession" ADD COLUMN "participantIdentity" TEXT;

-- The previous generation used the user UUID as its LiveKit identity.
-- Preserve that target for cleanup and require an explicit join with a fresh identity.
UPDATE "VoiceSession"
SET "participantIdentity" = "userId"::text,
    "revokedAt" = COALESCE("revokedAt", CURRENT_TIMESTAMP);

ALTER TABLE "VoiceSession" ALTER COLUMN "participantIdentity" SET NOT NULL;
CREATE UNIQUE INDEX "VoiceSession_participantIdentity_key" ON "VoiceSession"("participantIdentity");
