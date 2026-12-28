import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderArchive,
  Pause,
  Play,
  RotateCcw,
  Save,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Book,
  BookPage,
  BUILTIN_LIBRARY_PREVIEWS,
  Finding,
  FindingCategory,
  Revision,
  TEXTBOOK_TEMPLATES,
  VisualAsset,
} from '../types';
import { PdfPageCanvas } from './PdfPageCanvas';
import { SvgLabelOverlay } from './SvgLabelOverlay';
import { loadPdfDocument, renderPdfPageToDataUrl } from '../lib/pdfTools';
import {
  addRevision,
  createFinding,
  createNotification,
  updateBookFields,
  updateBookPage,
  updateFinding,
} from '../lib/studioStore';
import { exportBuildProjectZip, exportCorrectedPdfFile } from '../lib/buildExport';
import { authFetch } from '../lib/api';

interface Props {
  userId: string;
  actorName: string;
  book: Book | null;
  pages: BookPage[];
  findings: Finding[];
  revisions: Revision[];
  visualLibrary: VisualAsset[];
  filterCategory?: FindingCategory | 'All';
  modeTitle: string;
  autoStartInspection?: boolean;
  onAutoStartConsumed?: () => void;
  onRefreshBookData: (bookId: string) => Promise<void>;
  onGoNewInspection: () => void;
  onOpenImageStudio: (pageNumber: number) => void;
}

export const SideBySideWorkbench: React.FC<Props> = ({
  userId,
  actorName,
  book,
  pages,
  findings,
  revisions,
  visualLibrary,
  filterCategory = 'All',
  modeTitle,
  autoStartInspection = false,
  onAutoStartConsumed,
  onRefreshBookData,
  onGoNewInspection,
  onOpenImageStudio,
}) => {
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [highlightedFindingId, setHighlightedFindingId] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<FindingCategory | 'All'>(filterCategory);
  const [tierFilter, setTierFilter] = useState<'All' | 'confirmed' | 'observation'>('All');
  const [onlyCurrentPage, setOnlyCurrentPage] = useState(false);

  // Page editor state (right pane)
  const [draftText, setDraftText] = useState('');
  const [draftTemplate, setDraftTemplate] = useState('lesson');
  const [savingPage, setSavingPage] = useState(false);

  // Editing finding state
  const [editingFindingId, setEditingFindingId] = useState<string | null>(null);
  const [editCorrection, setEditCorrection] = useState('');
  const [editComment, setEditComment] = useState('');

  // Human-approval gate before applying corrections or visual replacements (no window.confirm)
  const [pendingApproval, setPendingApproval] = useState<
    | { type: 'finding'; finding: Finding }
    | {
        type: 'visual';
        visual: {
          id?: string;
          title: string;
          imageUrl: string;
          svgOverlayLabels?: { id?: string; label: string; x: number; y: number; targetX: number; targetY: number }[];
        };
      }
    | null
  >(null);
  const [approving, setApproving] = useState(false);
  const [reinspectionPages, setReinspectionPages] = useState<number[]>([]);

  // Background inspection runner state
  const [inspectRunning, setInspectRunning] = useState(false);
  const [inspectStatus, setInspectStatus] = useState<string | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const cancelRef = useRef(false);
  const pauseRef = useRef(false);
  const [isPaused, setIsPaused] = useState(false);

  // Export state (preserve-original equations & templates is default)
  const [exportMode, setExportMode] = useState<'preserve-original' | 'redesign-spread'>('preserve-original');
  const [exporting, setExporting] = useState<'pdf' | 'zip' | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  useEffect(() => {
    setActiveCategory(filterCategory);
  }, [filterCategory]);

  const currentPage = pages.find((p) => p.pageNumber === pageNumber) || pages[0] || null;

  useEffect(() => {
    if (currentPage) {
      setDraftText(currentPage.correctedText || currentPage.extractedText || '');
      setDraftTemplate(currentPage.redesignTemplate || 'lesson');
    }
  }, [currentPage?.id, currentPage?.pageNumber, currentPage?.correctedText, currentPage?.redesignTemplate]);

  useEffect(() => {
    if (book && pageNumber > Math.max(1, book.pageCount)) {
      setPageNumber(1);
    }
  }, [book?.id, book?.pageCount, pageNumber]);

  const runInspection = async (targetPages?: number[]) => {
    if (!book || inspectRunning) return;
    setInspectRunning(true);
    setInspectError(null);
    cancelRef.current = false;
    pauseRef.current = false;
    setIsPaused(false);

    try {
      setInspectStatus('Loading original PDF for page rendering...');
      const pdfDoc = await loadPdfDocument(`/api/pdf/${book.pdfFileId}.pdf`);
      const queue =
        targetPages && targetPages.length > 0
          ? targetPages
          : pages.filter((p) => p.inspectionStatus !== 'COMPLETED').map((p) => p.pageNumber);

      if (queue.length === 0) {
        setInspectStatus('All pages are already inspected. Use Retry Page to re-inspect.');
        setInspectRunning(false);
        return;
      }

      await updateBookFields(book.id, { workflowState: 'INSPECTING' });

      let newFindingsCount = 0;
      let newConfirmedCount = 0;
      let completedNow = pages.filter((p) => p.inspectionStatus === 'COMPLETED').length;

      for (const pNum of queue) {
        while (pauseRef.current && !cancelRef.current) {
          setInspectStatus(`Paused before page ${pNum}...`);
          await new Promise((r) => setTimeout(r, 350));
        }
        if (cancelRef.current) {
          setInspectStatus('Inspection cancelled. Completed page results are saved.');
          break;
        }

        setPageNumber(pNum);
        setInspectStatus(`Inspecting page ${pNum} of ${book.pageCount} with Gemini Vision...`);
        await updateBookPage(book.id, pNum, { inspectionStatus: 'INSPECTING', lastError: '' });

        try {
          const { dataUrl } = await renderPdfPageToDataUrl(pdfDoc, pNum, 1.3, 'image/jpeg');
          const pMeta = pages.find((p) => p.pageNumber === pNum);
          const res = await authFetch('/api/inspect/page', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageBase64: dataUrl,
              mimeType: 'image/jpeg',
              extractedText: pMeta?.extractedText || '',
              pageNumber: pNum,
              totalPages: book.pageCount,
              market: book.market,
              language: book.language,
              subject: book.subject,
              gradeLevel: book.gradeLevel,
              standards: book.standards,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || `Inspection failed on page ${pNum}`);
          }

          const pageFindings = Array.isArray(data.findings) ? data.findings : [];
          for (const item of pageFindings) {
            await createFinding(userId, book.id, {
              pageNumber: pNum,
              category: item.category || 'Scientific',
              classification: item.classification || 'Needs Human Verification',
              severity: item.severity || 'Medium',
              confidence: Number.isFinite(item.confidence) ? item.confidence : 75,
              title: String(item.title || 'Editorial finding').slice(0, 200),
              description: String(item.description || ''),
              originalContent: String(item.originalContent || ''),
              proposedCorrection: String(item.proposedCorrection || ''),
              recommendedAction: String(item.recommendedAction || 'Review and apply correction.'),
              bboxX: Number(item.bboxX ?? 8),
              bboxY: Number(item.bboxY ?? 15),
              bboxW: Number(item.bboxW ?? 80),
              bboxH: Number(item.bboxH ?? 12),
              status: 'Open',
              comment: '',
              reviewerName: '',
            });
            newFindingsCount++;
            if (item.classification === 'Confirmed Error') newConfirmedCount++;
          }

          await updateBookPage(book.id, pNum, { inspectionStatus: 'COMPLETED', lastError: '' });
          if (pMeta?.inspectionStatus !== 'COMPLETED') completedNow++;
        } catch (pageErr) {
          const msg = pageErr instanceof Error ? pageErr.message : 'Vision inspection error';
          await updateBookPage(book.id, pNum, { inspectionStatus: 'FAILED', lastError: msg });
          setInspectError(`Page ${pNum}: ${msg}`);
        }
      }

      const wasReinspection = book.workflowState === 'REINSPECTION' || Boolean(targetPages?.length);
      const remainingReinspect = reinspectionPages.filter((p) => !queue.includes(p));
      if (!cancelRef.current) {
        setReinspectionPages(remainingReinspect);
      }

      const finalTotal = findings.length + newFindingsCount;
      const finalConfirmed =
        findings.filter((f) => f.classification === 'Confirmed Error').length + newConfirmedCount;
      const nextState =
        remainingReinspect.length > 0 && !cancelRef.current
          ? 'REINSPECTION'
          : finalTotal > 0
          ? 'CORRECTIONS_PROPOSED'
          : 'INSPECTION_COMPLETED';

      await updateBookFields(book.id, {
        inspectedPageCount: Math.min(book.pageCount, completedNow),
        totalFindings: finalTotal,
        confirmedErrors: finalConfirmed,
        workflowState: cancelRef.current ? 'HUMAN_REVIEW' : nextState,
      });

      await addRevision(
        userId,
        book.id,
        actorName,
        'Gemini Vision',
        wasReinspection ? 'Reinspection Run' : 'Inspection Run',
        `${wasReinspection ? 'Re-inspected' : 'Inspected'} page(s) [${queue.join(', ')}]; recorded ${newFindingsCount} new finding(s) (${newConfirmedCount} confirmed, ${newFindingsCount - newConfirmedCount} observation).`,
        cancelRef.current ? 'HUMAN_REVIEW' : nextState
      );

      await createNotification(
        userId,
        'Gemini Vision Engine',
        'inspection',
        `Inspection completed: ${book.title}`,
        `${newFindingsCount} finding(s) recorded across ${queue.length} page(s).`,
        book.id
      );

      await onRefreshBookData(book.id);
      if (!cancelRef.current) {
        setInspectStatus(`Finished inspecting ${queue.length} page(s). ${newFindingsCount} findings added.`);
      }
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Inspection job failed.');
    } finally {
      setInspectRunning(false);
      setIsPaused(false);
    }
  };

  useEffect(() => {
    if (autoStartInspection && book && pages.length > 0 && !inspectRunning) {
      onAutoStartConsumed?.();
      runInspection();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartInspection, book?.id, pages.length]);

  if (!book) {
    return (
      <div className="bg-white border border-[#E3E0D7] rounded-lg p-12 text-center">
        <h2 className="font-editorial text-2xl text-[#0F2B4C] mb-2">No textbook selected</h2>
        <p className="text-sm text-[#5C6675] mb-6 max-w-md mx-auto">
          Select an existing book from My Books or upload a new PDF to open the side-by-side inspection editor.
        </p>
        <button
          onClick={onGoNewInspection}
          className="px-4 py-2 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66]"
        >
          New PDF Inspection
        </button>
      </div>
    );
  }

  const confirmedTierCount = findings.filter((f) => f.classification === 'Confirmed Error').length;
  const observationTierCount = findings.length - confirmedTierCount;

  const filteredFindings = findings.filter((f) => {
    if (activeCategory !== 'All' && f.category !== activeCategory) return false;
    if (tierFilter === 'confirmed' && f.classification !== 'Confirmed Error') return false;
    if (tierFilter === 'observation' && f.classification === 'Confirmed Error') return false;
    if (onlyCurrentPage && f.pageNumber !== pageNumber) return false;
    return true;
  });

  const handleSavePage = async () => {
    if (!currentPage) return;
    setSavingPage(true);
    try {
      await updateBookPage(book.id, currentPage.pageNumber, {
        correctedText: draftText,
        redesignTemplate: draftTemplate,
      });
      await addRevision(
        userId,
        book.id,
        actorName,
        'Editor',
        `Page ${currentPage.pageNumber} Edited`,
        `Updated text and applied "${draftTemplate}" textbook template.`,
        'CORRECTION_IN_PROGRESS'
      );
      await updateBookFields(book.id, { workflowState: 'REINSPECTION' });
      setReinspectionPages((prev) => Array.from(new Set([...prev, currentPage.pageNumber])));
      await onRefreshBookData(book.id);
      setActionMessage(`Saved page ${currentPage.pageNumber} and queued mandatory reinspection.`);
      setTimeout(() => setActionMessage(null), 4000);
    } finally {
      setSavingPage(false);
    }
  };

  const requestVisualApproval = (visual: {
    id?: string;
    title: string;
    imageUrl: string;
    svgOverlayLabels?: { id?: string; label: string; x: number; y: number; targetX: number; targetY: number }[];
  }) => {
    if (!currentPage) return;
    setPendingApproval({ type: 'visual', visual });
  };

  const handleFindingDecision = async (f: Finding, status: Finding['status']) => {
    if (status === 'Accepted') {
      // Rule 3: Require explicit human approval confirmation before applying any correction
      setPendingApproval({ type: 'finding', finding: f });
      return;
    }
    await updateFinding(book.id, f.id, { status, reviewerName: actorName });
    await addRevision(
      userId,
      book.id,
      actorName,
      'Reviewer',
      `Finding ${status}`,
      `Page ${f.pageNumber}: marked "${f.title}" as ${status}.`,
      book.workflowState
    );
    await onRefreshBookData(book.id);
  };

  const confirmPendingApproval = async () => {
    if (!pendingApproval || approving) return;
    setApproving(true);
    try {
      if (pendingApproval.type === 'finding') {
        const f = pendingApproval.finding;
        await updateFinding(book.id, f.id, { status: 'Accepted', reviewerName: actorName });
        if (f.originalContent && f.proposedCorrection) {
          const targetPage = pages.find((p) => p.pageNumber === f.pageNumber);
          const baseText =
            currentPage?.pageNumber === f.pageNumber
              ? draftText
              : targetPage?.correctedText || targetPage?.extractedText || '';
          if (baseText.includes(f.originalContent)) {
            const nextText = baseText.replace(f.originalContent, f.proposedCorrection);
            if (currentPage?.pageNumber === f.pageNumber) {
              setDraftText(nextText);
            }
            await updateBookPage(book.id, f.pageNumber, { correctedText: nextText });
          }
        }
        await updateBookFields(book.id, { workflowState: 'REINSPECTION' });
        await addRevision(
          userId,
          book.id,
          actorName,
          'Human Approver',
          'Human-Approved Correction',
          `Approved correction on page ${f.pageNumber}: "${f.title}". Reinspection required.`,
          'REINSPECTION'
        );
        setReinspectionPages((prev) => Array.from(new Set([...prev, f.pageNumber])));
        setPageNumber(f.pageNumber);
        setActionMessage(`Approved by ${actorName}. Page ${f.pageNumber} is now queued for mandatory reinspection.`);
      } else if (pendingApproval.type === 'visual' && currentPage) {
        const visual = pendingApproval.visual;
        const labels = (visual.svgOverlayLabels || []).map((l, idx) => ({
          id: l.id || `lbl_${idx}`,
          label: l.label,
          x: l.x,
          y: l.y,
          targetX: l.targetX,
          targetY: l.targetY,
        }));
        await updateBookPage(book.id, currentPage.pageNumber, {
          appliedVisualUrl: visual.imageUrl,
          appliedVisualTitle: visual.title,
          svgOverlayLabels: labels,
        });
        await updateBookFields(book.id, { workflowState: 'REINSPECTION' });
        await addRevision(
          userId,
          book.id,
          actorName,
          'Human Approver',
          'Human-Approved Visual Replacement',
          `Approved replacing figure on page ${currentPage.pageNumber} with "${visual.title}". Reinspection required.`,
          'REINSPECTION'
        );
        setReinspectionPages((prev) => Array.from(new Set([...prev, currentPage.pageNumber])));
        setActionMessage(`Approved visual replacement on page ${currentPage.pageNumber}. Reinspection required.`);
      }
      setPendingApproval(null);
      await onRefreshBookData(book.id);
      setTimeout(() => setActionMessage(null), 5000);
    } finally {
      setApproving(false);
    }
  };

  const handleSaveFindingEdit = async (f: Finding) => {
    await updateFinding(book.id, f.id, {
      proposedCorrection: editCorrection,
      comment: editComment,
      reviewerName: actorName,
    });
    setEditingFindingId(null);
    await onRefreshBookData(book.id);
  };

  const handleExportPdf = async () => {
    setExporting('pdf');
    setActionMessage(null);
    setInspectError(null);
    try {
      await exportCorrectedPdfFile({ book, pages, findings, exportMode });
      const label =
        exportMode === 'preserve-original'
          ? 'Exported preserved-original PDF (equations & templates intact + approved errata addendum).'
          : 'Exported redesigned template spread PDF.';
      await addRevision(userId, book.id, actorName, 'Publisher', 'Final PDF Exported', label, 'EXPORTED');
      await updateBookFields(book.id, { workflowState: 'EXPORTED' });
      await onRefreshBookData(book.id);
      setActionMessage(label);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportBuild = async () => {
    setExporting('zip');
    setActionMessage(null);
    try {
      const linkedVisuals = visualLibrary.filter((v) => v.bookId === book.id || !v.bookId);
      await exportBuildProjectZip({ book, pages, findings, revisions, visuals: linkedVisuals });
      await addRevision(userId, book.id, actorName, 'Publisher', 'BUILD Project Exported', 'Exported editable BUILD project ZIP archive.', book.workflowState);
      setActionMessage('Editable BUILD project (.bmbuild.zip) downloaded.');
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'BUILD export failed.');
    } finally {
      setExporting(null);
    }
  };

  const allQuickVisuals = [
    ...visualLibrary.filter((v) => v.approvalStatus !== 'Rejected').map((v) => ({
      id: v.id,
      title: v.title,
      imageUrl: v.imageUrl,
      svgOverlayLabels: v.svgOverlayLabels,
    })),
    ...BUILTIN_LIBRARY_PREVIEWS,
  ];

  const completedCount = pages.filter((p) => p.inspectionStatus === 'COMPLETED').length;
  const failedPages = pages.filter((p) => p.inspectionStatus === 'FAILED').map((p) => p.pageNumber);

  return (
    <div className="space-y-4">
      {/* Compact toolbar */}
      <div className="bg-white border border-[#E3E0D7] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[#5C6675]">
            <span>{modeTitle}</span>
            <span aria-hidden="true">·</span>
            <span>{book.market === 'USA' ? 'US Letter (en-US)' : 'Québec A4 (fr-CA)'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{completedCount}/{book.pageCount} inspected</span>
          </div>
          <h1 className="text-lg font-editorial font-semibold text-[#0F2B4C] truncate">{book.title}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Page navigation */}
          <div className="flex items-center border border-[#D4D0C5] rounded-md bg-white">
            <button
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              disabled={pageNumber <= 1}
              className="p-1.5 hover:bg-[#F3F1EC] disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2.5 text-xs font-mono tabular-nums text-[#0F2B4C]">
              {pageNumber} / {book.pageCount}
            </span>
            <button
              onClick={() => setPageNumber((p) => Math.min(book.pageCount, p + 1))}
              disabled={pageNumber >= book.pageCount}
              className="p-1.5 hover:bg-[#F3F1EC] disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
            className="p-2 border border-[#D4D0C5] rounded-md bg-white hover:bg-[#F3F1EC]"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setZoom((z) => Math.min(1.8, Math.round((z + 0.15) * 100) / 100))}
            className="p-2 border border-[#D4D0C5] rounded-md bg-white hover:bg-[#F3F1EC]"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          {!inspectRunning ? (
            <>
              <button
                onClick={() => runInspection()}
                className="px-3 py-1.5 text-xs font-semibold bg-[#1D5FA7] text-white rounded-md hover:bg-[#174d89] whitespace-nowrap"
              >
                Inspect Pending Pages
              </button>
              <button
                onClick={() => runInspection([pageNumber])}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-[#D4D0C5] text-[#0F2B4C] rounded-md hover:border-[#0F2B4C] whitespace-nowrap"
                title="Re-inspect current page"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Re-inspect p.{pageNumber}</span>
              </button>
              {failedPages.length > 0 && (
                <button
                  onClick={() => runInspection(failedPages)}
                  className="px-2.5 py-1.5 text-xs font-semibold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]/40 rounded-md whitespace-nowrap"
                >
                  Retry Failed ({failedPages.length})
                </button>
              )}
            </>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  pauseRef.current = !pauseRef.current;
                  setIsPaused(pauseRef.current);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#FEF3C7] text-[#92400E] rounded-md"
              >
                {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{isPaused ? 'Resume' : 'Pause'}</span>
              </button>
              <button
                onClick={() => {
                  cancelRef.current = true;
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#FEE2E2] text-[#991B1B] rounded-md"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </div>
          )}

          <button
            onClick={handleExportBuild}
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-[#0F2B4C] text-[#0F2B4C] rounded-md hover:bg-[#F3F1EC] disabled:opacity-50 whitespace-nowrap"
          >
            <FolderArchive className="w-3.5 h-3.5" />
            <span>{exporting === 'zip' ? 'Packing...' : 'Export BUILD'}</span>
          </button>
          <select
            value={exportMode}
            onChange={(e) => setExportMode(e.target.value as 'preserve-original' | 'redesign-spread')}
            aria-label="PDF export mode"
            className="px-2 py-1.5 text-xs border border-[#D4D0C5] rounded-md bg-white text-[#0F2B4C] whitespace-nowrap"
            title="Choose whether to preserve original equations/templates or generate redesigned spread"
          >
            <option value="preserve-original">Preserve Original Equations</option>
            <option value="redesign-spread">Redesigned Spread</option>
          </select>
          <button
            onClick={handleExportPdf}
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting === 'pdf' ? 'Exporting...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {/* Mandatory Reinspection Notice Banner (Rule 3) */}
      {(book.workflowState === 'REINSPECTION' || reinspectionPages.length > 0) && (
        <div className="px-4 py-2.5 text-xs bg-[#FFFBEB] border border-[#F59E0B]/50 text-[#92400E] rounded-md flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Reinspection required:</strong>{' '}
            {reinspectionPages.length > 0
              ? `Approved modification(s) on page(s) ${reinspectionPages.join(', ')} must be re-inspected before final approval.`
              : 'This project has approved modifications pending Gemini Vision reinspection.'}
          </span>
          {!inspectRunning && (
            <button
              onClick={() => runInspection(reinspectionPages.length > 0 ? reinspectionPages : [pageNumber])}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#92400E] text-white rounded hover:bg-[#78350F] whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              <span>
                {reinspectionPages.length > 0
                  ? `Re-inspect p.${reinspectionPages.join(', ')}`
                  : `Re-inspect p.${pageNumber}`}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Status notices */}
      {inspectStatus && (
        <div className="px-4 py-2 text-xs bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] rounded-md">
          {inspectStatus}
        </div>
      )}
      {inspectError && (
        <div className="px-4 py-2 text-xs bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-md">
          {inspectError}
        </div>
      )}
      {actionMessage && (
        <div className="px-4 py-2 text-xs bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-md">
          {actionMessage}
        </div>
      )}

      {/* 3-Column Side-by-Side Workbench */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch min-h-[680px]">
        {/* LEFT: Original PDF Page */}
        <section className="xl:col-span-4 bg-white border border-[#E3E0D7] rounded-lg flex flex-col overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#E3E0D7] flex items-center justify-between text-xs bg-[#FAF9F6]">
            <span className="font-semibold text-[#0F2B4C]">Original PDF · Page {pageNumber}</span>
            <span className="font-mono text-[#5C6675] tabular-nums">
              {currentPage ? `${currentPage.widthPt}×${currentPage.heightPt} pt` : ''}
            </span>
          </div>
          <div className="flex-1 min-h-[540px]">
            <PdfPageCanvas
              pdfFileId={book.pdfFileId}
              pageNumber={pageNumber}
              zoom={zoom}
              findings={findings}
              highlightedFindingId={highlightedFindingId}
              onSelectFinding={(f) => setHighlightedFindingId(f.id)}
            />
          </div>
        </section>

        {/* CENTER: Findings & Correction Controls */}
        <section className="xl:col-span-4 bg-white border border-[#E3E0D7] rounded-lg flex flex-col overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#E3E0D7] bg-[#FAF9F6] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0F2B4C]">
                Inspection Findings ({filteredFindings.length})
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5C6675] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyCurrentPage}
                  onChange={(e) => setOnlyCurrentPage(e.target.checked)}
                />
                <span>Page {pageNumber} only</span>
              </label>
            </div>
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              <button
                onClick={() => setTierFilter('All')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded whitespace-nowrap transition-colors ${
                  tierFilter === 'All' ? 'bg-[#0F2B4C] text-white' : 'text-[#5C6675] hover:bg-[#EFECE5]'
                }`}
              >
                All ({findings.length})
              </button>
              <button
                onClick={() => setTierFilter('confirmed')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded whitespace-nowrap transition-colors ${
                  tierFilter === 'confirmed' ? 'bg-[#991B1B] text-white' : 'text-[#991B1B] hover:bg-[#FEE2E2]'
                }`}
              >
                Confirmed · خطأ مؤكّد ({confirmedTierCount})
              </button>
              <button
                onClick={() => setTierFilter('observation')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded whitespace-nowrap transition-colors ${
                  tierFilter === 'observation' ? 'bg-[#1D5FA7] text-white' : 'text-[#1D5FA7] hover:bg-[#EFF6FF]'
                }`}
              >
                Note · ملاحظة ({observationTierCount})
              </button>
            </div>
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {(['All', 'Scientific', 'Language', 'Visual', 'Layout', 'Educational'] as const).map((cat) => (
                <button
                  key={cat}
                  onClick={() => setActiveCategory(cat)}
                  className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap transition-colors ${
                    activeCategory === cat
                      ? 'bg-[#0F2B4C] text-white'
                      : 'text-[#5C6675] hover:bg-[#EFECE5]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 max-h-[620px]">
            {filteredFindings.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#5C6675]">
                <p className="font-semibold text-[#0F2B4C] mb-1">No findings match this filter</p>
                <p>Run Gemini Vision inspection on pending pages to detect scientific, linguistic, visual, and layout issues.</p>
              </div>
            ) : (
              filteredFindings.map((f) => {
                const isSelected = f.id === highlightedFindingId;
                const isEditing = f.id === editingFindingId;
                return (
                  <article
                    key={f.id}
                    onClick={() => {
                      setPageNumber(f.pageNumber);
                      setHighlightedFindingId(f.id);
                    }}
                    className={`p-3.5 rounded-md border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#1D5FA7] bg-[#1D5FA7]/[0.03]'
                        : 'border-[#E3E0D7] bg-white hover:border-[#0F2B4C]/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <p className="text-[11px] text-[#5C6675] tabular-nums">
                        p.{f.pageNumber} · {f.category} · {f.severity} · {f.confidence}% conf.
                      </p>
                      <span
                        className={`text-[11px] font-semibold whitespace-nowrap ${
                          f.classification === 'Confirmed Error'
                            ? 'text-[#B91C1C]'
                            : f.classification === 'Probable Error'
                            ? 'text-[#B45309]'
                            : 'text-[#1D5FA7]'
                        }`}
                      >
                        {f.status}
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-[#0F2B4C] mb-1">{f.title}</h3>
                    <p
                      className={`text-[11px] font-semibold mb-2 ${
                        f.classification === 'Confirmed Error' ? 'text-[#991B1B]' : 'text-[#1D5FA7]'
                      }`}
                    >
                      {f.classification === 'Confirmed Error'
                        ? 'خطأ مؤكّد · Confirmed Error'
                        : `ملاحظة · Observation (${f.classification})`}
                    </p>
                    <p className="text-xs text-[#334155] leading-relaxed mb-2.5">{f.description}</p>

                    {f.originalContent && (
                      <div className="mb-2 text-[11px] bg-[#FEF2F2]/70 border border-[#FECACA] rounded px-2.5 py-1.5">
                        <span className="font-semibold text-[#991B1B]">Original: </span>
                        <span className="text-[#450A0A]">{f.originalContent}</span>
                      </div>
                    )}

                    {isEditing ? (
                      <div className="space-y-2 mt-2" onClick={(e) => e.stopPropagation()}>
                        <textarea
                          rows={2}
                          value={editCorrection}
                          onChange={(e) => setEditCorrection(e.target.value)}
                          className="w-full text-xs border border-[#D4D0C5] rounded p-2"
                          placeholder="Edited correction"
                        />
                        <input
                          type="text"
                          value={editComment}
                          onChange={(e) => setEditComment(e.target.value)}
                          className="w-full text-xs border border-[#D4D0C5] rounded px-2 py-1.5"
                          placeholder="Reviewer comment"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleSaveFindingEdit(f)}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-[#0F2B4C] text-white rounded"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditingFindingId(null)}
                            className="px-2.5 py-1 text-[11px] text-[#5C6675] border border-[#D4D0C5] rounded"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      f.proposedCorrection && (
                        <div className="mb-2.5 text-[11px] bg-[#F0FDF4] border border-[#BBF7D0] rounded px-2.5 py-1.5">
                          <span className="font-semibold text-[#166534]">Proposed: </span>
                          <span className="text-[#14532D]">{f.proposedCorrection}</span>
                        </div>
                      )
                    )}

                    {f.comment && !isEditing && (
                      <p className="text-[11px] italic text-[#5C6675] mb-1.5">Note: {f.comment}</p>
                    )}
                    {f.reviewerName && !isEditing && (
                      <p className="text-[10px] text-[#7A828F] mb-2">Reviewed by {f.reviewerName}</p>
                    )}

                    {pendingApproval?.type === 'finding' && pendingApproval.finding.id === f.id && (
                      <div
                        className="mb-2.5 p-2.5 rounded border border-[#F59E0B]/60 bg-[#FFFBEB] space-y-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <p className="text-[11px] text-[#92400E] leading-snug">
                          Approve as <strong>{actorName}</strong> and queue page {f.pageNumber} for mandatory reinspection?
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={confirmPendingApproval}
                            disabled={approving}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-[#166534] text-white rounded hover:bg-[#14532D] disabled:opacity-50"
                          >
                            {approving ? 'Approving...' : 'Confirm Human Approval'}
                          </button>
                          <button
                            onClick={() => setPendingApproval(null)}
                            className="px-2 py-1 text-[11px] text-[#5C6675] border border-[#D4D0C5] bg-white rounded"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-2 border-t border-[#F0EEE8]" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => handleFindingDecision(f, 'Accepted')}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#166534] bg-[#F0FDF4] hover:bg-[#DCFCE7] rounded"
                      >
                        <Check className="w-3 h-3" />
                        <span>Approve & Apply</span>
                      </button>
                      <button
                        onClick={() => handleFindingDecision(f, 'Rejected')}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#991B1B] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded"
                      >
                        <X className="w-3 h-3" />
                        <span>Reject</span>
                      </button>
                      <button
                        onClick={() => {
                          setEditingFindingId(f.id);
                          setEditCorrection(f.proposedCorrection);
                          setEditComment(f.comment);
                        }}
                        className="px-2 py-1 text-[11px] font-medium text-[#0F2B4C] border border-[#D4D0C5] rounded hover:bg-[#F3F1EC]"
                      >
                        Edit / Comment
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* RIGHT: Corrected Textbook Page Preview & Designer */}
        <section className="xl:col-span-4 bg-white border border-[#E3E0D7] rounded-lg flex flex-col overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#E3E0D7] bg-[#FAF9F6] flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#0F2B4C]">Corrected Page Preview</span>
            <button
              onClick={handleSavePage}
              disabled={savingPage}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#0F2B4C] text-white rounded hover:bg-[#173B66] disabled:opacity-50"
            >
              <Save className="w-3 h-3" />
              <span>{savingPage ? 'Saving...' : 'Save Page'}</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 max-h-[620px]">
            {/* Template selector */}
            <div className="grid grid-cols-1 gap-2">
              <label className="text-[11px] font-medium text-[#5C6675]">Textbook Page Template</label>
              <select
                value={draftTemplate}
                onChange={(e) => setDraftTemplate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D0C5] rounded-md"
              >
                {TEXTBOOK_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Rendered Textbook Sheet Preview */}
            <div className="border border-[#D4D0C5] rounded-md overflow-hidden bg-white shadow-xs">
              <div className="bg-[#0F2B4C] px-4 py-3 text-white flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-medium text-[#F6D58E]">
                    {book.subject} · {book.gradeLevel}
                  </p>
                  <p className="font-editorial text-sm font-semibold">
                    {TEXTBOOK_TEMPLATES.find((t) => t.id === draftTemplate)?.label || 'Lesson Explanation'}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-white/80 tabular-nums">p.{pageNumber}</span>
              </div>

              <div className="p-4 space-y-3 bg-[#FFFDF9]">
                <textarea
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  rows={8}
                  className="w-full text-xs leading-relaxed font-editorial text-[#182230] bg-transparent border border-dashed border-[#D4D0C5] rounded p-2.5 focus:bg-white focus:border-[#1D5FA7]"
                  placeholder="Corrected textbook copy..."
                />

                {currentPage?.appliedVisualUrl ? (
                  <div className="border border-[#E3E0D7] rounded bg-white p-2">
                    <SvgLabelOverlay
                      imageUrl={currentPage.appliedVisualUrl}
                      alt={currentPage.appliedVisualTitle || 'Educational illustration'}
                      labels={currentPage.svgOverlayLabels || []}
                      className="aspect-[4/3] rounded"
                    />
                    <p className="text-[11px] text-[#5C6675] mt-1.5 font-medium">
                      Figure {pageNumber}.1 — {currentPage.appliedVisualTitle}
                    </p>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EAE6DC]">
                  <button
                    onClick={() => onOpenImageStudio(pageNumber)}
                    className="text-[11px] font-semibold text-[#1D5FA7] hover:underline"
                  >
                    Generate new 3D visual
                  </button>
                  <span className="text-[10px] text-[#7A828F]">
                    {book.market === 'USA' ? 'US Letter · Common Core / NGSS' : 'A4 · PFEQ Québec'}
                  </span>
                </div>
              </div>
            </div>

            {/* Quick attach visual (requires human approval + reinspection) */}
            <div>
              <p className="text-[11px] font-medium text-[#5C6675] mb-2">Replace / Attach Approved Illustration</p>
              {pendingApproval?.type === 'visual' && (
                <div className="mb-2.5 p-2.5 rounded border border-[#F59E0B]/60 bg-[#FFFBEB] space-y-2">
                  <p className="text-[11px] text-[#92400E] leading-snug">
                    Approve replacing page {pageNumber} figure with <strong>{pendingApproval.visual.title}</strong> as <strong>{actorName}</strong>? This queues reinspection.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={confirmPendingApproval}
                      disabled={approving}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-[#166534] text-white rounded hover:bg-[#14532D] disabled:opacity-50"
                    >
                      {approving ? 'Approving...' : 'Approve & Replace'}
                    </button>
                    <button
                      onClick={() => setPendingApproval(null)}
                      className="px-2 py-1 text-[11px] text-[#5C6675] border border-[#D4D0C5] bg-white rounded"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                {allQuickVisuals.slice(0, 4).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => requestVisualApproval(v)}
                    className="group border border-[#E3E0D7] rounded-md p-1.5 text-left hover:border-[#0F2B4C] transition-colors bg-white"
                  >
                    <div className="aspect-[4/3] rounded overflow-hidden bg-[#F8F7F4] mb-1">
                      <img src={v.imageUrl} alt={v.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    </div>
                    <p className="text-[11px] font-medium text-[#0F2B4C] truncate">{v.title}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
