-- CreateTable
CREATE TABLE "SlackLink" (
    "id" TEXT NOT NULL,
    "slackUserId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL DEFAULT '',
    "userId" TEXT NOT NULL,
    "apiTokenId" TEXT NOT NULL,
    "tokenVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SlackLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SlackLink_userId_idx" ON "SlackLink"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "SlackLink_teamId_slackUserId_key" ON "SlackLink"("teamId", "slackUserId");

-- AddForeignKey
ALTER TABLE "SlackLink" ADD CONSTRAINT "SlackLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
