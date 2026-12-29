import { artsCultureChallenges } from "./arts-culture.js";
import { creativeIntersectionChallenges } from "./creative-intersections.js";
import { existingChallengeData } from "./existing.js";
import { foodEverydayChallenges } from "./food-everyday.js";
import { geographyWorldChallenges } from "./geography-world.js";
import { scienceNatureChallenges } from "./science-nature.js";
import { sportsGamesChallenges } from "./sports-games.js";

export { type BilingualChallenge, type SeedAnswer } from "./types.js";

export const challengeData = [
  ...existingChallengeData,
  ...geographyWorldChallenges,
  ...scienceNatureChallenges,
  ...artsCultureChallenges,
  ...sportsGamesChallenges,
  ...foodEverydayChallenges,
  ...creativeIntersectionChallenges
];
