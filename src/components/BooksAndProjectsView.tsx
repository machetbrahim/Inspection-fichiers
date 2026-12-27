import React, { useState } from 'react';
import { ArrowRight, Download, FolderArchive, Search, Trash2 } from 'lucide-react';
import {
  Book,
  CORE_TEAM_ROSTER,
  DRIVE_FOLDERS,
  Market,
  TeamMember,
  UserRole,
  WORKFLOW_STATES,
  WorkflowState,
} from '../types';
import { addRevision, deleteBookProject, listBookFindings, listBookPages, listRevisions, updateBookFields } from '../lib/studioStore';
import { exportBuildProjectZip, exportCorrectedPdfFile } from '../lib/buildExport';
import { VisualAsset } from '../types';

interface Props {
  userId: string;
  actorName: string;
  userRole: UserRole;
  books: Book[];
  team: TeamMember[];
  visualLibrary: VisualAsset[];
  mode: 'books' | 'build';
  onOpenBook: (book: Book) => void;
  onRefresh: () => Promise<void>;
  onNewInspection: () => void;
}

export const BooksAndProjectsView: React.FC<Props> = ({
  userId,
  actorName,
  userRole,
  books,
  team,
  visualLibrary,
  mode,
  onOpenBook,
  onRefresh,
  onNewInspection,
}) => {
  const [search, setSearch] = useState('');
  const [marketFilter, setMarketFilter] = useState<'All' | Market>('All');
  const [pendingDelete, setPendingDelete] = useState<Book | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filtered = books.filter((b) => {
    if (marketFilter !== 'All' && b.market !== marketFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        b.title.toLowerCase().includes(q) ||
        b.subject.toLowerCase().includes(q) ||
        b.originalFileName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleStateChange = async (book: Book, next: WorkflowState) => {
    if ((next === 'APPROVED' || next === 'FINAL_APPROVAL') && userRole !== 'owner' && userRole !== 'lead') {
      setNotice('Only authorized publishing owners or team leads may approve final publication.');
      return;
    }
    if (
      (next === 'APPROVED' || next === 'FINAL_APPROVAL') &&
      (book.workflowState === 'REINSPECTION' || book.workflowState === 'CORRECTION_IN_PROGRESS')
    ) {
      setNotice('Mandatory reinspection must be completed inside the Workbench after approved corrections before granting final approval.');
      return;
    }
    await updateBookFields(book.id, { workflowState: next });
    await addRevision(
      userId,
      book.id,
      actorName,
      userRole,
      'Workflow Updated',
      `Transitioned stage from ${book.workflowState} to ${next}.`,
      next
    );
    await onRefresh();
  };

  const handleDriveFolder = async (book: Book, folder: string) => {
    await updateBookFields(book.id, { driveFolder: folder });
    await onRefresh();
  };

  const handleExportZip = async (book: Book) => {
    setBusyId(book.id);
    setNotice(null);
    try {
      const [pages, findings, revisions] = await Promise.all([
        listBookPages(book.id, userId),
        listBookFindings(book.id, userId),
        listRevisions(book.id, userId),
      ]);
      await exportBuildProjectZip({
        book,
        pages,
        findings,
        revisions,
        visuals: visualLibrary.filter((v) => v.bookId === book.id || !v.bookId),
      });
      setNotice(`Exported editable BUILD archive for "${book.title}".`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'BUILD export failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportPdf = async (book: Book) => {
    setBusyId(book.id);
    setNotice(null);
    try {
      const [pages, findings] = await Promise.all([
        listBookPages(book.id, userId),
        listBookFindings(book.id, userId),
      ]);
      await exportCorrectedPdfFile({ book, pages, findings, exportMode: 'preserve-original' });
      setNotice(`Exported preserved-original PDF (equations & templates intact) for "${book.title}".`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setBusyId(pendingDelete.id);
    await deleteBookProject(pendingDelete.id, userId);
    setPendingDelete(null);
    setBusyId(null);
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#5C6675] mb-1">
            {mode === 'build'
              ? 'Editable BUILD Archives · Independent from Final Print PDFs'
              : 'All Imported School Textbooks & Workflow Stages'}
          </p>
          <h1 className="text-3xl font-editorial font-semibold text-[#0F2B4C] tracking-tight">
            {mode === 'build' ? 'BUILD Projects' : 'My Books'}
          </h1>
        </div>
        <button
          onClick={onNewInspection}
          className="px-4 py-2 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] whitespace-nowrap"
        >
          Import New PDF
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E3E0D7] rounded-lg p-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-[#7A828F] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, subject, or filename..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-[#D4D0C5] rounded-md"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#F0EEE8] rounded-md">
          {(['All', 'USA', 'Quebec'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMarketFilter(m)}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                marketFilter === m ? 'bg-white text-[#0F2B4C]' : 'text-[#5C6675]'
              }`}
            >
              {m === 'All' ? 'All Markets' : m === 'USA' ? 'USA' : 'Québec'}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 text-xs bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] rounded-md">
          {notice}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-white border border-[#E3E0D7] rounded-lg p-12 text-center">
          <p className="font-editorial text-xl text-[#0F2B4C] mb-2">No projects found</p>
          <p className="text-sm text-[#5C6675] mb-5">Upload an educational PDF to initialize a persistent BUILD project.</p>
          <button
            onClick={onNewInspection}
            className="px-4 py-2 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md"
          >
            New PDF Inspection
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filtered.map((book) => (
            <div key={book.id} className="bg-white border border-[#E3E0D7] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C6675]">
                  <span>{book.market === 'USA' ? 'United States (en-US)' : 'Québec (fr-CA)'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{book.pageFormat === 'US_LETTER' ? 'US Letter 8.5×11"' : 'A4'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{book.subject}</span>
                  <span aria-hidden="true">·</span>
                  <span>{book.gradeLevel}</span>
                </div>
                <h2 className="font-editorial text-xl font-semibold text-[#0F2B4C] truncate">{book.title}</h2>
                <p className="text-xs text-[#5C6675] tabular-nums">
                  {book.originalFileName} · {book.inspectedPageCount}/{book.pageCount} pages inspected · {book.totalFindings} findings ({book.confirmedErrors} confirmed) · Reviewer: {book.assignedToName}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <select
                  value={book.workflowState}
                  onChange={(e) => handleStateChange(book, e.target.value as WorkflowState)}
                  className="px-2.5 py-1.5 text-xs border border-[#D4D0C5] rounded-md bg-white text-[#0F2B4C] font-medium"
                  aria-label="Workflow state"
                >
                  {WORKFLOW_STATES.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>

                <select
                  value={book.driveFolder}
                  onChange={(e) => handleDriveFolder(book, e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-[#D4D0C5] rounded-md bg-white text-[#334155]"
                  title="Target Google Drive folder"
                >
                  {DRIVE_FOLDERS.map((folder) => (
                    <option key={folder} value={folder}>{folder}</option>
                  ))}
                </select>

                <select
                  value={book.assignedToName}
                  onChange={async (e) => {
                    await updateBookFields(book.id, { assignedToName: e.target.value });
                    await onRefresh();
                  }}
                  className="px-2.5 py-1.5 text-xs border border-[#D4D0C5] rounded-md bg-white text-[#0F2B4C]"
                  title="Assign team reviewer"
                  aria-label="Assign team reviewer"
                >
                  {Array.from(
                    new Set([
                      ...CORE_TEAM_ROSTER.map((c) => c.displayName),
                      ...team.filter((m) => m.status !== 'Suspended').map((m) => m.displayName),
                      book.assignedToName,
                    ].filter(Boolean))
                  ).map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>

                <button
                  onClick={() => handleExportZip(book)}
                  disabled={busyId === book.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#D4D0C5] rounded-md text-[#0F2B4C] hover:border-[#0F2B4C] disabled:opacity-50"
                  title="Export BUILD Project archive"
                >
                  <FolderArchive className="w-3.5 h-3.5" />
                  <span>BUILD</span>
                </button>

                <button
                  onClick={() => handleExportPdf(book)}
                  disabled={busyId === book.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#D4D0C5] rounded-md text-[#0F2B4C] hover:border-[#0F2B4C] disabled:opacity-50"
                  title="Export PDF preserving original equations and templates with approved errata addendum"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>

                <button
                  onClick={() => onOpenBook(book)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66]"
                >
                  <span>Open Workbench</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>

                <button
                  onClick={() => setPendingDelete(book)}
                  className="p-1.5 text-[#991B1B] hover:bg-[#FEE2E2] rounded-md"
                  title="Delete project"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Custom delete confirmation dialog */}
      {pendingDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2B4C]/40 p-4">
          <div className="bg-white border border-[#E3E0D7] rounded-lg p-6 max-w-md w-full">
            <h3 className="font-editorial text-xl font-semibold text-[#0F2B4C] mb-2">Delete BUILD project?</h3>
            <p className="text-sm text-[#5C6675] mb-6">
              This removes <strong>{pendingDelete.title}</strong> and its Firestore pages and inspection findings. This action cannot be undone.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setPendingDelete(null)}
                className="px-4 py-2 text-xs font-semibold border border-[#D4D0C5] rounded-md text-[#334155]"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                className="px-4 py-2 text-xs font-semibold bg-[#B91C1C] text-white rounded-md hover:bg-[#991B1B]"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
