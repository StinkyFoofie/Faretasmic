import React from 'react';
import { ToastMessage, ToastStyle } from '../types';

interface ToastProps {
  toasts: ToastMessage[];
  activeToastStyle?: ToastStyle;
}

export const Toast: React.FC<ToastProps> = ({ toasts, activeToastStyle = 'pixie-dust' }) => {
  const hasActiveSpaceMountain = toasts.some(
    (t) => (t.style || activeToastStyle) === 'space-mountain' && !t.collapsing
  );

  return (
    <div
      id="toast-container"
      className={`toast-container ${hasActiveSpaceMountain ? 'space-mountain-shaking' : ''}`}
    >
      {toasts.map((toast) => {
        const style = toast.style || activeToastStyle;
        const styleClass = `toast-style-${style}`;

        return (
          <div
            key={toast.id}
            className={`theme-toast ${styleClass} ${
              toast.isCelebration ? 'toast-celestial' : ''
            } ${toast.collapsing ? 'magic-collapsing' : ''}`}
            data-toast-style={style}
          >
            {/* Animated Ambient Sparkles Layer */}
            <div className="toast-sparkles-layer" aria-hidden="true">
              <span className="sparkle-particle p1">✦</span>
              <span className="sparkle-particle p2">✨</span>
              <span className="sparkle-particle p3">★</span>
            </div>

            <span className="toast-content-text" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', zIndex: 2, position: 'relative' }}>
              {toast.text}
            </span>
          </div>
        );
      })}
    </div>
  );
};
