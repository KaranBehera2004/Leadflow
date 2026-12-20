import { Moon, Sun } from 'lucide-react';
import { toggleTheme, useTheme } from '../lib/theme';
import { cx } from './ui';

// The JustConnect logo with the product name beside it. Both colourways are in the page
// and CSS shows the one that suits the background, so the logo never flickers when the
// theme changes. tone="dark" always uses the white logo (for dark backgrounds).
// The hidden one is lazy, so it is only downloaded if the theme ever shows it.
export function BrandLockup({ name = 'LeadFlow', tone = 'auto', className }) {
  return (
    <span className={cx('lockup', `lockup-${tone}`, className)}>
      <img className="lockup-logo lockup-for-light" src="/brand/logo-full-light.png" alt="JustConnect" width={1158} height={186} loading="lazy" decoding="async" />
      <img className="lockup-logo lockup-for-dark" src="/brand/logo-full-dark.png" alt="JustConnect" width={1162} height={192} loading="lazy" decoding="async" />
      <span className="lockup-tag" title={name}>{name}</span>
    </span>
  );
}

export function MakerCredit({ className }) {
  return (
    <div className={cx('maker', className)}>
      <span className="maker-mark" aria-hidden="true"><img src="/brand/impactvibes-mark.png" alt="" width={192} height={192} /></span>
      <span className="maker-text">A product by <b>Impactvibes Pvt Ltd.</b></span>
    </div>
  );
}

// The JustConnect card at the bottom of the sidebar: logo, version, what the product does,
// and the maker. Both logo colourways are in the page; CSS shows the one for the theme.
export function BrandCard({ name = 'LeadFlow', version = 'v2.0' }) {
  return (
    <div className="brand-card">
      <div className="brand-card-top">
        <img className="brand-card-logo for-light" src="/brand/logo-full-light.png" alt="JustConnect" width={1158} height={186} decoding="async" />
        <img className="brand-card-logo for-dark" src="/brand/logo-full-dark.png" alt="JustConnect" width={1162} height={192} loading="lazy" decoding="async" />
        <span className="brand-card-version">{version}</span>
      </div>
      <p className="brand-card-tag"><b>{name}</b>: leads, quotations and follow-ups for your whole team, in one place.</p>
      <div className="brand-card-maker">
        <span className="maker-mark" aria-hidden="true"><img src="/brand/impactvibes-mark.png" alt="" width={192} height={192} /></span>
        <span>A product by <b>Impactvibes Pvt Ltd.</b></span>
      </div>
    </div>
  );
}

// A business's initials on a tint of its own colour. The hue comes from the name, so a
// business is the same colour everywhere. Legal words are skipped: "Impactvibes Private
// Limited" is "I", "Sri Lakshmi Motors" is "SL".
const LEGAL_WORDS = new Set(['private', 'pvt', 'limited', 'ltd', 'llp', 'llc', 'inc', 'opc', 'plc', 'co', 'company', 'corp', 'corporation', 'the', 'and']);

function businessInitials(name = '') {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const meaningful = words.filter((word) => !LEGAL_WORDS.has(word.toLowerCase()));
  return (meaningful.length ? meaningful : words).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || '?';
}

function nameHue(name = '') {
  let hue = 0;
  for (const character of name) hue = (hue * 31 + character.charCodeAt(0)) % 360;
  return hue;
}

export function BusinessMark({ name, size, className }) {
  return (
    <span className={cx('ws-mark', size && `ws-mark-${size}`, className)} style={{ '--ws-hue': nameHue(name) }} aria-hidden="true">
      {businessInitials(name)}
    </span>
  );
}

export function ThemeToggle({ className }) {
  const dark = useTheme() === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button type="button" className={cx('icon-btn', 'theme-toggle', className)} onClick={toggleTheme} aria-label={label} title={label}>
      {dark ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}
