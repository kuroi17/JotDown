export type Subject = {
  id: string;
  code: string;
  name: string;
  color: string;
  soft: string;
};

export type CaptionEvent = { elapsedMs: number; from: number; text: string };
export type CaptionCorrection = { offset: number; originalLength: number; correctedLength: number };

export type Transcript = {
  id: string;
  time: string;
  speaker: string;
  avatarUrl?: string | null;
  text: string;
  correctedText?: string;
  captionEvents?: CaptionEvent[];
  captionCorrections?: CaptionCorrection[];
  source?: "meet" | "whisper-verified" | "whisper-fallback";
};

export type HighlightedPassage = {
  surface: "raw" | "polished";
  text: string;
  parts: {
    offset: number;
    text: string;
    before: string;
    after: string;
    transcriptId?: string;
    original?: boolean;
  }[];
};

export type QuickNote = {
  id: string;
  text: string;
  time: string;
  transcriptId?: string;
  createdAt?: number;
  elapsedMs?: number;
  highlight?: HighlightedPassage;
};

export type Slide = {
  id: string;
  number: number;
  title: string;
  time: string;
  kicker: string;
  points: string[];
  transcript: Transcript[];
  whisperCompared?: boolean;
  polished: string;
  originalPolished: string;
  personal: string;
  quickNote?: { text: string; time: string };
  quickNotes?: QuickNote[];
  theme: "violet" | "teal" | "blue" | "warm";
  imageDataUrl?: string;
};

export function getSlideQuickNotes(slide: Slide): QuickNote[] {
  return slide.quickNotes ?? (slide.quickNote ? [{ ...slide.quickNote, id: "legacy-quick-note" }] : []);
}

export type Lecture = {
  id: string;
  subjectId: string;
  folderId: string | null;
  title: string;
  instructor?: string;
  date: string;
  duration: string;
  slideCount: number;
  slides: Slide[];
  announcement?: string;
  deleted?: boolean;
};

export type LibraryFolder = {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  createdAt: string;
  updatedAt: string;
  order: number;
};

export type Bookmark = {
  id: string;
  lectureId: string;
  slideId: string;
  title: string;
  timestamp: string;
  excerpt: string;
  note?: string;
  transcriptId?: string;
  slideNumber?: number;
  source?: "capture" | "review";
  createdAt?: number;
  elapsedMs?: number;
  highlight?: HighlightedPassage;
  category?: string; // Retained in legacy records and backups.
};

export function isReviewBookmark(bookmark: Bookmark) {
  return !bookmark.highlight && (bookmark.source === "review" ||
    (bookmark.source === undefined && /^b-\d{13}$/.test(bookmark.id)));
}

export type Appearance = {
  size: 12 | 14 | 18 | 22;
  font: "DM Sans" | "Arial" | "Georgia";
  line: 1.2 | 1.4 | 1.6 | 1.8;
  paragraph: number;
  text: "Navy" | "Dark Gray" | "Violet" | "Teal";
  accent: "Violet" | "Blue" | "Green" | "Yellow";
  background: "Default Light" | "Warm Paper" | "High Contrast" | "Dark Mode";
  boldTerms: boolean;
  timestamps: boolean;
  examTips: boolean;
  compact: boolean;
};

export const defaultAppearance: Appearance = {
  size: 14,
  font: "DM Sans",
  line: 1.6,
  paragraph: 12,
  text: "Navy",
  accent: "Violet",
  background: "Default Light",
  boldTerms: true,
  timestamps: true,
  examTips: true,
  compact: false,
};

export const subjects: Subject[] = [
  {
    id: "it314",
    code: "IT 314",
    name: "Web Systems & Technologies",
    color: "#6247F5",
    soft: "#EEEAFF",
  },
  {
    id: "it321",
    code: "IT 321",
    name: "Human–Computer Interaction",
    color: "#2775E7",
    soft: "#EAF3FF",
  },
  { id: "cs311", code: "CS 311", name: "Database Management", color: "#D88934", soft: "#FFF3E4" },
];
