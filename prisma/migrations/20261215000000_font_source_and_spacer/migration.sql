-- A font can now be drawn or uploaded, and carries its Spacer gaps.
ALTER TABLE "Font"
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'drawn',
  ADD COLUMN "format" TEXT NOT NULL DEFAULT 'ttf',
  ADD COLUMN "letterGap" DOUBLE PRECISION NOT NULL DEFAULT 0.03,
  ADD COLUMN "wordGap" DOUBLE PRECISION NOT NULL DEFAULT 0.26;
