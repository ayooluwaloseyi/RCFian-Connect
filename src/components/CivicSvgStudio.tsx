import { useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Eye,
  EyeOff,
  Layers,
  X,
} from 'lucide-react';

interface SvgLayer {
  id: string;
  label: string;
  visible: boolean;
  type: 'background' | 'accent' | 'emblem' | 'headline' | 'subline' | 'footer';
}

interface CivicTemplate {
  id: string;
  name: string;
  headline: string;
  subline: string;
  footer: string;
  primary: string;
  secondary: string;
  ink: string;
}

const TEMPLATES: CivicTemplate[] = [
  {
    id: 'town-hall',
    name: 'Town Hall Flyer',
    headline: 'Community Town Hall',
    subline: 'Open community briefing · Ward priorities & Q&A',
    footer: 'Saturday · 10:00 AM · RCFian Connect',
    primary: '#008751',
    secondary: '#e7f4ee',
    ink: '#111d17',
  },
  {
    id: 'voter-drive',
    name: 'PVC Voter Drive',
    headline: 'Your Voice Counts',
    subline: 'Check your VIN and polling unit early',
    footer: 'Continuous Voter Registration · Nigeria',
    primary: '#006b40',
    secondary: '#f2f7f4',
    ink: '#0b3d28',
  },
  {
    id: 'polling-guide',
    name: 'Polling Unit Card',
    headline: 'Verify Before Voting',
    subline: 'Arrive early · Bring your PVC · Stay peaceful',
    footer: 'RCFian Connect Verified Member Guide',
    primary: '#008751',
    secondary: '#ffffff',
    ink: '#111d17',
  },
  {
    id: 'member-badge',
    name: 'Verified Member Card',
    headline: 'Verified Member',
    subline: 'Active contributor · Constructive dialogue',
    footer: 'RCFian Connect · Nigeria',
    primary: '#0b3d28',
    secondary: '#e7f4ee',
    ink: '#0b3d28',
  },
];

const INITIAL_LAYERS: SvgLayer[] = [
  { id: 'layer-bg', label: 'Background Canvas', visible: true, type: 'background' },
  { id: 'layer-accent', label: 'Geometric Ribbon', visible: true, type: 'accent' },
  { id: 'layer-emblem', label: 'Member Shield Mark', visible: true, type: 'emblem' },
  { id: 'layer-headline', label: 'Headline Copy', visible: true, type: 'headline' },
  { id: 'layer-subline', label: 'Subtitle Copy', visible: true, type: 'subline' },
  { id: 'layer-footer', label: 'Footer Bar & Text', visible: true, type: 'footer' },
];

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface CivicSvgStudioProps {
  open: boolean;
  defaultState?: string;
  onClose: () => void;
}

export function CivicSvgStudio({ open, defaultState = 'Nigeria', onClose }: CivicSvgStudioProps) {
  const [templateId, setTemplateId] = useState(TEMPLATES[0].id);
  const [layers, setLayers] = useState<SvgLayer[]>(INITIAL_LAYERS);
  const [headline, setHeadline] = useState(TEMPLATES[0].headline);
  const [subline, setSubline] = useState(TEMPLATES[0].subline);
  const [footer, setFooter] = useState(`${TEMPLATES[0].footer} · ${defaultState}`);
  const [primary, setPrimary] = useState(TEMPLATES[0].primary);
  const [secondary, setSecondary] = useState(TEMPLATES[0].secondary);
  const [ink, setInk] = useState(TEMPLATES[0].ink);

  function selectTemplate(tpl: CivicTemplate) {
    setTemplateId(tpl.id);
    setHeadline(tpl.headline);
    setSubline(tpl.subline);
    setFooter(tpl.footer);
    setPrimary(tpl.primary);
    setSecondary(tpl.secondary);
    setInk(tpl.ink);
    setLayers(INITIAL_LAYERS);
  }

  function toggleLayer(id: string) {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)));
  }

  function moveLayer(index: number, delta: -1 | 1) {
    setLayers((prev) => {
      const nextIndex = index + delta;
      if (nextIndex < 0 || nextIndex >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, item);
      return copy;
    });
  }

  const sanitizedSvg = useMemo(() => {
    const safeHeadline = escapeXml(headline.slice(0, 48));
    const safeSubline = escapeXml(subline.slice(0, 72));
    const safeFooter = escapeXml(footer.slice(0, 64));

    const layerMarkup = layers
      .filter((l) => l.visible)
      .map((l) => {
        switch (l.type) {
          case 'background':
            return `<g id="${l.id}"><rect x="0" y="0" width="600" height="380" rx="24" fill="${secondary}" /><rect x="16" y="16" width="568" height="348" rx="18" fill="#ffffff" stroke="${primary}" stroke-opacity="0.16" stroke-width="2" /></g>`;
          case 'accent':
            return `<g id="${l.id}"><path d="M0 0 H240 L170 380 H0 Z" fill="${primary}" opacity="0.08" /><rect x="40" y="42" width="12" height="196" rx="6" fill="${primary}" /><circle cx="545" cy="70" r="88" fill="${primary}" opacity="0.07" /></g>`;
          case 'emblem':
            return `<g id="${l.id}" transform="translate(76, 56)"><rect x="0" y="0" width="44" height="44" rx="12" fill="${primary}" /><path d="M22 10 L32 14.5 V22.5 C32 28.5 27.6 33.4 22 35 C16.4 33.4 12 28.5 12 22.5 V14.5 Z" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linejoin="round" /><path d="M17.5 22 L20.7 25.2 L26.8 19" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></g>`;
          case 'headline':
            return `<g id="${l.id}"><text x="76" y="172" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="38" font-weight="800" fill="${ink}">${safeHeadline}</text></g>`;
          case 'subline':
            return `<g id="${l.id}"><text x="76" y="216" font-family="DM Sans, Arial, sans-serif" font-size="18" font-weight="500" fill="${primary}">${safeSubline}</text></g>`;
          case 'footer':
            return `<g id="${l.id}"><rect x="40" y="294" width="520" height="54" rx="14" fill="${primary}" /><text x="64" y="327" font-family="DM Sans, Arial, sans-serif" font-size="15" font-weight="600" fill="#ffffff">${safeFooter}</text></g>`;
          default:
            return '';
        }
      })
      .join('');

    const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 380" width="600" height="380" role="img" aria-label="${safeHeadline}">${layerMarkup}</svg>`;
    return DOMPurify.sanitize(rawSvg, { USE_PROFILES: { svg: true } });
  }, [layers, headline, subline, footer, primary, secondary, ink]);

  if (!open) return null;

  function handleExportSvg() {
    const blob = new Blob([sanitizedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rcfian-${templateId}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="svg-studio-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-2xl border border-[#dfe6e2] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-md border-b border-[#dfe6e2] px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-[#008751]" />
            <div>
              <h2 id="svg-studio-title" className="font-display text-lg font-bold text-[#111d17]">
                Graphics Studio
              </h2>
              <p className="text-xs text-[#52635a]">
                Toggle and reorder SVG layers, edit copy live, restyle colors, and export `.svg`.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close graphics studio"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#52635a] hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Preview Column */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => selectTemplate(tpl)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    templateId === tpl.id
                      ? 'bg-[#008751] text-white'
                      : 'bg-[#f6f8f7] border border-[#dfe6e2] text-[#52635a] hover:text-[#111d17]'
                  }`}
                >
                  {tpl.name}
                </button>
              ))}
            </div>

            <div
              className="w-full rounded-2xl border border-[#dfe6e2] bg-[#f6f8f7] p-3 flex items-center justify-center overflow-hidden [&_svg]:w-full [&_svg]:h-auto"
              dangerouslySetInnerHTML={{ __html: sanitizedSvg }}
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs font-medium text-[#52635a]">
                  Primary
                  <input
                    type="color"
                    value={primary}
                    onChange={(e) => setPrimary(e.target.value)}
                    className="w-7 h-7 rounded cursor-pointer border border-[#dfe6e2]"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-xs font-medium text-[#52635a]">
                  Surface
                  <input
                    type="color"
                    value={secondary}
                    onChange={(e) => setSecondary(e.target.value)}
                    className="w-7 h-7 rounded cursor-pointer border border-[#dfe6e2]"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-xs font-medium text-[#52635a]">
                  Ink
                  <input
                    type="color"
                    value={ink}
                    onChange={(e) => setInk(e.target.value)}
                    className="w-7 h-7 rounded cursor-pointer border border-[#dfe6e2]"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={handleExportSvg}
                className="min-h-[44px] px-5 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] inline-flex items-center gap-2 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Export .svg</span>
              </button>
            </div>
          </div>

          {/* Controls & Layer Stack */}
          <div className="lg:col-span-5 space-y-5">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-[#111d17]">Editable Copy</h3>
              <input
                type="text"
                maxLength={48}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                aria-label="Headline text"
                placeholder="Headline"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
              />
              <input
                type="text"
                maxLength={72}
                value={subline}
                onChange={(e) => setSubline(e.target.value)}
                aria-label="Subtitle text"
                placeholder="Subtitle"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
              />
              <input
                type="text"
                maxLength={64}
                value={footer}
                onChange={(e) => setFooter(e.target.value)}
                aria-label="Footer text"
                placeholder="Footer details"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-[#111d17]">SVG Layer Stack</h3>
              <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
                {layers.map((layer, index) => (
                  <div
                    key={layer.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 bg-white"
                  >
                    <button
                      type="button"
                      onClick={() => toggleLayer(layer.id)}
                      className="flex items-center gap-2 text-xs font-medium text-[#111d17] min-w-0 flex-1 text-left min-h-[34px]"
                    >
                      {layer.visible ? (
                        <Eye className="w-4 h-4 text-[#008751] shrink-0" />
                      ) : (
                        <EyeOff className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span className={layer.visible ? 'truncate' : 'truncate text-slate-400 line-through'}>
                        {layer.label}
                      </span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => moveLayer(index, -1)}
                        aria-label={`Move ${layer.label} up`}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-[#52635a] hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={index === layers.length - 1}
                        onClick={() => moveLayer(index, 1)}
                        aria-label={`Move ${layer.label} down`}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-[#52635a] hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
