/**
 * Share one position as an image: pick a design and a format, see it as it
 * will post, then share, post to X, save, or copy the words. Opens from
 * Share next to Edit on the card, and from any position on My Flow.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Download, Share2 } from 'lucide-react';
import { FORMATS, shareText, stylesFor, xIntentUrl } from '../../lib/positionShare.js';
import { drawShareCard, shareFontsReady } from '../../lib/positionShareCards.js';
import { useMyFlowStyles } from './myFlowCss.js';
import { track } from '../../lib/track.js';

const toBlob = (canvas) => new Promise((res) => canvas.toBlob(res, 'image/png'));

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function trackShare(action, style, format, m) {
  track('share', { method: action, content_type: `my_flow_${style}`, item_id: format, stance: m.stance, outcome: m.outcome || 'open' });
}

function XMark() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M18.9 2H22l-6.8 7.8L23 22h-6.1l-4.8-6.3L6.6 22H3.5l7.3-8.3L1 2h6.2l4.4 5.8L18.9 2Zm-1.1 18.2h1.7L6.3 3.7H4.5l13.3 16.5Z" />
    </svg>
  );
}

export default function ShareSheet({ model, onClose, onShared, notify }) {
  useMyFlowStyles();
  const styles = useMemo(() => stylesFor(model), [model]);
  const [style, setStyle] = useState(styles[0].id);
  const [format, setFormat] = useState('square');
  const [ready, setReady] = useState(false);
  const [thumbs, setThumbs] = useState({});
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef(null);
  const text = shareText(style, model);
  const filename = `sharp-flow-${model.stance}-${style}-${format}.png`;

  useEffect(() => {
    let live = true;
    shareFontsReady().then(() => {
      if (!live) return;
      const out = {};
      for (const s of styles) {
        const big = drawShareCard(document.createElement('canvas'), { style: s.id, format: 'square', model });
        const small = document.createElement('canvas');
        small.width = 216;
        small.height = 270;
        small.getContext('2d').drawImage(big, 0, 0, 216, 270);
        out[s.id] = small.toDataURL('image/png');
      }
      setThumbs(out);
      setReady(true);
    });
    return () => { live = false; };
  }, [styles, model]);

  useEffect(() => {
    if (!ready) return;
    const c = drawShareCard(canvasRef.current || document.createElement('canvas'), { style, format, model });
    canvasRef.current = c;
    setPreview(c.toDataURL('image/png'));
  }, [ready, style, format, model]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const done = (action) => { trackShare(action, style, format, model); onShared?.(style); };

  const share = async () => {
    if (!canvasRef.current || busy) return;
    setBusy(true);
    try {
      const blob = await toBlob(canvasRef.current);
      if (!blob) { notify('Could not make the image. Try again.'); return; }
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text });
          done('native');
          onClose();
        } catch { /* closed the share sheet */ }
        return;
      }
      download(blob, filename);
      done('download');
      notify('Image saved. Post it anywhere.');
    } finally {
      setBusy(false);
    }
  };

  // The X compose window takes words, not images: the image goes on the
  // clipboard (or into downloads) to paste into the post.
  const postX = () => {
    if (!canvasRef.current) return;
    const blobP = toBlob(canvasRef.current);
    try {
      if (navigator.clipboard?.write && window.ClipboardItem) {
        navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blobP })]).then(
          () => notify('Image copied. Paste it into your post.'),
          async () => { const b = await blobP; if (b) download(b, filename); notify('Image saved. Attach it to your post.'); },
        );
      } else {
        blobP.then((b) => { if (b) download(b, filename); notify('Image saved. Attach it to your post.'); });
      }
    } catch {
      blobP.then((b) => { if (b) download(b, filename); });
    }
    window.open(xIntentUrl(text), '_blank', 'noopener');
    done('x');
  };

  const save = async () => {
    if (!canvasRef.current) return;
    const blob = await toBlob(canvasRef.current);
    if (blob) { download(blob, filename); done('download'); notify('Image saved.'); }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      trackShare('copy', style, format, model);
      notify('Copied.');
    } catch { notify('Could not copy.'); }
  };

  const fmt = FORMATS.find((f) => f.id === format);
  const title = model.graded
    ? (model.outcome === 'WIN' ? 'Share the win' : model.outcome === 'LOSS' ? 'Share the result' : 'Share the push')
    : `Share your ${model.tail ? 'tail' : 'fade'}`;

  return createPortal(
    <div className="sfm">
      <div className="sfm-scrim" onClick={onClose} />
      <div className="sfm-sheet sfm-share" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sfm-grab" />
        <div className="sfm-share-h">
          <h2>{title}</h2>
          <button type="button" className="sfm-btn sfm-link" onClick={onClose}>Cancel</button>
        </div>
        <div className="sfm-share-stage">
          {preview ? <img src={preview} alt={`${styles.find((s) => s.id === style)?.label} card, ${fmt.label}`} /> : <div className="sfm-share-wait">{'Drawing your card\u2026'}</div>}
        </div>
        <div className="sfm-k" style={{ marginTop: 14 }}>Design</div>
        <div className="sfm-share-styles" role="radiogroup" aria-label="Design">
          {styles.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={style === s.id} className={`sfm-btn sfm-share-style${style === s.id ? ' on' : ''}`} onClick={() => setStyle(s.id)}>
              <span className="th">{thumbs[s.id] ? <img src={thumbs[s.id]} alt="" /> : null}</span>
              <span className="nm">{s.label}</span>
            </button>
          ))}
        </div>
        <div className="sfm-share-blurb">{styles.find((s) => s.id === style)?.blurb}</div>
        <div className="sfm-share-fmt" role="radiogroup" aria-label="Format">
          {FORMATS.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={format === f.id} className={`sfm-btn${format === f.id ? ' on' : ''}`} onClick={() => setFormat(f.id)}>{f.label}</button>
          ))}
        </div>
        <div className="sfm-share-text">
          <span>{text}</span>
          <button type="button" className="sfm-btn sfm-mini" onClick={copy} aria-label="Copy the words"><Copy size={12} /> Copy</button>
        </div>
        <div className="sfm-share-acts">
          <button type="button" className="sfm-btn sfm-cta" onClick={share} disabled={!preview || busy}><Share2 size={16} /> Share</button>
          <button type="button" className="sfm-btn sfm-share-x" onClick={postX} disabled={!preview}><XMark /> Post on X</button>
          <button type="button" className="sfm-btn sfm-share-dl" onClick={save} disabled={!preview} aria-label="Save image"><Download size={16} /></button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
