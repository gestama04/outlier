import { artsCultureChallenges } from "./arts-culture.js";
import { creativeIntersectionChallenges } from "./creative-intersections.js";
import { existingChallengeData } from "./existing.js";
import { foodEverydayChallenges } from "./food-everyday.js";
import { geographyWorldChallenges } from "./geography-world.js";
import { everydayLifeChallenges } from "./everyday-life.js";
import { popCultureMediaChallenges } from "./pop-culture-media.js";
import { scienceNatureChallenges } from "./science-nature.js";
import { sportsGamesChallenges } from "./sports-games.js";
import { techModernLifeChallenges } from "./tech-modern-life.js";
import { travelLandmarksChallenges } from "./travel-landmarks.js";

export { type BilingualChallenge, type SeedAnswer } from "./types.js";

export const challengeData = [
  ...existingChallengeData,
  ...geographyWorldChallenges,
  ...scienceNatureChallenges,
  ...artsCultureChallenges,
  ...sportsGamesChallenges,
  ...foodEverydayChallenges,
  ...creativeIntersectionChallenges,
  ...popCultureMediaChallenges,
  ...travelLandmarksChallenges,
  ...techModernLifeChallenges,
  ...everydayLifeChallenges
];
