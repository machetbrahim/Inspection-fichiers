import JSZip from 'jszip';
import { Book, BookPage, Finding, Revision, VisualAsset } from '../types';

export async function exportBuildProjectZip(params: {
  book: Book;
  pages: BookPage[];
  findings: Finding[];
  revisions: Revision[];
  visuals: VisualAsset[];
}) {
  const { book, pages, findings, revisions, visuals } = params;
  const zip = new JSZip();

  const manifest = {
    format: 'BM-ACADEMY-BUILD-PROJECT-v1',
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
      acceptedCorrections: findings.filter((f) => f.status === 'Accepted' || f.status === 'Corrected' || f.status === 'Resolved').length,
      revisions: revisions.length,
      linkedVisuals: visuals.length,
    },
  };

  zip.file('project.json', JSON.stringify(manifest, null, 2));
  zip.file('pages/pages.json', JSON.stringify(pages, null, 2));
  zip.file('reports/findings.json', JSON.stringify(findings, null, 2));
  zip.file('history/revisions.json', JSON.stringify(revisions, null, 2));
  zip.file('visuals/prompts-and-overlays.json', JSON.stringify(visuals, null, 2));

  // Readable markdown inspection report
  const reportLines = [
    `# Inspection Report — ${book.title}`,
    ``,
    `- Market: ${book.market} (${book.language})`,
    `- Format: ${book.pageFormat}`,
    `- Standards: ${book.standards.join(', ') || 'None specified'}`,
    `- Workflow State: ${book.workflowState}`,
    `- Total Findings: ${findings.length}`,
    ``,
    ...findings.map(
      (f, i) =>
        `## ${i + 1}. [Page ${f.pageNumber}] ${f.title}\n- Category: ${f.category} | Classification: ${f.classification} | Severity: ${f.severity} | Confidence: ${f.confidence}%\n- Status: ${f.status}\n- Original: ${f.originalContent}\n- Proposed Correction: ${f.proposedCorrection}\n- Action: ${f.recommendedAction}\n`
    ),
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
}) {
  const { book, pages, findings } = params;
  const acceptedFindings = findings.filter(
    (f) => f.status === 'Accepted' || f.status === 'Corrected' || f.status === 'Resolved'
  );

  const res = await fetch('/api/export/pdf', {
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
        title: f.title,
        proposedCorrection: f.proposedCorrection,
      })),
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'PDF export failed.' }));
    throw new Error(err.error || 'PDF export failed.');
  }

  const blob = await res.blob();
  const safeName = book.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'bm-textbook';
  triggerDownload(blob, `${safeName}-final.pdf`);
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
