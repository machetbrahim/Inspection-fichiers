import React, { useState } from 'react';
import { Check, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { Book, Market, SvgOverlayLabel, VisualAsset } from '../types';
import { SvgLabelOverlay } from './SvgLabelOverlay';
import { createVisualAsset, updateBookPage } from '../lib/studioStore';
import { authFetch } from '../lib/api';

interface Props {
  userId: string;
  activeBook: Book | null;
  targetPageNumber: number;
  onSaved: () => Promise<void>;
}

const STYLES = [
  'Photorealistic 3D Scientific Illustration',
  'Scientific Cross-Sectional Diagram',
  'Educational Infographic (Clean Vector Base)',
  'Laboratory Equipment Illustration',
  'Molecular Structure & Lattice Rendering',
  'Biological Anatomy Cutaway',
  'Physics Experimental Setup',
  'Process / Comparison Illustration',
];

export const ImageStudioView: React.FC<Props> = ({
  userId,
  activeBook,
  targetPageNumber,
  onSaved,
}) => {
  const [concept, setConcept] = useState(
    'Cross-section of a plant chloroplast showing thylakoid stacks and light-dependent reaction stages'
  );
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState(activeBook?.subject || 'Biology');
  const [gradeLevel, setGradeLevel] = useState(activeBook?.gradeLevel || 'Grades 9–12');
  const [market, setMarket] = useState<Market>(activeBook?.market || 'USA');
  const [visualStyle, setVisualStyle] = useState(STYLES[0]);
  const [model, setModel] = useState<'gemini-3-pro-image' | 'gemini-nano-banana-3' | 'gemini-3.1-flash-lite-image'>('gemini-3-pro-image');
  const [prompt, setPrompt] = useState('');
  const [svgLabels, setSvgLabels] = useState<SvgOverlayLabel[]>([]);
  const [versions, setVersions] = useState<{ imageUrl: string; modelUsed: string; version: number }[]>([]);
  const [activeVersionIdx, setActiveVersionIdx] = useState(0);

  const [promptBusy, setPromptBusy] = useState(false);
  const [genBusy, setGenBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleGeneratePrompt = async () => {
    setPromptBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await authFetch('/api/images/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ concept, subject, gradeLevel, market, visualStyle }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate prompt.');
      setTitle(data.title || concept.slice(0, 80));
      setPrompt(data.prompt || '');
      if (Array.isArray(data.svgOverlayLabels)) {
        setSvgLabels(
          data.svgOverlayLabels.slice(0, 10).map((l: { label: string; x: number; y: number; targetX: number; targetY: number }, i: number) => ({
            id: `lbl_${Date.now()}_${i}`,
            label: String(l.label || 'Label'),
            x: Number(l.x ?? 20),
            y: Number(l.y ?? 20 + i * 16),
            targetX: Number(l.targetX ?? 50),
            targetY: Number(l.targetY ?? 50),
          }))
        );
      }
      setSuccessMsg('Detailed textbook illustration prompt and SVG label anchors generated via Gemini.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Prompt generation failed.');
    } finally {
      setPromptBusy(false);
    }
  };

  const handleGenerateImage = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Generate or write an illustration prompt first.');
      return;
    }
    setGenBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await authFetch('/api/images/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, model, aspectRatio: '4:3', imageSize: '1K' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Image generation failed.');
      const next = [...versions, { imageUrl: data.imageUrl, modelUsed: data.modelUsed, version: versions.length + 1 }];
      setVersions(next);
      setActiveVersionIdx(next.length - 1);
      setSuccessMsg(`Generated Version ${next.length} using ${data.modelUsed}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Image service returned an error.');
    } finally {
      setGenBusy(false);
    }
  };

  const handleSaveToLibrary = async (approvalStatus: VisualAsset['approvalStatus'], attachToBook: boolean) => {
    const activeVersion = versions[activeVersionIdx];
    if (!activeVersion) {
      setErrorMsg('Generate an illustration before saving to the Visual Library.');
      return;
    }
    setSaveBusy(true);
    setErrorMsg(null);
    try {
      await createVisualAsset(userId, {
        bookId: activeBook?.id || '',
        bookTitle: activeBook?.title || '',
        pageNumber: activeBook ? targetPageNumber : 0,
        title: (title || concept).slice(0, 180),
        concept: concept.slice(0, 290),
        subject,
        gradeLevel,
        market,
        visualStyle,
        prompt,
        modelUsed: activeVersion.modelUsed,
        imageUrl: activeVersion.imageUrl,
        approvalStatus,
        versionNumber: activeVersion.version,
        svgOverlayLabels: svgLabels,
      });

      if (attachToBook && activeBook) {
        await updateBookPage(activeBook.id, targetPageNumber, {
          appliedVisualUrl: activeVersion.imageUrl,
          appliedVisualTitle: title || concept.slice(0, 120),
          svgOverlayLabels: svgLabels,
        });
      }

      await onSaved();
      setSuccessMsg(
        attachToBook && activeBook
          ? `Saved as ${approvalStatus} and attached to ${activeBook.title} (p.${targetPageNumber}).`
          : `Saved to Visual Library with status: ${approvalStatus}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save illustration.');
    } finally {
      setSaveBusy(false);
    }
  };

  const activeVersion = versions[activeVersionIdx] || null;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-[#5C6675] mb-1">
          Phase 2 · Nano Banana Pro Visual Engine with Editable SVG Overlays
        </p>
        <h1 className="text-3xl font-editorial font-semibold text-[#0F2B4C] tracking-tight">
          Educational Image Studio
        </h1>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Controls & Prompt Architect */}
        <div className="xl:col-span-5 bg-white border border-[#E3E0D7] rounded-lg p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#5C6675] mb-1">Scientific Concept</label>
            <textarea
              rows={3}
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#D4D0C5] rounded-md"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#5C6675] mb-1">Subject</label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-[#D4D0C5] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5C6675] mb-1">Grade Level</label>
              <input
                type="text"
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-[#D4D0C5] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5C6675] mb-1">Target Market</label>
              <select
                value={market}
                onChange={(e) => setMarket(e.target.value as Market)}
                className="w-full px-3 py-1.5 text-sm border border-[#D4D0C5] rounded-md"
              >
                <option value="USA">USA (English labels)</option>
                <option value="Quebec">Québec (French labels)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5C6675] mb-1">Image Model</label>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value as typeof model)}
                className="w-full px-3 py-1.5 text-sm border border-[#D4D0C5] rounded-md"
              >
                <option value="gemini-3-pro-image">Nano Banana Pro</option>
                <option value="gemini-nano-banana-3">Nano Banana 3</option>
                <option value="gemini-3.1-flash-lite-image">Nano Banana Lite</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5C6675] mb-1">Visual Style</label>
            <select
              value={visualStyle}
              onChange={(e) => setVisualStyle(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-[#D4D0C5] rounded-md"
            >
              {STYLES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <button
            onClick={handleGeneratePrompt}
            disabled={promptBusy}
            className="w-full py-2 text-xs font-semibold bg-[#1D5FA7] text-white rounded-md hover:bg-[#174d89] disabled:opacity-50"
          >
            {promptBusy ? 'Crafting detailed prompt...' : 'Generate Detailed Prompt & SVG Callouts'}
          </button>

          <div>
            <label className="block text-xs font-medium text-[#5C6675] mb-1">
              Editable Image Prompt (No baked-in text or equations)
            </label>
            <textarea
              rows={6}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Click Generate Detailed Prompt above or write your own museum-grade scientific prompt..."
              className="w-full px-3 py-2 text-xs font-mono leading-relaxed border border-[#D4D0C5] rounded-md"
            />
          </div>

          <button
            onClick={handleGenerateImage}
            disabled={genBusy || !prompt.trim()}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${genBusy ? 'animate-spin' : ''}`} />
            <span>{genBusy ? 'Generating illustration...' : 'Generate Illustration'}</span>
          </button>

          <p className="text-[11px] text-[#5C6675] leading-relaxed">
            Prompt architect uses Gemini Helium. Image generation connects directly to {model} on the server and requires a billing-enabled API key in Settings &gt; Secrets.
          </p>
        </div>

        {/* Right: Preview Canvas + Editable SVG Labels */}
        <div className="xl:col-span-7 space-y-5">
          {errorMsg && (
            <div className="p-3.5 text-xs bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-md">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="p-3.5 text-xs bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-md">
              {successMsg}
            </div>
          )}

          <div className="bg-white border border-[#E3E0D7] rounded-lg p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-editorial text-lg font-semibold text-[#0F2B4C]">
                  {title || 'Illustration & SVG Overlay Canvas'}
                </h2>
                <p className="text-xs text-[#5C6675]">
                  {activeVersion
                    ? `Version ${activeVersion.version} · ${activeVersion.modelUsed}`
                    : 'Generate an image or inspect editable SVG labels below'}
                </p>
              </div>
              {versions.length > 1 && (
                <div className="flex items-center gap-1 p-1 bg-[#F0EEE8] rounded-md">
                  {versions.map((v, idx) => (
                    <button
                      key={v.imageUrl}
                      onClick={() => setActiveVersionIdx(idx)}
                      className={`px-2.5 py-1 text-xs font-medium rounded ${
                        idx === activeVersionIdx ? 'bg-white text-[#0F2B4C]' : 'text-[#5C6675]'
                      }`}
                    >
                      v{v.version}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="border border-[#E3E0D7] rounded-md overflow-hidden aspect-[4/3] bg-[#FAF9F6]">
              <SvgLabelOverlay
                imageUrl={activeVersion?.imageUrl || '/src/assets/images/sci_cell_cross_section_1798397186970.jpg'}
                alt={activeVersion ? title : 'Reference preview — generate a new image to replace'}
                labels={svgLabels}
                className="w-full h-full"
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleSaveToLibrary('Approved', false)}
                  disabled={saveBusy || !activeVersion}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] disabled:opacity-40"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Approve & Save to Library</span>
                </button>
                <button
                  onClick={() => handleSaveToLibrary('Draft', false)}
                  disabled={saveBusy || !activeVersion}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-[#D4D0C5] text-[#0F2B4C] rounded-md hover:border-[#0F2B4C] disabled:opacity-40"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Draft</span>
                </button>
              </div>
              {activeBook && (
                <button
                  onClick={() => handleSaveToLibrary('Approved', true)}
                  disabled={saveBusy || !activeVersion}
                  className="px-3.5 py-2 text-xs font-semibold text-[#1D5FA7] border border-[#1D5FA7] rounded-md hover:bg-[#1D5FA7]/5 disabled:opacity-40"
                >
                  Apply to {activeBook.title.slice(0, 22)} p.{targetPageNumber}
                </button>
              )}
            </div>
          </div>

          {/* Editable SVG callouts table */}
          <div className="bg-white border border-[#E3E0D7] rounded-lg p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold text-[#0F2B4C]">Editable SVG Callout Labels</h3>
                <p className="text-xs text-[#5C6675]">Vector text overlays ensure crisp equations and accurate terminology.</p>
              </div>
              <button
                onClick={() =>
                  setSvgLabels((prev) => [
                    ...prev.slice(0, 11),
                    { id: `lbl_${Date.now()}`, label: 'New Term', x: 18, y: 25, targetX: 50, targetY: 50 },
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#0F2B4C] border border-[#D4D0C5] rounded-md hover:bg-[#F3F1EC]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Label</span>
              </button>
            </div>

            {svgLabels.length === 0 ? (
              <p className="text-xs text-[#5C6675]">No overlay labels yet. Generate a prompt or add a custom vector label.</p>
            ) : (
              <div className="space-y-2">
                {svgLabels.map((lbl, idx) => (
                  <div key={lbl.id} className="grid grid-cols-12 gap-2 items-center text-xs">
                    <input
                      className="col-span-5 px-2 py-1 border border-[#D4D0C5] rounded"
                      value={lbl.label}
                      onChange={(e) => {
                        const copy = [...svgLabels];
                        copy[idx] = { ...lbl, label: e.target.value };
                        setSvgLabels(copy);
                      }}
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      className="col-span-2 px-2 py-1 border border-[#D4D0C5] rounded font-mono tabular-nums"
                      value={lbl.x}
                      title="Label X %"
                      onChange={(e) => {
                        const copy = [...svgLabels];
                        copy[idx] = { ...lbl, x: Number(e.target.value) };
                        setSvgLabels(copy);
                      }}
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      className="col-span-2 px-2 py-1 border border-[#D4D0C5] rounded font-mono tabular-nums"
                      value={lbl.y}
                      title="Label Y %"
                      onChange={(e) => {
                        const copy = [...svgLabels];
                        copy[idx] = { ...lbl, y: Number(e.target.value) };
                        setSvgLabels(copy);
                      }}
                    />
                    <button
                      onClick={() => setSvgLabels((prev) => prev.filter((item) => item.id !== lbl.id))}
                      className="col-span-3 inline-flex justify-end p-1 text-[#991B1B] hover:bg-[#FEE2E2] rounded"
                      title="Remove label"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
