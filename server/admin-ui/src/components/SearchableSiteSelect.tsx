import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, Check, X } from 'lucide-react';

export interface SiteOption {
  office_id: string;
  name: string;
}

interface SearchableSiteSelectProps {
  sites: SiteOption[];
  multiple?: boolean;
  value?: string;
  onChange?: (officeId: string) => void;
  selectedValues?: string[];
  onChangeMultiple?: (officeIds: string[]) => void;
  allLabel?: string;
  placeholder?: string;
  minWidth?: number;
}

export const SearchableSiteSelect: React.FC<SearchableSiteSelectProps> = ({
  sites,
  multiple = false,
  value = '',
  onChange,
  selectedValues = [],
  onChangeMultiple,
  allLabel,
  placeholder = 'Select site...',
  minWidth = 240,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: minWidth,
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.max(rect.width, minWidth, 280);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    setMenuPos({
      top: rect.bottom + 4,
      left: Math.min(rect.left, maxLeft),
      width,
    });
  }, [minWidth]);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [open, updatePosition]);

  const filteredSites = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter((s) => s.name.toLowerCase().includes(q));
  }, [sites, query]);

  const triggerLabel = useMemo(() => {
    if (multiple) {
      if (selectedValues.length === 0) return allLabel || placeholder;
      if (selectedValues.length === 1) {
        return sites.find((s) => s.office_id === selectedValues[0])?.name || '1 site selected';
      }
      return `${selectedValues.length} sites selected`;
    }
    if (!value) return allLabel || placeholder;
    return sites.find((s) => s.office_id === value)?.name || placeholder;
  }, [multiple, selectedValues, value, sites, allLabel, placeholder]);

  const toggleMulti = (officeId: string) => {
    if (!onChangeMultiple) return;
    if (selectedValues.includes(officeId)) {
      onChangeMultiple(selectedValues.filter((id) => id !== officeId));
    } else {
      onChangeMultiple([...selectedValues, officeId]);
    }
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', minWidth }}>
      <button
        type="button"
        className="input"
        onClick={() => setOpen((o) => !o)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          cursor: 'pointer',
          textAlign: 'left',
          background: '#fff',
        }}
      >
        <span
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flex: 1,
          }}
        >
          {triggerLabel}
        </span>
        <ChevronDown size={16} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: menuPos.top,
              left: menuPos.left,
              width: menuPos.width,
              zIndex: 9999,
              background: '#fff',
              border: '1px solid var(--border, #e2e8f0)',
              borderRadius: 10,
              boxShadow: '0 10px 25px rgba(15, 23, 42, 0.14)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: 8, borderBottom: '1px solid var(--border, #e2e8f0)', position: 'relative' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 18,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-secondary)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                className="input"
                placeholder="Search site name..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
                style={{ width: '100%', paddingLeft: 30, paddingRight: query ? 28 : 10, height: 34, fontSize: '0.85rem' }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  style={{
                    position: 'absolute',
                    right: 14,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    padding: 2,
                  }}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div style={{ maxHeight: 260, overflowY: 'auto', padding: 4 }}>
              {allLabel && (
                <button
                  type="button"
                  onClick={() => {
                    if (multiple) {
                      onChangeMultiple?.([]);
                    } else {
                      onChange?.('');
                      setOpen(false);
                    }
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: 'none',
                    background: (multiple ? selectedValues.length === 0 : !value)
                      ? 'var(--primary-bg, #eff6ff)'
                      : 'transparent',
                    color: (multiple ? selectedValues.length === 0 : !value)
                      ? 'var(--primary, #2563eb)'
                      : 'var(--text-primary)',
                    fontWeight: (multiple ? selectedValues.length === 0 : !value) ? 600 : 500,
                    fontSize: '0.86rem',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span>{allLabel}</span>
                  {(multiple ? selectedValues.length === 0 : !value) && <Check size={14} />}
                </button>
              )}

              {filteredSites.length === 0 ? (
                <div style={{ padding: '12px 10px', fontSize: '0.84rem', color: 'var(--text-secondary)', textAlign: 'center' }}>
                  No sites found
                </div>
              ) : (
                filteredSites.map((s) => {
                  const isSelected = multiple
                    ? selectedValues.includes(s.office_id)
                    : value === s.office_id;
                  return (
                    <button
                      key={s.office_id}
                      type="button"
                      onClick={() => {
                        if (multiple) {
                          toggleMulti(s.office_id);
                        } else {
                          onChange?.(s.office_id);
                          setOpen(false);
                        }
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '8px 10px',
                        borderRadius: 6,
                        border: 'none',
                        background: isSelected ? 'var(--primary-bg, #eff6ff)' : 'transparent',
                        color: isSelected ? 'var(--primary, #2563eb)' : 'var(--text-primary)',
                        fontWeight: isSelected ? 600 : 400,
                        fontSize: '0.86rem',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {s.name}
                      </span>
                      {isSelected && <Check size={14} style={{ flexShrink: 0 }} />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
