import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { createRateLimiter, createRequireAuth } from './apiAuth';

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '25mb' }));

// --- API protection -------------------------------------------------------
// The signed-in UI is not protection by itself: every route that spends
// Gemini quota or writes files requires a verified Firebase ID token and
// is rate-limited per user. /api/health stays public (it reveals no secret),
// and file downloads stay link-based until they move to signed storage URLs.
function resolveFirebaseProjectId(): string | null {
  const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
  if (fromEnv) return fromEnv;
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: unknown };
    return typeof parsed.projectId === 'string' && parsed.projectId ? parsed.projectId : null;
  } catch {
    return null;
  }
}

const requireAuth = createRequireAuth({ projectId: resolveFirebaseProjectId() });
const HOUR_MS = 60 * 60 * 1000;
const uploadLimiter = createRateLimiter({ bucket: 'pdf-upload', limit: 30, windowMs: HOUR_MS });
const sampleLimiter = createRateLimiter({ bucket: 'pdf-sample', limit: 30, windowMs: HOUR_MS });
const inspectLimiter = createRateLimiter({ bucket: 'inspect-page', limit: 300, windowMs: HOUR_MS });
const promptLimiter = createRateLimiter({ bucket: 'image-prompt', limit: 60, windowMs: HOUR_MS });
const generateLimiter = createRateLimiter({ bucket: 'image-generate', limit: 30, windowMs: HOUR_MS });
const exportLimiter = createRateLimiter({ bucket: 'export-pdf', limit: 60, windowMs: HOUR_MS });

app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

// Confined local storage for original PDFs and generated images (never in Firestore docs)
const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const GENERATED_DIR = path.resolve(DATA_DIR, 'generated');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(GENERATED_DIR, { recursive: true });

function safeResolve(baseDir: string, fileName: string): string | null {
  if (!/^[a-zA-Z0-9_\-]+\.(pdf|png|jpg|jpeg|webp)$/i.test(fileName)) {
    return null;
  }
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string; code: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      code: 'KEY_OR_PERMISSION_ERROR',
      message: 'API access denied. Check your Gemini API key in Settings > Secrets (paid models such as Nano Banana Pro require a billing-enabled key).',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429') || raw.toLowerCase().includes('quota')) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      message: 'API quota reached or paid tier required for this model. Verify your billing-enabled key in Settings > Secrets or try again shortly.',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: `Requested model was not found or is unavailable for this key: ${raw.slice(0, 200)}`,
    };
  }
  return {
    status: 500,
    code: 'AI_ERROR',
    message: raw.slice(0, 400),
  };
}

// Multer setup for PDF uploads (max 45MB, memory buffered for magic byte validation)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 45 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF documents are accepted.'));
    }
  },
});

// 1. Runtime capability check
app.get('/api/health', (_req, res) => {
  const key = process.env.GEMINI_API_KEY;
  const geminiConfigured = Boolean(key && key !== 'MY_GEMINI_API_KEY');
  res.json({
    geminiConfigured,
    visionModel: 'gemini-helium',
    imageModels: [
      { id: 'gemini-3-pro-image', label: 'Nano Banana Pro (gemini-3-pro-image)', note: 'High-fidelity 3D textbook illustrations · requires billing-enabled key' },
      { id: 'gemini-nano-banana-3', label: 'Nano Banana 3 (gemini-nano-banana-3)', note: 'Latest 1K–4K precision visuals · requires billing-enabled key' },
      { id: 'gemini-3.1-flash-lite-image', label: 'Nano Banana Lite (gemini-3.1-flash-lite-image)', note: 'Fast concept drafts · requires billing-enabled key' },
    ],
    driveConnected: false,
    driveFolders: ['المؤقت للمراجعة', 'النسخة المصححة', 'النسخة المعتمدة', 'الأرشيف'],
    pdfEngine: 'pdfjs-dist + pdf-lib vector pipeline',
  });
});

// 2. Upload real PDF
app.post('/api/pdf/upload', requireAuth, uploadLimiter, (req, res) => {
  upload.single('file')(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      const message = uploadErr instanceof Error ? uploadErr.message : 'PDF upload failed.';
      return res.status(400).json({ error: message });
    }
    const file = req.file;
    if (!file || !file.buffer) {
      return res.status(400).json({ error: 'No PDF file provided.' });
    }

    // Verify %PDF- magic bytes
    const header = file.buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      return res.status(400).json({ error: 'Uploaded file is not a valid PDF document.' });
    }

    try {
      const pdfDoc = await PDFDocument.load(file.buffer, { ignoreEncryption: true });
      const pages = pdfDoc.getPages();
      const firstSize = pages[0]?.getSize() ?? { width: 612, height: 792 };
      const pdfFileId = `pdf_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
      const dest = safeResolve(UPLOADS_DIR, `${pdfFileId}.pdf`);
      if (!dest) {
        return res.status(400).json({ error: 'Invalid generated file identifier.' });
      }
      fs.writeFileSync(dest, file.buffer);

      return res.json({
        pdfFileId,
        originalFileName: path.basename(file.originalname).slice(0, 200),
        pageCount: pages.length,
        pageWidthPt: Math.round(firstSize.width * 10) / 10,
        pageHeightPt: Math.round(firstSize.height * 10) / 10,
        sizeBytes: file.size,
        pdfUrl: `/api/pdf/${pdfFileId}.pdf`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not parse PDF document.';
      return res.status(422).json({ error: `Invalid or corrupted PDF: ${message}` });
    }
  });
});

// 3. Create real sample textbook PDF for immediate testing
const sampleSchema = z.object({
  market: z.enum(['USA', 'Quebec']).default('USA'),
});

app.post('/api/pdf/create-sample', requireAuth, sampleLimiter, async (req, res) => {
  const parsed = sampleSchema.safeParse(req.body ?? {});
  const market = parsed.success ? parsed.data.market : 'USA';

  try {
    const doc = await PDFDocument.create();
    const serifBold = await doc.embedFont(StandardFonts.TimesRomanBold);
    const serif = await doc.embedFont(StandardFonts.TimesRoman);
    const sans = await doc.embedFont(StandardFonts.Helvetica);
    const sansBold = await doc.embedFont(StandardFonts.HelveticaBold);

    const width = market === 'USA' ? 612 : 595.28;
    const height = market === 'USA' ? 792 : 841.89;
    const navy = rgb(0.059, 0.169, 0.298);
    const blue = rgb(0.114, 0.373, 0.655);
    const amber = rgb(0.784, 0.478, 0.078);
    const ink = rgb(0.11, 0.14, 0.19);
    const muted = rgb(0.38, 0.42, 0.48);

    // Page 1 — Intentional scientific & linguistic errors for inspection testing
    const p1 = doc.addPage([width, height]);
    p1.drawRectangle({ x: 0, y: height - 92, width, height: 92, color: navy });
    p1.drawText(market === 'USA' ? 'CHAPTER 4  |  FORCES & MOTION' : 'CHAPITRE 4  |  FORCES ET MOUVEMENT', {
      x: 48,
      y: height - 42,
      size: 11,
      font: sansBold,
      color: rgb(0.95, 0.85, 0.62),
    });
    p1.drawText(
      market === 'USA' ? "Newton's Second Law of Motion" : 'La deuxième loi de Newton',
      { x: 48, y: height - 72, size: 24, font: serifBold, color: rgb(1, 1, 1) }
    );

    const p1Lines =
      market === 'USA'
        ? [
            'Learning Objectives (NGSS MS-PS2-2): Students will model the relationship between',
            'net force, mass, and acceleration using standard SI units.',
            '',
            'Key Concept & Formula:',
            'Newton established that force equals mass divided by acceleration: F = m / a.',
            'When an object of mass 4 kg experiences a net force of 20 N, its acceleration is',
            '80 m/s because acceleration is measured in meters per second (m/s).',
            '',
            'Worked Example:',
            'A wooden cart of mass 5 kg is pushed across a frictionless track with a force of',
            '15 kg. Therefore, the cart accelerates at 3 m/s^2. Note that the force always',
            'points in the oposite direction of acceleration.',
          ]
        : [
            "Objectifs d'apprentissage (PFEQ Science et technologie) : Décrire la relation",
            'entre la force résultante, la masse et l’accélération en unités SI.',
            '',
            'Concept clé et formule :',
            "La deuxième loi de Newton s'écrit F = m / a. Lorsqu'un objet de 4 kg subit une",
            'force résultante de 20 N, son accélération est de 80 m/s, car l’accélération',
            "s'exprime en mètres par seconde (m/s).",
            '',
            'Exemple résolu :',
            'Un chariot de 5 kg est poussé avec une force de 15 kg sur une piste sans',
            'frottement. Son accélération vaut donc 3 m/s^2 dans le sens oposée du mouvement.',
          ];

    let y = height - 140;
    for (const line of p1Lines) {
      const isHeading = line.endsWith(':');
      p1.drawText(line, {
        x: 48,
        y,
        size: isHeading ? 13 : 11.5,
        font: isHeading ? sansBold : serif,
        color: isHeading ? blue : ink,
      });
      y -= isHeading ? 24 : 18;
    }

    // Callout placeholder box (visual error candidate: missing diagram)
    p1.drawRectangle({ x: 48, y: 240, width: width - 96, height: 180, borderColor: amber, borderWidth: 1.5, color: rgb(0.985, 0.98, 0.96) });
    p1.drawText(
      market === 'USA' ? '[FIGURE 4.1 MISSING: Free-Body Force Vector Diagram Needed]' : '[FIGURE 4.1 MANQUANTE : Schéma des vecteurs de force requis]',
      { x: 72, y: 332, size: 11, font: sansBold, color: amber }
    );
    p1.drawText(
      market === 'USA' ? 'Note: Insert labeled 3D laboratory cart diagram with SVG vector overlays.' : 'Note : Insérer une illustration 3D du chariot avec étiquettes vectorielles.',
      { x: 72, y: 310, size: 9.5, font: sans, color: muted }
    );

    p1.drawLine({ start: { x: 48, y: 54 }, end: { x: width - 48, y: 54 }, thickness: 0.75, color: rgb(0.85, 0.84, 0.8) });
    p1.drawText(market === 'USA' ? 'BM Academy · Grade 8 Physical Science (Draft)' : 'BM Academy · Science 3e secondaire (Brouillon)', { x: 48, y: 36, size: 9, font: sans, color: muted });
    p1.drawText('Page 1', { x: width - 86, y: 36, size: 9, font: sansBold, color: navy });

    // Page 2 — Cell Biology / Energy concept with intentional errors
    const p2 = doc.addPage([width, height]);
    p2.drawRectangle({ x: 0, y: height - 64, width, height: 64, color: rgb(0.95, 0.94, 0.91) });
    p2.drawText(market === 'USA' ? '4.2  Cellular Energy & Photosynthesis' : '4.2  Énergie cellulaire et photosynthèse', {
      x: 48,
      y: height - 42,
      size: 18,
      font: serifBold,
      color: navy,
    });

    const p2Lines =
      market === 'USA'
        ? [
            'During photosynthesis, plants absorb oxygen and release carbon dioxide to create',
            'glucose inside the mitochondrion. The balanced equation is shown below:',
            '',
            '  6 CO2 + 6 H2O + Light Energy  -->  C6H12O6 + 2 O2',
            '',
            'Animal cells contain rigid cell walls and large central chloroplasts, which allow',
            'them to store starch and maintain upright posture without skeletons.',
            '',
            'Check Your Understanding:',
            '1. Explain why mitochondria produces sunlight inside plant leaves.',
            '2. Calculate the mass of oxygen produced when 12 atoms of carbon is reacted.',
          ]
        : [
            "Pendant la photosynthèse, les plantes absorbent de l'oxygène et libèrent du",
            'dioxyde de carbone pour fabriquer du glucose dans la mitochondrie :',
            '',
            '  6 CO2 + 6 H2O + Énergie lumineuse  -->  C6H12O6 + 2 O2',
            '',
            'Les cellules animales possèdent une paroi cellulosique rigide et de grands',
            'chloroplastes centraux leur permettant de capter la lumière solaire.',
            '',
            'Vérifiez votre compréhension :',
            '1. Expliquez pourquoi les mitochondries fabriquent de la lumière solaire.',
            '2. Comparez la masse des réactifs et des produits sans tableau récapitulatif.',
          ];

    y = height - 120;
    for (const line of p2Lines) {
      const isEq = line.includes('C6H12O6');
      p2.drawText(line, {
        x: isEq ? 64 : 48,
        y,
        size: isEq ? 12.5 : 11.5,
        font: isEq ? sansBold : serif,
        color: isEq ? navy : ink,
      });
      y -= isEq ? 28 : 19;
    }

    p2.drawLine({ start: { x: 48, y: 54 }, end: { x: width - 48, y: 54 }, thickness: 0.75, color: rgb(0.85, 0.84, 0.8) });
    p2.drawText(market === 'USA' ? 'BM Academy · Grade 8 Life Science (Draft)' : 'BM Academy · Biologie Québec (Brouillon)', { x: 48, y: 36, size: 9, font: sans, color: muted });
    p2.drawText('Page 2', { x: width - 86, y: 36, size: 9, font: sansBold, color: navy });

    const pdfBytes = await doc.save();
    const pdfFileId = `pdf_sample_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const dest = safeResolve(UPLOADS_DIR, `${pdfFileId}.pdf`);
    if (!dest) throw new Error('Invalid sample filename');
    fs.writeFileSync(dest, Buffer.from(pdfBytes));

    return res.json({
      pdfFileId,
      originalFileName: market === 'USA' ? 'BM_Sample_Grade8_Science_USA.pdf' : 'BM_Exemple_Sciences_Quebec.pdf',
      pageCount: 2,
      pageWidthPt: Math.round(width * 10) / 10,
      pageHeightPt: Math.round(height * 10) / 10,
      sizeBytes: pdfBytes.byteLength,
      pdfUrl: `/api/pdf/${pdfFileId}.pdf`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create sample textbook PDF.';
    return res.status(500).json({ error: message });
  }
});

// 4. Serve uploaded PDF safely
app.get('/api/pdf/:filename', (req, res) => {
  const filename = req.params.filename;
  const resolved = safeResolve(UPLOADS_DIR, filename);
  if (!resolved || !fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'PDF file not found.' });
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${path.basename(resolved)}"`);
  fs.createReadStream(resolved).pipe(res);
});

// 5. Gemini Vision Page Inspection (server-side only, real API calls)
const inspectSchema = z.object({
  imageBase64: z.string().min(20),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).default('image/jpeg'),
  extractedText: z.string().max(24000).default(''),
  pageNumber: z.number().int().min(1).max(2000),
  totalPages: z.number().int().min(1).max(2000).default(1),
  market: z.enum(['USA', 'Quebec']).default('USA'),
  language: z.enum(['en-US', 'fr-CA']).default('en-US'),
  subject: z.string().max(80).default('Science'),
  gradeLevel: z.string().max(60).default('Grade 8'),
  standards: z.array(z.string()).max(10).default([]),
});

app.post('/api/inspect/page', requireAuth, inspectLimiter, async (req, res) => {
  const parsed = inspectSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid inspection payload.', details: parsed.error.flatten() });
  }

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const d = parsed.data;
  const marketRule =
    d.market === 'USA'
      ? `Target market: United States (American English, K–12, standards: ${d.standards.join(', ') || 'Common Core / NGSS'}). Never apply Québec terminology.`
      : `Target market: Québec, Canada (standard Québec French, PFEQ curriculum, standards: ${d.standards.join(', ') || 'PFEQ'}). Never apply US educational standards.`;

  const systemInstruction = `You are a senior scientific textbook editor, mathematician, and publishing quality inspector at BM Academy.
Inspect the provided textbook page image AND its extracted text with strict rigor.
${marketRule}
Subject: ${d.subject}. Grade level: ${d.gradeLevel}. Page ${d.pageNumber} of ${d.totalPages}.

Detect errors across:
1. Scientific (wrong definitions, formulas, equations, math, units, symbols, diagrams, procedures, contradictions)
2. Language (spelling, grammar, punctuation, market terminology, unclear phrasing)
3. Visual (missing illustrations, distorted/low-res images, scientifically inaccurate visuals)
4. Layout (overlapping text, misaligned blocks, margins, inconsistent typography, numbering)
5. Educational (missing learning objectives, worked examples, summaries, prerequisite context)

Be strictly honest, calibrated, and enforce the TWO-TIER EDITORIAL DISTINCTION:
- TIER 1 — "Confirmed Error" (خطأ مؤكّد): Use ONLY when mathematically, scientifically, or orthographically proven beyond reasonable doubt. Never guess.
- TIER 2 — Observation / Note (ملاحظة): Use "Probable Error", "Improvement Suggestion", or "Needs Human Verification" whenever evidence is incomplete, ambiguous, stylistic, pedagogical, or requires expert verification. NEVER present a Tier 2 observation as a confirmed error.
Every proposed correction requires explicit human approval followed by reinspection before export.
Return bounding box coordinates (bboxX, bboxY, bboxW, bboxH) as normalized percentages 0–100 of the page image.`;

  try {
    const cleanBase64 = d.imageBase64.replace(/^data:image\/\w+;base64,/, '');
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: [
        {
          type: 'image',
          mime_type: d.mimeType,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: `Inspect page ${d.pageNumber}. Extracted page text (may omit visual diagrams):\n"""\n${d.extractedText.slice(0, 12000)}\n"""\nReturn a structured JSON array of findings.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            pageSummary: { type: 'string' },
            findings: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  category: { type: 'string', enum: ['Scientific', 'Language', 'Visual', 'Layout', 'Educational'] },
                  classification: {
                    type: 'string',
                    enum: ['Confirmed Error', 'Probable Error', 'Improvement Suggestion', 'Needs Human Verification'],
                  },
                  severity: { type: 'string', enum: ['Critical', 'High', 'Medium', 'Low'] },
                  confidence: { type: 'integer' },
                  title: { type: 'string' },
                  description: { type: 'string' },
                  originalContent: { type: 'string' },
                  proposedCorrection: { type: 'string' },
                  recommendedAction: { type: 'string' },
                  bboxX: { type: 'number' },
                  bboxY: { type: 'number' },
                  bboxW: { type: 'number' },
                  bboxH: { type: 'number' },
                },
                required: [
                  'category',
                  'classification',
                  'severity',
                  'confidence',
                  'title',
                  'description',
                  'originalContent',
                  'proposedCorrection',
                  'recommendedAction',
                  'bboxX',
                  'bboxY',
                  'bboxW',
                  'bboxH',
                ],
              },
            },
          },
          required: ['pageSummary', 'findings'],
        },
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim() || '{"pageSummary":"","findings":[]}';
    const result = JSON.parse(rawText);
    return res.json({
      model: 'gemini-helium',
      pageSummary: typeof result.pageSummary === 'string' ? result.pageSummary : '',
      findings: Array.isArray(result.findings) ? result.findings : [],
      ruleSummary: 'Two-tier inspection enforced: Confirmed Error (خطأ مؤكّد) vs Observation (ملاحظة). Human approval & reinspection required.',
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
  }
});

// 6. Educational Visual Prompt Architect (gemini-helium)
const promptSchema = z.object({
  concept: z.string().min(3).max(500),
  subject: z.string().max(80).default('Science'),
  gradeLevel: z.string().max(60).default('Grades 9–12'),
  market: z.enum(['USA', 'Quebec']).default('USA'),
  visualStyle: z.string().max(120).default('Photorealistic 3D Scientific Illustration'),
});

app.post('/api/images/prompt', requireAuth, promptLimiter, async (req, res) => {
  const parsed = promptSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please provide a scientific concept to generate a prompt.' });
  }
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const d = parsed.data;
  const labelLang = d.market === 'Quebec' ? 'Québec French' : 'American English';

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `You are an art director for premium K–12 educational textbook publishing.
Create a detailed illustration generation prompt suitable for Nano Banana Pro.
Include: scientific subject, educational objective, objects & components, perspective, lighting, composition, palette (navy blue, educational blue, warm amber accents on pure crisp white background), rendering quality, and scientific accuracy requirements.
CRITICAL: Explicitly state "absolutely no text, no labels, no equations, no arrows, no watermarks" because all mathematical equations and technical labels must be applied as editable SVG overlays.
Also propose 3–5 concise editable SVG callout labels in ${labelLang} with normalized coordinates (x, y for label; targetX, targetY for pointer tip, 0–100).`,
      input: `Concept: ${d.concept}\nSubject: ${d.subject}\nGrade Level: ${d.gradeLevel}\nMarket: ${d.market}\nStyle: ${d.visualStyle}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            prompt: { type: 'string' },
            educationalObjective: { type: 'string' },
            svgOverlayLabels: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  x: { type: 'number' },
                  y: { type: 'number' },
                  targetX: { type: 'number' },
                  targetY: { type: 'number' },
                },
                required: ['label', 'x', 'y', 'targetX', 'targetY'],
              },
            },
          },
          required: ['title', 'prompt', 'educationalObjective', 'svgOverlayLabels'],
        },
      },
      store: false,
    });

    const parsedJson = JSON.parse(interaction.output_text?.trim() || '{}');
    return res.json(parsedJson);
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
  }
});

// 7. Educational Image Generation (Nano Banana Pro / supported models)
const generateImageSchema = z.object({
  prompt: z.string().min(10).max(4000),
  model: z.enum(['gemini-3-pro-image', 'gemini-nano-banana-3', 'gemini-3.1-flash-lite-image']).default('gemini-3-pro-image'),
  aspectRatio: z.enum(['1:1', '4:3', '3:4', '16:9', '3:2']).default('4:3'),
  imageSize: z.enum(['1K', '2K']).default('1K'),
});

app.post('/api/images/generate', requireAuth, generateLimiter, async (req, res) => {
  const parsed = generateImageSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid image generation request.' });
  }
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const d = parsed.data;
  try {
    const responseFormat =
      d.model === 'gemini-3.1-flash-lite-image'
        ? { type: 'image' as const, aspect_ratio: d.aspectRatio }
        : { type: 'image' as const, aspect_ratio: d.aspectRatio, image_size: d.imageSize };

    const interaction = await ai.interactions.create({
      model: d.model,
      input: d.prompt,
      response_format: responseFormat,
      store: false,
    });

    const img = interaction.output_image;
    if (!img?.data) {
      return res.status(502).json({
        error: `No image was returned by ${d.model} (status: ${interaction.status ?? 'unknown'}).`,
      });
    }

    const mimeType = img.mime_type || 'image/png';
    const ext = mimeType.includes('jpeg') ? 'jpg' : mimeType.includes('webp') ? 'webp' : 'png';
    const filename = `edu_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const dest = safeResolve(GENERATED_DIR, filename);
    if (!dest) throw new Error('Invalid image filename');
    fs.writeFileSync(dest, Buffer.from(img.data, 'base64'));

    return res.json({
      imageUrl: `/api/generated/${filename}`,
      modelUsed: d.model,
      mimeType,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
  }
});

// 8. Serve generated images safely
app.get('/api/generated/:filename', (req, res) => {
  const filename = req.params.filename;
  const resolved = safeResolve(GENERATED_DIR, filename);
  if (!resolved || !fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'Generated image not found.' });
  }
  const ext = path.extname(resolved).toLowerCase();
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
  res.setHeader('Content-Type', mime);
  fs.createReadStream(resolved).pipe(res);
});

// 9. Export real print-ready PDF with vector typography, corrections & illustrations
const exportSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(240).default(''),
  author: z.string().max(140).default('BM Academy'),
  subject: z.string().max(80).default('Science'),
  gradeLevel: z.string().max(60).default('Grade 8'),
  market: z.enum(['USA', 'Quebec']).default('USA'),
  pageFormat: z.enum(['US_LETTER', 'A4']).default('US_LETTER'),
  standards: z.array(z.string()).max(10).default([]),
  pdfFileId: z.string().max(160).optional(),
  exportMode: z.enum(['preserve-original', 'redesign-spread']).default('preserve-original'),
  pages: z.array(
    z.object({
      pageNumber: z.number().int().min(1),
      redesignTemplate: z.string().default('lesson'),
      correctedText: z.string().default(''),
      appliedVisualUrl: z.string().default(''),
      appliedVisualTitle: z.string().default(''),
      svgOverlayLabels: z
        .array(
          z.object({
            label: z.string(),
            x: z.number(),
            y: z.number(),
            targetX: z.number(),
            targetY: z.number(),
          })
        )
        .max(12)
        .default([]),
    })
  ),
  acceptedFindings: z
    .array(
      z.object({
        pageNumber: z.number(),
        category: z.string(),
        classification: z.string().optional(),
        title: z.string(),
        originalContent: z.string().optional(),
        proposedCorrection: z.string(),
        reviewerName: z.string().optional(),
      })
    )
    .default([]),
});

function wrapText(text: string, maxChars: number): string[] {
  const safe = text.replace(/[^\x20-\x7E\u00C0-\u00FF\n]/g, ' ');
  const rawLines = safe.split(/\r?\n/);
  const result: string[] = [];
  for (const raw of rawLines) {
    if (!raw.trim()) {
      result.push('');
      continue;
    }
    const words = raw.split(/\s+/);
    let current = '';
    for (const word of words) {
      if ((current + ' ' + word).trim().length <= maxChars) {
        current = (current + ' ' + word).trim();
      } else {
        if (current) result.push(current);
        current = word;
      }
    }
    if (current) result.push(current);
  }
  return result;
}

app.post('/api/export/pdf', requireAuth, exportLimiter, async (req, res) => {
  const parsed = exportSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid PDF export payload.' });
  }
  const d = parsed.data;

  try {
    const navy = rgb(0.059, 0.169, 0.298);
    const blue = rgb(0.114, 0.373, 0.655);
    const amber = rgb(0.784, 0.478, 0.078);
    const ivory = rgb(0.973, 0.969, 0.957);
    const ink = rgb(0.094, 0.133, 0.188);
    const muted = rgb(0.36, 0.4, 0.46);
    const red = rgb(0.725, 0.11, 0.11);

    const loadImageIntoDoc = async (targetDoc: PDFDocument, url: string) => {
      if (!url) return null;
      let filePath: string | null = null;
      if (url.startsWith('/api/generated/')) {
        const fname = url.replace('/api/generated/', '');
        filePath = safeResolve(GENERATED_DIR, fname);
      } else if (url.startsWith('/src/assets/images/')) {
        const fname = url.replace('/src/assets/images/', '');
        const base = path.resolve(process.cwd(), 'src', 'assets', 'images');
        filePath = safeResolve(base, fname);
      }
      if (!filePath || !fs.existsSync(filePath)) return null;
      const bytes = fs.readFileSync(filePath);
      const ext = path.extname(filePath).toLowerCase();
      if (ext === '.jpg' || ext === '.jpeg') return targetDoc.embedJpg(bytes);
      return targetDoc.embedPng(bytes);
    };

    const safeAscii = (s: string) => s.replace(/[^\x20-\x7E\u00C0-\u00FF]/g, ' ');
    const safeName = d.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'bm-textbook';

    // MODE 1 (DEFAULT): Preserve Original PDF equations, vector fonts & templates intact.
    // Applies only non-destructive errata indicators + appends human-approved addendum sheets.
    if (d.exportMode === 'preserve-original') {
      if (!d.pdfFileId) {
        return res.status(400).json({
          error: 'Original PDF file ID is required to preserve original equations and templates.',
        });
      }
      const origPath = safeResolve(UPLOADS_DIR, `${d.pdfFileId}.pdf`);
      if (!origPath || !fs.existsSync(origPath)) {
        return res.status(404).json({
          error: 'Original source PDF was not found on server. Cannot export in preserve-original mode without altering equations.',
        });
      }

      const origBytes = fs.readFileSync(origPath);
      const preservedDoc = await PDFDocument.load(origBytes, { ignoreEncryption: true });
      const pSans = await preservedDoc.embedFont(StandardFonts.Helvetica);
      const pSansBold = await preservedDoc.embedFont(StandardFonts.HelveticaBold);
      const pSerifBold = await preservedDoc.embedFont(StandardFonts.TimesRomanBold);
      const pSerif = await preservedDoc.embedFont(StandardFonts.TimesRoman);

      preservedDoc.setTitle(`${d.title} (Preserved Original + Verified Errata)`);
      preservedDoc.setAuthor(d.author || 'BM Academy');
      preservedDoc.setSubject(`${d.subject} · ${d.gradeLevel} · ${d.market} · Equations & Templates Preserved`);

      const origPages = preservedDoc.getPages();
      const totalOrigPages = origPages.length;

      // Subtle non-destructive footer strip only on pages with human-approved findings or visuals
      for (let i = 0; i < totalOrigPages; i++) {
        const pageNum = i + 1;
        const page = origPages[i];
        const { width: pw } = page.getSize();
        const pageFindings = d.acceptedFindings.filter((f) => f.pageNumber === pageNum);
        const pageMeta = d.pages.find((p) => p.pageNumber === pageNum);
        const hasVisual = Boolean(pageMeta?.appliedVisualUrl);

        if (pageFindings.length > 0 || hasVisual) {
          const notes: string[] = [];
          if (pageFindings.length > 0) notes.push(`${pageFindings.length} approved correction(s)`);
          if (hasVisual) notes.push('1 approved replacement figure');
          const stripText = safeAscii(
            `BM Academy Verified Errata (original equations & template preserved): ${notes.join(' · ')} — see Addendum.`
          ).slice(0, 120);
          page.drawRectangle({
            x: 18,
            y: 6,
            width: Math.max(200, pw - 36),
            height: 13,
            color: ivory,
            borderColor: blue,
            borderWidth: 0.4,
            opacity: 0.92,
          });
          page.drawText(stripText, {
            x: 24,
            y: 9.5,
            size: 6.5,
            font: pSansBold,
            color: navy,
          });
        }
      }

      // Append Human-Approved Corrections & Equations Addendum (multi-page if needed)
      const addW = d.pageFormat === 'US_LETTER' ? 612 : 595.28;
      const addH = d.pageFormat === 'US_LETTER' ? 792 : 841.89;
      let addendumPage = preservedDoc.addPage([addW, addH]);
      const drawAddendumHeader = (pg: typeof addendumPage, subtitleText: string) => {
        pg.drawRectangle({ x: 0, y: addH - 58, width: addW, height: 58, color: navy });
        pg.drawRectangle({ x: 44, y: addH - 18, width: 42, height: 2.5, color: amber });
        pg.drawText('BM ACADEMY  ·  HUMAN-APPROVED CORRECTIONS ADDENDUM', {
          x: 44,
          y: addH - 34,
          size: 10.5,
          font: pSansBold,
          color: rgb(1, 1, 1),
        });
        pg.drawText(safeAscii(subtitleText).slice(0, 100), {
          x: 44,
          y: addH - 49,
          size: 8,
          font: pSans,
          color: rgb(0.84, 0.89, 0.95),
        });
      };

      drawAddendumHeader(
        addendumPage,
        `${d.title} · Original ${totalOrigPages} page(s) preserved with original equations & layout untouched`
      );

      let ay = addH - 86;
      addendumPage.drawText(
        `Approved Findings & Equations Log (${d.acceptedFindings.length})`,
        { x: 44, y: ay, size: 13, font: pSerifBold, color: navy }
      );
      ay -= 18;
      addendumPage.drawText(
        'Every entry below passed explicit human approval. Original PDF pages were NOT regenerated or flattened.',
        { x: 44, y: ay, size: 8.5, font: pSans, color: muted }
      );
      ay -= 22;

      if (d.acceptedFindings.length === 0) {
        addendumPage.drawText('No human-approved text/equation corrections were recorded for this export.', {
          x: 44,
          y: ay,
          size: 10,
          font: pSerif,
          color: ink,
        });
        ay -= 24;
      } else {
        for (const f of d.acceptedFindings) {
          if (ay < 120) {
            addendumPage = preservedDoc.addPage([addW, addH]);
            drawAddendumHeader(addendumPage, `${d.title} · Approved Corrections (continued)`);
            ay = addH - 86;
          }
          const isConfirmed = f.classification === 'Confirmed Error';
          const tierLabel = isConfirmed ? 'CONFIRMED ERROR' : `OBSERVATION / NOTE (${f.classification || 'Review'})`;
          const origLines = wrapText(f.originalContent || '—', 84).slice(0, 2);
          const corrLines = wrapText(f.proposedCorrection || '—', 84).slice(0, 3);
          const blockH = 44 + (origLines.length + corrLines.length) * 11;

          addendumPage.drawRectangle({
            x: 44,
            y: ay - blockH + 14,
            width: addW - 88,
            height: blockH,
            color: ivory,
            borderColor: rgb(0.86, 0.84, 0.8),
            borderWidth: 0.6,
          });
          addendumPage.drawText(
            safeAscii(`Page ${f.pageNumber}  ·  ${f.category}  ·  ${tierLabel}${f.reviewerName ? `  ·  Approved by: ${f.reviewerName}` : ''}`).slice(0, 108),
            { x: 54, y: ay, size: 7.5, font: pSansBold, color: isConfirmed ? red : blue }
          );
          ay -= 13;
          addendumPage.drawText(safeAscii(f.title).slice(0, 88), {
            x: 54,
            y: ay,
            size: 9.5,
            font: pSerifBold,
            color: navy,
          });
          ay -= 12;
          for (const ol of origLines) {
            addendumPage.drawText(safeAscii(`Original: ${ol}`), { x: 54, y: ay, size: 7.5, font: pSans, color: muted });
            ay -= 11;
          }
          for (const cl of corrLines) {
            addendumPage.drawText(safeAscii(`Corrected: ${cl}`), { x: 54, y: ay, size: 7.5, font: pSansBold, color: ink });
            ay -= 11;
          }
          ay -= 18;
        }
      }

      // Append Approved Visual Replacements sheet if any pages have attached illustrations
      const visualPages = d.pages.filter((p) => Boolean(p.appliedVisualUrl));
      for (const vp of visualPages) {
        const img = await loadImageIntoDoc(preservedDoc, vp.appliedVisualUrl);
        if (!img) continue;
        const vPage = preservedDoc.addPage([addW, addH]);
        drawAddendumHeader(
          vPage,
          `Approved Replacement Figure for Original Page ${vp.pageNumber} — editable vector labels applied`
        );
        const boxX = 44;
        const boxW = addW - 88;
        const boxH = 380;
        const boxY = addH - 120 - boxH;
        vPage.drawRectangle({
          x: boxX,
          y: boxY,
          width: boxW,
          height: boxH,
          color: rgb(1, 1, 1),
          borderColor: rgb(0.86, 0.84, 0.8),
          borderWidth: 1,
        });
        const scale = Math.min((boxW - 24) / img.width, (boxH - 40) / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const drawX = boxX + (boxW - drawW) / 2;
        const drawY = boxY + (boxH - drawH) / 2 + 12;
        vPage.drawImage(img, { x: drawX, y: drawY, width: drawW, height: drawH });

        for (const lbl of vp.svgOverlayLabels.slice(0, 10)) {
          const lx = drawX + (lbl.x / 100) * drawW;
          const ly = drawY + ((100 - lbl.y) / 100) * drawH;
          const tx = drawX + (lbl.targetX / 100) * drawW;
          const tyPt = drawY + ((100 - lbl.targetY) / 100) * drawH;
          vPage.drawLine({ start: { x: lx, y: ly }, end: { x: tx, y: tyPt }, thickness: 0.9, color: navy });
          vPage.drawCircle({ x: tx, y: tyPt, size: 2.8, color: amber });
          vPage.drawText(safeAscii(lbl.label).slice(0, 34), {
            x: Math.max(boxX + 8, Math.min(boxX + boxW - 120, lx - 12)),
            y: ly + 4,
            size: 8,
            font: pSansBold,
            color: navy,
          });
        }
        vPage.drawText(
          safeAscii(`Figure ${vp.pageNumber}.1 — ${vp.appliedVisualTitle || 'Approved Replacement Visual'}`).slice(0, 90),
          { x: boxX + 10, y: boxY + 10, size: 9, font: pSansBold, color: muted }
        );
      }

      const pdfBytes = await preservedDoc.save();
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}-verified-preserved.pdf"`);
      return res.send(Buffer.from(pdfBytes));
    }

    // MODE 2 (OPTIONAL SECONDARY): Redesigned template spread export
    const doc = await PDFDocument.create();
    doc.setTitle(d.title);
    doc.setAuthor(d.author || 'BM Academy');
    doc.setSubject(`${d.subject} · ${d.gradeLevel} · ${d.market}`);

    const serifBold = await doc.embedFont(StandardFonts.TimesRomanBold);
    const serif = await doc.embedFont(StandardFonts.TimesRoman);
    const sans = await doc.embedFont(StandardFonts.Helvetica);
    const sansBold = await doc.embedFont(StandardFonts.HelveticaBold);

    const width = d.pageFormat === 'US_LETTER' ? 612 : 595.28;
    const height = d.pageFormat === 'US_LETTER' ? 792 : 841.89;

    // Title cover page
    const cover = doc.addPage([width, height]);
    cover.drawRectangle({ x: 0, y: 0, width, height, color: ivory });
    cover.drawRectangle({ x: 0, y: height - 290, width, height: 290, color: navy });
    cover.drawRectangle({ x: 52, y: height - 74, width: 64, height: 4, color: amber });
    cover.drawText(
      d.market === 'USA'
        ? `BM ACADEMY PRESS  ·  USA EDITION (${d.gradeLevel.toUpperCase()})`
        : `ÉDITIONS BM ACADEMY  ·  QUÉBEC (${d.gradeLevel.toUpperCase()})`,
      { x: 52, y: height - 98, size: 10, font: sansBold, color: rgb(0.92, 0.82, 0.6) }
    );

    const titleLines = wrapText(d.title, 28);
    let ty = height - 150;
    for (const line of titleLines.slice(0, 3)) {
      cover.drawText(line, { x: 52, y: ty, size: 32, font: serifBold, color: rgb(1, 1, 1) });
      ty -= 38;
    }
    if (d.subtitle) {
      cover.drawText(d.subtitle.replace(/[^\x20-\x7E\u00C0-\u00FF]/g, ' ').slice(0, 90), {
        x: 52,
        y: height - 262,
        size: 13,
        font: sans,
        color: rgb(0.84, 0.89, 0.95),
      });
    }

    // Metadata box
    cover.drawRectangle({
      x: 52,
      y: 120,
      width: width - 104,
      height: 120,
      color: rgb(1, 1, 1),
      borderColor: rgb(0.88, 0.86, 0.82),
      borderWidth: 1,
    });
    cover.drawText(d.market === 'USA' ? 'CURRICULUM ALIGNMENT & PUBLICATION DETAILS' : 'PROGRAMME ET DÉTAILS DE PUBLICATION', {
      x: 72,
      y: 210,
      size: 9.5,
      font: sansBold,
      color: blue,
    });
    cover.drawText(`Subject: ${d.subject}   |   Format: ${d.pageFormat === 'US_LETTER' ? 'US Letter (8.5 x 11 in)' : 'A4 (210 x 297 mm)'}`, {
      x: 72,
      y: 184,
      size: 10.5,
      font: sans,
      color: ink,
    });
    cover.drawText(`Standards: ${(d.standards.length ? d.standards.join(', ') : d.market === 'USA' ? 'Common Core / NGSS' : 'PFEQ Québec').replace(/[^\x20-\x7E\u00C0-\u00FF]/g, ' ')}`, {
      x: 72,
      y: 162,
      size: 10.5,
      font: sans,
      color: ink,
    });
    cover.drawText(`Author / Publisher: ${d.author || 'BM Academy'}   |   Corrected Pages: ${d.pages.length}`, {
      x: 72,
      y: 140,
      size: 10,
      font: sans,
      color: muted,
    });

    // Helper to load local safe image if applied
    const loadImageSafe = async (url: string) => {
      if (!url) return null;
      let filePath: string | null = null;
      if (url.startsWith('/api/generated/')) {
        const fname = url.replace('/api/generated/', '');
        filePath = safeResolve(GENERATED_DIR, fname);
      } else if (url.startsWith('/src/assets/images/')) {
        const fname = url.replace('/src/assets/images/', '');
        const base = path.resolve(process.cwd(), 'src', 'assets', 'images');
        filePath = safeResolve(base, fname);
      }
      if (!filePath || !fs.existsSync(filePath)) return null;
      const bytes = fs.readFileSync(filePath);
      const ext = path.extname(filePath).toLowerCase();
      if (ext === '.jpg' || ext === '.jpeg') return doc.embedJpg(bytes);
      return doc.embedPng(bytes);
    };

    for (const p of d.pages) {
      const page = doc.addPage([width, height]);
      page.drawRectangle({ x: 0, y: height - 56, width, height: 56, color: navy });
      page.drawText(`${d.subject.toUpperCase()}  ·  ${d.gradeLevel.toUpperCase()}`, {
        x: 48,
        y: height - 34,
        size: 9.5,
        font: sansBold,
        color: rgb(0.95, 0.85, 0.62),
      });
      page.drawText(p.redesignTemplate.replace(/-/g, ' ').toUpperCase(), {
        x: width - 190,
        y: height - 34,
        size: 8.5,
        font: sans,
        color: rgb(0.84, 0.89, 0.95),
      });

      let cursorY = height - 92;

      // Body text (searchable vector font)
      const bodyLines = wrapText(p.correctedText || 'Corrected textbook content pending editorial review.', 82);
      for (const line of bodyLines.slice(0, p.appliedVisualUrl ? 18 : 34)) {
        page.drawText(line, { x: 48, y: cursorY, size: 11, font: serif, color: ink });
        cursorY -= 16;
      }

      // Embedded educational visual with vector label callouts
      if (p.appliedVisualUrl) {
        const img = await loadImageSafe(p.appliedVisualUrl);
        if (img) {
          const boxW = width - 96;
          const boxH = 220;
          const boxX = 48;
          const boxY = Math.max(150, cursorY - boxH - 18);
          page.drawRectangle({
            x: boxX,
            y: boxY,
            width: boxW,
            height: boxH,
            color: rgb(1, 1, 1),
            borderColor: rgb(0.86, 0.84, 0.8),
            borderWidth: 1,
          });
          const scale = Math.min((boxW - 16) / img.width, (boxH - 28) / img.height);
          const drawW = img.width * scale;
          const drawH = img.height * scale;
          const drawX = boxX + (boxW - drawW) / 2;
          const drawY = boxY + (boxH - drawH) / 2 + 8;
          page.drawImage(img, { x: drawX, y: drawY, width: drawW, height: drawH });

          // Editable vector label overlays (never relying on AI image baked-in text)
          for (const lbl of p.svgOverlayLabels.slice(0, 8)) {
            const lx = drawX + (lbl.x / 100) * drawW;
            const ly = drawY + ((100 - lbl.y) / 100) * drawH;
            const tx = drawX + (lbl.targetX / 100) * drawW;
            const tyPt = drawY + ((100 - lbl.targetY) / 100) * drawH;
            page.drawLine({ start: { x: lx, y: ly }, end: { x: tx, y: tyPt }, thickness: 0.9, color: navy });
            page.drawCircle({ x: tx, y: tyPt, size: 2.5, color: amber });
            const safeLbl = lbl.label.replace(/[^\x20-\x7E\u00C0-\u00FF]/g, ' ').slice(0, 32);
            page.drawText(safeLbl, { x: Math.max(boxX + 6, Math.min(boxX + boxW - 110, lx - 12)), y: ly + 4, size: 7.5, font: sansBold, color: navy });
          }

          if (p.appliedVisualTitle) {
            page.drawText(`Figure ${p.pageNumber}.1 — ${p.appliedVisualTitle.replace(/[^\x20-\x7E\u00C0-\u00FF]/g, ' ').slice(0, 75)}`, {
              x: boxX + 8,
              y: boxY + 6,
              size: 8.5,
              font: sansBold,
              color: muted,
            });
          }
          cursorY = boxY - 16;
        }
      }

      // Applied correction summary footer box if accepted findings exist for this page
      const pageFindings = d.acceptedFindings.filter((f) => f.pageNumber === p.pageNumber);
      if (pageFindings.length > 0 && cursorY > 96) {
        const boxH = Math.min(72, 22 + pageFindings.length * 14);
        page.drawRectangle({
          x: 48,
          y: 72,
          width: width - 96,
          height: boxH,
          color: ivory,
          borderColor: blue,
          borderWidth: 0.75,
        });
        page.drawText(`VERIFIED CORRECTIONS APPLIED (${pageFindings.length})`, {
          x: 58,
          y: 72 + boxH - 14,
          size: 7.5,
          font: sansBold,
          color: blue,
        });
        let fy = 72 + boxH - 28;
        for (const f of pageFindings.slice(0, 3)) {
          page.drawText(
            `- [${f.category}] ${f.title.replace(/[^\x20-\x7E\u00C0-\u00FF]/g, ' ').slice(0, 82)}`,
            { x: 58, y: fy, size: 8, font: sans, color: ink }
          );
          fy -= 13;
        }
      }

      // Running footer
      page.drawLine({ start: { x: 48, y: 52 }, end: { x: width - 48, y: 52 }, thickness: 0.75, color: rgb(0.86, 0.84, 0.8) });
      page.drawText(`${d.title.replace(/[^\x20-\x7E\u00C0-\u00FF]/g, ' ').slice(0, 56)} · ${d.market === 'USA' ? 'US Letter Edition' : 'Édition Québec A4'}`, {
        x: 48,
        y: 34,
        size: 8.5,
        font: sans,
        color: muted,
      });
      page.drawText(`${p.pageNumber}`, { x: width - 62, y: 34, size: 9.5, font: sansBold, color: navy });
    }

    const pdfBytes = await doc.save();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-redesigned.pdf"`);
    res.send(Buffer.from(pdfBytes));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'PDF export failed.';
    return res.status(500).json({ error: message });
  }
});

// Mount Vite in dev or static dist/ in prod
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BM ACADEMY AI Textbook Studio server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot error:', err);
  process.exit(1);
});
