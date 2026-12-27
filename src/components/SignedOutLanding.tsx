import React from 'react';
import { BookOpen, CheckCircle2, Layers, Sparkles } from 'lucide-react';

interface Props {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export const SignedOutLanding: React.FC<Props> = ({ onSignIn, isSigningIn, notice }) => {
  return (
    <div className="min-h-screen bg-[#F8F7F4] text-[#182230] flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="w-full max-w-[1280px] mx-auto px-6 lg:px-10 h-16 flex items-center justify-between gap-8 border-b border-[#E3E0D7]">
        <a href="#top" className="text-lg font-editorial font-semibold tracking-tight text-[#0F2B4C] whitespace-nowrap shrink-0">
          BM ACADEMY
        </a>
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5C6675]">
          <a href="#capabilities" className="hover:text-[#0F2B4C] transition-colors whitespace-nowrap shrink-0">Inspection</a>
          <a href="#markets" className="hover:text-[#0F2B4C] transition-colors whitespace-nowrap shrink-0">USA & Québec</a>
          <a href="#deliverables" className="hover:text-[#0F2B4C] transition-colors whitespace-nowrap shrink-0">Deliverables</a>
        </nav>
        <button
          onClick={onSignIn}
          disabled={isSigningIn}
          className="px-4 py-2 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          {isSigningIn ? 'Signing in...' : 'Open Studio'}
        </button>
      </header>

      {/* Main editorial hero split */}
      <main id="top" className="flex-1 w-full max-w-[1280px] mx-auto px-6 lg:px-10 py-14 lg:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium text-[#5C6675] mb-4">
              AI Textbook Studio · USA K–12 & Québec PFEQ
            </p>
            <h1 className="text-4xl lg:text-5xl font-editorial font-semibold leading-[1.1] tracking-tight text-[#0F2B4C] mb-6">
              Inspect, correct, and publish school textbooks built for print.
            </h1>
            <p className="text-base text-[#4A5568] leading-relaxed max-w-xl mb-8">
              Upload real educational PDFs for page-by-page Gemini Vision auditing. Review scientific, mathematical, linguistic, and layout findings, generate labeled 3D textbook illustrations, and export both a final print-ready PDF and an editable BUILD project.
            </p>

            <div className="flex flex-wrap items-center gap-4 mb-4">
              <button
                onClick={onSignIn}
                disabled={isSigningIn}
                className="gsi-material-button"
              >
                <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>{isSigningIn ? 'Connecting...' : 'Sign in with Google'}</span>
              </button>
              <span className="text-xs text-[#5C6675]">
                Firestore persistence & role-based publishing access
              </span>
            </div>

            {notice && (
              <p className="mt-3 text-sm text-[#B45309] bg-[#FEF3C7]/60 border border-[#F59E0B]/40 rounded-md px-4 py-2.5 max-w-lg">
                {notice}
              </p>
            )}
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[320px] rounded-lg overflow-hidden border border-[#E3E0D7] bg-white">
              <img
                src="/src/assets/images/textbook_studio_hero_1798397187022.jpg"
                alt="Open BM Academy science and mathematics textbooks on a warm oak publishing desk"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Capabilities hairline strip */}
        <section id="capabilities" className="mt-16 pt-12 border-t border-[#E3E0D7] grid grid-cols-1 md:grid-cols-4 gap-8">
          <div>
            <BookOpen className="w-5 h-5 text-[#0F2B4C] mb-3" />
            <h3 className="text-sm font-semibold text-[#0F2B4C] mb-1.5">Page-by-Page Vision QA</h3>
            <p className="text-sm text-[#5C6675] leading-relaxed">
              Every uploaded page is rendered and inspected for formulas, units, terminology, diagrams, and layout alignment.
            </p>
          </div>
          <div>
            <Sparkles className="w-5 h-5 text-[#0F2B4C] mb-3" />
            <h3 className="text-sm font-semibold text-[#0F2B4C] mb-1.5">SVG-Labeled 3D Visuals</h3>
            <p className="text-sm text-[#5C6675] leading-relaxed">
              Generate clean scientific illustrations without garbled AI text, then apply crisp editable vector labels and arrows.
            </p>
          </div>
          <div id="markets">
            <CheckCircle2 className="w-5 h-5 text-[#0F2B4C] mb-3" />
            <h3 className="text-sm font-semibold text-[#0F2B4C] mb-1.5">Strict Market Separation</h3>
            <p className="text-sm text-[#5C6675] leading-relaxed">
              Switch per book between USA (American English, US Letter, Common Core, NGSS) and Québec (French, A4, PFEQ).
            </p>
          </div>
          <div id="deliverables">
            <Layers className="w-5 h-5 text-[#0F2B4C] mb-3" />
            <h3 className="text-sm font-semibold text-[#0F2B4C] mb-1.5">Dual Deliverables</h3>
            <p className="text-sm text-[#5C6675] leading-relaxed">
              Export print-ready searchable PDFs independently from editable BUILD project archives with full revision logs.
            </p>
          </div>
        </section>
      </main>

      <footer className="w-full max-w-[1280px] mx-auto px-6 lg:px-10 py-6 border-t border-[#E3E0D7] flex flex-wrap items-center justify-between gap-4 text-xs text-[#5C6675]">
        <span>BM ACADEMY – AI Textbook Studio</span>
        <span>Project Owner: Brahim Machet · Team: Taziri, Massi</span>
      </footer>
    </div>
  );
};
