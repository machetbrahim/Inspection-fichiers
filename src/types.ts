export type UserRole = 'owner' | 'lead' | 'member' | 'reviewer' | 'designer' | 'viewer';

export type Market = 'USA' | 'Quebec';
export type BookLanguage = 'en-US' | 'fr-CA';
export type PageFormat = 'US_LETTER' | 'A4';

export type WorkflowState =
  | 'UPLOADED'
  | 'WAITING_FOR_INSPECTION'
  | 'INSPECTING'
  | 'INSPECTION_COMPLETED'
  | 'CORRECTIONS_PROPOSED'
  | 'HUMAN_REVIEW'
  | 'CORRECTION_IN_PROGRESS'
  | 'REINSPECTION'
  | 'FINAL_APPROVAL'
  | 'APPROVED'
  | 'EXPORTED'
  | 'ARCHIVED';

export const WORKFLOW_STATES: { id: WorkflowState; label: string }[] = [
  { id: 'UPLOADED', label: 'Uploaded' },
  { id: 'WAITING_FOR_INSPECTION', label: 'Waiting for Inspection' },
  { id: 'INSPECTING', label: 'Inspecting' },
  { id: 'INSPECTION_COMPLETED', label: 'Inspection Completed' },
  { id: 'CORRECTIONS_PROPOSED', label: 'Corrections Proposed' },
  { id: 'HUMAN_REVIEW', label: 'Human Review' },
  { id: 'CORRECTION_IN_PROGRESS', label: 'Correction in Progress' },
  { id: 'REINSPECTION', label: 'Reinspection' },
  { id: 'FINAL_APPROVAL', label: 'Final Approval' },
  { id: 'APPROVED', label: 'Approved' },
  { id: 'EXPORTED', label: 'Exported' },
  { id: 'ARCHIVED', label: 'Archived' },
];

export type FindingCategory = 'Scientific' | 'Language' | 'Visual' | 'Layout' | 'Educational';
export type FindingClassification =
  | 'Confirmed Error'
  | 'Probable Error'
  | 'Improvement Suggestion'
  | 'Needs Human Verification';
export type FindingSeverity = 'Critical' | 'High' | 'Medium' | 'Low';
export type FindingStatus = 'Open' | 'Accepted' | 'Rejected' | 'Corrected' | 'Resolved';

export type NavSection =
  | 'overview'
  | 'new-inspection'
  | 'my-books'
  | 'pdf-viewer'
  | 'scientific-review'
  | 'language-review'
  | 'visual-review'
  | 'image-studio'
  | 'page-designer'
  | 'build-projects'
  | 'visual-library'
  | 'correction-history'
  | 'team'
  | 'notifications'
  | 'settings';

export interface SvgOverlayLabel {
  id: string;
  label: string;
  x: number; // 0-100 %
  y: number; // 0-100 %
  targetX: number; // 0-100 %
  targetY: number; // 0-100 %
}

export interface Book {
  id: string;
  ownerId: string;
  title: string;
  subtitle: string;
  author: string;
  subject: string;
  gradeLevel: string;
  market: Market;
  language: BookLanguage;
  pageFormat: PageFormat;
  standards: string[];
  workflowState: WorkflowState;
  pageCount: number;
  inspectedPageCount: number;
  totalFindings: number;
  confirmedErrors: number;
  pdfFileId: string;
  originalFileName: string;
  pageWidthPt: number;
  pageHeightPt: number;
  templateStyle: string;
  assignedToName: string;
  driveFolder: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BookPage {
  id: string;
  ownerId: string;
  bookId: string;
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  extractedText: string;
  correctedText: string;
  fonts: string[];
  imageCount: number;
  inspectionStatus: 'PENDING' | 'INSPECTING' | 'COMPLETED' | 'FAILED';
  lastError: string;
  redesignTemplate: string;
  appliedVisualUrl: string;
  appliedVisualTitle: string;
  svgOverlayLabels: SvgOverlayLabel[];
  updatedAt?: unknown;
}

export interface Finding {
  id: string;
  ownerId: string;
  bookId: string;
  pageNumber: number;
  category: FindingCategory;
  classification: FindingClassification;
  severity: FindingSeverity;
  confidence: number;
  title: string;
  description: string;
  originalContent: string;
  proposedCorrection: string;
  recommendedAction: string;
  bboxX: number;
  bboxY: number;
  bboxW: number;
  bboxH: number;
  status: FindingStatus;
  comment: string;
  reviewerName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Revision {
  id: string;
  ownerId: string;
  bookId: string;
  actorName: string;
  actorRole: string;
  action: string;
  summary: string;
  workflowState: string;
  createdAt?: unknown;
}

export interface VisualAsset {
  id: string;
  ownerId: string;
  bookId: string;
  bookTitle: string;
  pageNumber: number;
  title: string;
  concept: string;
  subject: string;
  gradeLevel: string;
  market: Market;
  visualStyle: string;
  prompt: string;
  modelUsed: string;
  imageUrl: string;
  approvalStatus: 'Draft' | 'Approved' | 'Rejected';
  versionNumber: number;
  svgOverlayLabels: SvgOverlayLabel[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TeamMember {
  id: string;
  ownerId: string;
  displayName: string;
  email: string;
  role: UserRole;
  department: string;
  status: 'Active' | 'Invited' | 'Suspended';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudioNotification {
  id: string;
  recipientUid: string;
  actorName: string;
  type: 'inspection' | 'assignment' | 'review' | 'approval' | 'export' | 'system';
  title: string;
  message: string;
  bookId: string;
  read: boolean;
  deliveryStatus: 'Delivered' | 'Read';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RuntimeHealth {
  geminiConfigured: boolean;
  visionModel: string;
  imageModels: { id: string; label: string; note: string }[];
  driveConnected: boolean;
  driveFolders: string[];
  pdfEngine: string;
}

export const TEXTBOOK_TEMPLATES = [
  { id: 'lesson', label: 'Lesson Explanation', description: 'Balanced two-column editorial spread with learning objectives and key illustration.' },
  { id: 'cover', label: 'Book Cover', description: 'Authoritative hardcover layout with navy band, grade marker, and centerpiece visual.' },
  { id: 'chapter-opening', label: 'Chapter Opening', description: 'Large editorial numeral, essential question, NGSS/Common Core alignment box.' },
  { id: 'definition', label: 'Definitions & Vocabulary', description: 'Structured glossary grid with pronunciation guide and contextual mini-examples.' },
  { id: 'scientific-concept', label: 'Scientific Concept', description: 'Full-width cross-section visual frame paired with editable SVG callouts.' },
  { id: 'formula', label: 'Formula Reference Page', description: 'Crisp mathematical typography cards with variable definitions and unit checks.' },
  { id: 'worked-example', label: 'Worked Example', description: 'Step-by-step shaded solution band separating reasoning from calculation.' },
  { id: 'lab-experiment', label: 'Laboratory Experiment', description: 'Safety notes, materials table, numbered procedure, and observation log.' },
  { id: 'exercises', label: 'Exercises & Practice', description: 'Tiered mastery problems grouped by recall, application, and challenge.' },
  { id: 'assessment', label: 'Assessment & Rubric', description: 'Standards-aligned quiz items with scoring grid and answer space.' },
  { id: 'chapter-summary', label: 'Chapter Summary', description: 'Key takeaways checklist, concept review, and vocabulary synthesis.' },
] as const;

export const DRIVE_FOLDERS = [
  'المؤقت للمراجعة',
  'النسخة المصححة',
  'النسخة المعتمدة',
  'الأرشيف',
] as const;

export const OWNER_EMAIL = 'machetbrahim1980@gmail.com';

export const CORE_TEAM_ROSTER: {
  displayName: string;
  email: string;
  role: UserRole;
  department: string;
}[] = [
  {
    displayName: 'Ibrahim Machet',
    email: OWNER_EMAIL,
    role: 'owner',
    department: 'Publishing Direction & Final Approval',
  },
  {
    displayName: 'Taziri',
    email: 'taziri@bmacademy.edu',
    role: 'lead',
    department: 'Team Workflow, Assignments & Review',
  },
  {
    displayName: 'Massi',
    email: 'massi@bmacademy.edu',
    role: 'member',
    department: 'Assigned Reviews & Editorial QA',
  },
];

export const ROLE_PERMISSIONS: { role: UserRole; label: string; permissions: string }[] = [
  { role: 'owner', label: 'Owner (Admin)', permissions: 'Full administrative, team, final approval, and publishing export authority.' },
  { role: 'lead', label: 'Team Leader', permissions: 'Manages team workflow, PDF inspections, task assignments, and editorial reviews.' },
  { role: 'member', label: 'Member', permissions: 'Works on assigned inspections, reviews findings, and proposes text/visual corrections.' },
  { role: 'reviewer', label: 'Scientific Reviewer', permissions: 'Audits formulas, units, scientific diagrams, and approves accuracy notes.' },
  { role: 'designer', label: 'Textbook Designer', permissions: 'Redesigns pages, manages SVG label overlays, and curates Visual Library assets.' },
  { role: 'viewer', label: 'Viewer', permissions: 'Read-only access to books, inspection reports, and finalized exports.' },
];

export const BUILTIN_LIBRARY_PREVIEWS = [
  {
    id: 'builtin-cell',
    title: 'Eukaryotic Animal Cell Cross-Section',
    concept: 'Structure of eukaryotic animal cell organelles including nucleus, mitochondria, ER, and Golgi apparatus',
    subject: 'Biology',
    gradeLevel: 'Grades 9–12',
    market: 'USA' as Market,
    visualStyle: 'Photorealistic 3D Scientific Illustration',
    prompt: 'Photorealistic 3D scientific cutaway illustration of a eukaryotic animal cell on a pure clean white studio background, finely detailed cellular membrane, cobalt blue nucleus, warm amber mitochondria, translucent teal endoplasmic reticulum and Golgi apparatus, soft studio rim lighting, zero text or labels.',
    modelUsed: 'Studio Reference Asset',
    imageUrl: '/src/assets/images/sci_cell_cross_section_1798397186970.jpg',
    svgOverlayLabels: [
      { id: 'l1', label: 'Nucleus', x: 16, y: 20, targetX: 46, targetY: 46 },
      { id: 'l2', label: 'Mitochondrion', x: 80, y: 18, targetX: 65, targetY: 32 },
      { id: 'l3', label: 'Golgi Apparatus', x: 82, y: 78, targetX: 62, targetY: 66 },
      { id: 'l4', label: 'Plasma Membrane', x: 15, y: 76, targetX: 24, targetY: 60 },
    ],
  },
  {
    id: 'builtin-atom',
    title: 'Crystalline Molecular Lattice & Orbitals',
    concept: 'Atomic orbital probability clouds and geometric lattice bonding in solid-state chemistry',
    subject: 'Chemistry',
    gradeLevel: 'Grades 9–12',
    market: 'USA' as Market,
    visualStyle: 'Photorealistic 3D Scientific Illustration',
    prompt: 'Clean photorealistic 3D scientific illustration of a sleek molecular lattice and atomic orbital structure on a pure crisp white background, brushed navy-anodized metal spheres, translucent educational blue glass bonds, subtle warm gold orbital paths, zero text or labels.',
    modelUsed: 'Studio Reference Asset',
    imageUrl: '/src/assets/images/sci_atom_orbital_1798397187590.jpg',
    svgOverlayLabels: [
      { id: 'l1', label: 'Cation Node', x: 14, y: 16, targetX: 30, targetY: 28 },
      { id: 'l2', label: 'Ionic Bond Axis', x: 84, y: 22, targetX: 64, targetY: 38 },
      { id: 'l3', label: 'd-Orbital Cloud', x: 82, y: 82, targetX: 55, targetY: 68 },
    ],
  },
  {
    id: 'builtin-optics',
    title: 'Optical Glass Prism Refraction',
    concept: 'Dispersion of polychromatic white light into its constituent wavelengths via Snell’s Law',
    subject: 'Physics',
    gradeLevel: 'Grades 6–8',
    market: 'USA' as Market,
    visualStyle: 'Laboratory Equipment Illustration',
    prompt: 'Clean photorealistic 3D educational physics illustration of a crystal triangular glass optical prism resting on a minimal precision brushed aluminum lab surface on a pure white background, splitting a crisp beam of white light into a clean spectrum, zero text or labels.',
    modelUsed: 'Studio Reference Asset',
    imageUrl: '/src/assets/images/sci_physics_optics_1798397187929.jpg',
    svgOverlayLabels: [
      { id: 'l1', label: 'Incident White Beam', x: 14, y: 28, targetX: 30, targetY: 36 },
      { id: 'l2', label: 'Glass Prism (n ≈ 1.52)', x: 52, y: 12, targetX: 46, targetY: 35 },
      { id: 'l3', label: 'Dispersed Spectrum', x: 82, y: 68, targetX: 64, targetY: 54 },
    ],
  },
  {
    id: 'builtin-earth',
    title: 'Earth Interior Geological Cross-Section',
    concept: 'Concentric interior layers of planet Earth from oceanic/continental crust to solid iron-nickel inner core',
    subject: 'Earth Science',
    gradeLevel: 'Grades 6–8',
    market: 'USA' as Market,
    visualStyle: 'Cross-Sectional Diagram',
    prompt: 'Photorealistic 3D scientific cutaway sphere of planet Earth showing geological cross-section layers including oceanic crust, upper mantle, lower mantle, glowing outer core, and bright inner core, isolated on pure crisp white background, zero text or labels.',
    modelUsed: 'Studio Reference Asset',
    imageUrl: '/src/assets/images/sci_earth_layers_1798397187946.jpg',
    svgOverlayLabels: [
      { id: 'l1', label: 'Lithosphere / Crust', x: 15, y: 22, targetX: 36, targetY: 28 },
      { id: 'l2', label: 'Lower Mantle', x: 84, y: 34, targetX: 62, targetY: 44 },
      { id: 'l3', label: 'Liquid Outer Core', x: 83, y: 62, targetX: 54, targetY: 56 },
      { id: 'l4', label: 'Solid Inner Core', x: 15, y: 72, targetX: 48, targetY: 52 },
    ],
  },
];
