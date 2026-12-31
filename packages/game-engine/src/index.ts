import type {
  AnswerEvaluation,
  AnswerMatchType,
  Locale,
  RarityTier
} from "@outlier/contracts";

export interface ChallengeCatalogEntry {
  canonicalAnswerId: string;
  displayName: string;
  aliases: string[];
  valid: boolean;
  priorWeight: number;
}

export interface NormalizedAnswer {
  normalized: string;
  lookupKey: string;
}

export interface ResolvedAnswer {
  matched: boolean;
  canonicalAnswerId: string | null;
  displayName: string | null;
  valid: boolean;
  matchType: AnswerMatchType;
  priorWeight: number | null;
}

export interface ScoreAnswerParams {
  valid: boolean;
  canonicalAnswerId: string | null;
  count: number;
  totalValidSubmissions: number;
  priorCatalog: Pick<
    ChallengeCatalogEntry,
    "canonicalAnswerId" | "priorWeight" | "valid"
  >[];
  alpha?: number;
  otherPriorMass?: number;
}

export interface AnswerScore {
  estimatedProbability: number;
  score: number;
  tier: RarityTier;
}

export interface EvaluateAnswerOptions {
  totalValidSubmissions?: number;
  submissionCounts?: Readonly<Record<string, number>>;
  alpha?: number;
  otherPriorMass?: number;
  unmatchedValid?: boolean;
}

const ARTICLES: Record<Locale, ReadonlySet<string>> = {
  pt: new Set(["o", "a", "os", "as", "um", "uma", "uns", "umas"]),
  en: new Set(["the", "a", "an"])
};

const EDGE_PUNCTUATION = /^\p{P}+|\p{P}+$/gu;

export function normalizeAnswer(raw: string, locale: Locale): NormalizedAnswer {
  let normalized = raw
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .replace(EDGE_PUNCTUATION, "")
    .trim();

  const firstSpace = normalized.indexOf(" ");
  if (firstSpace !== -1) {
  const firstToken = normalized.slice(0, firstSpace);
  if (ARTICLES[locale].has(firstToken)) {
    normalized = normalized.slice(firstSpace + 1);
  }
}

  normalized = normalized.replace(EDGE_PUNCTUATION, "").trim().normalize("NFC");
  return {
    normalized,
    lookupKey: normalized.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC")
  };
}

interface Candidate {
  entry: ChallengeCatalogEntry;
  normalized: string;
  lookupKey: string;
}

function getCandidates(
  catalog: ChallengeCatalogEntry[],
  locale: Locale
): Candidate[] {
  return catalog.flatMap((entry) =>
    [entry.displayName, ...entry.aliases].map((text) => {
      const { normalized, lookupKey } = normalizeAnswer(text, locale);
      return { entry, normalized, lookupKey };
    })
  );
}

function toResolvedAnswer(
  entries: ChallengeCatalogEntry[],
  matchType: Exclude<AnswerMatchType, "none">
): ResolvedAnswer | null {
  const uniqueEntries = [
    ...new Map(entries.map((entry) => [entry.canonicalAnswerId, entry])).values()
  ];
  if (uniqueEntries.length !== 1) {
    return null;
  }

  const [entry] = uniqueEntries;
  return {
    matched: true,
    canonicalAnswerId: entry.canonicalAnswerId,
    displayName: entry.displayName,
    valid: entry.valid,
    matchType,
    priorWeight: entry.priorWeight
  };
}

function noMatch(): ResolvedAnswer {
  return {
    matched: false,
    canonicalAnswerId: null,
    displayName: null,
    valid: false,
    matchType: "none",
    priorWeight: null
  };
}

function damerauLevenshtein(left: string, right: string): number {
  const rows = left.length + 2;
  const columns = right.length + 2;
  const maximumDistance = left.length + right.length;
  const distance = Array.from({ length: rows }, () =>
    Array<number>(columns).fill(0)
  );
  const lastSeen = new Map<string, number>();

  distance[0]![0] = maximumDistance;
  for (let row = 0; row <= left.length; row += 1) {
    distance[row + 1]![0] = maximumDistance;
    distance[row + 1]![1] = row;
  }
  for (let column = 0; column <= right.length; column += 1) {
    distance[0]![column + 1] = maximumDistance;
    distance[1]![column + 1] = column;
  }

  for (let row = 1; row <= left.length; row += 1) {
    let lastMatchingColumn = 0;
    for (let column = 1; column <= right.length; column += 1) {
      const previousMatchingRow = lastSeen.get(right[column - 1]!) ?? 0;
      const previousMatchingColumn = lastMatchingColumn;
      let substitutionCost = 1;
      if (left[row - 1] === right[column - 1]) {
        substitutionCost = 0;
        lastMatchingColumn = column;
      }

      distance[row + 1]![column + 1] = Math.min(
        distance[row]![column]! + substitutionCost,
        distance[row + 1]![column]! + 1,
        distance[row]![column + 1]! + 1,
        distance[previousMatchingRow]![previousMatchingColumn]! +
          (row - previousMatchingRow - 1) +
          1 +
          (column - previousMatchingColumn - 1)
      );
    }
    lastSeen.set(left[row - 1]!, row);
  }

  return distance[left.length + 1]![right.length + 1]!;
}

export function resolveAnswer(
  raw: string,
  locale: Locale,
  catalog: ChallengeCatalogEntry[]
): ResolvedAnswer {
  const { normalized, lookupKey } = normalizeAnswer(raw, locale);
  if (!normalized) {
    return noMatch();
  }

  const candidates = getCandidates(catalog, locale);
  const exact = candidates
    .filter((candidate) => candidate.normalized === normalized)
    .map((candidate) => candidate.entry);
  if (exact.length > 0) {
    return toResolvedAnswer(exact, "exact") ?? noMatch();
  }

  const normalizedMatches = candidates
    .filter((candidate) => candidate.lookupKey === lookupKey)
    .map((candidate) => candidate.entry);
  if (normalizedMatches.length > 0) {
    return toResolvedAnswer(normalizedMatches, "normalized") ?? noMatch();
  }

  if (lookupKey.length < 5) {
    return noMatch();
  }

  const maxDistance = lookupKey.length <= 7 ? 1 : 2;
  let minimumDistance = maxDistance + 1;
  let closestEntries: ChallengeCatalogEntry[] = [];

  for (const candidate of candidates) {
    if (!candidate.entry.valid || candidate.lookupKey.length < 5) {
      continue;
    }
    const distance = damerauLevenshtein(lookupKey, candidate.lookupKey);
    if (distance > maxDistance || distance > minimumDistance) {
      continue;
    }
    if (distance < minimumDistance) {
      minimumDistance = distance;
      closestEntries = [candidate.entry];
    } else {
      closestEntries.push(candidate.entry);
    }
  }

  if (closestEntries.length === 0) {
    return noMatch();
  }
  return toResolvedAnswer(closestEntries, "fuzzy") ?? noMatch();
}

function assertNonNegativeInteger(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
}

export function scoreAnswer(params: ScoreAnswerParams): AnswerScore {
  if (!params.valid) {
    return { estimatedProbability: 0, score: 0, tier: "INVALID" };
  }

  const alpha = params.alpha ?? 100;
  const otherPriorMass = params.otherPriorMass ?? 0.05;
  if (!Number.isFinite(alpha) || alpha <= 0) {
    throw new RangeError("alpha must be a positive finite number");
  }
  if (
    !Number.isFinite(otherPriorMass) ||
    otherPriorMass <= 0 ||
    otherPriorMass >= 1
  ) {
    throw new RangeError("otherPriorMass must be greater than 0 and less than 1");
  }
  assertNonNegativeInteger(params.totalValidSubmissions, "totalValidSubmissions");
  assertNonNegativeInteger(params.count, "count");
  if (params.count > params.totalValidSubmissions) {
    throw new RangeError("count cannot exceed totalValidSubmissions");
  }

  const validPriorCatalog = params.priorCatalog.filter((answer) => answer.valid);
  const catalogIds = new Set<string>();
  let totalPriorWeight = 0;
  for (const answer of validPriorCatalog) {
    if (catalogIds.has(answer.canonicalAnswerId)) {
      throw new RangeError("priorCatalog canonical answer IDs must be unique");
    }
    catalogIds.add(answer.canonicalAnswerId);
    if (!Number.isFinite(answer.priorWeight) || answer.priorWeight <= 0) {
      throw new RangeError("valid prior weights must be positive finite numbers");
    }
    totalPriorWeight += answer.priorWeight;
  }

  const knownAnswer = validPriorCatalog.find(
    (answer) => answer.canonicalAnswerId === params.canonicalAnswerId
  );
  const priorProbability = knownAnswer
    ? ((1 - otherPriorMass) * knownAnswer.priorWeight) / totalPriorWeight
    : otherPriorMass;
  const estimatedProbability =
    (params.count + alpha * priorProbability) /
    (params.totalValidSubmissions + alpha);
  const tier: RarityTier =
    estimatedProbability < 0.10
      ? "OUTLIER"
      : estimatedProbability < 0.15
        ? "UNCOMMON"
        : "COMMON";
  const score = Math.max(
    1,
    Math.min(
      100,
      Math.round(100 * Math.pow(1 - estimatedProbability, 3.4))
    )
  );

  return {
    estimatedProbability,
    score: knownAnswer ? score : Math.min(score, 70),
    tier
  };
}

export function evaluateAnswer(
  raw: string,
  locale: Locale,
  catalog: ChallengeCatalogEntry[],
  options: EvaluateAnswerOptions = {}
): AnswerEvaluation {
  const normalizedText = normalizeAnswer(raw, locale).normalized;
  const match = resolveAnswer(raw, locale, catalog);
  const valid = match.matched ? match.valid : options.unmatchedValid ?? false;
  const answerScore = scoreAnswer({
    valid,
    canonicalAnswerId: match.canonicalAnswerId,
    count:
      match.canonicalAnswerId === null
        ? 0
        : (options.submissionCounts?.[match.canonicalAnswerId] ?? 0),
    totalValidSubmissions: options.totalValidSubmissions ?? 0,
    priorCatalog: catalog,
    alpha: options.alpha,
    otherPriorMass: options.otherPriorMass
  });

  return {
    rawText: raw,
    normalizedText,
    matched: match.matched,
    valid,
    canonicalAnswerId: match.canonicalAnswerId,
    displayName: match.displayName,
    matchType: match.matchType,
    estimatedProbability: answerScore.estimatedProbability,
    score: answerScore.score,
    tier: answerScore.tier
  };
}
