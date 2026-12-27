import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Menu } from 'lucide-react';
import { auth, signInWithGoogle, signOutStudio, testFirestoreConnection } from './lib/firebase';
import {
  ensureUserProfile,
  listBookFindings,
  listBookPages,
  listBooks,
  listNotifications,
  listRevisions,
  listTeamMembers,
  listVisualAssets,
} from './lib/studioStore';
import {
  Book,
  BookPage,
  Finding,
  NavSection,
  OWNER_EMAIL,
  Revision,
  StudioNotification,
  TeamMember,
  UserRole,
  VisualAsset,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignedOutLanding } from './components/SignedOutLanding';
import { Sidebar } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { NewInspectionView } from './components/NewInspectionView';
import { SideBySideWorkbench } from './components/SideBySideWorkbench';
import { ImageStudioView } from './components/ImageStudioView';
import { BooksAndProjectsView } from './components/BooksAndProjectsView';
import { VisualLibraryView } from './components/VisualLibraryView';
import {
  CorrectionHistoryView,
  NotificationsView,
  SettingsView,
  TeamManagementView,
} from './components/AdminViews';

function StudioApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<UserRole>('member');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Persisted Firestore workspace state
  const [books, setBooks] = useState<Book[]>([]);
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [pages, setPages] = useState<BookPage[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [visualLibrary, setVisualLibrary] = useState<VisualAsset[]>([]);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [notifications, setNotifications] = useState<StudioNotification[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [autoStartInspection, setAutoStartInspection] = useState(false);
  const [imageTargetPage, setImageTargetPage] = useState(1);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        try {
          const role = await ensureUserProfile(u);
          setUserRole(role);
        } catch (err) {
          console.error('Profile sync error:', err);
          setUserRole(u.email?.toLowerCase() === OWNER_EMAIL ? 'owner' : 'member');
        }
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const refreshWorkspace = useCallback(async (uid: string) => {
    setLoadingWorkspace(true);
    try {
      const [loadedBooks, loadedVisuals, loadedTeam, loadedNotifs] = await Promise.all([
        listBooks(uid),
        listVisualAssets(uid),
        listTeamMembers(uid),
        listNotifications(uid),
      ]);
      setBooks(loadedBooks);
      setVisualLibrary(loadedVisuals);
      setTeam(loadedTeam);
      setNotifications(loadedNotifs);
      setActiveBookId((prev) => prev || loadedBooks[0]?.id || null);
    } catch (err) {
      console.error('Workspace load error:', err);
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  const refreshBookData = useCallback(
    async (bookId: string) => {
      if (!user) return;
      const [p, f, r, bList] = await Promise.all([
        listBookPages(bookId, user.uid),
        listBookFindings(bookId, user.uid),
        listRevisions(bookId, user.uid),
        listBooks(user.uid),
      ]);
      setPages(p);
      setFindings(f);
      setRevisions(r);
      setBooks(bList);
    },
    [user]
  );

  useEffect(() => {
    if (authReady && user) {
      refreshWorkspace(user.uid);
    }
  }, [authReady, user, refreshWorkspace]);

  useEffect(() => {
    if (authReady && user && activeBookId) {
      refreshBookData(activeBookId);
    } else {
      setPages([]);
      setFindings([]);
      setRevisions([]);
    }
  }, [authReady, user, activeBookId, refreshBookData]);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Sign in failed:', err);
      setAuthNotice('Sign-in was cancelled or blocked. Please allow pop-ups and try again.');
    } finally {
      setIsSigningIn(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F7F4] text-sm text-[#5C6675]">
        Initializing BM ACADEMY – AI Textbook Studio...
      </div>
    );
  }

  if (!user) {
    return <SignedOutLanding onSignIn={handleSignIn} isSigningIn={isSigningIn} notice={authNotice} />;
  }

  const activeBook = books.find((b) => b.id === activeBookId) || null;
  const actorName = user.displayName || (userRole === 'owner' ? 'Ibrahim Machet' : 'Team Member');
  const unreadCount = notifications.filter((n) => !n.read).length;
  const totalFindingsAcrossBooks = books.reduce((sum, b) => sum + (b.totalFindings || 0), 0);
  const confirmedErrorsAcrossBooks = books.reduce((sum, b) => sum + (b.confirmedErrors || 0), 0);

  const openBook = (book: Book, nav: NavSection = 'pdf-viewer') => {
    setActiveBookId(book.id);
    setActiveNav(nav);
  };

  return (
    <div className="min-h-screen flex bg-[#F8F7F4] text-[#182230]">
      <Sidebar
        active={activeNav}
        onSelect={setActiveNav}
        unreadCount={unreadCount}
        userName={actorName}
        userRole={userRole}
        activeBookTitle={activeBook?.title || null}
        onSignOut={() => signOutStudio()}
        isOpenMobile={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean compact top bar */}
        <header className="h-16 px-5 lg:px-8 bg-white border-b border-[#E3E0D7] flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#0F2B4C] hover:bg-[#F3F1EC] rounded-md"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs text-[#5C6675] truncate">
              <span className="font-medium text-[#0F2B4C]">BM Academy Studio</span>
              <span className="mx-2" aria-hidden="true">/</span>
              <span className="capitalize">{activeNav.replace(/-/g, ' ')}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {books.length > 0 && (
              <select
                value={activeBookId || ''}
                onChange={(e) => setActiveBookId(e.target.value || null)}
                className="hidden sm:block max-w-[240px] px-2.5 py-1.5 text-xs border border-[#D4D0C5] rounded-md bg-white text-[#0F2B4C] font-medium truncate"
                aria-label="Switch active textbook"
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.market})
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={() => setActiveNav('new-inspection')}
              className="px-3.5 py-1.5 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] whitespace-nowrap"
            >
              Upload PDF
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 lg:p-8 max-w-[1600px] w-full mx-auto">
          {loadingWorkspace && books.length === 0 && (
            <div className="mb-4 text-xs text-[#5C6675]">Loading workspace from Firestore...</div>
          )}

          {activeNav === 'overview' && (
            <OverviewView
              books={books}
              allFindingsCount={totalFindingsAcrossBooks}
              confirmedErrorsCount={confirmedErrorsAcrossBooks}
              visualAssets={visualLibrary}
              unreadNotifications={unreadCount}
              recentFindings={findings}
              onNavigate={setActiveNav}
              onOpenBook={(book) => openBook(book, 'pdf-viewer')}
            />
          )}

          {activeNav === 'new-inspection' && (
            <NewInspectionView
              userId={user.uid}
              actorName={actorName}
              team={team}
              onBookCreated={(book, startNow) => {
                setBooks((prev) => [book, ...prev]);
                setActiveBookId(book.id);
                setAutoStartInspection(startNow);
                setActiveNav('pdf-viewer');
              }}
            />
          )}

          {(activeNav === 'my-books' || activeNav === 'build-projects') && (
            <BooksAndProjectsView
              userId={user.uid}
              actorName={actorName}
              userRole={userRole}
              books={books}
              team={team}
              visualLibrary={visualLibrary}
              mode={activeNav === 'build-projects' ? 'build' : 'books'}
              onOpenBook={(book) => openBook(book, 'pdf-viewer')}
              onRefresh={() => refreshWorkspace(user.uid)}
              onNewInspection={() => setActiveNav('new-inspection')}
            />
          )}

          {(activeNav === 'pdf-viewer' ||
            activeNav === 'scientific-review' ||
            activeNav === 'language-review' ||
            activeNav === 'visual-review' ||
            activeNav === 'page-designer') && (
            <SideBySideWorkbench
              userId={user.uid}
              actorName={actorName}
              book={activeBook}
              pages={pages}
              findings={findings}
              revisions={revisions}
              visualLibrary={visualLibrary}
              autoStartInspection={autoStartInspection}
              onAutoStartConsumed={() => setAutoStartInspection(false)}
              filterCategory={
                activeNav === 'scientific-review'
                  ? 'Scientific'
                  : activeNav === 'language-review'
                  ? 'Language'
                  : activeNav === 'visual-review'
                  ? 'Visual'
                  : 'All'
              }
              modeTitle={
                activeNav === 'scientific-review'
                  ? 'Scientific Review'
                  : activeNav === 'language-review'
                  ? 'Language Review'
                  : activeNav === 'visual-review'
                  ? 'Visual Review'
                  : activeNav === 'page-designer'
                  ? 'Page Designer'
                  : 'Side-by-Side PDF Workbench'
              }
              onRefreshBookData={refreshBookData}
              onGoNewInspection={() => setActiveNav('new-inspection')}
              onOpenImageStudio={(pNum) => {
                setImageTargetPage(pNum);
                setActiveNav('image-studio');
              }}
            />
          )}

          {activeNav === 'image-studio' && (
            <ImageStudioView
              userId={user.uid}
              activeBook={activeBook}
              targetPageNumber={imageTargetPage}
              onSaved={async () => {
                await refreshWorkspace(user.uid);
                if (activeBook) await refreshBookData(activeBook.id);
              }}
            />
          )}

          {activeNav === 'visual-library' && (
            <VisualLibraryView
              visualLibrary={visualLibrary}
              activeBook={activeBook}
              onRefresh={() => refreshWorkspace(user.uid)}
              onOpenImageStudio={() => setActiveNav('image-studio')}
            />
          )}

          {activeNav === 'correction-history' && (
            <CorrectionHistoryView
              revisions={revisions}
              activeBookTitle={activeBook?.title || null}
            />
          )}

          {activeNav === 'team' && (
            <TeamManagementView
              userId={user.uid}
              team={team}
              onRefresh={() => refreshWorkspace(user.uid)}
            />
          )}

          {activeNav === 'notifications' && (
            <NotificationsView
              notifications={notifications}
              onRefresh={() => refreshWorkspace(user.uid)}
            />
          )}

          {activeNav === 'settings' && <SettingsView />}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StudioApp />
    </ErrorBoundary>
  );
}
