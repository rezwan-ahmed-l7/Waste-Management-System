import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';

export interface SearchableOption {
  value: string;
  label: string;
  sublabel?: string;
  keywords?: string;
}

interface SearchableSelectProps {
  options: SearchableOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  label?: string;
  ariaLabel?: string;
  disabled?: boolean;
  allowClear?: boolean;
  className?: string;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  options,
  value,
  onChange,
  placeholder,
  searchPlaceholder,
  emptyText,
  label,
  ariaLabel,
  disabled = false,
  allowClear = false,
  className = '',
}) => {
  const { t, language } = useThemeLanguage();
  const resolvedPlaceholder = placeholder ?? t('selectOptionPlaceholder');
  const resolvedSearchPlaceholder = searchPlaceholder ?? t('typeToSearchPlaceholder');
  const resolvedEmptyText = emptyText ?? t('noMatchingOptions');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listboxId = useId();

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const prefixMatches: SearchableOption[] = [];
    const substringMatches: SearchableOption[] = [];

    for (const opt of options) {
      const labelLower = opt.label.toLowerCase();
      const subLower = (opt.sublabel || '').toLowerCase();
      const kwLower = (opt.keywords || '').toLowerCase();
      if (labelLower.startsWith(q) || subLower.startsWith(q)) {
        prefixMatches.push(opt);
      } else if (
        labelLower.includes(q) ||
        subLower.includes(q) ||
        kwLower.includes(q) ||
        opt.value.toLowerCase().includes(q)
      ) {
        substringMatches.push(opt);
      }
    }
    return [...prefixMatches, ...substringMatches];
  }, [options, query]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const commitSelection = (val: string) => {
    onChange(val);
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setQuery('');
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0
          ? 0
          : (prev - 1 + filteredOptions.length) % filteredOptions.length
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[highlightedIndex];
      if (target) {
        commitSelection(target.value);
      }
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`} onKeyDown={handleKeyDown}>
      {label && (
        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
          {label}
        </label>
      )}

      <div className="relative flex items-center">
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-label={ariaLabel || label || resolvedPlaceholder}
          onClick={() => !disabled && setOpen((prev) => !prev)}
          className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm rounded-xl border border-emerald-900/15 dark:border-emerald-400/15 bg-white dark:bg-[#101b15] text-left text-slate-900 dark:text-slate-100 shadow-xs hover:border-emerald-700/40 focus:outline-none focus:ring-2 focus:ring-emerald-600/50 disabled:opacity-50 transition-colors"
        >
          <span className="truncate flex items-center gap-1.5">
            {selectedOption ? (
              <>
                <span className="font-medium">{selectedOption.label}</span>
                {selectedOption.sublabel && (
                  <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    · {selectedOption.sublabel}
                  </span>
                )}
              </>
            ) : (
              <span className="text-slate-400 dark:text-slate-500">{resolvedPlaceholder}</span>
            )}
          </span>
          <span className="flex items-center gap-1 shrink-0">
            {allowClear && selectedOption && !disabled && (
              <span
                role="button"
                tabIndex={-1}
                aria-label={language === 'bn' ? 'নির্বাচন মুছুন' : 'Clear selection'}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange('');
                  setQuery('');
                }}
                className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </span>
            )}
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${
                open ? 'rotate-180' : ''
              }`}
            />
          </span>
        </button>
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-50 rounded-xl border border-emerald-900/15 dark:border-emerald-400/20 bg-white dark:bg-[#122018] shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2 bg-[#f5f8f5] dark:bg-[#0d1712]">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-1" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={resolvedSearchPlaceholder}
              aria-label={resolvedSearchPlaceholder}
              className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none py-1"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <ul
            id={listboxId}
            role="listbox"
            className="max-h-60 overflow-y-auto py-1 divide-y divide-slate-100/70 dark:divide-slate-800/60"
          >
            {filteredOptions.length === 0 ? (
              <li className="px-3.5 py-4 text-xs text-center text-slate-500 dark:text-slate-400">
                {resolvedEmptyText}
              </li>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isActive = idx === highlightedIndex;
                return (
                  <li key={opt.value} role="option" aria-selected={isSelected}>
                    <button
                      type="button"
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => commitSelection(opt.value)}
                      className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 text-sm transition-colors ${
                        isActive
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                          : 'text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{opt.label}</p>
                        {opt.sublabel && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {opt.sublabel}
                          </p>
                        )}
                      </div>
                      {isSelected && (
                        <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
};
