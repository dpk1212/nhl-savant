/**
 * How it works — Sharp Flow Learn surface.
 * Explains the product loop without leaking IP (thresholds, wallet rules, sizing math).
 */
import { Link } from 'react-router-dom';
import { Activity, Target, Users, ScrollText, Shield, ArrowRight } from 'lucide-react';

const GOLD = '#D4AF37';
const MUTED = 'rgba(232, 238, 248, 0.62)';
const TEXT = '#E8EEF8';
const LINE = 'rgba(232, 238, 248, 0.12)';
const PANEL = 'rgba(18, 26, 43, 0.92)';

const STEPS = [
  {
    icon: Activity,
    kicker: '01 · Market',
    title: 'See where the money is',
    body: 'Sharp Flow maps live positioning across today’s games — who is on which side, how hard the money is pressing, and where the market is contested. You get a clear picture of the tape before you decide anything.',
  },
  {
    icon: Users,
    kicker: '02 · Sharps',
    title: 'Know who actually wins',
    body: 'Not every large bettor is sharp. We maintain a living ledger of wallets with real sports-market histories — form, size discipline, and results — so the map is grounded in who has beaten these markets over time, not who shouted the loudest today.',
  },
  {
    icon: Target,
    kicker: '03 · Engine',
    title: 'Only act when the bar clears',
    body: 'The Prediction Engine does not force a pick on every game. When the money map and sharp evidence are clean enough, we stake. When the picture is noisy, contested, or thin, we stay out. Selectivity is the product.',
  },
  {
    icon: ScrollText,
    kicker: '04 · Record',
    title: 'Grade everything in public',
    body: 'Every Engine decision is timestamped and graded after the game — wins and losses. The Record is the trust surface: you can audit the book instead of trusting a highlight reel.',
  },
];

const Principles = [
  {
    title: 'Follow capital, not narratives',
    body: 'We start from where verified sharp money actually sits — not from storylines, tipster vibes, or a single model’s hunch.',
  },
  {
    title: 'Mute is a feature',
    body: 'Most edges die in overtrading. Passing when the tape is unclear is how a book stays solvent across a season.',
  },
  {
    title: 'Proof over promises',
    body: 'If it isn’t posted before lock and graded after, it doesn’t count. Losses stay on the ledger.',
  },
  {
    title: 'Models are tools, not the brand',
    body: 'Sport-specific models (NHL, MLB, CBB) live under Models for fans of that surface. Sharp Flow is the multi-sport money map and decision loop.',
  },
];

export default function Methodology() {
  return (
    <div style={{
      minHeight: '100vh',
      background: `
        radial-gradient(1000px 500px at 8% -10%, rgba(201, 162, 39, 0.14), transparent 55%),
        radial-gradient(800px 420px at 100% 0%, rgba(70, 120, 200, 0.14), transparent 50%),
        #0b1220
      `,
      color: TEXT,
      paddingBottom: '4rem',
    }}>
      <header style={{
        borderBottom: `1px solid ${LINE}`,
        padding: '3rem 1.25rem 2.25rem',
      }}>
        <div style={{ maxWidth: 880, margin: '0 auto' }}>
          <p style={{
            margin: '0 0 0.75rem',
            fontSize: '0.72rem',
            fontWeight: 800,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: GOLD,
          }}>
            Learn · How it works
          </p>
          <h1 style={{
            margin: '0 0 0.85rem',
            fontSize: 'clamp(1.75rem, 4vw, 2.5rem)',
            fontWeight: 900,
            letterSpacing: '-0.03em',
            lineHeight: 1.15,
            fontFamily: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
          }}>
            How Sharp Flow works
          </h1>
          <p style={{
            margin: 0,
            fontSize: '1.05rem',
            lineHeight: 1.65,
            color: MUTED,
            maxWidth: 640,
          }}>
            We track where winning bettors put their money, decide when that picture is clear enough to act,
            and grade every result in public. The tickets are the output. The loop is the product.
          </p>
        </div>
      </header>

      <main style={{ maxWidth: 880, margin: '0 auto', padding: '2rem 1.25rem 0' }}>
        <section style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '2.5rem' }}>
          {STEPS.map(({ icon: Icon, kicker, title, body }) => (
            <article
              key={kicker}
              style={{
                background: PANEL,
                border: `1px solid ${LINE}`,
                borderRadius: 16,
                padding: '1.35rem 1.4rem',
              }}
            >
              <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'flex-start' }}>
                <div style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  background: 'rgba(212, 175, 55, 0.12)',
                  border: '1px solid rgba(212, 175, 55, 0.28)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}>
                  <Icon size={18} color={GOLD} strokeWidth={2.25} />
                </div>
                <div>
                  <p style={{
                    margin: '0 0 0.35rem',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                    color: GOLD,
                  }}>
                    {kicker}
                  </p>
                  <h2 style={{
                    margin: '0 0 0.5rem',
                    fontSize: '1.2rem',
                    fontWeight: 800,
                    letterSpacing: '-0.02em',
                  }}>
                    {title}
                  </h2>
                  <p style={{ margin: 0, fontSize: '0.95rem', lineHeight: 1.65, color: MUTED }}>
                    {body}
                  </p>
                </div>
              </div>
            </article>
          ))}
        </section>

        <section style={{ marginBottom: '2.5rem' }}>
          <h2 style={{
            margin: '0 0 1rem',
            fontSize: '1.35rem',
            fontWeight: 800,
            letterSpacing: '-0.02em',
            fontFamily: '"Iowan Old Style", Palatino, Georgia, serif',
          }}>
            What we believe
          </h2>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: '0.85rem',
          }}>
            {Principles.map((p) => (
              <div
                key={p.title}
                style={{
                  background: PANEL,
                  border: `1px solid ${LINE}`,
                  borderRadius: 14,
                  padding: '1.15rem 1.2rem',
                }}
              >
                <h3 style={{ margin: '0 0 0.45rem', fontSize: '0.95rem', fontWeight: 700, color: TEXT }}>
                  {p.title}
                </h3>
                <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.6, color: MUTED }}>
                  {p.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section style={{
          background: PANEL,
          border: `1px solid ${LINE}`,
          borderRadius: 16,
          padding: '1.5rem 1.4rem',
          marginBottom: '2rem',
        }}>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', marginBottom: '0.85rem' }}>
            <Shield size={20} color={GOLD} />
            <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
              What we don’t publish
            </h2>
          </div>
          <p style={{ margin: '0 0 0.75rem', fontSize: '0.92rem', lineHeight: 1.65, color: MUTED }}>
            We explain the <em style={{ color: TEXT, fontStyle: 'normal' }}>product</em> — Market, Engine, Sharps, Record —
            so you know what you’re looking at. We do not publish internal ranking formulas, wallet qualification
            thresholds, sizing ladders, or proprietary scoring weights. Those are the asset. The proof of whether
            they work lives in the graded Record, not in a whitepaper that teaches competitors how to copy the pipe.
          </p>
          <p style={{ margin: 0, fontSize: '0.92rem', lineHeight: 1.65, color: MUTED }}>
            Sharp Flow is an information product. We are not a sportsbook. Content is for entertainment and education;
            you are responsible for your own decisions and for complying with local law.
          </p>
        </section>

        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.75rem',
          marginBottom: '1.5rem',
        }}>
          {[
            { to: '/', label: 'Open Market' },
            { to: '/engine', label: 'Open Engine' },
            { to: '/record', label: 'View Record' },
            { to: '/faq', label: 'FAQ' },
          ].map((c) => (
            <Link
              key={c.to}
              to={c.to}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.7rem 1.1rem',
                borderRadius: 10,
                background: c.to === '/' ? `linear-gradient(135deg, ${GOLD}, #FFD700)` : 'rgba(255,255,255,0.04)',
                color: c.to === '/' ? '#0A0E27' : TEXT,
                border: c.to === '/' ? 'none' : `1px solid ${LINE}`,
                fontWeight: 700,
                fontSize: '0.9rem',
                textDecoration: 'none',
              }}
            >
              {c.label}
              <ArrowRight size={15} />
            </Link>
          ))}
        </div>

        <p style={{ fontSize: '0.8rem', color: 'rgba(232,238,248,0.4)', margin: 0 }}>
          Last updated: August 7, 2026 · Sharp Flow
        </p>
      </main>
    </div>
  );
}
