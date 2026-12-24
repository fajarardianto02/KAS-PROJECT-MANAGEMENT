import { KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { WorkCategory } from '../types';

const ADD_NEW_VALUE = '__add_new_category__';

interface CategorySelectProps {
  label?: string;
  value: WorkCategory;
  categories: WorkCategory[];
  onChange: (next: WorkCategory) => void;
  onAddCategory: (name: string) => WorkCategory | null;
  selectClassName?: string;
  labelClassName?: string;
  allowAdd?: boolean;
}

export function CategorySelect({
  label = 'Kategori',
  value,
  categories,
  onChange,
  onAddCategory,
  selectClassName = 'w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]',
  labelClassName = 'text-xs font-medium text-slate-200',
  allowAdd = true,
}: CategorySelectProps) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (adding) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
      return () => window.clearTimeout(timer);
    }
  }, [adding]);

  const commitNewCategory = () => {
    const cleaned = draft.trim();
    if (!cleaned) return;
    const saved = onAddCategory(cleaned);
    if (saved) {
      onChange(saved);
    }
    setDraft('');
    setAdding(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      commitNewCategory();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setDraft('');
      setAdding(false);
    }
  };

  const options = value && !categories.includes(value) ? [...categories, value] : categories;

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label className={labelClassName}>{label}</label>
        {allowAdd && !adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-400 hover:text-amber-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3 h-3" />
            Tambah Baru
          </button>
        )}
      </div>

      {adding ? (
        <div className="flex items-center gap-1.5">
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Nama kategori baru..."
            maxLength={60}
            className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#081322] border border-[#E8831A] text-[13px] text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={commitNewCategory}
            disabled={!draft.trim()}
            className="h-10 px-2.5 rounded-lg kas-gold-btn text-[#110C04] disabled:opacity-40 cursor-pointer shrink-0"
            aria-label="Simpan kategori baru"
            title="Simpan kategori baru"
          >
            <Check className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setDraft('');
              setAdding(false);
            }}
            className="h-10 px-2.5 rounded-lg border border-[#1E3552] bg-[#081322] text-slate-400 hover:text-white cursor-pointer shrink-0"
            aria-label="Batal tambah kategori"
            title="Batal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <select
          value={value}
          onChange={(e) => {
            if (e.target.value === ADD_NEW_VALUE) {
              setAdding(true);
              return;
            }
            onChange(e.target.value);
          }}
          className={selectClassName}
        >
          {options.map((c) => (
            <option key={c} value={c} className="bg-[#081526] text-white">
              {c}
            </option>
          ))}
          {allowAdd && (
            <option value={ADD_NEW_VALUE} className="bg-[#081526] text-amber-400 font-semibold">
              + Tambah Kategori Baru...
            </option>
          )}
        </select>
      )}
    </div>
  );
}
