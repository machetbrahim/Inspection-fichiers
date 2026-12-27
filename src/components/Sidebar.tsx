import React from 'react';
import {
  Bell,
  BookOpen,
  FilePlus2,
  FileSearch,
  FlaskConical,
  FolderArchive,
  History,
  Image as ImageIcon,
  Languages,
  LayoutDashboard,
  LayoutTemplate,
  Library,
  LogOut,
  Settings,
  Users,
  Eye,
} from 'lucide-react';
import { NavSection, UserRole } from '../types';

interface Props {
  active: NavSection;
  onSelect: (section: NavSection) => void;
  unreadCount: number;
  userName: string;
  userRole: UserRole;
  activeBookTitle: string | null;
  onSignOut: () => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
}

const NAV_GROUPS: {
  label: string;
  items: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[];
}[] = [
  {
    label: 'Publishing Desk',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'new-inspection', label: 'New PDF Inspection', icon: FilePlus2 },
      { id: 'my-books', label: 'My Books', icon: BookOpen },
      { id: 'build-projects', label: 'BUILD Projects', icon: FolderArchive },
    ],
  },
  {
    label: 'Editorial Review',
    items: [
      { id: 'pdf-viewer', label: 'PDF Viewer', icon: FileSearch },
      { id: 'scientific-review', label: 'Scientific Review', icon: FlaskConical },
      { id: 'language-review', label: 'Language Review', icon: Languages },
      { id: 'visual-review', label: 'Visual Review', icon: Eye },
    ],
  },
  {
    label: 'Design & Assets',
    items: [
      { id: 'image-studio', label: 'Educational Image Studio', icon: ImageIcon },
      { id: 'page-designer', label: 'Page Designer', icon: LayoutTemplate },
      { id: 'visual-library', label: 'Visual Library', icon: Library },
      { id: 'correction-history', label: 'Correction History', icon: History },
    ],
  },
  {
    label: 'Administration',
    items: [
      { id: 'team', label: 'Team Management', icon: Users },
      { id: 'notifications', label: 'Notifications', icon: Bell },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

export const Sidebar: React.FC<Props> = ({
  active,
  onSelect,
  unreadCount,
  userName,
  userRole,
  activeBookTitle,
  onSignOut,
  isOpenMobile,
  onCloseMobile,
}) => {
  const content = (
    <aside className="w-[260px] shrink-0 h-full bg-white border-r border-[#E3E0D7] flex flex-col">
      <div className="h-16 px-5 border-b border-[#E3E0D7] flex flex-col justify-center shrink-0">
        <span className="font-editorial text-lg font-semibold text-[#0F2B4C] leading-tight whitespace-nowrap">
          BM ACADEMY
        </span>
        <span className="text-[11px] text-[#5C6675] whitespace-nowrap">
          AI Textbook Studio
        </span>
      </div>

      {activeBookTitle && (
        <div className="px-5 py-3 bg-[#F8F7F4] border-b border-[#E3E0D7] shrink-0">
          <p className="text-[11px] text-[#5C6675]">Active project</p>
          <p className="text-xs font-semibold text-[#0F2B4C] truncate mt-0.5">{activeBookTitle}</p>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="px-2.5 mb-1.5 text-[11px] font-medium text-[#7A828F]">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = active === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onSelect(item.id);
                      onCloseMobile();
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-[13px] font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#0F2B4C] text-white'
                        : 'text-[#334155] hover:bg-[#F3F1EC] hover:text-[#0F2B4C]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          isActive ? 'text-[#F6D58E]' : 'text-[#C87A14] font-semibold'
                        }`}
                      >
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-[#E3E0D7] bg-[#FAF9F6] shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#0F2B4C] truncate">{userName}</p>
            <p className="text-[11px] text-[#5C6675] capitalize">{userRole === 'owner' ? 'Owner · Admin' : userRole}</p>
          </div>
          <button
            onClick={onSignOut}
            title="Sign out"
            className="p-2 text-[#5C6675] hover:text-[#0F2B4C] hover:bg-[#E3E0D7]/50 rounded-md transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-screen sticky top-0">{content}</div>
      {isOpenMobile && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-[#0F2B4C]/35" onClick={onCloseMobile} />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
