import React, { useState } from 'react';
import { THEMES_LIST, TOAST_STYLES_LIST } from '../../config';
import { ThemeId, ToastStyle } from '../../types';

interface ThemeModalProps {
  isOpen: boolean;
  activeTheme: ThemeId;
  activeToastStyle: ToastStyle;
  onSelectTheme: (themeId: ThemeId | 'random') => void;
  onSelectToastStyle: (style: ToastStyle) => void;
  onClose: () => void;
}

export const ThemeModal: React.FC<ThemeModalProps> = ({
  isOpen,
  activeTheme,
  activeToastStyle,
  onSelectTheme,
  onSelectToastStyle,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'themes' | 'toasts'>('themes');

  if (!isOpen) return null;

  const randomTheme = THEMES_LIST.find((t) => t.isRandom);
  const darkThemes = THEMES_LIST.filter((t) => t.category === 'dark');
  const lightThemes = THEMES_LIST.filter((t) => t.category === 'light');

  return (
    <div className="modal-overlay active" id="modal-theme" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        {/* Header with iOS-Style Segmented Slider */}
        <div
          className="modal-header"
          style={{
            justifyContent: 'center',
            position: 'relative',
            padding: '12px 15px',
          }}
        >
          <div className="segmented-control" id="theme-modal-segmented-control">
            <button
              type="button"
              className={`segmented-btn ${activeTab === 'themes' ? 'active' : ''}`}
              onClick={() => setActiveTab('themes')}
            >
              🎨 Themes
            </button>
            <button
              type="button"
              className={`segmented-btn ${activeTab === 'toasts' ? 'active' : ''}`}
              onClick={() => setActiveTab('toasts')}
            >
              🍞 Toast FX
            </button>
          </div>

          <button
            className="secondary-btn"
            style={{
              position: 'absolute',
              right: '15px',
              width: '32px',
              height: '32px',
              padding: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="modal-body" style={{ maxHeight: '75vh', overflowY: 'auto' }}>
          {activeTab === 'themes' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Full Width Random Button Taking Entire Row */}
              {randomTheme && (
                <button
                  type="button"
                  className="primary-btn"
                  id="btn-random-theme"
                  style={{
                    width: '100%',
                    padding: '12px',
                    fontSize: '14px',
                    fontWeight: 'bold',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: '0 2px 10px rgba(0,0,0,0.15)',
                  }}
                  onClick={() => onSelectTheme(randomTheme.id)}
                >
                  {randomTheme.label}
                </button>
              )}

              {/* 2-Column Split: Dark Themes (Left A-Z) | Light Themes (Right A-Z) */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '12px',
                }}
                id="theme-grid-categorized"
              >
                {/* Left Column: Dark Themes */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: '800',
                      letterSpacing: '0.6px',
                      color: 'var(--text-muted)',
                      textTransform: 'uppercase',
                      textAlign: 'center',
                      padding: '4px 0',
                      borderBottom: '1px solid var(--border)',
                    }}
                  >
                    🌙 DARK THEMES
                  </div>
                  {darkThemes.map((theme) => {
                    const isActive = activeTheme === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        className={`secondary-btn ${isActive ? 'theme-active' : ''}`}
                        data-theme-id={theme.id}
                        style={{
                          textAlign: 'left',
                          padding: '10px 12px',
                          fontSize: '12px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                        onClick={() => onSelectTheme(theme.id)}
                      >
                        <span style={{ flex: 1 }}>{theme.label}</span>
                        {isActive && <span>✓</span>}
                      </button>
                    );
                  })}
                </div>

                {/* Right Column: Light Themes */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: '800',
                      letterSpacing: '0.6px',
                      color: 'var(--text-muted)',
                      textTransform: 'uppercase',
                      textAlign: 'center',
                      padding: '4px 0',
                      borderBottom: '1px solid var(--border)',
                    }}
                  >
                    ☀️ LIGHT THEMES
                  </div>
                  {lightThemes.map((theme) => {
                    const isActive = activeTheme === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        className={`secondary-btn ${isActive ? 'theme-active' : ''}`}
                        data-theme-id={theme.id}
                        style={{
                          textAlign: 'left',
                          padding: '10px 12px',
                          fontSize: '12px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                        onClick={() => onSelectTheme(theme.id)}
                      >
                        <span style={{ flex: 1 }}>{theme.label}</span>
                        {isActive && <span>✓</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            /* Toast FX Tab: Disney Toast Animations */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div
                style={{
                  fontSize: '12px',
                  color: 'var(--text-muted)',
                  textAlign: 'center',
                  marginBottom: '4px',
                }}
              >
                Tap an animation style to preview and set your Disney Toast FX:
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                {TOAST_STYLES_LIST.map((style) => {
                  const isSelected = activeToastStyle === style.id;
                  return (
                    <div
                      key={style.id}
                      onClick={() => onSelectToastStyle(style.id)}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 'var(--radius)',
                        border: isSelected
                          ? '2px solid var(--accent)'
                          : '1px solid var(--border)',
                        background: isSelected
                          ? 'var(--bg-surface-hover)'
                          : 'var(--bg-input)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        boxShadow: isSelected ? '0 0 10px var(--accent)' : undefined,
                        transition: 'all 0.2s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '24px' }}>{style.emoji}</span>
                        <div>
                          <div
                            style={{
                              fontSize: '13px',
                              fontWeight: 'bold',
                              color: isSelected ? 'var(--accent)' : 'var(--text-main)',
                            }}
                          >
                            {style.label}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            {style.description}
                          </div>
                        </div>
                      </div>

                      {isSelected && (
                        <span
                          style={{
                            fontSize: '14px',
                            fontWeight: 'bold',
                            color: 'var(--accent)',
                          }}
                        >
                          ACTIVE ✓
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
