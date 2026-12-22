import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Cable,
  CornerDownLeft,
  Cpu,
  Layers,
  Search,
  X,
} from 'lucide-react';
import { AppModal } from './ui/HeroHelpers';
import { searchProjectIndex } from '../utils/projectSearch';
import type {
  ProjectSearchFilter,
  ProjectSearchIndex,
  ProjectSearchResult,
} from '../utils/projectSearch';

interface QuickFindModalProps {
  onClose: () => void;
  /** Reads the cached search index (built lazily and reused while project data is unchanged). */
  getIndex: () => ProjectSearchIndex;
  activeSheetId: string;
  onNavigate: (result: ProjectSearchResult) => void;
}

const FILTERS: Array<{ id: ProjectSearchFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'sheet', label: 'Sheets' },
  { id: 'device', label: 'Devices' },
  { id: 'port', label: 'Ports' },
];

const KBD_CLASS =
  'inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded border border-border bg-background/80 font-mono text-[9px] text-foreground/80';

export const QuickFindModal: React.FC<QuickFindModalProps> = ({
  onClose,
  getIndex,
  activeSheetId,
  onNavigate,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ProjectSearchFilter>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Reuse the cached project index for every keystroke and every reopen without edits.
  const index = useMemo(() => getIndex(), [getIndex]);

  const limit = filter === 'all' ? 60 : 120;
  const response = useMemo(
    () => searchProjectIndex(index, query, { type: filter, limit }),
    [index, query, filter, limit]
  );
  const results = response.results;
  const hasQuery = query.trim().length > 0;

  useEffect(() => {
    // Let the HeroUI modal finish its focus trap setup before focusing the field.
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 60);
    return () => window.clearTimeout(focusTimer);
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, filter]);

  useEffect(() => {
    setActiveIndex((prev) => {
      if (results.length === 0) return 0;
      return Math.min(prev, results.length - 1);
    });
  }, [results.length]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-quick-find-index="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, filter, query]);

  const handleSelect = (result: ProjectSearchResult | undefined) => {
    if (!result) return;
    onNavigate(result);
    onClose();
  };

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (results.length > 0) {
        setActiveIndex((prev) => (prev + 1) % results.length);
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length > 0) {
        setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
      }
      return;
    }
    if (event.key === 'Home' && results.length > 0) {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (event.key === 'End' && results.length > 0) {
      event.preventDefault();
      setActiveIndex(results.length - 1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      handleSelect(results[activeIndex] ?? results[0]);
    }
  };

  const countForFilter = (id: ProjectSearchFilter): number | null => {
    if (id === 'all') return null;
    return response.counts[id];
  };

  const footer = (
    <>
      <span className="text-[11px] text-muted truncate">
        {hasQuery
          ? response.limited
            ? `Showing top ${results.length} of ${response.filteredMatches.toLocaleString()} matching ${
                response.filteredMatches === 1 ? 'item' : 'items'
              }`
            : `${response.filteredMatches.toLocaleString()} ${
                response.filteredMatches === 1 ? 'match' : 'matches'
              }`
          : `${response.stats.sheets.toLocaleString()} sheets · ${response.stats.devices.toLocaleString()} devices · ${response.stats.ports.toLocaleString()} ports indexed`}
      </span>
      <span className="hidden md:flex items-center gap-3 text-[10px] text-muted shrink-0">
        <span className="inline-flex items-center gap-1">
          <kbd className={KBD_CLASS}>
            <ArrowUp className="w-2.5 h-2.5" />
          </kbd>
          <kbd className={KBD_CLASS}>
            <ArrowDown className="w-2.5 h-2.5" />
          </kbd>
          Navigate
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className={KBD_CLASS}>
            <CornerDownLeft className="w-2.5 h-2.5" />
          </kbd>
          Open
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className={`${KBD_CLASS} px-1.5`}>Esc</kbd>
          Close
        </span>
      </span>
    </>
  );

  return (
    <AppModal
      isOpen
      onClose={onClose}
      title="Quick Find"
      subtitle="Jump to sheets, device tags, and ports · Ctrl/⌘ K or /"
      icon={<Search className="w-4 h-4" />}
      maxWidthClass="max-w-2xl"
      dialogClassName="max-h-[86vh]"
      bodyClassName="p-0"
      footer={footer}
    >
      <div data-testid="quick-find-modal">
        {/* Search input */}
        <div className="sticky top-0 z-10 bg-surface px-3.5 py-3 border-b border-separator">
          <div className="flex items-center gap-2.5 px-3 h-10 rounded-lg border border-border bg-background/70 focus-within:border-sky-400/70 focus-within:ring-2 focus-within:ring-sky-500/20 transition-colors">
            <Search className="w-4 h-4 text-sky-400 shrink-0" />
            <input
              id="quick-find-search-input"
              ref={inputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleInputKeyDown}
              autoComplete="off"
              spellCheck={false}
              placeholder="Search sheet number, device tag, model, IP, or port..."
              aria-label="Search sheets, devices, and ports"
              role="combobox"
              aria-expanded="true"
              aria-autocomplete="list"
              aria-controls="quick-find-results"
              aria-activedescendant={
                results[activeIndex] ? `quick-find-result-${activeIndex}` : undefined
              }
              className="flex-1 min-w-0 bg-transparent text-sm text-foreground placeholder:text-muted focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                title="Clear search"
                className="inline-flex items-center justify-center w-6 h-6 rounded-md text-muted hover:text-foreground hover:bg-default/60 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Type filter tabs */}
        <div className="flex items-center gap-1.5 px-3 py-2 border-b border-separator/70 bg-surface-secondary/30">
          {FILTERS.map((item) => {
            const isActive = filter === item.id;
            const count = countForFilter(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setFilter(item.id);
                  inputRef.current?.focus();
                }}
                aria-pressed={isActive}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-focus ${
                  isActive
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                    : 'border-transparent text-muted hover:text-foreground hover:bg-default/50'
                }`}
              >
                {item.label}
                {count !== null && (
                  <span className="font-mono text-[10px] tabular-nums opacity-70">
                    {count.toLocaleString()}
                  </span>
                )}
              </button>
            );
          })}
          <span className="ml-auto hidden sm:inline text-[10px] text-muted truncate pl-2">
            Try SW-01, HDMI, AV-101, or an IP address
          </span>
        </div>

        {/* Results */}
        <div
          id="quick-find-results"
          ref={listRef}
          role="listbox"
          aria-label="Quick Find results"
          className="min-h-[220px] max-h-[52vh] overflow-y-auto p-2.5"
        >
          <div className="flex items-center justify-between px-1.5 pb-1.5 text-[10px] uppercase tracking-wider text-muted">
            <span>
              {hasQuery
                ? 'Best matches'
                : filter === 'all' || filter === 'sheet'
                ? 'Jump to a sheet'
                : filter === 'device'
                ? 'All devices'
                : 'All ports'}
            </span>
            {!hasQuery && (filter === 'all' || filter === 'sheet') && (
              <span className="normal-case tracking-normal">Type to search everything</span>
            )}
          </div>

          {results.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 text-center">
              <div className="w-10 h-10 rounded-xl border border-border bg-background/60 flex items-center justify-center text-muted">
                <Search className="w-4 h-4" />
              </div>
              <p className="text-xs font-medium text-foreground">
                {hasQuery ? `No matches for “${query.trim()}”` : 'Nothing to show yet'}
              </p>
              <p className="text-[11px] text-muted max-w-xs">
                {hasQuery
                  ? 'Search by device tag, model, manufacturer, IP/hostname, port name, connector, sheet number, or sheet name.'
                  : 'Add a sheet or device to start using Quick Find.'}
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {results.map((result, index) => {
                const isActive = index === activeIndex;
                const isActiveSheet = result.sheetId === activeSheetId;
                const typeIcon =
                  result.type === 'sheet' ? (
                    <Layers className="w-3.5 h-3.5" />
                  ) : result.type === 'device' ? (
                    <Cpu className="w-3.5 h-3.5" />
                  ) : (
                    <Cable className="w-3.5 h-3.5" />
                  );
                const typeTone =
                  result.type === 'sheet'
                    ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                    : result.type === 'device'
                    ? 'border-violet-500/30 bg-violet-500/10 text-violet-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300';
                const badgeText =
                  result.type === 'sheet'
                    ? result.sheetNumber
                    : result.type === 'device'
                    ? result.deviceTag || 'Device'
                    : result.portConnector || result.deviceTag || 'Port';

                return (
                  <button
                    key={result.id}
                    id={`quick-find-result-${index}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    tabIndex={-1}
                    data-quick-find-index={index}
                    data-quick-find-result-type={result.type}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => handleSelect(result)}
                    className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'border-sky-400/50 bg-sky-500/15'
                        : 'border-transparent hover:bg-default/50'
                    }`}
                  >
                    <span
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${typeTone}`}
                    >
                      {typeIcon}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="shrink-0 font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border border-border bg-background/70 text-foreground/90 max-w-[140px] truncate">
                          {badgeText}
                        </span>
                        <span className="truncate text-xs font-semibold text-foreground">
                          {result.title}
                        </span>
                        {hasQuery && result.matchedField && (
                          <span className="hidden sm:inline-flex shrink-0 text-[9px] font-medium uppercase tracking-wide px-1.5 py-0.5 rounded border border-border bg-surface-secondary text-muted">
                            {result.matchedField}
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-muted">
                        {result.subtitle}
                      </span>
                    </span>

                    <span className="ml-2 shrink-0 text-right max-w-[150px]">
                      {result.type === 'sheet' ? (
                        isActiveSheet ? (
                          <span className="inline-flex items-center h-5 px-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-[9px] font-semibold uppercase tracking-wide text-emerald-300">
                            Current
                          </span>
                        ) : (
                          <span className="text-[10px] text-muted">Sheet</span>
                        )
                      ) : (
                        <>
                          <span className="block font-mono text-[10px] font-semibold text-sky-300 truncate">
                            {result.sheetNumber}
                          </span>
                          <span className="block text-[10px] text-muted truncate">
                            {result.sheetName}
                          </span>
                        </>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </AppModal>
  );
};
