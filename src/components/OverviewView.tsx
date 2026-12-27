import React from 'react';
import { ArrowRight, FilePlus2, Image as ImageIcon } from 'lucide-react';
import { Book, Finding, NavSection, VisualAsset, WORKFLOW_STATES } from '../types';

interface Props {
  books: Book[];
  allFindingsCount: number;
  confirmedErrorsCount: number;
  visualAssets: VisualAsset[];
  unreadNotifications: number;
  onNavigate: (section: NavSection) => void;
  onOpenBook: (book: Book) => void;
  recentFindings: Finding[];
}

export const OverviewView: React.FC<Props> = ({
  books,
  allFindingsCount,
  confirmedErrorsCount,
  visualAssets,
  unreadNotifications,
  onNavigate,
  onOpenBook,
}) => {
  const totalPages = books.reduce((sum, b) => sum + (b.pageCount || 0), 0);
  const inspectedPages = books.reduce((sum, b) => sum + (b.inspectedPageCount || 0), 0);
  const usaCount = books.filter((b) => b.market === 'USA').length;
  const qcCount = books.filter((b) => b.market === 'Quebec').length;
  const approvedVisuals = visualAssets.filter((v) => v.approvalStatus === 'Approved').length;

  const stateCounts = WORKFLOW_STATES.map((s) => ({
    ...s,
    count: books.filter((b) => b.workflowState === s.id).length,
  })).filter((s) => s.count > 0);

  return (
    <div className="space-y-8">
      {/* Studio intro row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#5C6675] mb-1">
            USA Primary Market · Québec French Secondary Market
          </p>
          <h1 className="text-3xl font-editorial font-semibold text-[#0F2B4C] tracking-tight">
            Publishing Studio Overview
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate('image-studio')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-white border border-[#E3E0D7] text-[#0F2B4C] rounded-md hover:border-[#0F2B4C] transition-colors whitespace-nowrap shrink-0"
          >
            <ImageIcon className="w-4 h-4" />
            <span>Image Studio</span>
          </button>
          <button
            onClick={() => onNavigate('new-inspection')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] transition-colors whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>New PDF Inspection</span>
          </button>
        </div>
      </div>

      {/* Real Database KPI Strip (single-elevation flat hairline grid) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#E3E0D7] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[#E3E0D7]">
        <div className="p-5">
          <p className="text-xs text-[#5C6675] mb-2">Textbook Projects</p>
          <p className="font-mono text-3xl font-semibold text-[#0F2B4C] tabular-nums">{books.length}</p>
          <p className="text-xs text-[#5C6675] mt-2 tabular-nums">
            {usaCount} USA · {qcCount} Québec
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#5C6675] mb-2">Pages Inspected</p>
          <p className="font-mono text-3xl font-semibold text-[#0F2B4C] tabular-nums">
            {inspectedPages}
            <span className="text-base font-normal text-[#7A828F]"> / {totalPages}</span>
          </p>
          <p className="text-xs text-[#5C6675] mt-2 tabular-nums">
            {totalPages > 0 ? Math.round((inspectedPages / totalPages) * 100) : 0}% completion
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#5C6675] mb-2">Findings Recorded</p>
          <p className="font-mono text-3xl font-semibold text-[#0F2B4C] tabular-nums">{allFindingsCount}</p>
          <p className="text-xs text-[#B45309] mt-2 tabular-nums">
            {confirmedErrorsCount} confirmed errors
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#5C6675] mb-2">Visual Library</p>
          <p className="font-mono text-3xl font-semibold text-[#0F2B4C] tabular-nums">{approvedVisuals}</p>
          <p className="text-xs text-[#5C6675] mt-2 tabular-nums">
            {visualAssets.length} saved · {unreadNotifications} unread alerts
          </p>
        </div>
      </div>

      {/* Main Split: Active Books Table + Workflow Summary */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 bg-white border border-[#E3E0D7] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3E0D7] flex items-center justify-between">
            <h2 className="text-lg font-editorial font-semibold text-[#0F2B4C]">Active BUILD Projects</h2>
            <button
              onClick={() => onNavigate('my-books')}
              className="text-xs font-semibold text-[#1D5FA7] hover:underline whitespace-nowrap"
            >
              View all books
            </button>
          </div>

          {books.length === 0 ? (
            <div className="p-10 text-center">
              <p className="font-editorial text-lg text-[#0F2B4C] mb-2">No textbooks imported yet</p>
              <p className="text-sm text-[#5C6675] max-w-md mx-auto mb-5">
                Upload a school textbook PDF or generate a sample Grade 8 Science draft to run Gemini Vision inspection and build your first editable project.
              </p>
              <button
                onClick={() => onNavigate('new-inspection')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] transition-colors"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>Start First Inspection</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E3E0D7] bg-[#FAF9F6] text-left text-xs text-[#5C6675]">
                    <th className="py-3 px-5 font-medium">Textbook</th>
                    <th className="py-3 px-3 font-medium">Market</th>
                    <th className="py-3 px-3 font-medium">Stage</th>
                    <th className="py-3 px-3 font-medium text-right">Pages</th>
                    <th className="py-3 px-3 font-medium text-right">Findings</th>
                    <th className="py-3 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE5]">
                  {books.slice(0, 8).map((book) => (
                    <tr key={book.id} className="hover:bg-[#FAF9F6] transition-colors">
                      <td className="py-3 px-5">
                        <p className="font-semibold text-[#0F2B4C]">{book.title}</p>
                        <p className="text-xs text-[#5C6675]">
                          {book.subject} · {book.gradeLevel} · {book.pageFormat === 'US_LETTER' ? 'US Letter' : 'A4'}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-xs text-[#334155]">
                        {book.market === 'USA' ? 'United States' : 'Québec (FR)'}
                      </td>
                      <td className="py-3 px-3 text-xs text-[#1D5FA7] font-medium">
                        {WORKFLOW_STATES.find((s) => s.id === book.workflowState)?.label || book.workflowState}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-[#334155]">
                        {book.inspectedPageCount}/{book.pageCount}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-[#0F2B4C]">
                        {book.totalFindings}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <button
                          onClick={() => onOpenBook(book)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F2B4C] hover:text-[#1D5FA7] whitespace-nowrap"
                        >
                          <span>Open</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Pipeline Distribution & Editorial Standards */}
        <div className="xl:col-span-4 space-y-6">
          <div className="bg-white border border-[#E3E0D7] rounded-lg p-5">
            <h2 className="text-lg font-editorial font-semibold text-[#0F2B4C] mb-4">Publishing Pipeline</h2>
            {stateCounts.length === 0 ? (
              <p className="text-sm text-[#5C6675]">Workflow counts appear here as books move from upload through final approval.</p>
            ) : (
              <div className="space-y-3">
                {stateCounts.map((s) => {
                  const pct = Math.max(6, Math.round((s.count / Math.max(1, books.length)) * 100));
                  return (
                    <div key={s.id}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-[#334155] font-medium">{s.label}</span>
                        <span className="font-mono tabular-nums text-[#0F2B4C]">{s.count}</span>
                      </div>
                      <div className="h-1.5 w-full bg-[#EFECE5] rounded-full overflow-hidden">
                        <div className="h-full bg-[#0F2B4C] rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E3E0D7] rounded-lg p-5">
            <h2 className="text-lg font-editorial font-semibold text-[#0F2B4C] mb-3">Market Standards</h2>
            <div className="space-y-3 text-sm">
              <div className="pb-3 border-b border-[#EFECE5]">
                <p className="font-semibold text-[#0F2B4C]">United States (Primary)</p>
                <p className="text-xs text-[#5C6675] mt-0.5 leading-relaxed">
                  American English · K–12 · Common Core & NGSS · US Letter (8.5 × 11 in) · Print & TPT ready
                </p>
              </div>
              <div>
                <p className="font-semibold text-[#0F2B4C]">Québec, Canada (Secondary)</p>
                <p className="text-xs text-[#5C6675] mt-0.5 leading-relaxed">
                  Québec French · PFEQ curriculum · A4 format · Strictly segregated from US standards
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
