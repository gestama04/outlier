import { createHash } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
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
    key: "european-landlocked-country",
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
        { text: "Belarus", valid: true, priorWeight: 8 },
        { text: "Moldova", aliases: ["Republic of Moldova"], valid: true, priorWeight: 8 },
        { text: "North Macedonia", aliases: ["Macedonia"], valid: true, priorWeight: 7 },
        { text: "Vatican City", aliases: ["Vatican"], valid: true, priorWeight: 6 },
        { text: "Kosovo", valid: true, priorWeight: 5 },
        { text: "Armenia", valid: true, priorWeight: 4 },
        { text: "Azerbaijan", valid: true, priorWeight: 3 },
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
        { text: "Bielorrússia", aliases: ["Belarus"], valid: true, priorWeight: 8 },
        { text: "Moldávia", aliases: ["República da Moldávia"], valid: true, priorWeight: 8 },
        { text: "Macedónia do Norte", aliases: ["Macedônia do Norte"], valid: true, priorWeight: 7 },
        { text: "Cidade do Vaticano", aliases: ["Vaticano"], valid: true, priorWeight: 6 },
        { text: "Kosovo", valid: true, priorWeight: 5 },
        { text: "Arménia", aliases: ["Armênia"], valid: true, priorWeight: 4 },
        { text: "Azerbaijão", valid: true, priorWeight: 3 },
        { text: "Portugal", valid: false, priorWeight: 0 },
        { text: "Itália", valid: false, priorWeight: 0 }
      ]
    }
  },
  {
    key: "flying-animal",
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
        { text: "Hummingbird", valid: true, priorWeight: 14 },
        { text: "Falcon", valid: true, priorWeight: 12 },
        { text: "Seagull", aliases: ["Gull"], valid: true, priorWeight: 10 },
        { text: "Crow", valid: true, priorWeight: 9 },
        { text: "Raven", valid: true, priorWeight: 8 },
        { text: "Swallow", valid: true, priorWeight: 7 },
        { text: "Albatross", valid: true, priorWeight: 6 },
        { text: "Dragonfly", valid: true, priorWeight: 5 },
        { text: "Moth", valid: true, priorWeight: 4 },
        { text: "Wasp", valid: true, priorWeight: 3 },
        { text: "Firefly", aliases: ["Lightning bug"], valid: true, priorWeight: 3 },
        { text: "Pelican", valid: true, priorWeight: 2 },
        { text: "Flamingo", valid: true, priorWeight: 2 },
        { text: "Crane", valid: true, priorWeight: 1 },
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
        { text: "Beija-flor", aliases: ["Colibri"], valid: true, priorWeight: 14 },
        { text: "Falcão", valid: true, priorWeight: 12 },
        { text: "Gaivota", valid: true, priorWeight: 10 },
        { text: "Corvo", valid: true, priorWeight: 9 },
        { text: "Andorinha", valid: true, priorWeight: 8 },
        { text: "Albatroz", valid: true, priorWeight: 7 },
        { text: "Libélula", valid: true, priorWeight: 6 },
        { text: "Traça", valid: true, priorWeight: 5 },
        { text: "Vespa", valid: true, priorWeight: 4 },
        { text: "Pirilampo", aliases: ["Vaga-lume"], valid: true, priorWeight: 3 },
        { text: "Pelicano", valid: true, priorWeight: 3 },
        { text: "Flamingo", valid: true, priorWeight: 2 },
        { text: "Cegonha", valid: true, priorWeight: 2 },
        { text: "Garça", valid: true, priorWeight: 2 },
        { text: "Cão", aliases: ["Cachorro"], valid: false, priorWeight: 0 },
        { text: "Gato", valid: false, priorWeight: 0 }
      ]
    }
  },
  {
    key: "periodic-table-element",
    type: "closed",
    en: {
      prompt: "Chemical element on the periodic table",
      answers: [
        { text: "Oxygen", aliases: ["O"], valid: true, priorWeight: 90 },
        { text: "Hydrogen", aliases: ["H"], valid: true, priorWeight: 76 },
        { text: "Carbon", aliases: ["C"], valid: true, priorWeight: 65 },
        { text: "Iron", aliases: ["Fe"], valid: true, priorWeight: 55 },
        { text: "Gold", aliases: ["Au"], valid: true, priorWeight: 46 },
        { text: "Silver", aliases: ["Ag"], valid: true, priorWeight: 40 },
        { text: "Copper", aliases: ["Cu"], valid: true, priorWeight: 34 },
        { text: "Sodium", aliases: ["Sodium (Na)", "Na"], valid: true, priorWeight: 28 },
        { text: "Helium", aliases: ["He"], valid: true, priorWeight: 22 },
        { text: "Uranium", aliases: ["U"], valid: true, priorWeight: 16 },
        { text: "Nitrogen", aliases: ["N"], valid: true, priorWeight: 14 },
        { text: "Calcium", aliases: ["Ca"], valid: true, priorWeight: 12 },
        { text: "Silicon", aliases: ["Si"], valid: true, priorWeight: 10 },
        { text: "Chlorine", aliases: ["Cl"], valid: true, priorWeight: 9 },
        { text: "Zinc", aliases: ["Zn"], valid: true, priorWeight: 8 },
        { text: "Lead", aliases: ["Pb"], valid: true, priorWeight: 7 },
        { text: "Tin", aliases: ["Sn"], valid: true, priorWeight: 6 },
        { text: "Phosphorus", aliases: ["P"], valid: true, priorWeight: 5 },
        { text: "Sulfur", aliases: ["Sulphur", "S"], valid: true, priorWeight: 4 },
        { text: "Magnesium", aliases: ["Mg"], valid: true, priorWeight: 3 },
        { text: "Potassium", aliases: ["K"], valid: true, priorWeight: 3 },
        { text: "Lithium", aliases: ["Li"], valid: true, priorWeight: 2 },
        { text: "Platinum", aliases: ["Pt"], valid: true, priorWeight: 2 },
        { text: "Neon", aliases: ["Ne"], valid: true, priorWeight: 1 },
        { text: "Water", valid: false, priorWeight: 0 },
        { text: "Air", valid: false, priorWeight: 0 }
      ]
    },
    pt: {
      prompt: "Elemento químico da tabela periódica",
      answers: [
        { text: "Oxigénio", aliases: ["Oxigênio", "O"], valid: true, priorWeight: 90 },
        { text: "Hidrogénio", aliases: ["Hidrogênio", "H"], valid: true, priorWeight: 76 },
        { text: "Carbono", aliases: ["C"], valid: true, priorWeight: 65 },
        { text: "Ferro", aliases: ["Fe"], valid: true, priorWeight: 55 },
        { text: "Ouro", aliases: ["Au"], valid: true, priorWeight: 46 },
        { text: "Prata", aliases: ["Ag"], valid: true, priorWeight: 40 },
        { text: "Cobre", aliases: ["Cu"], valid: true, priorWeight: 34 },
        { text: "Sódio", aliases: ["Sódio (Na)", "Na"], valid: true, priorWeight: 28 },
        { text: "Hélio", aliases: ["He"], valid: true, priorWeight: 22 },
        { text: "Urânio", aliases: ["U"], valid: true, priorWeight: 16 },
        { text: "Azoto", aliases: ["Nitrogénio", "Nitrogênio", "N"], valid: true, priorWeight: 14 },
        { text: "Cálcio", aliases: ["Ca"], valid: true, priorWeight: 12 },
        { text: "Silício", aliases: ["Si"], valid: true, priorWeight: 10 },
        { text: "Cloro", aliases: ["Cl"], valid: true, priorWeight: 9 },
        { text: "Zinco", aliases: ["Zn"], valid: true, priorWeight: 8 },
        { text: "Chumbo", aliases: ["Pb"], valid: true, priorWeight: 7 },
        { text: "Estanho", aliases: ["Sn"], valid: true, priorWeight: 6 },
        { text: "Fósforo", aliases: ["P"], valid: true, priorWeight: 5 },
        { text: "Enxofre", aliases: ["S"], valid: true, priorWeight: 4 },
        { text: "Magnésio", aliases: ["Mg"], valid: true, priorWeight: 3 },
        { text: "Potássio", aliases: ["K"], valid: true, priorWeight: 3 },
        { text: "Lítio", aliases: ["Li"], valid: true, priorWeight: 2 },
        { text: "Platina", aliases: ["Pt"], valid: true, priorWeight: 2 },
        { text: "Néon", aliases: ["Neônio", "Ne"], valid: true, priorWeight: 1 },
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
        { text: "Table", valid: true, priorWeight: 14 },
        { text: "Chair", valid: true, priorWeight: 12 },
        { text: "Towel", aliases: ["Hand towel"], valid: true, priorWeight: 10 },
        { text: "Trash can", aliases: ["Garbage can", "Wastebasket"], valid: true, priorWeight: 9 },
        { text: "Thermometer", valid: true, priorWeight: 8 },
        { text: "Face mask", aliases: ["Surgical mask"], valid: true, priorWeight: 7 },
        { text: "Hand sanitizer", valid: true, priorWeight: 6 },
        { text: "Cup", valid: true, priorWeight: 5 },
        { text: "Plate", valid: true, priorWeight: 4 },
        { text: "Tray", valid: true, priorWeight: 3 },
        { text: "Knife", valid: true, priorWeight: 3 },
        { text: "Fork", valid: true, priorWeight: 2 },
        { text: "Cupboard", aliases: ["Cabinet"], valid: true, priorWeight: 2 },
        { text: "Apron", valid: true, priorWeight: 1 },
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
        { text: "Mesa", valid: true, priorWeight: 14 },
        { text: "Cadeira", valid: true, priorWeight: 12 },
        { text: "Toalha", aliases: ["Toalha de mãos"], valid: true, priorWeight: 10 },
        { text: "Caixote do lixo", aliases: ["Caixote de lixo", "Balde do lixo", "Lixeira"], valid: true, priorWeight: 9 },
        { text: "Termómetro", aliases: ["Termômetro"], valid: true, priorWeight: 8 },
        { text: "Máscara", aliases: ["Máscara cirúrgica"], valid: true, priorWeight: 7 },
        { text: "Desinfetante para as mãos", aliases: ["Álcool gel", "Gel desinfetante"], valid: true, priorWeight: 6 },
        { text: "Copo", valid: true, priorWeight: 5 },
        { text: "Prato", valid: true, priorWeight: 4 },
        { text: "Tabuleiro", aliases: ["Bandeja"], valid: true, priorWeight: 3 },
        { text: "Faca", valid: true, priorWeight: 3 },
        { text: "Garfo", valid: true, priorWeight: 2 },
        { text: "Armário", aliases: ["Armario", "Móvel de cozinha"], valid: true, priorWeight: 2 },
        { text: "Avental", valid: true, priorWeight: 1 },
        { text: "Cama", valid: false, priorWeight: 0 },
        { text: "Forno", valid: false, priorWeight: 0 }
      ]
    }
  },
  {
    key: "string-musical-instrument",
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
        { text: "Portuguese guitar", aliases: ["Guitarra portuguesa", "Portuguese guitarra"], valid: true, priorWeight: 14 },
        { text: "Cavaquinho", valid: true, priorWeight: 12 },
        { text: "Double bass", aliases: ["Contrabass", "Upright bass"], valid: true, priorWeight: 10 },
        { text: "Lute", valid: true, priorWeight: 9 },
        { text: "Berimbau", valid: true, priorWeight: 8 },
        { text: "Sitar", valid: true, priorWeight: 7 },
        { text: "Balalaika", valid: true, priorWeight: 6 },
        { text: "Koto", valid: true, priorWeight: 5 },
        { text: "Zither", valid: true, priorWeight: 4 },
        { text: "Lyre", valid: true, priorWeight: 3 },
        { text: "Dulcimer", valid: true, priorWeight: 3 },
        { text: "Shamisen", valid: true, priorWeight: 2 },
        { text: "Erhu", valid: true, priorWeight: 2 },
        { text: "Hurdy-gurdy", valid: true, priorWeight: 1 },
        { text: "Oud", aliases: ["Ud"], valid: true, priorWeight: 1 },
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
        { text: "Bandolim", aliases: ["Mandolin"], valid: true, priorWeight: 16 },
        { text: "Guitarra portuguesa", aliases: ["Portuguese guitar"], valid: true, priorWeight: 14 },
        { text: "Cavaquinho", valid: true, priorWeight: 12 },
        { text: "Contrabaixo", aliases: ["Double bass", "Contrabaixo acústico"], valid: true, priorWeight: 10 },
        { text: "Alaúde", aliases: ["Lute"], valid: true, priorWeight: 9 },
        { text: "Berimbau", valid: true, priorWeight: 8 },
        { text: "Sitar", valid: true, priorWeight: 7 },
        { text: "Balalaica", aliases: ["Balalaika"], valid: true, priorWeight: 6 },
        { text: "Koto", valid: true, priorWeight: 5 },
        { text: "Cítara", aliases: ["Zither"], valid: true, priorWeight: 4 },
        { text: "Lira", aliases: ["Lyre"], valid: true, priorWeight: 3 },
        { text: "Saltério", aliases: ["Dulcimer"], valid: true, priorWeight: 3 },
        { text: "Shamisen", valid: true, priorWeight: 2 },
        { text: "Erhu", valid: true, priorWeight: 2 },
        { text: "Sanfona de roda", aliases: ["Hurdy-gurdy"], valid: true, priorWeight: 1 },
        { text: "Oud", aliases: ["Ud"], valid: true, priorWeight: 1 },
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
        { text: "Rowing", valid: true, priorWeight: 14 },
        { text: "Skateboarding", valid: true, priorWeight: 12 },
        { text: "Surfing", valid: true, priorWeight: 10 },
        { text: "Skiing", valid: true, priorWeight: 9 },
        { text: "Snowboarding", valid: true, priorWeight: 8 },
        { text: "Rock climbing", aliases: ["Climbing"], valid: true, priorWeight: 7 },
        { text: "Horse riding", aliases: ["Equestrian"], valid: true, priorWeight: 6 },
        { text: "Ice skating", valid: true, priorWeight: 5 },
        { text: "Diving", valid: true, priorWeight: 4 },
        { text: "Karate", valid: true, priorWeight: 3 },
        { text: "Taekwondo", valid: true, priorWeight: 3 },
        { text: "Triathlon", valid: true, priorWeight: 2 },
        { text: "Track and field", aliases: ["Athletics"], valid: true, priorWeight: 2 },
        { text: "Marathon running", valid: true, priorWeight: 1 },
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
        { text: "Remo", valid: true, priorWeight: 14 },
        { text: "Skate", aliases: ["Skateboarding"], valid: true, priorWeight: 12 },
        { text: "Surf", aliases: ["Surfe"], valid: true, priorWeight: 10 },
        { text: "Esqui", valid: true, priorWeight: 9 },
        { text: "Snowboard", valid: true, priorWeight: 8 },
        { text: "Escalada", aliases: ["Escalada em rocha"], valid: true, priorWeight: 7 },
        { text: "Equitação", aliases: ["Hipismo"], valid: true, priorWeight: 6 },
        { text: "Patinagem no gelo", aliases: ["Patinação no gelo"], valid: true, priorWeight: 5 },
        { text: "Mergulho", valid: true, priorWeight: 4 },
        { text: "Caraté", aliases: ["Karatê", "Karate"], valid: true, priorWeight: 3 },
        { text: "Taekwondo", valid: true, priorWeight: 3 },
        { text: "Triatlo", aliases: ["Triathlon"], valid: true, priorWeight: 2 },
        { text: "Atletismo", valid: true, priorWeight: 2 },
        { text: "Maratona", valid: true, priorWeight: 1 },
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
      slug: definition.key,
      prompt: localized.prompt,
      locale,
      type: definition.type,
      active: true
    });

    const calibratedWeights = [
      400, 350, 150, 120, 100, 80, 65, 50, 40, 32, 27, 23,
      20, 17, 15, 13, 11, 9, 8, 7, 6, 5, 4, 3, 2
    ];
    for (const [answerIndex, answer] of localized.answers.entries()) {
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
        priorWeight: answer.valid ? (calibratedWeights[answerIndex] ?? 12) : 0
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
      await transaction
        .insert(challenges)
        .values(challengeRows)
        .onConflictDoUpdate({
          target: challenges.id,
          set: {
            slug: sql`excluded.slug`,
            prompt: sql`excluded.prompt`,
            locale: sql`excluded.locale`,
            type: sql`excluded.type`,
            active: sql`excluded.active`
          }
        });
      await transaction
        .insert(canonicalAnswers)
        .values(canonicalAnswerRows)
        .onConflictDoUpdate({
          target: canonicalAnswers.id,
          set: {
            text: sql`excluded.text`,
            normalizedText: sql`excluded.normalized_text`
          }
        });
      await transaction
        .insert(answerAliases)
        .values(aliasRows)
        .onConflictDoUpdate({
          target: [
            answerAliases.canonicalAnswerId,
            answerAliases.locale,
            answerAliases.normalizedText
          ],
          set: {
            text: sql`excluded.text`
          }
        });
      await transaction
        .insert(challengeAnswers)
        .values(challengeAnswerRows)
        .onConflictDoUpdate({
          target: [
            challengeAnswers.challengeId,
            challengeAnswers.canonicalAnswerId
          ],
          set: {
            valid: sql`excluded.valid`,
            priorWeight: sql`excluded.prior_weight`
          }
        });
    });
    console.log(
      `Seeded ${challengeRows.length} bilingual challenges and ${challengeAnswerRows.length} challenge answers.`
    );
  } finally {
    await connection.end();
  }
}

await seed();
