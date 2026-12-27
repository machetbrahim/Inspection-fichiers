import React, { useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { loadPdfDocument, renderPdfPageToDataUrl } from '../lib/pdfTools';
import { Finding } from '../types';

interface Props {
  pdfFileId: string;
  pageNumber: number;
  zoom: number;
  findings: Finding[];
  highlightedFindingId: string | null;
  onSelectFinding?: (finding: Finding) => void;
}

export const PdfPageCanvas: React.FC<Props> = ({
  pdfFileId,
  pageNumber,
  zoom,
  findings,
  highlightedFindingId,
  onSelectFinding,
}) => {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [imgSrc, setImgSrc] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setPdfDoc(null);

    if (!pdfFileId) {
      setError('No original PDF file linked to this project.');
      setLoading(false);
      return;
    }

    loadPdfDocument(`/api/pdf/${pdfFileId}.pdf`)
      .then((doc) => {
        if (active) setPdfDoc(doc);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load original PDF from server.');
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [pdfFileId]);

  useEffect(() => {
    if (!pdfDoc) return;
    let active = true;
    setLoading(true);
    setError(null);

    const safePage = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
    renderPdfPageToDataUrl(pdfDoc, safePage, 1.4, 'image/png')
      .then(({ dataUrl }) => {
        if (active) {
          setImgSrc(dataUrl);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not render page.');
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [pdfDoc, pageNumber]);

  const pageFindings = findings.filter((f) => f.pageNumber === pageNumber);

  return (
    <div className="w-full h-full overflow-auto flex items-start justify-center p-4 bg-[#EAE7DF]/70 rounded-md">
      {loading ? (
        <div className="w-full max-w-[440px] aspect-[8.5/11] bg-white border border-[#E3E0D7] rounded flex items-center justify-center text-sm text-[#5C6675]">
          Rendering page {pageNumber}...
        </div>
      ) : error ? (
        <div className="w-full max-w-[440px] p-6 bg-white border border-[#E3E0D7] rounded text-sm text-[#B45309]">
          <p className="font-semibold text-[#0F2B4C] mb-1">Original PDF unavailable</p>
          <p>{error}</p>
        </div>
      ) : (
        <div
          className="relative bg-white border border-[#D4D0C5] shadow-sm transition-transform origin-top"
          style={{ width: `${Math.round(100 * zoom)}%`, maxWidth: `${Math.round(680 * zoom)}px` }}
        >
          <img
            src={imgSrc}
            alt={`Original PDF page ${pageNumber}`}
            referrerPolicy="no-referrer"
            className="w-full h-auto block select-none"
          />

          {/* Finding bounding-box highlights */}
          {pageFindings.map((f) => {
            const isHighlighted = f.id === highlightedFindingId;
            const color =
              f.severity === 'Critical' || f.severity === 'High'
                ? 'border-[#DC2626] bg-[#DC2626]/10'
                : f.category === 'Language'
                ? 'border-[#1D5FA7] bg-[#1D5FA7]/10'
                : 'border-[#D97706] bg-[#D97706]/10';
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onSelectFinding?.(f)}
                title={`${f.classification}: ${f.title}`}
                className={`absolute border-2 rounded-sm transition-opacity ${color} ${
                  isHighlighted ? 'opacity-100 ring-2 ring-[#0F2B4C] ring-offset-1 z-20' : 'opacity-65 hover:opacity-100 z-10'
                }`}
                style={{
                  left: `${f.bboxX}%`,
                  top: `${f.bboxY}%`,
                  width: `${Math.max(4, f.bboxW)}%`,
                  height: `${Math.max(3, f.bboxH)}%`,
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};
