export type Subject = {
  id: string;
  code: string;
  name: string;
  color: string;
  soft: string;
};

export type Transcript = {
  id: string;
  time: string;
  speaker: string;
  avatarUrl?: string | null;
  text: string;
  correctedText?: string;
  source?: "meet" | "whisper-verified" | "whisper-fallback";
};

export type QuickNote = { id: string; text: string; time: string };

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
  category: "Exam Tips" | "Definitions" | "Questions";
  timestamp: string;
  excerpt: string;
  note?: string;
};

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

export const seedFolders: LibraryFolder[] = [
  {
    id: "it314",
    name: "IT 314",
    description: "Web Systems & Technologies",
    color: "#6247F5",
    icon: "code",
    createdAt: "2026-08-18",
    updatedAt: "2026-11-19",
    order: 0,
  },
  {
    id: "it321",
    name: "IT 321",
    description: "Human–Computer Interaction",
    color: "#2775E7",
    icon: "layout",
    createdAt: "2026-08-18",
    updatedAt: "2026-11-14",
    order: 1,
  },
  {
    id: "cs311",
    name: "CS 311",
    description: "Database Management",
    color: "#D88934",
    icon: "database",
    createdAt: "2026-08-18",
    updatedAt: "2026-11-10",
    order: 2,
  },
];

const primaryTopics = [
  {
    title: "Client–Server Architecture",
    kicker: "A distributed application model",
    points: [
      "Clients request services or resources",
      "Servers process requests and return responses",
      "Communication happens through a network protocol",
    ],
    polished:
      "<h3>Core architecture</h3><p>A <strong>client–server architecture</strong> separates the interface that requests a service from the system that processes it. This separation lets each tier evolve independently.</p><ul><li>The client initiates a request.</li><li>The server validates, processes, and responds.</li></ul>",
    transcript:
      "Client–server means we separate who asks for something from who provides it. Your browser is usually the client, while the web application handles the request on a server.",
  },
  {
    title: "The Client Tier",
    kicker: "Where user interaction begins",
    points: [
      "Renders the interface",
      "Collects and validates input",
      "Sends requests to the server",
    ],
    polished:
      "<h3>The client tier</h3><p>The <strong>client tier</strong> presents the user interface and turns user actions into requests. A browser can perform lightweight validation, but important rules must still be enforced by the server.</p>",
    transcript:
      "The client tier is what your user sees. It can validate for convenience, pero do not trust it for security because client code can be changed.",
  },
  {
    title: "The Server Tier",
    kicker: "Business logic and protected resources",
    points: ["Applies business rules", "Authorizes access", "Coordinates data operations"],
    polished:
      "<h3>The server tier</h3><p>The server applies <strong>business rules</strong>, authorizes access, and coordinates persistent data. It should never assume that client input is safe.</p>",
    transcript:
      "On the server, we verify the request again. This is where authorization and the business logic belong because this environment is under our control.",
  },
  {
    title: "Request / Response Cycle",
    kicker: "A predictable exchange",
    points: [
      "Request contains method and resource",
      "Server evaluates the request",
      "Response returns status and representation",
    ],
    polished:
      "<h3>Request and response</h3><p>Every interaction follows a cycle: the client sends a request, the server processes it, and a response returns with a status code and optional data.</p><aside><strong>Exam tip:</strong> Be ready to trace the complete direction of a request.</aside>",
    transcript:
      "For the exam, I may give you an interaction and ask you to trace it: browser to server, server to database, then the response back to the browser.",
  },
  {
    title: "HTTP Communication",
    kicker: "The language of the web",
    points: ["Methods express intent", "Headers carry metadata", "Status codes describe outcomes"],
    polished:
      "<h3>HTTP communication</h3><p><strong>HTTP methods</strong> express intent. GET retrieves, POST creates or triggers processing, PUT replaces, PATCH changes part of a resource, and DELETE removes.</p>",
    transcript:
      "HTTP is stateless. The server does not automatically remember the previous request, so sessions or tokens give us continuity when we need it.",
  },
  {
    title: "Local Inference",
    kicker: "Processing on the student’s device",
    points: [
      "No required cloud AI",
      "Reduced exposure of lecture content",
      "Performance depends on device capability",
    ],
    polished:
      "<h3>Local inference</h3><p>Running a model in the browser keeps lecture content on the current device. In JotDown this is a <strong>proposed architecture</strong>, not a cloud service.</p>",
    transcript:
      "Local inference can improve privacy, but weaker devices may process slowly. We need a clear fallback and we should never pretend processing happened when it did not.",
  },
  {
    title: "Browser Local Storage",
    kicker: "Persistent data without an account",
    points: [
      "Stored in this browser profile",
      "Not synchronized automatically",
      "Backups protect against browser data clearing",
    ],
    polished:
      "<h3>Local storage</h3><p>Lecture records can remain in the browser without an account. The tradeoff is that they do not automatically synchronize across devices.</p>",
    transcript:
      "Local-first is not the same as magically permanent. If the browser profile is cleared, data may be lost, so give the student an understandable backup option.",
  },
  {
    title: "Caching Strategies",
    kicker: "Reduce repeated work",
    points: [
      "Store reusable responses",
      "Define freshness rules",
      "Invalidate stale representations",
    ],
    polished:
      "<h3>Caching</h3><p>A <strong>cache</strong> stores reusable results closer to where they are needed. Good caching improves speed, but stale data must be invalidated deliberately.</p><aside><strong>Definition:</strong> Cache invalidation decides when saved data is no longer safe to reuse.</aside>",
    transcript:
      "Cache is a saved reusable result. The hard part is freshness. Kapag luma na, the system needs a rule for invalidating or revalidating it.",
  },
  {
    title: "Cloud Processing",
    kicker: "Centralized compute and its tradeoffs",
    points: [
      "Can offer more compute",
      "Requires network transfer",
      "Introduces privacy and availability considerations",
    ],
    polished:
      "<h3>Cloud processing</h3><p>Cloud compute can support larger models, but content must leave the device. Product decisions should make this tradeoff transparent.</p>",
    transcript:
      "Cloud is not automatically bad, but it changes the privacy boundary. Tell the user what leaves the device and why.",
  },
];

const themes: Slide["theme"][] = ["violet", "blue", "teal", "warm"];

export function makePrimarySlides(): Slide[] {
  return Array.from({ length: 24 }, (_, index) => {
    const topic = primaryTopics[index % primaryTopics.length];
    const minute = Math.floor((index * 105) / 60);
    const second = (index * 105) % 60;
    const time = `${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`;
    const text =
      index < primaryTopics.length
        ? topic.transcript
        : `${topic.transcript} This example connects the concept to the client–server system discussed earlier.`;
    return {
      id: `l1-s${index + 1}`,
      number: index + 1,
      title: topic.title,
      time,
      kicker: topic.kicker,
      points: topic.points,
      transcript: [{ id: `t-${index + 1}`, time, speaker: "", text }],
      polished: topic.polished,
      originalPolished: topic.polished,
      personal:
        index === 3 ? "<p>Review this flow before the quiz. Draw the arrows myself.</p>" : "",
      theme: themes[index % themes.length],
    };
  });
}

function simpleSlides(
  lectureId: string,
  title: string,
  terms: string[],
  _instructor?: string,
): Slide[] {
  return terms.map((term, index) => {
    const time = `0${index * 4}:${index % 2 ? "20" : "05"}`;
    const sentence = `${term} is introduced in ${title}. ${index % 2 ? "Compare the concept with a concrete interface example and identify its limitations." : "Focus on the definition, practical use, and the decision a designer or developer needs to make."}`;
    return {
      id: `${lectureId}-s${index + 1}`,
      number: index + 1,
      title: term,
      time,
      kicker: title,
      points: [
        `Define ${term}`,
        "Connect theory to a practical example",
        "Identify one limitation",
      ],
      transcript: [{ id: `${lectureId}-t${index + 1}`, time, speaker: "", text: sentence }],
      polished: `<h3>${term}</h3><p>${sentence}</p>`,
      originalPolished: `<h3>${term}</h3><p>${sentence}</p>`,
      personal: "",
      theme: themes[index % themes.length],
    };
  });
}

export const sampleRecordings: Lecture[] = [
  {
    id: "sample-client-server-architecture",
    subjectId: "it314",
    folderId: null,
    title: "Client–Server Architecture",
    instructor: "",
    date: "2026-11-18",
    duration: "42:15",
    slideCount: 24,
    slides: makePrimarySlides(),
  },
  {
    id: "sample-css-flexbox-grid",
    subjectId: "it314",
    folderId: null,
    title: "CSS Flexbox and Grid",
    instructor: "",
    date: "2026-11-17",
    duration: "38:40",
    slideCount: 5,
    slides: simpleSlides(
      "sample-css",
      "CSS Flexbox and Grid",
      ["Flex containers", "Main and cross axes", "Grid tracks", "Responsive layouts", "Alignment"],
      "",
    ),
  },
  {
    id: "sample-usability-testing",
    subjectId: "it321",
    folderId: null,
    title: "Usability Testing Methods",
    instructor: "",
    date: "2026-11-16",
    duration: "51:12",
    slideCount: 5,
    slides: simpleSlides(
      "sample-usability",
      "Usability Testing Methods",
      ["Test planning", "Task scenarios", "Think aloud", "Observation notes", "Finding severity"],
      "",
    ),
  },
  {
    id: "sample-sql-joins",
    subjectId: "cs311",
    folderId: null,
    title: "SQL Joins and Relationships",
    instructor: "",
    date: "2026-11-15",
    duration: "44:26",
    slideCount: 5,
    slides: simpleSlides(
      "sample-sql",
      "SQL Joins and Relationships",
      [
        "Primary and foreign keys",
        "Inner joins",
        "Outer joins",
        "Many-to-many data",
        "Join queries",
      ],
      "",
    ),
  },
];

export const seedLectures: Lecture[] = [
  {
    id: "lecture-client-server",
    subjectId: "it314",
    folderId: "it314",
    title: "Lecture 4: Client–Server Architecture",
    instructor: "",
    date: "2026-11-12",
    duration: "42:15",
    slideCount: 24,
    announcement: "Quiz announced",
    slides: makePrimarySlides(),
  },
  {
    id: "lecture-local-first",
    subjectId: "it314",
    folderId: "it314",
    title: "Lecture 5: Local-First Applications",
    instructor: "",
    date: "2026-11-19",
    duration: "48:06",
    slideCount: 18,
    slides: simpleSlides(
      "l2",
      "Local-First Applications",
      [
        "Local-first principles",
        "Offline availability",
        "Conflict resolution",
        "Data ownership",
        "Browser persistence",
      ],
      "",
    ),
  },
  {
    id: "lecture-web-security",
    subjectId: "it314",
    folderId: "it314",
    title: "Lecture 3: Web Security Fundamentals",
    instructor: "",
    date: "2026-11-05",
    duration: "44:30",
    slideCount: 21,
    slides: simpleSlides(
      "l3",
      "Web Security Fundamentals",
      [
        "Trust boundaries",
        "Authentication",
        "Authorization",
        "Cross-site scripting",
        "Secure cookies",
      ],
      "",
    ),
  },
  {
    id: "lecture-rest",
    subjectId: "it314",
    folderId: "it314",
    title: "Lecture 2: REST and Web APIs",
    instructor: "",
    date: "2026-10-29",
    duration: "39:42",
    slideCount: 19,
    slides: simpleSlides(
      "l4",
      "REST and Web APIs",
      ["Resources", "HTTP methods", "Status codes", "Idempotency", "API versioning"],
      "",
    ),
  },
  {
    id: "lecture-heuristics",
    subjectId: "it321",
    folderId: "it321",
    title: "Lecture 6: Usability Heuristics",
    instructor: "",
    date: "2026-11-14",
    duration: "51:20",
    slideCount: 22,
    slides: simpleSlides(
      "l5",
      "Usability Heuristics",
      [
        "Visibility of system status",
        "Match with the real world",
        "User control and freedom",
        "Error prevention",
        "Recognition over recall",
      ],
      "",
    ),
  },
  {
    id: "lecture-accessibility",
    subjectId: "it321",
    folderId: "it321",
    title: "Lecture 5: Accessible Interaction",
    instructor: "",
    date: "2026-11-07",
    duration: "46:10",
    slideCount: 20,
    slides: simpleSlides(
      "l6",
      "Accessible Interaction",
      ["Keyboard access", "Color contrast", "Focus indicators", "Semantic controls", "Larger text"],
      "",
    ),
  },
  {
    id: "lecture-research",
    subjectId: "it321",
    folderId: "it321",
    title: "Lecture 4: Usability Testing",
    instructor: "",
    date: "2026-10-31",
    duration: "50:12",
    slideCount: 23,
    slides: simpleSlides(
      "l7",
      "Usability Testing",
      ["Task scenarios", "Think aloud", "Success metrics", "Severity ratings", "Iteration"],
      "",
    ),
  },
  {
    id: "lecture-normalization",
    subjectId: "cs311",
    folderId: "cs311",
    title: "Lecture 7: Database Normalization",
    instructor: "",
    date: "2026-11-10",
    duration: "54:35",
    slideCount: 26,
    slides: simpleSlides(
      "l8",
      "Database Normalization",
      [
        "Functional dependencies",
        "First normal form",
        "Second normal form",
        "Third normal form",
        "Update anomalies",
      ],
      "",
    ),
  },
  ...sampleRecordings,
];

export const seedBookmarks: Bookmark[] = [
  {
    id: "b1",
    lectureId: "lecture-client-server",
    slideId: "l1-s4",
    title: "Trace the request flow",
    category: "Exam Tips",
    timestamp: "05:15",
    excerpt: "For the exam, trace browser to server, server to database, and the response back.",
  },
  {
    id: "b2",
    lectureId: "lecture-client-server",
    slideId: "l1-s8",
    title: "Cache invalidation",
    category: "Definitions",
    timestamp: "12:15",
    excerpt: "The system needs a rule for invalidating or revalidating stale cached data.",
  },
  {
    id: "b3",
    lectureId: "lecture-client-server",
    slideId: "l1-s6",
    title: "Local inference tradeoff",
    category: "Questions",
    timestamp: "08:45",
    excerpt: "What should happen on a device that cannot run the proposed local model?",
  },
];
