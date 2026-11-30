CREATE TABLE "VoiceSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "channelId" UUID,
    "membershipId" UUID NOT NULL,
    "roomName" TEXT NOT NULL,
    "connectedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "reconnectUntil" TIMESTAMP(3),
    "authExpiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "VoiceSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VoiceSession_userId_key" ON "VoiceSession"("userId");
CREATE INDEX "VoiceSession_channelId_idx" ON "VoiceSession"("channelId");

ALTER TABLE "VoiceSession" ADD CONSTRAINT "VoiceSession_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VoiceSession" ADD CONSTRAINT "VoiceSession_channelId_fkey"
    FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE SET NULL ON UPDATE CASCADE;
