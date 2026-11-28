CREATE TYPE "JoinRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "ServerBan" (
    "serverId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServerBan_pkey" PRIMARY KEY ("serverId", "userId")
);

CREATE TABLE "ServerJoinRequest" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "JoinRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "ServerJoinRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ServerBan_userId_idx" ON "ServerBan"("userId");
CREATE UNIQUE INDEX "ServerJoinRequest_pending_key" ON "ServerJoinRequest"("serverId", "userId") WHERE (status = 'PENDING'::"JoinRequestStatus");
CREATE INDEX "ServerJoinRequest_serverId_status_createdAt_idx" ON "ServerJoinRequest"("serverId", "status", "createdAt");
CREATE INDEX "ServerJoinRequest_userId_serverId_decidedAt_idx" ON "ServerJoinRequest"("userId", "serverId", "decidedAt");

ALTER TABLE "ServerBan" ADD CONSTRAINT "ServerBan_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ServerBan" ADD CONSTRAINT "ServerBan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ServerJoinRequest" ADD CONSTRAINT "ServerJoinRequest_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ServerJoinRequest" ADD CONSTRAINT "ServerJoinRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
