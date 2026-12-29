export interface SeedAnswer {
  text: string;
  aliases?: string[];
  valid: boolean;
  priorWeight: number;
}

export interface BilingualChallenge {
  key: string;
  type: "closed" | "semi_open" | "creative";
  en: {
    prompt: string;
    answers: SeedAnswer[];
  };
  pt: {
    prompt: string;
    answers: SeedAnswer[];
  };
}

type AnswerList = string | string[];

const priorWeights = [
  90, 75, 60, 48, 40, 34, 26, 20, 14, 10, 8, 7, 6, 5, 4, 3, 2, 1
];

function parseAnswer(value: string, valid: boolean, index: number): SeedAnswer {
  const [text, ...aliases] = value.split("|");
  return {
    text: text!,
    ...(aliases.length > 0 ? { aliases } : {}),
    valid,
    priorWeight: valid ? (priorWeights[index] ?? 1) : 0
  };
}

function splitAnswers(values: AnswerList): string[] {
  return typeof values === "string"
    ? values.split(";").map((value) => value.trim()).filter(Boolean)
    : values;
}

export function defineChallenge(
  key: string,
  type: BilingualChallenge["type"],
  prompts: { en: string; pt: string },
  answers: { en: AnswerList; pt: AnswerList },
  invalid: { en: AnswerList; pt: AnswerList }
): BilingualChallenge {
  const enAnswers = splitAnswers(answers.en);
  const ptAnswers = splitAnswers(answers.pt);
  const enInvalid = splitAnswers(invalid.en);
  const ptInvalid = splitAnswers(invalid.pt);
  return {
    key,
    type,
    en: {
      prompt: prompts.en,
      answers: [
        ...enAnswers.map((answer, index) => parseAnswer(answer, true, index)),
        ...enInvalid.map((answer, index) => parseAnswer(answer, false, index))
      ]
    },
    pt: {
      prompt: prompts.pt,
      answers: [
        ...ptAnswers.map((answer, index) => parseAnswer(answer, true, index)),
        ...ptInvalid.map((answer, index) => parseAnswer(answer, false, index))
      ]
    }
  };
}
