ALTER TABLE "Channel" ADD COLUMN "nextMessageSequence" BIGINT NOT NULL DEFAULT 1;

CREATE TABLE "Message" (
    "id" UUID NOT NULL,
    "channelId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "clientMessageId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "sequence" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Message_channelId_sequence_key" ON "Message"("channelId", "sequence");
CREATE UNIQUE INDEX "Message_channelId_authorId_clientMessageId_key" ON "Message"("channelId", "authorId", "clientMessageId");
CREATE INDEX "Message_authorId_idx" ON "Message"("authorId");

ALTER TABLE "Message" ADD CONSTRAINT "Message_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
