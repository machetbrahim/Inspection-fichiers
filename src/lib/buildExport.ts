import JSZip from 'jszip';
import { Book, BookPage, Finding, Revision, VisualAsset } from '../types';
import { authFetch } from './api';

export async function exportBuildProjectZip(params: {
  book: Book;
  pages: BookPage[];
  findings: Finding[];
  revisions: Revision[];
  visuals: VisualAsset[];
}) {
  const { book, pages, findings, revisions, visuals } = params;
  const zip = new JSZip();

  const acceptedFindings = findings.filter(
    (f) => f.status === 'Accepted' || f.status === 'Corrected' || f.status === 'Resolved'
  );
  const confirmedErrors = findings.filter((f) => f.classification === 'Confirmed Error');
  const observations = findings.filter((f) => f.classification !== 'Confirmed Error');
  const appliedVisualPages = pages.filter((p) => Boolean(p.appliedVisualUrl));

  const inspectionPromptPolicy = {
    engine: 'gemini-helium',
    market: book.market,
    language: book.language,
    standards: book.standards,
    marketRule:
      book.market === 'USA'
        ? 'United States K-12 (American English, Common Core / NGSS). Never mix with Québec standards.'
        : 'Québec, Canada (standard Québec French, PFEQ). Never mix with US educational standards.',
    classificationPolicy: {
      tier1: 'Confirmed Error (خطأ مؤكّد) — ONLY when mathematically, scientifically, or orthographically proven beyond doubt.',
      tier2: 'Observation / Note (ملاحظة) — Probable Error, Improvement Suggestion, and Needs Human Verification require human review.',
    },
    workflowPolicy: {
      humanApprovalRequired: true,
      reinspectionRequiredAfterCorrection: true,
      exportPreservesEquationsAndTemplates: true,
    },
  };

  const manifest = {
    format: 'BM-ACADEMY-BUILD-PROJECT-v2',
    exportedAt: new Date().toISOString(),
    book: {
      id: book.id,
      title: book.title,
      subtitle: book.subtitle,
      author: book.author,
      subject: book.subject,
      gradeLevel: book.gradeLevel,
      market: book.market,
      language: book.language,
      pageFormat: book.pageFormat,
      standards: book.standards,
      workflowState: book.workflowState,
      pageCount: book.pageCount,
      originalFileName: book.originalFileName,
      pdfFileId: book.pdfFileId,
      driveFolder: book.driveFolder,
    },
    stats: {
      pages: pages.length,
      findings: findings.length,
      confirmedErrors: confirmedErrors.length,
      observations: observations.length,
      acceptedCorrections: acceptedFindings.length,
      needsReinspection: book.workflowState === 'REINSPECTION',
      revisions: revisions.length,
      linkedVisuals: visuals.length,
      appliedVisualReplacements: appliedVisualPages.length,
    },
  };

  zip.file('project.json', JSON.stringify(manifest, null, 2));
  zip.file('pages/pages.json', JSON.stringify(pages, null, 2));
  zip.file('reports/findings.json', JSON.stringify(findings, null, 2));
  zip.file('history/revisions.json', JSON.stringify(revisions, null, 2));
  zip.file('visuals/prompts-and-overlays.json', JSON.stringify(visuals, null, 2));
  zip.file(
    'prompts/image-and-inspection-prompts.json',
    JSON.stringify(
      {
        inspectionPolicy: inspectionPromptPolicy,
        visualPrompts: visuals.map((v) => ({
          id: v.id,
          title: v.title,
          pageNumber: v.pageNumber,
          modelUsed: v.modelUsed,
          prompt: v.prompt,
          concept: v.concept,
          visualStyle: v.visualStyle,
          svgOverlayLabels: v.svgOverlayLabels,
          approvalStatus: v.approvalStatus,
        })),
      },
      null,
      2
    )
  );
  zip.file(
    'corrections/approved-corrections.json',
    JSON.stringify(
      {
        workflowState: book.workflowState,
        approvedTextAndEquationCorrections: acceptedFindings.map((f) => ({
          id: f.id,
          pageNumber: f.pageNumber,
          category: f.category,
          tier: f.classification === 'Confirmed Error' ? 'Confirmed Error (خطأ مؤكّد)' : 'Observation (ملاحظة)',
          classification: f.classification,
          title: f.title,
          originalContent: f.originalContent,
          proposedCorrection: f.proposedCorrection,
          reviewerName: f.reviewerName,
          comment: f.comment,
          status: f.status,
        })),
        approvedVisualReplacements: appliedVisualPages.map((p) => ({
          pageNumber: p.pageNumber,
          appliedVisualTitle: p.appliedVisualTitle,
          appliedVisualUrl: p.appliedVisualUrl,
          svgOverlayLabels: p.svgOverlayLabels,
        })),
      },
      null,
      2
    )
  );

  // Readable markdown inspection report
  const reportLines = [
    `# Inspection Report — ${book.title}`,
    ``,
    `- Market: ${book.market} (${book.language})`,
    `- Format: ${book.pageFormat}`,
    `- Standards: ${book.standards.join(', ') || 'None specified'}`,
    `- Workflow State: ${book.workflowState}`,
    `- Confirmed Errors (خطأ مؤكّد): ${confirmedErrors.length}`,
    `- Observations / Notes (ملاحظة): ${observations.length}`,
    `- Human-Approved Corrections: ${acceptedFindings.length}`,
    ``,
    ...findings.map((f, i) => {
      const tier = f.classification === 'Confirmed Error' ? 'خطأ مؤكّد (Confirmed Error)' : `ملاحظة (Observation · ${f.classification})`;
      return `## ${i + 1}. [Page ${f.pageNumber}] ${f.title}\n- Tier: ${tier}\n- Category: ${f.category} | Severity: ${f.severity} | Confidence: ${f.confidence}%\n- Status: ${f.status}${f.reviewerName ? ` | Reviewer: ${f.reviewerName}` : ''}\n- Original: ${f.originalContent}\n- Proposed Correction: ${f.proposedCorrection}\n- Action: ${f.recommendedAction}\n`;
    }),
  ];
  zip.file('reports/inspection-report.md', reportLines.join('\n'));

  // Include original PDF if reachable from server
  if (book.pdfFileId) {
    try {
      const pdfRes = await fetch(`/api/pdf/${book.pdfFileId}.pdf`);
      if (pdfRes.ok) {
        zip.file(`original/${book.originalFileName || 'original.pdf'}`, await pdfRes.arrayBuffer());
      }
    } catch {
      // Original PDF kept on server if offline
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const safeName = book.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'bm-project';
  triggerDownload(blob, `${safeName}.bmbuild.zip`);
}

export async function exportCorrectedPdfFile(params: {
  book: Book;
  pages: BookPage[];
  findings: Finding[];
  exportMode?: 'preserve-original' | 'redesign-spread';
}) {
  const { book, pages, findings, exportMode = 'preserve-original' } = params;
  const acceptedFindings = findings.filter(
    (f) => f.status === 'Accepted' || f.status === 'Corrected' || f.status === 'Resolved'
  );

  const res = await authFetch('/api/export/pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: book.title,
      subtitle: book.subtitle,
      author: book.author,
      subject: book.subject,
      gradeLevel: book.gradeLevel,
      market: book.market,
      pageFormat: book.pageFormat,
      standards: book.standards,
      pdfFileId: book.pdfFileId,
      exportMode,
      pages: pages.map((p) => ({
        pageNumber: p.pageNumber,
        redesignTemplate: p.redesignTemplate,
        correctedText: p.correctedText || p.extractedText,
        appliedVisualUrl: p.appliedVisualUrl,
        appliedVisualTitle: p.appliedVisualTitle,
        svgOverlayLabels: p.svgOverlayLabels || [],
      })),
      acceptedFindings: acceptedFindings.map((f) => ({
        pageNumber: f.pageNumber,
        category: f.category,
        classification: f.classification,
        title: f.title,
        originalContent: f.originalContent,
        proposedCorrection: f.proposedCorrection,
        reviewerName: f.reviewerName,
      })),
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'PDF export failed.' }));
    throw new Error(err.error || 'PDF export failed.');
  }

  const blob = await res.blob();
  const safeName = book.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'bm-textbook';
  const suffix = exportMode === 'preserve-original' ? 'verified-preserved' : 'redesigned';
  triggerDownload(blob, `${safeName}-${suffix}.pdf`);
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
