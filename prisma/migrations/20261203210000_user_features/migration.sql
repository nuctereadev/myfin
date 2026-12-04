-- CreateTable
CREATE TABLE "user_feature" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_feature_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_feature_userId_key_key" ON "user_feature"("userId", "key");

-- CreateIndex
CREATE INDEX "user_feature_userId_idx" ON "user_feature"("userId");

-- AddForeignKey
ALTER TABLE "user_feature" ADD CONSTRAINT "user_feature_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
