import React, { useRef, useState } from 'react';
import { FileText, Upload, ArrowRight } from 'lucide-react';
import { Book, BookLanguage, CORE_TEAM_ROSTER, DRIVE_FOLDERS, Market, PageFormat, TeamMember } from '../types';
import { extractAllPagesMetadata, loadPdfDocument } from '../lib/pdfTools';
import { createBookProject } from '../lib/studioStore';
import { authFetch } from '../lib/api';

interface Props {
  userId: string;
  actorName: string;
  team: TeamMember[];
  onBookCreated: (book: Book, startInspection: boolean) => void;
}

const US_STANDARDS = ['Common Core', 'NGSS', 'US Letter (8.5×11 in)', 'Teachers Pay Teachers Ready'];
const QC_STANDARDS = ['PFEQ Québec', 'Secondaire / Primaire QC', 'Format A4'];

export const NewInspectionView: React.FC<Props> = ({ userId, actorName, team, onBookCreated }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [market, setMarket] = useState<Market>('USA');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [author, setAuthor] = useState('BM Academy');
  const [subject, setSubject] = useState('Science');
  const [gradeLevel, setGradeLevel] = useState('Grade 8');
  const [selectedStandards, setSelectedStandards] = useState<string[]>(['Common Core', 'NGSS']);
  const [assignedToName, setAssignedToName] = useState('Taziri');

  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const language: BookLanguage = market === 'USA' ? 'en-US' : 'fr-CA';
  const pageFormat: PageFormat = market === 'USA' ? 'US_LETTER' : 'A4';
  const availableStandards = market === 'USA' ? US_STANDARDS : QC_STANDARDS;

  const switchMarket = (next: Market) => {
    setMarket(next);
    setSelectedStandards(next === 'USA' ? ['Common Core', 'NGSS'] : ['PFEQ Québec']);
    if (next === 'Quebec' && gradeLevel === 'Grade 8') setGradeLevel('3e secondaire');
    if (next === 'USA' && gradeLevel === '3e secondaire') setGradeLevel('Grade 8');
  };

  const toggleStandard = (std: string) => {
    setSelectedStandards((prev) =>
      prev.includes(std) ? prev.filter((s) => s !== std) : [...prev, std]
    );
  };

  const handleFilePicked = (file: File | undefined) => {
    if (!file) return;
    setErrorMessage(null);
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMessage('Please select a valid PDF file (.pdf).');
      return;
    }
    setPendingFile(file);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').slice(0, 140));
    }
  };

  const createProjectFromServerPdf = async (
    uploadData: {
      pdfFileId: string;
      originalFileName: string;
      pageCount: number;
      pageWidthPt: number;
      pageHeightPt: number;
      pdfUrl: string;
    },
    startInspection: boolean,
    titleOverride?: string
  ) => {
    setStatusMessage('Extracting text, fonts, and page dimensions...');
    const pdfDoc = await loadPdfDocument(uploadData.pdfUrl);
    const pagesMeta = await extractAllPagesMetadata(pdfDoc, (current, total) => {
      setProgress({ current, total });
    });

    setStatusMessage('Saving editable BUILD project to Firestore...');
    const finalTitle = (titleOverride || title.trim() || uploadData.originalFileName.replace(/\.pdf$/i, '')).slice(0, 200);
    const book = await createBookProject(
      userId,
      actorName,
      {
        title: finalTitle,
        subtitle: subtitle.trim(),
        author: author.trim() || 'BM Academy',
        subject,
        gradeLevel,
        market,
        language,
        pageFormat,
        standards: selectedStandards,
        workflowState: startInspection ? 'WAITING_FOR_INSPECTION' : 'UPLOADED',
        pageCount: pagesMeta.length || uploadData.pageCount,
        inspectedPageCount: 0,
        totalFindings: 0,
        confirmedErrors: 0,
        pdfFileId: uploadData.pdfFileId,
        originalFileName: uploadData.originalFileName,
        pageWidthPt: uploadData.pageWidthPt,
        pageHeightPt: uploadData.pageHeightPt,
        templateStyle: 'lesson',
        assignedToName,
        driveFolder: DRIVE_FOLDERS[0],
      },
      pagesMeta
    );

    setBusy(false);
    setProgress(null);
    setStatusMessage(null);
    onBookCreated(book, startInspection);
  };

  const handleUploadSubmit = async (startInspection: boolean) => {
    if (!pendingFile) {
      setErrorMessage('Please drop or select a PDF textbook file first, or use the Sample Textbook PDF generator below.');
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage('Uploading PDF to server storage...');
    try {
      const formData = new FormData();
      formData.append('file', pendingFile);
      const res = await authFetch('/api/pdf/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'PDF upload failed.');
      await createProjectFromServerPdf(data, startInspection);
    } catch (err) {
      setBusy(false);
      setProgress(null);
      setStatusMessage(null);
      setErrorMessage(err instanceof Error ? err.message : 'Could not import PDF.');
    }
  };

  const handleCreateSample = async () => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage('Generating sample 2-page textbook PDF with intentional errors...');
    try {
      const res = await authFetch('/api/pdf/create-sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ market }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sample creation failed.');
      const sampleTitle =
        market === 'USA'
          ? "Grade 8 Physical & Life Science — Draft Unit 4"
          : "Sciences 3e secondaire — Unité 4 (Brouillon)";
      await createProjectFromServerPdf(data, true, sampleTitle);
    } catch (err) {
      setBusy(false);
      setProgress(null);
      setStatusMessage(null);
      setErrorMessage(err instanceof Error ? err.message : 'Sample PDF failed.');
    }
  };

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <p className="text-xs text-[#5C6675] mb-1">Phase 1 · PDF Ingestion & BUILD Project Initialization</p>
        <h1 className="text-3xl font-editorial font-semibold text-[#0F2B4C] tracking-tight">
          New PDF Inspection
        </h1>
      </div>

      {/* Market Selector (strict separation) */}
      <div className="bg-white border border-[#E3E0D7] rounded-lg p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-semibold text-[#0F2B4C]">1. Target Commercial Market</h2>
            <p className="text-xs text-[#5C6675] mt-0.5">
              American English standards and Québec French standards are kept strictly isolated per book.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#F0EEE8] rounded-md">
            <button
              type="button"
              onClick={() => switchMarket('USA')}
              className={`px-4 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                market === 'USA' ? 'bg-[#0F2B4C] text-white' : 'text-[#334155] hover:text-[#0F2B4C]'
              }`}
            >
              United States (en-US · US Letter)
            </button>
            <button
              type="button"
              onClick={() => switchMarket('Quebec')}
              className={`px-4 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                market === 'Quebec' ? 'bg-[#0F2B4C] text-white' : 'text-[#334155] hover:text-[#0F2B4C]'
              }`}
            >
              Québec, Canada (fr-CA · A4)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {availableStandards.map((std) => {
            const active = selectedStandards.includes(std);
            return (
              <button
                key={std}
                type="button"
                onClick={() => toggleStandard(std)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  active
                    ? 'bg-[#1D5FA7]/10 border-[#1D5FA7] text-[#0F2B4C]'
                    : 'bg-white border-[#E3E0D7] text-[#5C6675] hover:border-[#0F2B4C]'
                }`}
              >
                {std}
              </button>
            );
          })}
        </div>
      </div>

      {/* PDF Dropzone */}
      <div className="bg-white border border-[#E3E0D7] rounded-lg p-6">
        <h2 className="text-base font-semibold text-[#0F2B4C] mb-4">2. Upload Educational PDF</h2>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFilePicked(e.dataTransfer.files?.[0]);
          }}
          onClick={() => inputRef.current?.click()}
          className={`border-2 border-dashed rounded-lg p-10 text-center cursor-pointer transition-colors ${
            dragging
              ? 'border-[#1D5FA7] bg-[#1D5FA7]/5'
              : 'border-[#D4D0C5] hover:border-[#0F2B4C] bg-[#FAF9F6]'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => handleFilePicked(e.target.files?.[0])}
          />
          {pendingFile ? (
            <div className="flex flex-col items-center">
              <FileText className="w-8 h-8 text-[#0F2B4C] mb-2" />
              <p className="text-sm font-semibold text-[#0F2B4C]">{pendingFile.name}</p>
              <p className="text-xs text-[#5C6675] mt-1 font-mono tabular-nums">
                {(pendingFile.size / (1024 * 1024)).toFixed(2)} MB · Click to replace
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center">
              <Upload className="w-8 h-8 text-[#5C6675] mb-3" />
              <p className="text-sm font-semibold text-[#0F2B4C]">Drag and drop your textbook PDF here</p>
              <p className="text-xs text-[#5C6675] mt-1">
                Original file is preserved intact · Max 45 MB · Multi-page text, fonts, and images extracted
              </p>
            </div>
          )}
        </div>

        {/* Metadata fields */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-6">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-[#5C6675] mb-1">Book Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={market === 'USA' ? 'e.g., Grade 8 Physical Science' : 'ex., Sciences 3e secondaire'}
              className="w-full px-3 py-2 text-sm bg-white border border-[#D4D0C5] rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5C6675] mb-1">Author / Publisher</label>
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#D4D0C5] rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5C6675] mb-1">Subject</label>
            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#D4D0C5] rounded-md"
            >
              <option value="Science">Science</option>
              <option value="Physics">Physics</option>
              <option value="Chemistry">Chemistry</option>
              <option value="Biology">Biology</option>
              <option value="Mathematics">Mathematics</option>
              <option value="Earth Science">Earth Science</option>
              <option value="Language Arts">Language Arts</option>
              <option value="History & Social Studies">History & Social Studies</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5C6675] mb-1">Grade Level</label>
            <input
              type="text"
              value={gradeLevel}
              onChange={(e) => setGradeLevel(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#D4D0C5] rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5C6675] mb-1">Assign Team Reviewer</label>
            <select
              value={assignedToName}
              onChange={(e) => setAssignedToName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#D4D0C5] rounded-md"
            >
              {Array.from(
                new Map(
                  [
                    ...CORE_TEAM_ROSTER.map((c) => ({ displayName: c.displayName, role: c.role })),
                    ...team
                      .filter((m) => m.status !== 'Suspended')
                      .map((m) => ({ displayName: m.displayName, role: m.role })),
                  ].map((item) => [item.displayName.toLowerCase(), item])
                ).values()
              ).map((member) => (
                <option key={member.displayName} value={member.displayName}>
                  {member.displayName} ({member.role})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4">
          <label className="block text-xs font-medium text-[#5C6675] mb-1">Subtitle / Edition Notes (optional)</label>
          <input
            type="text"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="e.g., First Edition · Teacher & Student Print Edition"
            className="w-full px-3 py-2 text-sm bg-white border border-[#D4D0C5] rounded-md"
          />
        </div>

        {errorMessage && (
          <p className="mt-4 text-sm text-[#B91C1C] bg-[#FEE2E2]/60 border border-[#FCA5A5] rounded-md px-4 py-2.5">
            {errorMessage}
          </p>
        )}

        {busy && (
          <div className="mt-5 p-4 bg-[#F8F7F4] border border-[#E3E0D7] rounded-md">
            <div className="flex items-center justify-between text-xs font-medium text-[#0F2B4C] mb-2">
              <span>{statusMessage || 'Processing...'}</span>
              {progress && (
                <span className="font-mono tabular-nums">
                  {progress.current} / {progress.total} pages
                </span>
              )}
            </div>
            <div className="h-1.5 bg-[#E3E0D7] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#1D5FA7] transition-all duration-200"
                style={{ width: progress ? `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%` : '35%' }}
              />
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 pt-5 border-t border-[#EFECE5]">
          <button
            type="button"
            disabled={busy}
            onClick={handleCreateSample}
            className="text-xs font-semibold text-[#1D5FA7] hover:underline disabled:opacity-50"
          >
            Test with a generated 2-page sample {market === 'USA' ? 'USA' : 'Québec'} science PDF
          </button>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={busy || !pendingFile}
              onClick={() => handleUploadSubmit(false)}
              className="px-4 py-2 text-xs font-semibold bg-white border border-[#D4D0C5] text-[#0F2B4C] rounded-md hover:border-[#0F2B4C] disabled:opacity-50 whitespace-nowrap"
            >
              Save BUILD Project
            </button>
            <button
              type="button"
              disabled={busy || !pendingFile}
              onClick={() => handleUploadSubmit(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] disabled:opacity-50 whitespace-nowrap"
            >
              <span>Create & Inspect Pages</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
