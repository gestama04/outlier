import { createHash } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { normalizeAnswer } from "@outlier/game-engine";
import type { Locale } from "@outlier/contracts";
import {
  answerAliases,
  canonicalAnswers,
  challengeAnswers,
  challenges
} from "./schema.js";

interface SeedAnswer {
  text: string;
  aliases?: string[];
  valid: boolean;
  priorWeight: number;
}

interface BilingualChallenge {
  key: string;
  type: "closed" | "semi_open";
  en: {
    prompt: string;
    answers: SeedAnswer[];
  };
  pt: {
    prompt: string;
    answers: SeedAnswer[];
  };
}

const challengeData: BilingualChallenge[] = [
  {
    key: "landlocked-european-country",
    type: "closed",
    en: {
      prompt: "Landlocked European country",
      answers: [
        { text: "Switzerland", aliases: ["Swiss Confederation"], valid: true, priorWeight: 90 },
        { text: "Austria", valid: true, priorWeight: 75 },
        { text: "Hungary", valid: true, priorWeight: 60 },
        { text: "Czechia", aliases: ["Czech Republic"], valid: true, priorWeight: 48 },
        { text: "Slovakia", valid: true, priorWeight: 40 },
        { text: "Serbia", valid: true, priorWeight: 34 },
        { text: "Luxembourg", valid: true, priorWeight: 26 },
        { text: "Andorra", valid: true, priorWeight: 20 },
        { text: "Liechtenstein", valid: true, priorWeight: 14 },
        { text: "San Marino", valid: true, priorWeight: 10 },
        { text: "Portugal", valid: false, priorWeight: 0 },
        { text: "Italy", valid: false, priorWeight: 0 }
      ]
    },
    pt: {
      prompt: "País europeu sem acesso ao mar",
      answers: [
        { text: "Suíça", aliases: ["Confederação Suíça"], valid: true, priorWeight: 90 },
        { text: "Áustria", valid: true, priorWeight: 75 },
        { text: "Hungria", valid: true, priorWeight: 60 },
        { text: "Chéquia", aliases: ["República Checa"], valid: true, priorWeight: 48 },
        { text: "Eslováquia", valid: true, priorWeight: 40 },
        { text: "Sérvia", valid: true, priorWeight: 34 },
        { text: "Luxemburgo", valid: true, priorWeight: 26 },
        { text: "Andorra", valid: true, priorWeight: 20 },
        { text: "Listenstaine", aliases: ["Liechtenstein"], valid: true, priorWeight: 14 },
        { text: "São Marino", aliases: ["San Marino"], valid: true, priorWeight: 10 },
        { text: "Portugal", valid: false, priorWeight: 0 },
        { text: "Itália", valid: false, priorWeight: 0 }
      ]
    }
  },
  {
    key: "animal-that-can-fly",
    type: "closed",
    en: {
      prompt: "Animal that can fly",
      answers: [
        { text: "Pigeon", valid: true, priorWeight: 90 },
        { text: "Eagle", valid: true, priorWeight: 75 },
        { text: "Sparrow", valid: true, priorWeight: 62 },
        { text: "Parrot", valid: true, priorWeight: 52 },
        { text: "Bat", valid: true, priorWeight: 45 },
        { text: "Butterfly", valid: true, priorWeight: 40 },
        { text: "Bee", valid: true, priorWeight: 34 },
        { text: "Mosquito", valid: true, priorWeight: 28 },
        { text: "Duck", valid: true, priorWeight: 22 },
        { text: "Owl", valid: true, priorWeight: 16 },
        { text: "Dog", valid: false, priorWeight: 0 },
        { text: "Cat", valid: false, priorWeight: 0 }
      ]
    },
    pt: {
      prompt: "Animal que consegue voar",
      answers: [
        { text: "Pombo", aliases: ["Pomba"], valid: true, priorWeight: 90 },
        { text: "Águia", valid: true, priorWeight: 75 },
        { text: "Pardal", valid: true, priorWeight: 62 },
        { text: "Papagaio", valid: true, priorWeight: 52 },
        { text: "Morcego", valid: true, priorWeight: 45 },
        { text: "Borboleta", valid: true, priorWeight: 40 },
        { text: "Abelha", valid: true, priorWeight: 34 },
        { text: "Mosquito", valid: true, priorWeight: 28 },
        { text: "Pato", valid: true, priorWeight: 22 },
        { text: "Coruja", valid: true, priorWeight: 16 },
        { text: "Cão", aliases: ["Cachorro"], valid: false, priorWeight: 0 },
        { text: "Gato", valid: false, priorWeight: 0 }
      ]
    }
  },
  {
    key: "chemical-element",
    type: "closed",
    en: {
      prompt: "Chemical element on the periodic table",
      answers: [
        { text: "Oxygen", valid: true, priorWeight: 90 },
        { text: "Hydrogen", valid: true, priorWeight: 76 },
        { text: "Carbon", valid: true, priorWeight: 65 },
        { text: "Iron", valid: true, priorWeight: 55 },
        { text: "Gold", valid: true, priorWeight: 46 },
        { text: "Silver", valid: true, priorWeight: 40 },
        { text: "Copper", valid: true, priorWeight: 34 },
        { text: "Sodium", aliases: ["Sodium (Na)"], valid: true, priorWeight: 28 },
        { text: "Helium", valid: true, priorWeight: 22 },
        { text: "Uranium", valid: true, priorWeight: 16 },
        { text: "Water", valid: false, priorWeight: 0 },
        { text: "Air", valid: false, priorWeight: 0 }
      ]
    },
    pt: {
      prompt: "Elemento químico da tabela periódica",
      answers: [
        { text: "Oxigénio", aliases: ["Oxigênio"], valid: true, priorWeight: 90 },
        { text: "Hidrogénio", aliases: ["Hidrogênio"], valid: true, priorWeight: 76 },
        { text: "Carbono", valid: true, priorWeight: 65 },
        { text: "Ferro", valid: true, priorWeight: 55 },
        { text: "Ouro", valid: true, priorWeight: 46 },
        { text: "Prata", valid: true, priorWeight: 40 },
        { text: "Cobre", valid: true, priorWeight: 34 },
        { text: "Sódio", aliases: ["Sódio (Na)"], valid: true, priorWeight: 28 },
        { text: "Hélio", valid: true, priorWeight: 22 },
        { text: "Urânio", valid: true, priorWeight: 16 },
        { text: "Água", valid: false, priorWeight: 0 },
        { text: "Ar", valid: false, priorWeight: 0 }
      ]
    }
  },
  {
    key: "kitchen-and-hospital",
    type: "semi_open",
    en: {
      prompt: "Something found in both a kitchen and a hospital",
      answers: [
        { text: "Soap", valid: true, priorWeight: 90 },
        { text: "Water", valid: true, priorWeight: 76 },
        { text: "Sink", valid: true, priorWeight: 65 },
        { text: "Gloves", aliases: ["Disposable gloves"], valid: true, priorWeight: 55 },
        { text: "Refrigerator", aliases: ["Fridge"], valid: true, priorWeight: 46 },
        { text: "Microwave", valid: true, priorWeight: 40 },
        { text: "Clock", valid: true, priorWeight: 34 },
        { text: "Paper towels", valid: true, priorWeight: 28 },
        { text: "Disinfectant", valid: true, priorWeight: 22 },
        { text: "Scissors", valid: true, priorWeight: 16 },
        { text: "Bed", valid: false, priorWeight: 0 },
        { text: "Oven", valid: false, priorWeight: 0 }
      ]
    },
    pt: {
      prompt: "Algo que encontras numa cozinha e num hospital",
      answers: [
        { text: "Sabão", aliases: ["Sabonete"], valid: true, priorWeight: 90 },
        { text: "Água", valid: true, priorWeight: 76 },
        { text: "Lava-loiça", aliases: ["Pia"], valid: true, priorWeight: 65 },
        { text: "Luvas", aliases: ["Luvas descartáveis"], valid: true, priorWeight: 55 },
        { text: "Frigorífico", aliases: ["Geladeira"], valid: true, priorWeight: 46 },
        { text: "Micro-ondas", aliases: ["Microondas"], valid: true, priorWeight: 40 },
        { text: "Relógio", valid: true, priorWeight: 34 },
        { text: "Papel de cozinha", aliases: ["Papel-toalha"], valid: true, priorWeight: 28 },
        { text: "Desinfetante", valid: true, priorWeight: 22 },
        { text: "Tesoura", valid: true, priorWeight: 16 },
        { text: "Cama", valid: false, priorWeight: 0 },
        { text: "Forno", valid: false, priorWeight: 0 }
      ]
    }
  },
  {
    key: "stringed-instrument",
    type: "closed",
    en: {
      prompt: "Musical instrument with strings",
      answers: [
        { text: "Guitar", valid: true, priorWeight: 90 },
        { text: "Violin", valid: true, priorWeight: 76 },
        { text: "Piano", valid: true, priorWeight: 65 },
        { text: "Harp", valid: true, priorWeight: 55 },
        { text: "Cello", valid: true, priorWeight: 46 },
        { text: "Ukulele", valid: true, priorWeight: 40 },
        { text: "Bass guitar", aliases: ["Bass"], valid: true, priorWeight: 34 },
        { text: "Banjo", valid: true, priorWeight: 28 },
        { text: "Viola", valid: true, priorWeight: 22 },
        { text: "Mandolin", valid: true, priorWeight: 16 },
        { text: "Flute", valid: false, priorWeight: 0 },
        { text: "Drums", valid: false, priorWeight: 0 }
      ]
    },
    pt: {
      prompt: "Instrumento musical de cordas",
      answers: [
        { text: "Guitarra", valid: true, priorWeight: 90 },
        { text: "Violino", valid: true, priorWeight: 76 },
        { text: "Piano", valid: true, priorWeight: 65 },
        { text: "Harpa", valid: true, priorWeight: 55 },
        { text: "Violoncelo", aliases: ["Cello"], valid: true, priorWeight: 46 },
        { text: "Ukulele", valid: true, priorWeight: 40 },
        { text: "Baixo elétrico", aliases: ["Contrabaixo elétrico"], valid: true, priorWeight: 34 },
        { text: "Banjo", valid: true, priorWeight: 28 },
        { text: "Viola", valid: true, priorWeight: 22 },
        { text: "Bandolim", valid: true, priorWeight: 16 },
        { text: "Flauta", valid: false, priorWeight: 0 },
        { text: "Bateria", valid: false, priorWeight: 0 }
      ]
    }
  },
  {
    key: "sport-without-ball",
    type: "closed",
    en: {
      prompt: "Sport played without a ball",
      answers: [
        { text: "Swimming", valid: true, priorWeight: 90 },
        { text: "Running", valid: true, priorWeight: 76 },
        { text: "Gymnastics", valid: true, priorWeight: 65 },
        { text: "Boxing", valid: true, priorWeight: 55 },
        { text: "Wrestling", valid: true, priorWeight: 46 },
        { text: "Judo", valid: true, priorWeight: 40 },
        { text: "Fencing", valid: true, priorWeight: 34 },
        { text: "Weightlifting", valid: true, priorWeight: 28 },
        { text: "Cycling", valid: true, priorWeight: 22 },
        { text: "Archery", valid: true, priorWeight: 16 },
        { text: "Football", aliases: ["Soccer"], valid: false, priorWeight: 0 },
        { text: "Basketball", valid: false, priorWeight: 0 }
      ]
    },
    pt: {
      prompt: "Desporto jogado sem bola",
      answers: [
        { text: "Natação", valid: true, priorWeight: 90 },
        { text: "Corrida", valid: true, priorWeight: 76 },
        { text: "Ginástica", valid: true, priorWeight: 65 },
        { text: "Boxe", valid: true, priorWeight: 55 },
        { text: "Luta livre", valid: true, priorWeight: 46 },
        { text: "Judô", aliases: ["Judo"], valid: true, priorWeight: 40 },
        { text: "Esgrima", valid: true, priorWeight: 34 },
        { text: "Levantamento de peso", valid: true, priorWeight: 28 },
        { text: "Ciclismo", valid: true, priorWeight: 22 },
        { text: "Tiro com arco", valid: true, priorWeight: 16 },
        { text: "Futebol", valid: false, priorWeight: 0 },
        { text: "Basquetebol", aliases: ["Basquete"], valid: false, priorWeight: 0 }
      ]
    }
  }
];

function stableUuid(value: string): string {
  const bytes = createHash("sha256").update(`outlier-seed:${value}`).digest();
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const locales: Locale[] = ["pt", "en"];
const challengeRows: (typeof challenges.$inferInsert)[] = [];
const canonicalAnswerRows: (typeof canonicalAnswers.$inferInsert)[] = [];
const aliasRows: (typeof answerAliases.$inferInsert)[] = [];
const challengeAnswerRows: (typeof challengeAnswers.$inferInsert)[] = [];

for (const definition of challengeData) {
  for (const locale of locales) {
    const localized = definition[locale];
    const challengeId = stableUuid(`challenge:${definition.key}:${locale}`);
    challengeRows.push({
      id: challengeId,
      prompt: localized.prompt,
      locale,
      type: definition.type,
      active: true
    });

    for (const answer of localized.answers) {
      const normalizedText = normalizeAnswer(answer.text, locale).normalized;
      const canonicalAnswerId = stableUuid(
        `answer:${definition.key}:${locale}:${normalizedText}`
      );
      canonicalAnswerRows.push({
        id: canonicalAnswerId,
        text: answer.text,
        normalizedText
      });

      const aliasByNormalized = new Map<string, string>();
      for (const text of [answer.text, ...(answer.aliases ?? [])]) {
        const normalizedAlias = normalizeAnswer(text, locale).normalized;
        if (normalizedAlias && !aliasByNormalized.has(normalizedAlias)) {
          aliasByNormalized.set(normalizedAlias, text);
        }
      }
      for (const [normalizedAlias, text] of aliasByNormalized) {
        aliasRows.push({
          id: stableUuid(
            `alias:${canonicalAnswerId}:${locale}:${normalizedAlias}`
          ),
          canonicalAnswerId,
          locale,
          text,
          normalizedText: normalizedAlias
        });
      }

      challengeAnswerRows.push({
        id: stableUuid(`challenge-answer:${challengeId}:${canonicalAnswerId}`),
        challengeId,
        canonicalAnswerId,
        valid: answer.valid,
        priorWeight: answer.priorWeight
      });
    }
  }
}

async function seed(): Promise<void> {
  const connection = postgres(
    process.env.DATABASE_URL ??
      "postgresql://outlier:outlier_dev@localhost:5432/outlier"
  );
  const db = drizzle(connection);

  try {
    await db.transaction(async (transaction) => {
      await transaction.insert(challenges).values(challengeRows).onConflictDoNothing();
      await transaction
        .insert(canonicalAnswers)
        .values(canonicalAnswerRows)
        .onConflictDoNothing();
      await transaction
        .insert(answerAliases)
        .values(aliasRows)
        .onConflictDoNothing();
      await transaction
        .insert(challengeAnswers)
        .values(challengeAnswerRows)
        .onConflictDoNothing();
    });
    console.log(
      `Seeded ${challengeRows.length} bilingual challenges and ${challengeAnswerRows.length} challenge answers.`
    );
  } finally {
    await connection.end();
  }
}

await seed();
