import React, { useState } from 'react';
import { Check, Search, Trash2 } from 'lucide-react';
import { Book, BUILTIN_LIBRARY_PREVIEWS, VisualAsset } from '../types';
import { SvgLabelOverlay } from './SvgLabelOverlay';
import { deleteVisualAsset, updateBookPage, updateVisualAsset } from '../lib/studioStore';

interface Props {
  visualLibrary: VisualAsset[];
  activeBook: Book | null;
  onRefresh: () => Promise<void>;
  onOpenImageStudio: () => void;
}

export const VisualLibraryView: React.FC<Props> = ({
  visualLibrary,
  activeBook,
  onRefresh,
  onOpenImageStudio,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Approved' | 'Draft' | 'Reference'>('All');
  const [notice, setNotice] = useState<string | null>(null);

  const combined = [
    ...visualLibrary.map((v) => ({ ...v, isBuiltin: false })),
    ...BUILTIN_LIBRARY_PREVIEWS.map((b) => ({
      id: b.id,
      ownerId: 'studio',
      bookId: '',
      bookTitle: 'BM Academy Reference Collection',
      pageNumber: 0,
      title: b.title,
      concept: b.concept,
      subject: b.subject,
      gradeLevel: b.gradeLevel,
      market: b.market,
      visualStyle: b.visualStyle,
      prompt: b.prompt,
      modelUsed: b.modelUsed,
      imageUrl: b.imageUrl,
      approvalStatus: 'Approved' as const,
      versionNumber: 1,
      svgOverlayLabels: b.svgOverlayLabels,
      isBuiltin: true,
    })),
  ];

  const filtered = combined.filter((item) => {
    if (statusFilter === 'Reference' && !item.isBuiltin) return false;
    if ((statusFilter === 'Approved' || statusFilter === 'Draft') && item.approvalStatus !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        item.subject.toLowerCase().includes(q) ||
        item.concept.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleAttach = async (item: typeof combined[number]) => {
    if (!activeBook) {
      setNotice('Select an active textbook from My Books first to attach this visual to page 1.');
      return;
    }
    await updateBookPage(activeBook.id, 1, {
      appliedVisualUrl: item.imageUrl,
      appliedVisualTitle: item.title,
      svgOverlayLabels: item.svgOverlayLabels,
    });
    setNotice(`Attached "${item.title}" to ${activeBook.title} (Page 1).`);
    setTimeout(() => setNotice(null), 3500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#5C6675] mb-1">Approved Educational Illustrations & Vector Overlay Assets</p>
          <h1 className="text-3xl font-editorial font-semibold text-[#0F2B4C] tracking-tight">
            Visual Library
          </h1>
        </div>
        <button
          onClick={onOpenImageStudio}
          className="px-4 py-2 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] whitespace-nowrap"
        >
          Open Image Studio
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E3E0D7] rounded-lg p-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-[#7A828F] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search illustrations by subject or concept..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-[#D4D0C5] rounded-md"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#F0EEE8] rounded-md">
          {(['All', 'Approved', 'Draft', 'Reference'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1 text-xs font-semibold rounded ${
                statusFilter === tab ? 'bg-white text-[#0F2B4C]' : 'text-[#5C6675]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 text-xs bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-md">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {filtered.map((item) => (
          <article key={item.id} className="bg-white border border-[#E3E0D7] rounded-lg overflow-hidden flex flex-col">
            <div className="aspect-[4/3] border-b border-[#EFECE5] bg-white">
              <SvgLabelOverlay
                imageUrl={item.imageUrl}
                alt={item.title}
                labels={item.svgOverlayLabels}
                className="w-full h-full"
              />
            </div>
            <div className="p-4 flex-1 flex flex-col">
              <p className="text-[11px] text-[#5C6675] mb-1">
                {item.subject} · {item.gradeLevel} · {item.market} · v{item.versionNumber}
              </p>
              <h2 className="font-editorial text-base font-semibold text-[#0F2B4C] mb-1.5">{item.title}</h2>
              <p className="text-xs text-[#5C6675] line-clamp-2 mb-3 flex-1">{item.prompt}</p>
              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EFECE5]">
                <span className="text-[11px] font-medium text-[#1D5FA7]">
                  {item.isBuiltin ? 'Studio Reference' : item.approvalStatus}
                </span>
                <div className="flex items-center gap-1.5">
                  {!item.isBuiltin && item.approvalStatus !== 'Approved' && (
                    <button
                      onClick={async () => {
                        await updateVisualAsset(item.id, { approvalStatus: 'Approved' });
                        await onRefresh();
                      }}
                      className="p-1.5 text-[#166534] hover:bg-[#F0FDF4] rounded"
                      title="Approve"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    onClick={() => handleAttach(item)}
                    className="px-2.5 py-1 text-[11px] font-semibold bg-[#0F2B4C] text-white rounded hover:bg-[#173B66]"
                  >
                    Use on Book
                  </button>
                  {!item.isBuiltin && (
                    <button
                      onClick={async () => {
                        await deleteVisualAsset(item.id);
                        await onRefresh();
                      }}
                      className="p-1.5 text-[#991B1B] hover:bg-[#FEE2E2] rounded"
                      title="Delete visual"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
