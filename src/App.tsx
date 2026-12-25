import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  DEFAULT_META,
  EXT_TO_LANG,
  KODEX_LIMITS,
  LANGUAGES,
  MODE_DESCRIPTIONS,
  MODE_LABELS,
  MODES,
  SAMPLE_CODE,
  SECTION_TITLES,
  buildMarkdownReport,
  buildPlainTextReport,
  buildSeveritySummary,
  detectLanguage,
  extractFirstCodeBlock,
  isLanguage,
  isReviewMode,
  parseStreamedReview,
  validateReviewInput,
  type Language,
  type ReviewMeta,
  type ReviewMode,
  type ReviewRecord,
  type ReviewSection,
  type UserProfile,
} from './shared/kodex.ts';
import HeroBook3D from './components/HeroBook3D.tsx';
import ReviewBook from './components/ReviewBook.tsx';
import ComplexityLab from './components/ComplexityLab.tsx';
import {
  HoldButton,
  LiquidHeart,
  ScoreRing,
  SquashSwitch,
} from './components/Interactions.tsx';

type Tab = 'rev' | 'his' | 'pro';
type ButtonState = 'idle' | 'loading' | 'success' | 'error';

const DEFAULT_PROFILE: UserProfile = {
  name: 'Kaushik',
  lang: 'C++',
  mode: 'General Review',
  fx: false,
  follow: true,
};

function loadHistory(): ReviewRecord[] {
  try {
    const raw = JSON.parse(localStorage.getItem('kodex-hist') || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (h): h is ReviewRecord =>
        Boolean(h) &&
        typeof h.c === 'string' &&
        typeof h.l === 'string' &&
        typeof h.m === 'string' &&
        Array.isArray(h.sections) &&
        Boolean(h.meta),
    );
  } catch {
    return [];
  }
}

function loadProfile(): UserProfile {
  try {
    const raw = JSON.parse(localStorage.getItem('kodex-prof') || 'null');
    if (!raw || typeof raw !== 'object') return DEFAULT_PROFILE;
    return {
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 30) : 'Kaushik',
      lang: isLanguage(raw.lang) ? raw.lang : 'C++',
      mode: isReviewMode(raw.mode) ? raw.mode : 'General Review',
      fx: Boolean(raw.fx),
      follow: raw.follow !== false,
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function formatTimeAgo(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ts).toLocaleDateString();
}

export default function App() {
  const initialProfile = useMemo(() => loadProfile(), []);

  // Intro 3D cover visibility
  const [showHero, setShowHero] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kodex-skip') !== '1';
    } catch {
      return true;
    }
  });
  const [revShown, setRevShown] = useState<boolean>(() => !showHero);

  // Theme (dark emerald default, optional day mode)
  const [isLight, setIsLight] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kodex-theme') === 'light';
    } catch {
      return false;
    }
  });

  // Reduced motion
  const [sysReduced, setSysReduced] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  const [profile, setProfile] = useState<UserProfile>(initialProfile);
  const [draftProfile, setDraftProfile] = useState<UserProfile>(initialProfile);
  const [saveState, setSaveState] = useState<'idle' | 'success'>('idle');
  const [profileMsg, setProfileMsg] = useState('');

  const reducedMotion = sysReduced && !profile.fx;

  // Navigation & history
  const [tab, setTab] = useState<Tab>('rev');
  const [history, setHistory] = useState<ReviewRecord[]>(() => loadHistory());

  // Editor state
  const [language, setLanguage] = useState<Language>(initialProfile.lang);
  const [mode, setMode] = useState<ReviewMode>(initialProfile.mode);
  const [code, setCode] = useState('');
  const [helperMsg, setHelperMsg] = useState('Or type, press Ctrl+V, or drop a file on the editor.');
  const [dragOver, setDragOver] = useState(false);

  // Streaming & review results
  const [streaming, setStreaming] = useState(false);
  const [progress, setProgress] = useState(0);
  const [btnState, setBtnState] = useState<ButtonState>('idle');
  const [btnLabel, setBtnLabel] = useState('Analyze code');
  const [errorMsg, setErrorMsg] = useState('');
  const [hasResult, setHasResult] = useState(false);
  const [skGone, setSkGone] = useState(false);
  const [meta, setMeta] = useState<ReviewMeta>(DEFAULT_META);
  const [sections, setSections] = useState<ReviewSection[]>(() =>
    SECTION_TITLES.map((title) => ({title, body: ''})),
  );
  const [shownCount, setShownCount] = useState(0);
  const [activeSectionIndex, setActiveSectionIndex] = useState(-1);
  const [spread, setSpread] = useState(0);
  const [followStream, setFollowStream] = useState(initialProfile.follow);
  const [view, setView] = useState<'book' | 'list'>(() =>
    typeof window !== 'undefined' && window.innerWidth <= 820 ? 'list' : 'book',
  );
  const [currentRecordId, setCurrentRecordId] = useState<string | null>(null);
  const [heartPop, setHeartPop] = useState(false);
  const [reviewMetaLabel, setReviewMetaLabel] = useState('');

  // Topbar search & Export menu & Toast
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{left: number; top: number; origin: string}>({
    left: 0,
    top: 0,
    origin: '0 0',
  });
  const [toastMsg, setToastMsg] = useState('');
  const [toastVisible, setToastVisible] = useState(false);

  // Refs
  const codeRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLPreElement | null>(null);
  const scanRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const exportBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const navRef = useRef<HTMLDivElement | null>(null);
  const navPillRef = useRef<HTMLSpanElement | null>(null);
  const chipsRef = useRef<HTMLDivElement | null>(null);
  const chipsPillRef = useRef<HTMLSpanElement | null>(null);
  const runBtnRef = useRef<HTMLButtonElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number>(0);
  const manualLangRef = useRef(false);
  const skipNextDetectRef = useRef(false);

  const showToast = useCallback((text: string) => {
    setToastMsg(text);
    setToastVisible(true);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastVisible(false), 2400);
  }, []);

  // Apply light/dark theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('tx');
    root.classList.toggle('light', isLight);
    try {
      localStorage.setItem('kodex-theme', isLight ? 'light' : 'dark');
    } catch {
      // ignore storage errors
    }
    const id = window.setTimeout(() => root.classList.remove('tx'), 380);
    return () => window.clearTimeout(id);
  }, [isLight]);

  // Apply reduced motion override class
  useEffect(() => {
    document.documentElement.classList.toggle('rm', reducedMotion);
  }, [reducedMotion]);

  // Listen to system reduced motion changes
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setSysReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Keep list view forced on narrow viewports
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth <= 820) setView('list');
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Persist history
  useEffect(() => {
    try {
      localStorage.setItem('kodex-hist', JSON.stringify(history));
    } catch {
      // ignore quota errors
    }
  }, [history]);

  // Persist profile
  useEffect(() => {
    try {
      localStorage.setItem('kodex-prof', JSON.stringify(profile));
    } catch {
      // ignore quota errors
    }
  }, [profile]);

  // Scanning line animation while streaming
  useEffect(() => {
    const scanEl = scanRef.current;
    const editorEl = codeRef.current;
    if (!streaming || reducedMotion || !scanEl || !editorEl) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const h = editorEl.clientHeight || 300;
      const t = ((now - start) / 2200) % 1;
      const y = -56 + t * (h + 56);
      scanEl.style.transform = `translateY(${y.toFixed(1)}px)`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      if (scanEl) scanEl.style.transform = 'translateY(-70px)';
    };
  }, [streaming, reducedMotion]);

  // Magnetic button effect for Analyze button
  useEffect(() => {
    const el = runBtnRef.current;
    if (!el || window.matchMedia('(pointer:coarse)').matches) return;
    let tx = 0;
    let ty = 0;
    let cx = 0;
    let cy = 0;
    let sc = 1;
    let ts = 1;
    let raf = 0;

    const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
    const loop = () => {
      cx = lerp(cx, tx, 0.18);
      cy = lerp(cy, ty, 0.18);
      sc = lerp(sc, ts, 0.18);
      el.style.transform = `translate(${cx.toFixed(2)}px,${cy.toFixed(2)}px) scale(${sc.toFixed(3)})`;
      if (Math.abs(cx - tx) + Math.abs(cy - ty) + Math.abs(sc - ts) > 0.01) {
        raf = requestAnimationFrame(loop);
      } else {
        raf = 0;
        if (!tx && !ty && ts === 1) el.style.transform = '';
      }
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(loop);
    };
    const onMove = (e: PointerEvent) => {
      if (reducedMotion || el.disabled) return;
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      tx = Math.max(-7, Math.min(7, dx * 0.25));
      ty = Math.max(-5, Math.min(5, dy * 0.35));
      ts = 1.02;
      kick();
    };
    const onLeave = () => {
      tx = ty = 0;
      ts = 1;
      kick();
    };
    const onDown = () => {
      ts = 0.98;
      kick();
    };
    const onUp = () => {
      ts = 1.02;
      kick();
    };

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
    };
  }, [reducedMotion]);

  // Gliding pill placement helper
  const placePill = useCallback((box: HTMLElement | null, pill: HTMLElement | null) => {
    if (!box || !pill) return;
    const active = box.querySelector('button.on') as HTMLElement | null;
    if (!active || !active.offsetWidth) {
      pill.style.opacity = '0';
      return;
    }
    pill.style.opacity = '1';
    pill.style.width = `${active.offsetWidth}px`;
    pill.style.height = `${active.offsetHeight}px`;
    pill.style.transform = `translate(${active.offsetLeft}px,${active.offsetTop}px)`;
  }, []);

  useLayoutEffect(() => {
    placePill(navRef.current, navPillRef.current);
  }, [tab, history.length, placePill]);

  useLayoutEffect(() => {
    placePill(chipsRef.current, chipsPillRef.current);
  }, [mode, tab, placePill]);

  useEffect(() => {
    const onResize = () => {
      placePill(navRef.current, navPillRef.current);
      placePill(chipsRef.current, chipsPillRef.current);
    };
    window.addEventListener('resize', onResize);
    if (document.fonts?.ready) {
      document.fonts.ready.then(onResize);
    }
    return () => window.removeEventListener('resize', onResize);
  }, [placePill]);

  // Global keyboard shortcuts (/ or Ctrl/Cmd+K for search, Escape to close overlays)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (e.key === 'Escape') {
        if (menuOpen) setMenuOpen(false);
        else if (searchOpen) {
          setSearchOpen(false);
          setSearchQuery('');
        }
        return;
      }
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !inInput && !showHero)) {
        e.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 40);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen, searchOpen, showHero]);

  // Close menu / search on outside click
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menuOpen && menuRef.current && !menuRef.current.contains(t) && !exportBtnRef.current?.contains(t)) {
        setMenuOpen(false);
      }
      if (searchOpen && searchBoxRef.current && !searchBoxRef.current.contains(t)) {
        setSearchOpen(false);
        setSearchQuery('');
      }
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [menuOpen, searchOpen]);

  // Line numbers synced to code textarea
  const lineNumbers = useMemo(() => {
    const count = Math.max(1, code.split('\n').length);
    return Array.from({length: count}, (_, i) => i + 1).join('\n');
  }, [code]);

  const handleJumpLine = useCallback((line: number) => {
    const ta = codeRef.current;
    if (!ta) return;
    const lines = ta.value.split('\n');
    if (line < 1 || line > lines.length) return;
    let offset = 0;
    for (let i = 0; i < line - 1; i++) offset += lines[i].length + 1;
    ta.focus();
    ta.setSelectionRange(offset, offset + lines[line - 1].length);
    ta.scrollTop = Math.max(0, (line - 3) * 20.8);
    ta.closest('.edw')?.scrollIntoView({behavior: 'smooth', block: 'center'});
  }, []);

  const handleCopy = useCallback(
    async (text: string) => {
      const ok = await copyToClipboard(text);
      showToast(ok ? 'Copied' : 'Copy was blocked by the browser');
    },
    [showToast],
  );

  const handleReadFile = (file?: File | null) => {
    if (!file) return;
    if (file.size > KODEX_LIMITS.maxFileBytes) {
      setHelperMsg('That file is too large. Use a file under 200 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      setCode(text.slice(0, KODEX_LIMITS.maxChars + 1));
      manualLangRef.current = false;
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const detected = EXT_TO_LANG[ext] ?? detectLanguage(text);
      if (detected) {
        setLanguage(detected);
        setHelperMsg(`Loaded ${file.name} — detected ${detected}.`);
      } else {
        setHelperMsg(`Loaded ${file.name}.`);
      }
      setErrorMsg('');
    };
    reader.onerror = () => setHelperMsg('Could not read that file.');
    reader.readAsText(file);
  };

  const handlePasteClipboard = async () => {
    const tip =
      'Your browser blocked clipboard access. Click the editor and press Ctrl+V (Cmd+V on Mac), or upload a file.';
    if (!navigator.clipboard?.readText) {
      setHelperMsg(tip);
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        setHelperMsg('The clipboard is empty.');
        return;
      }
      setCode(text.slice(0, KODEX_LIMITS.maxChars + 1));
      manualLangRef.current = false;
      const detected = detectLanguage(text);
      if (detected) {
        setLanguage(detected);
        setHelperMsg(`Pasted from clipboard — detected ${detected}.`);
      } else {
        setHelperMsg('Pasted from clipboard.');
      }
      setErrorMsg('');
    } catch {
      setHelperMsg(tip);
    }
  };

  const handleClear = () => {
    if (streaming && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setStreaming(false);
    }
    setCode('');
    manualLangRef.current = false;
    setErrorMsg('');
    setHelperMsg('Or type, press Ctrl+V, or drop a file on the editor.');
    setBtnState('idle');
    setBtnLabel('Analyze code');
    setProgress(0);
    setHasResult(false);
    setSkGone(false);
    setShownCount(0);
    setActiveSectionIndex(-1);
    setCurrentRecordId(null);
    codeRef.current?.focus();
  };

  const runReview = useCallback(async () => {
    const validation = validateReviewInput(code);
    if (!validation.ok || !validation.code) {
      setErrorMsg(validation.error || 'Please paste valid source code before analyzing.');
      setBtnState('error');
      setBtnLabel('Check your input');
      window.setTimeout(() => {
        setBtnState((s) => (s === 'error' ? 'idle' : s));
        setBtnLabel((l) => (l === 'Check your input' ? 'Analyze code' : l));
      }, 2100);
      return;
    }

    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg('');
    setStreaming(true);
    setHasResult(true);
    setSkGone(false);
    setShownCount(0);
    setActiveSectionIndex(-1);
    setSpread(0);
    setFollowStream(profile.follow);
    setSections(SECTION_TITLES.map((title) => ({title, body: ''})));
    setMeta(DEFAULT_META);
    setReviewMetaLabel(`${language} · ${mode}`);
    setProgress(0.06);
    setBtnState('loading');
    setBtnLabel('Analyzing 6%');

    const newId = `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setCurrentRecordId(newId);

    try {
      const response = await fetch('/api/review', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          code: validation.code,
          language,
          mode,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let serverError = 'Could not analyze the code. Please try again.';
        try {
          const payload = (await response.json()) as {error?: string};
          if (payload?.error) serverError = payload.error;
        } catch {
          // keep fallback message
        }
        throw new Error(serverError);
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('text/event-stream')) {
        throw new Error(
          `Unexpected response from server (${contentType || 'unknown type'}). Please check that /api/review is deployed correctly.`,
        );
      }

      if (!response.body) {
        throw new Error('Streaming is not supported in this browser response.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let rawText = '';
      let finalMeta: ReviewMeta = DEFAULT_META;
      let finalSections: ReviewSection[] = SECTION_TITLES.map((title) => ({title, body: ''}));
      let streamError = '';
      let doneReceived = false;

      const processEvent = (evt: string) => {
        const dataLines = evt
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim());
        if (dataLines.length === 0) return;
        const jsonStr = dataLines.join('');
        let msg: {type?: string; text?: string; message?: string};
        try {
          msg = JSON.parse(jsonStr);
        } catch {
          return;
        }

        if (msg.type === 'delta' && typeof msg.text === 'string') {
          rawText += msg.text;
          const parsed = parseStreamedReview(rawText);
          if (parsed.meta) {
            finalMeta = parsed.meta;
            setMeta(parsed.meta);
          }
          if (parsed.startedSectionCount > 0) {
            setSkGone(true);
            finalSections = parsed.sections;
            setSections(parsed.sections);
            setShownCount(parsed.startedSectionCount);
            setActiveSectionIndex(parsed.activeSectionIndex);
            const pct = Math.min(
              0.95,
              0.1 + (parsed.startedSectionCount / SECTION_TITLES.length) * 0.85,
            );
            setProgress(pct);
            setBtnLabel(`Analyzing ${Math.round(pct * 100)}%`);
          }
        } else if (msg.type === 'error') {
          streamError = msg.message || 'The review stream was interrupted.';
        } else if (msg.type === 'done') {
          doneReceived = true;
        }
      };

      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, {stream: true}).replace(/\r\n/g, '\n');
        const events = sseBuffer.split('\n\n');
        sseBuffer = events.pop() ?? '';
        for (const evt of events) {
          processEvent(evt);
        }
      }
      if (sseBuffer.trim()) {
        processEvent(sseBuffer);
      }

      if (streamError) {
        throw new Error(streamError);
      }
      if (!rawText.trim() && !doneReceived) {
        throw new Error(
          'The review stream closed before any content arrived. Please retry or check server logs for /api/review.',
        );
      }

      // Final parse pass to guarantee all 8 pages are shown cleanly
      const finalParsed = parseStreamedReview(rawText);
      if (finalParsed.meta) finalMeta = finalParsed.meta;
      finalSections = finalParsed.sections;

      setMeta(finalMeta);
      setSections(finalSections);
      setShownCount(SECTION_TITLES.length);
      setActiveSectionIndex(-1);
      setSkGone(true);
      setStreaming(false);
      setProgress(1);
      setBtnState('success');
      setBtnLabel('Review ready');

      const record: ReviewRecord = {
        id: newId,
        l: language,
        m: mode,
        c: validation.code,
        t: Date.now(),
        fav: false,
        meta: finalMeta,
        sections: finalSections,
      };
      setHistory((prev) => [record, ...prev].slice(0, 50));

      window.setTimeout(() => {
        setBtnState((s) => (s === 'success' ? 'idle' : s));
        setBtnLabel((l) => (l === 'Review ready' ? 'Analyze code' : l));
      }, 1900);
    } catch (err) {
      if ((err as {name?: string})?.name === 'AbortError') return;
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Something went wrong while running the review. Please try again.';
      setStreaming(false);
      setActiveSectionIndex(-1);
      setSkGone(true);
      if (shownCount === 0) setHasResult(false);
      setErrorMsg(message);
      setProgress(0);
      setBtnState('error');
      setBtnLabel('Something went wrong');
      window.setTimeout(() => {
        setBtnState((s) => (s === 'error' ? 'idle' : s));
        setBtnLabel((l) => (l === 'Something went wrong' ? 'Analyze code' : l));
      }, 2300);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [code, language, mode, profile.follow, shownCount]);

  const currentRecord = useMemo(
    () => history.find((r) => r.id === currentRecordId) ?? null,
    [history, currentRecordId],
  );

  const toggleFavById = (id: string) => {
    setHistory((prev) =>
      prev.map((item) => (item.id === id ? {...item, fav: !item.fav} : item)),
    );
    if (id === currentRecordId) {
      setHeartPop(false);
      requestAnimationFrame(() => setHeartPop(true));
      window.setTimeout(() => setHeartPop(false), 600);
    }
  };

  const openHistoryRecord = (rec: ReviewRecord) => {
    if (abortRef.current) abortRef.current.abort();
    setStreaming(false);
    setErrorMsg('');
    setCode(rec.c);
    manualLangRef.current = true;
    setLanguage(rec.l);
    setMode(rec.m);
    setMeta(rec.meta);
    setSections(rec.sections);
    setShownCount(rec.sections.length);
    setActiveSectionIndex(-1);
    setSpread(0);
    setFollowStream(false);
    setHasResult(true);
    setSkGone(true);
    setCurrentRecordId(rec.id);
    setReviewMetaLabel(`${rec.l} · ${rec.m}`);
    setTab('rev');
  };

  const jumpToSpread = (spreadIndex: number) => {
    if (view === 'book' && window.innerWidth > 820) {
      setFollowStream(false);
      setSpread(Math.max(0, Math.min(spreadIndex, Math.ceil(shownCount / 2) - 1)));
      document.getElementById('stage')?.scrollIntoView({behavior: 'smooth', block: 'center'});
    } else {
      const target = document.getElementById(`list-sec-${2 * spreadIndex}`);
      target?.scrollIntoView({behavior: 'smooth', block: 'center'});
    }
  };

  const handleOpenMenu = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const trigger = exportBtnRef.current;
    if (!trigger) return;
    const tr = trigger.getBoundingClientRect();
    const mw = 216;
    const mh = 128;
    const gap = 8;
    const below = window.innerHeight - tr.bottom > mh + gap + 8 || tr.top < mh + gap + 8;
    const top = Math.max(8, below ? tr.bottom + gap : tr.top - mh - gap);
    const left = Math.min(Math.max(8, tr.right - mw), window.innerWidth - mw - 8);
    const ox = Math.min(Math.max(tr.left + tr.width / 2 - left, 0), mw);
    setMenuPos({left, top, origin: `${ox}px ${below ? '0' : '100%'}`});
    setMenuOpen(true);
  };

  const handleDownloadMd = () => {
    const md = buildMarkdownReport({
      l: language,
      m: mode,
      meta,
      sections,
    });
    const blob = new Blob([md], {type: 'text/markdown;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kodex-review-${language.toLowerCase().replace(/[^a-z0-9]/g, '')}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Downloaded Markdown report');
  };

  const handleExportHistoryJson = () => {
    const blob = new Blob([JSON.stringify(history, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kodex-history.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Exported review history');
  };

  const handleClearHistory = () => {
    setHistory([]);
    setCurrentRecordId(null);
    showToast('Review history cleared');
  };

  const handleSaveProfile = () => {
    const clean: UserProfile = {
      ...draftProfile,
      name: draftProfile.name.trim() || 'Developer',
    };
    setProfile(clean);
    setDraftProfile(clean);
    setLanguage(clean.lang);
    setMode(clean.mode);
    setFollowStream(clean.follow);
    setSaveState('success');
    setProfileMsg('Saved.');
    window.setTimeout(() => {
      setSaveState('idle');
      setProfileMsg('');
    }, 1700);
  };

  // Profile statistics
  const profileStats = useMemo(() => {
    const langs = new Set(history.map((h) => h.l));
    const counts = new Map<string, number>();
    history.forEach((h) => counts.set(h.m, (counts.get(h.m) || 0) + 1));
    let topMode = 'None yet';
    let best = 0;
    counts.forEach((count, key) => {
      if (count > best) {
        best = count;
        topMode = key;
      }
    });
    return {total: history.length, langs: langs.size, topMode};
  }, [history]);

  // Search matches
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return history
      .filter((h) => !q || `${h.l} ${h.m} ${h.c}`.toLowerCase().includes(q))
      .slice(0, 6);
  }, [history, searchQuery]);

  const avatarInitial = (profile.name.trim()[0] || 'K').toUpperCase();
  const draftAvatarInitial = (draftProfile.name.trim()[0] || 'K').toUpperCase();
  const crumbLabel = tab === 'rev' ? 'New review' : tab === 'his' ? 'Review history' : 'Profile';
  const charCount = code.length;
  const overLimit = charCount > KODEX_LIMITS.maxChars;
  const activeWritingTitle =
    streaming && activeSectionIndex >= 0 && activeSectionIndex < SECTION_TITLES.length
      ? SECTION_TITLES[activeSectionIndex]
      : '';

  return (
    <>
      <div id="toast" className={toastVisible ? 'on' : ''} role="status" aria-live="polite">
        {toastMsg}
      </div>

      {/* Origin-aware export dropdown menu */}
      <div
        id="menu"
        ref={menuRef}
        className={`menu${menuOpen ? ' in' : ''}`}
        role="menu"
        aria-label="Export options"
        style={{
          display: menuOpen ? 'block' : 'none',
          left: menuPos.left,
          top: menuPos.top,
          transformOrigin: menuPos.origin,
        }}
      >
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setMenuOpen(false);
            handleDownloadMd();
          }}
        >
          Download report (.md)
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setMenuOpen(false);
            handleCopy(buildPlainTextReport(sections, meta));
          }}
        >
          Copy review as text
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setMenuOpen(false);
            const codeSection = sections[6]?.body || '';
            handleCopy(extractFirstCodeBlock(codeSection));
          }}
        >
          Copy corrected code
        </button>
      </div>

      {/* Opening 3D Leather Book Cover */}
      <HeroBook3D
        visible={showHero}
        reducedMotion={reducedMotion}
        onOverrideMotion={() => {
          setProfile((p) => ({...p, fx: true}));
          setDraftProfile((p) => ({...p, fx: true}));
        }}
        onEnterApp={() => {
          setShowHero(false);
          setRevShown(true);
        }}
        onSkipNever={() => {
          try {
            localStorage.setItem('kodex-skip', '1');
          } catch {
            // ignore
          }
          setShowHero(false);
          setRevShown(true);
          showToast('Intro turned off. Click the logo to replay it.');
        }}
      />

      {/* Main Workspace */}
      <div className="app">
        <aside>
          <div>
            <div
              className="logo d"
              id="logoBtn"
              role="button"
              tabIndex={0}
              title="Replay intro"
              aria-label="KODEX AI. Click to replay the intro"
              onClick={() => {
                window.scrollTo(0, 0);
                setShowHero(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  window.scrollTo(0, 0);
                  setShowHero(true);
                }
              }}
            >
              KODEX <i>AI</i>
            </div>
            <div className="tag">
              Intelligent Code Review.
              <br />
              Smarter Engineering.
            </div>
          </div>

          <div className="navl">Workspace</div>
          <div className="nav glides" role="tablist" ref={navRef}>
            <span className="gpill" ref={navPillRef} aria-hidden="true" />
            <button
              type="button"
              className={tab === 'rev' ? 'on' : ''}
              onClick={() => setTab('rev')}
            >
              New review
            </button>
            <button
              type="button"
              className={tab === 'his' ? 'on' : ''}
              onClick={() => setTab('his')}
            >
              Review history <span className="m">({history.length})</span>
            </button>
          </div>

          <button
            type="button"
            className={`me${tab === 'pro' ? ' on' : ''}`}
            aria-label="Open your profile"
            onClick={() => {
              setDraftProfile(profile);
              setTab('pro');
            }}
          >
            <span className="av">{avatarInitial}</span>
            <span>
              <b>{profile.name}</b>
              <br />
              View profile
            </span>
          </button>
        </aside>

        <main>
          <div className="topbar">
            <span>
              Workspace<i>/</i>
              <b id="crumb">{crumbLabel}</b>
            </span>
            <span className="tbr">
              <button
                type="button"
                className="thm"
                aria-label={isLight ? 'Switch to night mode' : 'Switch to day mode'}
                aria-pressed={!isLight}
                title="Day / night"
                onClick={() => setIsLight((v) => !v)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <mask id="thmask" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
                    <rect width="24" height="24" fill="#fff" />
                    <circle className="mc" cx="24" cy="6" r="6" fill="#000" />
                  </mask>
                  <circle className="sc" cx="12" cy="12" r="5" fill="currentColor" mask="url(#thmask)" />
                  <g className="rays" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
                    <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                  </g>
                </svg>
              </button>

              <div className={`srch${searchOpen ? ' open' : ''}`} ref={searchBoxRef}>
                <button
                  type="button"
                  className="sbtn"
                  aria-label="Search your reviews (press /)"
                  title="Search (/)"
                  onClick={() => {
                    if (searchOpen) {
                      setSearchOpen(false);
                      setSearchQuery('');
                    } else {
                      setSearchOpen(true);
                      window.setTimeout(() => searchInputRef.current?.focus(), 60);
                    }
                  }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <circle cx="11" cy="11" r="7" />
                    <path d="M20 20l-3.5-3.5" />
                  </svg>
                </button>
                <input
                  ref={searchInputRef}
                  type="search"
                  placeholder="Search your reviews"
                  aria-label="Search your reviews"
                  autoComplete="off"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <div className={`sres${searchOpen ? ' has' : ''}`} role="listbox">
                  {searchResults.length > 0 ? (
                    searchResults.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="sit"
                        role="option"
                        aria-selected={item.id === currentRecordId}
                        onClick={() => {
                          setSearchOpen(false);
                          setSearchQuery('');
                          openHistoryRecord(item);
                        }}
                      >
                        <b>
                          {item.l} · {item.m}
                        </b>
                        <span>{item.c.slice(0, 56).replace(/\n/g, ' ')}</span>
                      </button>
                    ))
                  ) : (
                    <div className="sno">
                      {history.length > 0
                        ? 'No matching reviews'
                        : 'No reviews yet. Run one first.'}
                    </div>
                  )}
                </div>
              </div>

              <span className="pill">Live AI</span>
            </span>
          </div>

          {/* TAB 1: NEW REVIEW */}
          <section id="rev" className={`${revShown ? 'shown' : ''}${tab !== 'rev' ? ' hide' : ''}`}>
            <h1 className="d">New code review</h1>
            <p className="sub">
              Choose a language and review mode, add your code, then run the review.
            </p>

            <div className="bar">
              <div className="sth">
                <b>1</b>Choose language and review mode
              </div>
              <label>
                Language{' '}
                <select
                  id="lang"
                  value={language}
                  onChange={(e) => {
                    manualLangRef.current = true;
                    setLanguage(e.target.value as Language);
                  }}
                >
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Mode{' '}
                <select
                  id="mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as ReviewMode)}
                >
                  {MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="lk"
                onClick={() => {
                  manualLangRef.current = false;
                  setLanguage('C++');
                  setMode('Bug Detection');
                  setCode(SAMPLE_CODE);
                  setErrorMsg('');
                  setHelperMsg('Loaded C++ findMax sample.');
                }}
              >
                Load sample
              </button>
              <button type="button" className="gr" onClick={handleClear}>
                Clear
              </button>
              <span
                className="cnt m"
                style={overLimit ? {color: '#f87171'} : undefined}
              >
                {charCount.toLocaleString()} / {KODEX_LIMITS.maxChars.toLocaleString()}
              </span>

              <div className="chips glides" id="chips" ref={chipsRef}>
                <span className="gpill" ref={chipsPillRef} aria-hidden="true" />
                {MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={mode === m ? 'on' : ''}
                    onClick={() => setMode(m)}
                  >
                    {MODE_LABELS[m]}
                  </button>
                ))}
              </div>
            </div>

            <div className="edw">
              <div className="sth">
                <b>2</b>Add your code
              </div>
              <div className="tb">
                <button type="button" className="ghost" onClick={handlePasteClipboard}>
                  Paste from clipboard
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => fileRef.current?.click()}
                >
                  Upload file
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  className="hide"
                  accept=".c,.h,.cpp,.cc,.hpp,.py,.java,.js,.jsx,.ts,.tsx,.go,.rs,.txt"
                  onChange={(e) => {
                    handleReadFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <span className="msg">{helperMsg}</span>
              </div>
              <div
                className={`ed${dragOver ? ' drag' : ''}${streaming ? ' scanning' : ''}`}
                onClick={() => codeRef.current?.focus()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  handleReadFile(e.dataTransfer.files?.[0]);
                }}
              >
                <pre ref={gutterRef} className="m" aria-hidden="true">
                  {lineNumbers}
                </pre>
                <textarea
                  ref={codeRef}
                  id="code"
                  className="m"
                  spellCheck={false}
                  placeholder="Paste your source code here to begin intelligent analysis..."
                  value={code}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    setCode(nextCode);
                    if (errorMsg) setErrorMsg('');
                    if (skipNextDetectRef.current) {
                      skipNextDetectRef.current = false;
                      return;
                    }
                    if (!nextCode.trim()) {
                      manualLangRef.current = false;
                      setHelperMsg('Or type, press Ctrl+V, or drop a file on the editor.');
                      return;
                    }
                    if (!manualLangRef.current) {
                      const detected = detectLanguage(nextCode);
                      if (detected && detected !== language) {
                        setLanguage(detected);
                        setHelperMsg(`Detected ${detected}.`);
                      }
                    }
                  }}
                  onPaste={(e) => {
                    const pasted = e.clipboardData?.getData('text') || '';
                    if (!pasted.trim()) return;
                    const ta = e.currentTarget;
                    const replacingMost =
                      !code.trim() || ta.selectionEnd - ta.selectionStart >= code.length * 0.5;
                    const detected = detectLanguage(pasted);
                    if (replacingMost || detected) {
                      manualLangRef.current = false;
                    }
                    if (detected) {
                      skipNextDetectRef.current = true;
                      if (detected !== language) {
                        setLanguage(detected);
                      }
                      setHelperMsg(`Detected ${detected}.`);
                    }
                  }}
                  onScroll={(e) => {
                    if (gutterRef.current) {
                      gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                    }
                  }}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      runReview();
                    }
                  }}
                />
                <div className="scan" ref={scanRef} aria-hidden="true" />
                <div className="prog" aria-hidden="true">
                  <i style={{width: `${Math.round(progress * 100)}%`}} />
                </div>
              </div>
            </div>

            <div className="go">
              <div className="sth">
                <b>3</b>Run the review
              </div>
              <button
                ref={runBtnRef}
                type="button"
                id="run"
                className="cta stb"
                data-state={btnState}
                disabled={streaming}
                onClick={runReview}
              >
                <span className="prg">
                  <i style={{width: btnState === 'loading' ? `${Math.max(6, Math.round(progress * 100))}%` : btnState === 'success' ? '100%' : '0%'}} />
                </span>
                <span className="lbl">{btnLabel}</span>
                <svg className="ck" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                <svg className="er" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
              <span className="msg">
                or press <kbd>Ctrl</kbd> + <kbd>Enter</kbd> in the editor
              </span>
            </div>

            {errorMsg && (
              <div id="err" className="err" role="alert">
                <span>{errorMsg}</span>
                <button type="button" onClick={runReview}>
                  Retry
                </button>
              </div>
            )}

            <p className="demo">
              {sysReduced && !profile.fx && (
                <button
                  type="button"
                  className="lk"
                  style={{display: 'block', marginBottom: 6}}
                  onClick={() => {
                    setProfile((p) => ({...p, fx: true}));
                    setDraftProfile((p) => ({...p, fx: true}));
                  }}
                >
                  Reduced motion is on. Play the spark and scan effects anyway
                </button>
              )}
              Live server-side streaming: your code is sent securely to the backend API and
              reviewed page by page without exposing API credentials.
            </p>

            <div className="cfg">
              <div className="sth">
                <b />
                Review configuration
              </div>
              <dl>
                <dt>Language</dt>
                <dd>{language}</dd>
                <dt>Mode</dt>
                <dd>{mode}</dd>
                <dt>Characters</dt>
                <dd className="m" style={overLimit ? {color: '#f87171'} : undefined}>
                  {charCount.toLocaleString()} / {KODEX_LIMITS.maxChars.toLocaleString()}
                </dd>
                <dt>Status</dt>
                <dd>
                  {streaming
                    ? 'Analyzing'
                    : hasResult
                      ? 'Review ready'
                      : 'Waiting for code'}
                </dd>
              </dl>
              <p className="dsc">{MODE_DESCRIPTIONS[mode]}</p>
            </div>

            {/* REVIEW RESULTS */}
            {hasResult && (
              <div id="res" className="res" aria-live="polite">
                <div className="rh">
                  <h2>Review results</h2>
                  <span>{reviewMetaLabel}</span>
                </div>

                <div className="head">
                  <div className={`score d${!streaming ? ' pulse' : ''}`}>
                    {skGone ? <ScoreRing score={meta.score} /> : null}
                  </div>
                  <div className="note">
                    {skGone
                      ? 'Score is an AI-generated heuristic assessment.'
                      : 'Running analysis across 8 review categories...'}
                  </div>
                  <div className="wr m">
                    {activeWritingTitle
                      ? `Writing: ${activeWritingTitle}`
                      : streaming
                        ? 'Analyzing...'
                        : ''}
                  </div>
                  <div className="tools">
                    <button
                      type="button"
                      className="lk"
                      data-vt="1"
                      onClick={() => setView((v) => (v === 'book' ? 'list' : 'book'))}
                    >
                      {view === 'book' ? 'List view' : 'Book view'}
                    </button>
                    {!streaming && skGone && (
                      <button
                        ref={exportBtnRef}
                        type="button"
                        className="gr"
                        id="exp"
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        onClick={handleOpenMenu}
                      >
                        Export <span aria-hidden="true">&#9662;</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="hbtn"
                      id="fav"
                      aria-label={
                        currentRecord?.fav ? 'Remove from favourites' : 'Save to favourites'
                      }
                      aria-pressed={Boolean(currentRecord?.fav)}
                      disabled={!currentRecord}
                      onClick={() => currentRecord && toggleFavById(currentRecord.id)}
                    >
                      <LiquidHeart on={Boolean(currentRecord?.fav)} pop={heartPop} />
                    </button>
                  </div>
                </div>

                {skGone && (
                  <div className="ov" id="ov">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => jumpToSpread(0)}
                      onKeyDown={(e) => e.key === 'Enter' && jumpToSpread(0)}
                    >
                      <small>Issues found</small>
                      <strong>{meta.totalIssues}</strong>
                      <em>{buildSeveritySummary(meta)}</em>
                    </div>
                    <div
                      className={meta.critical > 0 ? 'c1' : ''}
                      role="button"
                      tabIndex={0}
                      onClick={() => jumpToSpread(0)}
                      onKeyDown={(e) => e.key === 'Enter' && jumpToSpread(0)}
                    >
                      <small>Critical issues</small>
                      <strong>{meta.critical}</strong>
                      <em>{meta.criticalSummary}</em>
                    </div>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => jumpToSpread(1)}
                      onKeyDown={(e) => e.key === 'Enter' && jumpToSpread(1)}
                    >
                      <small>Security risk</small>
                      <strong>{meta.securityRisk}</strong>
                      <em>{meta.securityNote}</em>
                    </div>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => jumpToSpread(2)}
                      onKeyDown={(e) => e.key === 'Enter' && jumpToSpread(2)}
                    >
                      <small>Complexity</small>
                      <strong className="m" style={{fontSize: 20}}>
                        {meta.timeComplexity} / {meta.spaceComplexity}
                      </strong>
                      <em>Time and space</em>
                    </div>
                  </div>
                )}

                <div className="handoff">
                  <div id="sk" className={skGone ? 'gone' : ''}>
                    <div className="sk" />
                    <div className="sk" />
                    <div className="sk" />
                  </div>

                  {skGone && (
                    <ReviewBook
                      sections={sections}
                      shownCount={Math.max(1, shownCount)}
                      activeSectionIndex={activeSectionIndex}
                      streaming={streaming}
                      view={view}
                      follow={followStream}
                      spread={spread}
                      onSpreadChange={setSpread}
                      onUserFlip={() => setFollowStream(false)}
                      onJumpLine={handleJumpLine}
                      onCopy={handleCopy}
                      reducedMotion={reducedMotion}
                    />
                  )}
                </div>

                {skGone && !streaming && <ComplexityLab detectedClass={meta.chartClass} />}
              </div>
            )}
          </section>

          {/* TAB 2: REVIEW HISTORY */}
          <section id="his" className={`hist${tab !== 'his' ? ' hide' : ''}`}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 18,
              }}
            >
              <h1 className="d">Review history</h1>
              <HoldButton
                className="gr"
                label="Hold to clear all"
                disabled={history.length === 0}
                onConfirm={handleClearHistory}
                onShortRelease={() => showToast('Keep holding to confirm')}
              />
            </div>
            {history.length === 0 ? (
              <p className="sub">No reviews yet. Run your first review and it will appear here.</p>
            ) : (
              <ul style={{padding: 0}}>
                {history.map((h) => (
                  <li key={h.id}>
                    <div className="hist-meta">
                      <div>
                        <b>
                          {h.l} · {h.m}
                        </b>
                        <span className="hist-time">
                          Score {h.meta.score}/100 · {formatTimeAgo(h.t)}
                        </span>
                      </div>
                      <div className="m">{h.c.slice(0, 72).replace(/\n/g, ' ')}</div>
                    </div>
                    <div className="hist-acts">
                      <button
                        type="button"
                        className="hbtn"
                        aria-label={h.fav ? 'Remove from favourites' : 'Save to favourites'}
                        aria-pressed={Boolean(h.fav)}
                        onClick={() => toggleFavById(h.id)}
                      >
                        <LiquidHeart on={Boolean(h.fav)} />
                      </button>
                      <button
                        type="button"
                        className="lk"
                        onClick={() => openHistoryRecord(h)}
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        className="gr"
                        onClick={() => {
                          setHistory((prev) => prev.filter((x) => x.id !== h.id));
                          if (currentRecordId === h.id) setCurrentRecordId(null);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* TAB 3: PROFILE */}
          <section id="pro" className={tab !== 'pro' ? ' hide' : ''}>
            <h1 className="d">Profile</h1>
            <p className="sub">Name and defaults for new reviews. Stored in this browser only.</p>

            <div className="card">
              <div className="sth">
                <b>1</b>About you
              </div>
              <div className="pf">
                <span className="av big">{draftAvatarInitial}</span>
                <label className="fl" style={{margin: 0, flex: 1}}>
                  Display name
                  <input
                    type="text"
                    maxLength={30}
                    autoComplete="off"
                    value={draftProfile.name}
                    onChange={(e) => setDraftProfile((p) => ({...p, name: e.target.value}))}
                  />
                </label>
              </div>
              <div className="stats">
                <div>
                  <small>Reviews run</small>
                  <strong>{profileStats.total}</strong>
                </div>
                <div>
                  <small>Languages used</small>
                  <strong>{profileStats.langs}</strong>
                </div>
                <div>
                  <small>Most used mode</small>
                  <strong style={{fontSize: 17}}>{profileStats.topMode}</strong>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="sth">
                <b>2</b>Defaults for new reviews
              </div>
              <label className="fl">
                Default language
                <select
                  value={draftProfile.lang}
                  onChange={(e) =>
                    setDraftProfile((p) => ({...p, lang: e.target.value as Language}))
                  }
                >
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label className="fl">
                Default review mode
                <select
                  value={draftProfile.mode}
                  onChange={(e) =>
                    setDraftProfile((p) => ({...p, mode: e.target.value as ReviewMode}))
                  }
                >
                  {MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <div className="fl chk">
                <SquashSwitch
                  checked={draftProfile.fx}
                  labelledBy="dfxl"
                  onToggle={() => setDraftProfile((p) => ({...p, fx: !p.fx}))}
                />
                <span id="dfxl">Keep animations on when the system requests reduced motion</span>
              </div>
              <div className="fl chk">
                <SquashSwitch
                  checked={draftProfile.follow}
                  labelledBy="dfll"
                  onToggle={() => setDraftProfile((p) => ({...p, follow: !p.follow}))}
                />
                <span id="dfll">Follow new pages in the book while a review streams</span>
              </div>
              <div className="tb">
                <button
                  type="button"
                  className="cta stb"
                  data-state={saveState}
                  onClick={handleSaveProfile}
                >
                  <span className="lbl">{saveState === 'success' ? 'Saved' : 'Save changes'}</span>
                  <svg className="ck" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  <svg className="er" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
                <span className="msg">{profileMsg}</span>
              </div>
            </div>

            <div className="card">
              <div className="sth">
                <b>3</b>Your data
              </div>
              <p className="labs">
                Saved reviews and settings stay in this browser. Source code is sent only to your
                server endpoint when you click Analyze code.
              </p>
              <div className="tb">
                <button type="button" className="ghost" onClick={handleExportHistoryJson}>
                  Export history (JSON)
                </button>
                <HoldButton
                  className="ghost"
                  label="Hold to clear all history"
                  disabled={history.length === 0}
                  onConfirm={handleClearHistory}
                  onShortRelease={() => showToast('Keep holding to confirm')}
                />
              </div>
            </div>
          </section>

          <footer className="ft">
            KODEX AI. Reviews are AI-generated, so verify suggested changes before you ship them.
          </footer>
        </main>
      </div>
    </>
  );
}
