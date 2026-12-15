import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Dna,
  ClipboardCheck,
  LayoutDashboard,
  Sun,
  Moon,
  Menu,
  X,
} from 'lucide-react';
import ChapterStudyView from './views/ChapterStudyView';
import MoleculesDbView from './views/MoleculesDbView';
import QBankView from './views/QBankView';
import DashboardView from './views/DashboardView';
import MoleculeModal from './components/MoleculeModal';
import {
  getSavedTheme,
  saveTheme,
  getQBankHistory,
  getWrongBank,
  toFa,
} from './utils/storage';
import { syncedUrl } from './utils/markdownParser';

const NAV_ITEMS = [
  { id: 'study', label: 'مطالعه فصل', icon: BookOpen },
  { id: 'qbank', label: 'بانک تست', icon: ClipboardCheck },
  { id: 'molecules', label: 'دیتابیس مولکول‌ها', icon: Dna },
  { id: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
];

export default function App() {
  const [theme, setTheme] = useState(getSavedTheme);
  const [activeTab, setActiveTab] = useState('study');
  const [selectedChapter, setSelectedChapter] = useState(2);
  const [focusMode, setFocusMode] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [manifest, setManifest] = useState(null);
  const [molecules, setMolecules] = useState([]);
  const [qbankIndex, setQbankIndex] = useState([]);
  const [loading, setLoading] = useState(true);

  const [history, setHistory] = useState(getQBankHistory);
  const [wrongBank, setWrongBank] = useState(getWrongBank);

  const [inspectedMoleculeId, setInspectedMoleculeId] = useState(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  // Exit focus mode automatically when leaving study tab
  useEffect(() => {
    if (activeTab !== 'study' && focusMode) {
      setFocusMode(false);
    }
  }, [activeTab, focusMode]);

  useEffect(() => {
    Promise.all([
      fetch(syncedUrl('manifest.json')).then((r) => (r.ok ? r.json() : null)),
      fetch(syncedUrl('molecules-db.json')).then((r) => (r.ok ? r.json() : [])),
      fetch(syncedUrl('qbank/index.json')).then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([mData, molData, qbIdx]) => {
        setManifest(mData);
        setMolecules(Array.isArray(molData) ? molData : molData?.molecules || []);
        setQbankIndex(Array.isArray(qbIdx) ? qbIdx : []);
        if (mData?.processed_chapters > 0) {
          const firstReady = mData.chapters.find((c) => c.processed);
          if (firstReady) setSelectedChapter(firstReady.chapter);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const refreshProgress = () => {
    setHistory(getQBankHistory());
    setWrongBank(getWrongBank());
  };

  const moleculeMap = useMemo(() => {
    const map = new Map();
    molecules.forEach((m) => {
      if (m?.id) map.set(m.id.toLowerCase(), m);
    });
    return map;
  }, [molecules]);

  const inspectedMolecule = inspectedMoleculeId
    ? moleculeMap.get(inspectedMoleculeId.toLowerCase()) || null
    : null;

  const openChapter = (chNum) => {
    setSelectedChapter(chNum);
    setActiveTab('study');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors duration-200">
      {/* Minimal Editorial Navbar (hidden during Focus Mode) */}
      {!focusMode && (
        <header className="sticky top-0 z-30 h-14 bg-[var(--bg-page)]/92 backdrop-blur-md border-b border-[var(--border-subtle)]">
          <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
            {/* Calm Brand */}
            <button
              type="button"
              onClick={() => setActiveTab('study')}
              className="flex items-baseline gap-2 text-right"
            >
              <span className="text-sm sm:text-[15px] font-bold tracking-tight text-[var(--text-primary)]">
                ایمونولوژی ابولعباس
              </span>
              <span className="text-[11px] text-[var(--text-muted)] hidden sm:inline">
                ویرایش ۱۱
              </span>
            </button>

            {/* Quiet Navigation */}
            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-[13px] transition-colors ${
                      active
                        ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]/60 font-medium'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 opacity-80" />
                    <span>{item.label}</span>
                    {item.id === 'qbank' && Object.keys(wrongBank).length > 0 && (
                      <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-[var(--danger-bg)] text-[var(--danger)]">
                        {toFa(Object.keys(wrongBank).length)}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Theme + Mobile Menu */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                aria-label="تغییر تم روشن/تاریک"
                title={theme === 'dark' ? 'حالت روشن (کاغذی گرم)' : 'حالت تاریک (ذغالی آرام)'}
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((o) => !o)}
                className="md:hidden p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                aria-label="منو"
              >
                {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Mobile Nav Drawer */}
          {mobileMenuOpen && (
            <div className="md:hidden bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-4 py-2.5 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm ${
                      active
                        ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </header>
      )}

      {/* Main Content */}
      <main
        className={`flex-1 w-full mx-auto ${
          focusMode
            ? 'max-w-4xl px-4 sm:px-8 py-6'
            : 'max-w-6xl px-4 sm:px-6 py-7'
        }`}
      >
        {loading ? (
          <div className="py-24 text-center text-sm text-[var(--text-muted)]">
            در حال بارگذاری پایگاه دانش...
          </div>
        ) : (
          <>
            {activeTab === 'study' && (
              <ChapterStudyView
                manifest={manifest}
                selectedChapterNum={selectedChapter}
                onSelectChapter={setSelectedChapter}
                theme={theme}
                onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                focusMode={focusMode}
                onToggleFocusMode={() => setFocusMode((f) => !f)}
                onSelectMolecule={(id) => setInspectedMoleculeId(id)}
              />
            )}
            {activeTab === 'molecules' && (
              <MoleculesDbView
                molecules={molecules}
                onSelectMolecule={(id) => setInspectedMoleculeId(id)}
              />
            )}
            {activeTab === 'qbank' && (
              <QBankView
                qbankIndex={qbankIndex}
                wrongBank={wrongBank}
                onProgressUpdated={refreshProgress}
                onSelectMolecule={(id) => setInspectedMoleculeId(id)}
              />
            )}
            {activeTab === 'dashboard' && (
              <DashboardView
                manifest={manifest}
                history={history}
                wrongBank={wrongBank}
                onOpenChapter={openChapter}
                onNavigate={setActiveTab}
                onProgressUpdated={refreshProgress}
              />
            )}
          </>
        )}
      </main>

      <MoleculeModal
        molecule={inspectedMolecule}
        fallbackId={inspectedMoleculeId}
        onClose={() => setInspectedMoleculeId(null)}
        onJumpChapter={openChapter}
      />
    </div>
  );
}
