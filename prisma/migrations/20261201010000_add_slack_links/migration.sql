-- CreateTable
CREATE TABLE "SlackLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slackUserId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL DEFAULT '',
    "userId" TEXT NOT NULL,
    "apiTokenId" TEXT NOT NULL,
    "tokenVersion" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SlackLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "SlackLink_userId_idx" ON "SlackLink"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "SlackLink_teamId_slackUserId_key" ON "SlackLink"("teamId", "slackUserId");

