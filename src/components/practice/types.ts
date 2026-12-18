export interface Subject {
  id: string;
  name: string;
  code: string | null;
  color: string;
  modules?: Array<{ id: string; name: string }>;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  topicTag: string | null;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: string;
}

export interface FlashcardDeck {
  id: string;
  title: string;
  source: string | null;
  subjectId: string | null;
  subject: Subject | null;
  cards: Flashcard[];
  createdAt: string;
}

export interface SamplePaper {
  id: string;
  title: string;
  fileName: string;
  subjectId: string | null;
  subject: Subject | null;
  _count?: { archetypes: number };
  createdAt: string;
}

export interface QuestionArchetype {
  id: string;
  subjectId: string;
  moduleId: string | null;
  title: string;
  topicTags: string;
  questionStyle: string;
  cognitiveAction: string;
  templateStructure: string;
  examplePrompt: string;
  typicalMarks: number;
  frequency: number;
  subject?: Subject | null;
  module?: { id: string; name: string } | null;
  samplePaper?: { id: string; title: string } | null;
}

export interface PatternPracticeQuestion {
  number: string;
  archetypeTitle: string;
  question: string;
  marks: number;
  solution: string;
}

export interface PatternPracticeSet {
  title: string;
  questions: PatternPracticeQuestion[];
  model?: string;
}

export interface MockQuestion {
  number: string;
  question: string;
  marks: number;
  type?: string;
  modelAnswer: string;
  markingScheme?: string;
}

export interface MockSection {
  title: string;
  instructions?: string;
  questions: MockQuestion[];
}

export interface ParsedExamContent {
  title?: string;
  patternNotes?: string;
  sections: MockSection[];
}

export interface MockExam {
  id: string;
  title: string;
  durationMinutes: number;
  totalMarks: number;
  examContent: string;
  score: number | null;
  completedAt: string | null;
  subject: Subject | null;
  samplePaper: { id: string; title: string } | null;
  createdAt: string;
}

export interface MindmapSummary {
  id: string;
  title: string;
  subjectName?: string | null;
  nodeCount?: number;
  updatedAt?: string;
}
