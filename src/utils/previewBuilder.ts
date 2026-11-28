import type { ProjectFiles } from '../types/builder';
import { deduplicateProjectFoldersAndFiles } from './builderScaffolder';

function sortScriptFilesForExecution(paths: string[]): string[] {
  const rank = (p: string) => {
    const lower = p.toLowerCase();
    if (lower.includes('config') || lower.includes('firebase')) return 1;
    if (lower.includes('data') || lower.includes('store') || lower.includes('state')) return 2;
    if (lower.includes('util') || lower.includes('format') || lower.includes('helper')) return 3;
    if (lower.includes('service') || lower.includes('auth') || lower.includes('pagamento')) return 4;
    if (lower.includes('engine')) return 5;
    if (lower.includes('render')) return 6;
    if (lower.includes('component')) return 7;
    if (lower.includes('scene')) return 8;
    if (lower.includes('page')) return 9;
    if (
      lower.endsWith('main.js') ||
      lower.endsWith('main.ts') ||
      lower.endsWith('main.jsx') ||
      lower.endsWith('main.tsx')
    )
      return 12;
    if (
      lower.endsWith('app.js') ||
      lower.endsWith('index.js') ||
      lower.endsWith('app.jsx') ||
      lower.endsWith('app.tsx') ||
      lower.includes('/app/')
    )
      return 11;
    return 7;
  };
  return [...paths].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

function isBundlerConfigFile(path: string): boolean {
  return /(^|\/)(tailwind|postcss|vite|eslint|vitest|jest|prettier)\.config\.(js|ts|mjs|cjs)$/i.test(path);
}

function parsePackageImportsAndStrip(
  code: string,
  declaredBindings: Set<string>
): { transformed: string; detectedPkgImport: boolean } {
  const pkgMap: Record<string, string> = {
    react: '__saraMods.react',
    'react-dom': '__saraMods.reactDom',
    'react-dom/client': '__saraMods.reactDom',
    'lucide-react': '__saraMods.lucideReact',
    'framer-motion': '__saraMods.framerMotion',
    recharts: '__saraMods.recharts',
    zustand: '__saraMods.zustand',
    'zustand/middleware': '__saraMods.zustandMiddleware',
    axios: '__saraMods.axios',
    clsx: '__saraMods.clsx',
    'tailwind-merge': '__saraMods.tailwindMerge',
    'date-fns': '__saraMods.dateFns',
    uuid: '__saraMods.uuid',
    'chart.js': '__saraMods.chartJs',
    'chart.js/auto': '__saraMods.chartJs',
    'next/link': '__saraMods.nextLink',
    'next/image': '__saraMods.nextImage',
    'next/navigation': '__saraMods.nextNav',
    'firebase/app': '__saraMods.firebaseStub',
    'firebase/auth': '__saraMods.firebaseStub',
    'firebase/firestore': '__saraMods.firebaseStub',
    '@google/generative-ai': '__saraMods.geminiStub',
  };

  let detectedPkgImport = false;
  const knownPkgsPattern = Object.keys(pkgMap)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');

  const pkgImportRegex = new RegExp(
    `(?:^|(?<=[;\\n]))[ \\t]*import[ \\t]+(?:type[ \\t]+)?(\\*\\s+as\\s+\\w+|\\w+\\s*,\\s*\\{[^}]+\\}|\\{[^}]+\\}|\\w+)[ \\t]+from[ \\t]+['"](${knownPkgsPattern})['"]`,
    'gm'
  );

  let transformed = code.replace(pkgImportRegex, (_full, specRaw, pkgName) => {
    detectedPkgImport = true;
    const modExpr = pkgMap[pkgName];
    const spec = String(specRaw || '').trim();
    if (!modExpr || !spec) return '';

    const decls: string[] = [];
    const safeBind = (localName: string, accessor: string) => {
      const cleanLocal = localName.trim();
      if (!cleanLocal || declaredBindings.has(cleanLocal)) return;
      declaredBindings.add(cleanLocal);
      decls.push(`var ${cleanLocal} = ${accessor};`);
    };

    const braceStart = spec.indexOf('{');
    const braceEnd = spec.lastIndexOf('}');
    if (braceStart !== -1 && braceEnd > braceStart) {
      const beforeBrace = spec.slice(0, braceStart).replace(/,\s*$/, '').trim();
      if (beforeBrace && !beforeBrace.startsWith('*')) {
        safeBind(beforeBrace, `(${modExpr}.default || ${modExpr})`);
      }
      const inner = spec.slice(braceStart + 1, braceEnd);
      for (const part of inner.split(',')) {
        const cleanPart = part.replace(/^type\s+/, '').trim();
        if (!cleanPart) continue;
        const asMatch = cleanPart.match(/^(\w+)\s+as\s+(\w+)$/);
        if (asMatch) {
          safeBind(asMatch[2], `${modExpr}.${asMatch[1]}`);
        } else {
          safeBind(cleanPart, `${modExpr}.${cleanPart}`);
        }
      }
    } else if (spec.startsWith('* as ')) {
      const alias = spec.replace(/^\*\s+as\s+/, '').trim();
      safeBind(alias, modExpr);
    } else {
      safeBind(spec, `(${modExpr}.default || ${modExpr})`);
    }

    return decls.join(' ');
  });

  transformed = transformed.replace(/^\s*import\s+['"][^'"]+\.(?:css|scss|less)['"];?\s*$/gm, '');

  return { transformed, detectedPkgImport };
}

function processScriptsForPreview(files: ProjectFiles, scriptPaths: string[]): {
  externalImports: string[];
  bodyJs: string;
  usesBabel: boolean;
} {
  const externalImports: string[] = [];
  const seenImports = new Set<string>();
  const declaredBindings = new Set<string>();
  const chunks: string[] = [];
  let usesBabel = scriptPaths.some((p) => /\.(jsx|tsx|ts)$/i.test(p));

  for (const filePath of scriptPaths) {
    let code = files[filePath] || '';
    // Extrai importações remotas CDN (ex: Firebase CDN) para o topo do <script type="module">
    code = code.replace(
      /^\s*import\s+(?:[\s\S]*?from\s+)?['"](https?:\/\/[^'"]+)['"];?\s*$/gm,
      (fullLine) => {
        const cleanLine = fullLine.trim();
        if (!seenImports.has(cleanLine)) {
          seenImports.add(cleanLine);
          externalImports.push(cleanLine);
        }
        return '';
      }
    );

    const pkgResult = parsePackageImportsAndStrip(code, declaredBindings);
    code = pkgResult.transformed;
    if (pkgResult.detectedPkgImport) {
      usesBabel = true;
    }

    // Remove importações locais relativas ou absolutas entre pastas e declarações export
    code = code
      .replace(/^\s*['"]use client['"];?\s*$/gm, '')
      .replace(/^\s*import\s+(?:type\s+)?[\s\S]*?\sfrom\s+['"](?:\.\.?\/|\/|@\/|src\/|web\/)[^'"]+['"];?[ \t]*/gm, '')
      .replace(/^\s*import\s+['"](?:\.\.?\/|\/|@\/|src\/|web\/)[^'"]+['"];?[ \t]*/gm, '')
      .replace(/^\s*export\s+\{[^}]*\};?[ \t]*/gm, '')
      .replace(/^\s*export\s+default\s+/gm, '')
      .replace(/^\s*export\s+(?=(async\s+)?function|const|let|var|class|interface|type|enum)/gm, '');

    code = code.replace(/<\/script>/gi, '<\\/script>');
    if (code.trim()) {
      chunks.push(`// === ${filePath} ===\n${code}`);
    }
  }

  const rawBody = chunks.join('\n\n');
  const hasExplicitMount = /\b(createRoot|ReactDOM\.render)\b/.test(rawBody);
  const autoMountFallback =
    usesBabel && rawBody.trim() && !hasExplicitMount
      ? `\n\n// === Auto-mount ESTÚDIO SARA ===\n;(function(){\n  var _rootEl = document.getElementById('root') || document.getElementById('app') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }));\n  var _Comp = (typeof App !== 'undefined' ? App : (typeof Home !== 'undefined' ? Home : (typeof Main !== 'undefined' ? Main : null)));\n  if (_Comp && window.React && window.ReactDOM) {\n    if (window.ReactDOM.createRoot) { window.ReactDOM.createRoot(_rootEl).render(window.React.createElement(_Comp)); }\n    else if (window.ReactDOM.render) { window.ReactDOM.render(window.React.createElement(_Comp), _rootEl); }\n  }\n})();`
      : '';

  return {
    externalImports,
    bodyJs: rawBody + autoMountFallback,
    usesBabel,
  };
}

export interface PreviewBuildOptions {
  forDeploy?: boolean;
  title?: string;
}

function escapeHtmlAttr(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Gera o documento HTML isolado (srcdoc) para o iframe de Preview ao Vivo ou Deploy estático,
 * suportando estrutura dinâmica com múltiplas pastas e linguagens
 * (.html, .css, .js, .jsx, .ts, .tsx, .py, .json, .svg) + bibliotecas profissionais de gráficos & 3D.
 */
export function buildPreviewSrcDoc(files: ProjectFiles, options: PreviewBuildOptions = {}): string {
  const { forDeploy = false, title = 'Projeto ESTÚDIO SARA' } = options;
  const cleanFiles = deduplicateProjectFoldersAndFiles(files || {});
  const entries = Object.entries(cleanFiles);
  const htmlEntry =
    cleanFiles['index.html'] !== undefined
      ? cleanFiles['index.html']
      : cleanFiles['web/index.html'] !== undefined
      ? cleanFiles['web/index.html']
      : entries.find(([p]) => p.toLowerCase().endsWith('.html'))?.[1] || '';

  const cssEntries = entries
    .filter(([p]) => p.toLowerCase().endsWith('.css'))
    .map(([, content]) => content)
    .filter(Boolean);

  const scriptPaths = sortScriptFilesForExecution(
    entries
      .filter(
        ([p, content]) =>
          /\.(js|jsx|ts|tsx|mjs)$/i.test(p) &&
          !isBundlerConfigFile(p) &&
          Boolean(content?.trim())
      )
      .map(([p]) => p)
  );

  const pythonFiles = entries.filter(
    ([p, content]) => p.toLowerCase().endsWith('.py') && Boolean(content?.trim())
  );

  const kotlinFiles = entries.filter(
    ([p, content]) => /\.(kt|kts|xml)$/i.test(p) && Boolean(content?.trim())
  );

  const rawHtml = (htmlEntry || '').trim();
  const isBlank =
    !rawHtml &&
    cssEntries.every((c) => !c.trim()) &&
    scriptPaths.length === 0 &&
    pythonFiles.length === 0 &&
    kotlinFiles.length === 0;

  let extraHeadTags = '';
  let bodyContent = rawHtml;

  if (isBlank) {
    bodyContent = `
      <div class="min-h-screen bg-[#0A0A0F] text-white flex flex-col items-center justify-center p-6 text-center select-none">
        <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#3B82F6]/20 to-[#8B5CF6]/20 border border-[#3B82F6]/30 flex items-center justify-center mb-4">
          <i data-lucide="sparkles" class="w-5 h-5 text-[#3B82F6]"></i>
        </div>
        <h1 class="text-base font-bold text-white mb-1.5">Projeto pronto para construir</h1>
        <p class="text-xs text-[#A1A1AA] max-w-xs leading-relaxed">
          Pede à Sara por voz ou chat. Suporte total a Next.js + Vite + TSX, Android Kotlin Compose e projetos híbridos com múltiplas pastas.
        </p>
      </div>
    `;
  } else if (!rawHtml && scriptPaths.length === 0 && kotlinFiles.length > 0) {
    const ktScreens = kotlinFiles
      .filter(([p]) => p.endsWith('.kt'))
      .map(([p]) => p.split('/').pop() || p);
    bodyContent = `
      <div class="min-h-screen bg-[#070B13] text-white p-6 flex items-center justify-center">
        <div class="w-full max-w-sm rounded-[2rem] border-4 border-slate-700 bg-[#0D1322] p-5 shadow-2xl space-y-4">
          <div class="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <div class="text-[10px] font-mono uppercase tracking-wider text-violet-300">Android Jetpack Compose</div>
              <h1 class="text-sm font-bold text-white">${escapeHtmlAttr(title)}</h1>
            </div>
            <span class="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-mono text-emerald-300">Kotlin</span>
          </div>
          <div class="space-y-2">
            <div class="text-[11px] font-semibold text-slate-300">Ecrãs e Módulos (.kt / .xml)</div>
            <div class="grid grid-cols-1 gap-1.5 max-h-64 overflow-y-auto">
              ${ktScreens
                .slice(0, 10)
                .map(
                  (name) =>
                    `<div class="px-3 py-2 rounded-xl bg-[#070A12] border border-violet-500/25 text-xs font-mono text-violet-200 flex items-center justify-between"><span>${escapeHtmlAttr(name)}</span><span class="text-[10px] text-emerald-400">Compose UI</span></div>`
                )
                .join('')}
            </div>
          </div>
          <p class="text-[11px] text-slate-400 leading-relaxed">
            Código Kotlin + Jetpack Compose completo em <code class="text-cyan-300">android-app/</code> pronto para descarregar e compilar no ambiente Android Kotlin.
          </p>
        </div>
      </div>
    `;
  } else if (!rawHtml && pythonFiles.length > 0) {
    // Projeto Python puro: consola interativa no Preview via Pyodide WebAssembly
    bodyContent = `
      <div class="min-h-screen bg-[#0B0F17] text-slate-100 p-5 flex flex-col gap-4">
        <div class="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h1 class="text-sm font-bold text-emerald-400">Python Runtime (Pyodide WebAssembly)</h1>
            <p class="text-xs text-slate-400">${pythonFiles.map(([p]) => p).join(', ')}</p>
          </div>
          <button id="sara-run-py-btn" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer">
            Executar Python
          </button>
        </div>
        <pre id="sara-py-output" class="flex-1 p-4 rounded-xl bg-[#05080F] border border-slate-800 font-mono text-xs text-emerald-300 whitespace-pre-wrap overflow-auto">A carregar interpretador Python...</pre>
      </div>
    `;
  } else {
    // Preserva links CDN externos, scripts CDN e <style> declarados no <head> do index.html gerado (sem duplicar CDNs base)
    const headMatch = rawHtml.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
    if (headMatch) {
      const headInner = headMatch[1];
      const isAlreadyIncluded = (tag: string) =>
        /cdn\.tailwindcss\.com|unpkg\.com\/lucide|chart\.js|apexcharts|echarts|d3js\.org|d3@|three(?:\.min)?\.js|gsap|axios|fonts\.googleapis\.com/i.test(
          tag
        );
      const externalLinks = (
        headInner.match(/<link[^>]+href=["']https?:\/\/[^"']+["'][^>]*>/gi) || []
      ).filter((t) => !isAlreadyIncluded(t));
      const externalScripts = (
        headInner.match(/<script[^>]+src=["']https?:\/\/[^"']+["'][^>]*>\s*<\/script>/gi) || []
      ).filter((t) => !isAlreadyIncluded(t));
      const inlineStyles = headInner.match(/<style[^>]*>[\s\S]*?<\/style>/gi) || [];
      extraHeadTags = [...externalLinks, ...externalScripts, ...inlineStyles].join('\n  ');
    }

    const bodyMatch = rawHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    if (bodyMatch) {
      bodyContent = bodyMatch[1];
    } else {
      bodyContent = rawHtml
        .replace(/<!doctype[^>]*>/gi, '')
        .replace(/<\/?html[^>]*>/gi, '')
        .replace(/<head[^>]*>[\s\S]*?<\/head>/gi, '');
    }

    // Remove links CSS locais e scripts JS/TS locais para não gerar erro 404 dentro do srcdoc
    bodyContent = bodyContent
      .replace(/<link[^>]+href=["'](?!https?:\/\/)[^"']+\.css["'][^>]*>/gi, '')
      .replace(/<script[^>]+src=["'](?!https?:\/\/)[^"']+\.(?:js|jsx|ts|tsx|mjs)["'][^>]*>\s*<\/script>/gi, '');
  }

  const combinedCss = cssEntries.join('\n\n');

  // Disponibiliza ficheiros .json, .csv, .sql e .py em window.__SARA_PROJECT_FILES__
  const projectDataMap: Record<string, string> = {};
  for (const [p, content] of entries) {
    if (/\.(json|csv|sql|py|txt|md)$/i.test(p)) {
      projectDataMap[p] = content;
    }
  }

  const { externalImports, bodyJs, usesBabel } = processScriptsForPreview(cleanFiles, scriptPaths);
  const useModuleScript = externalImports.length > 0 && !usesBabel;
  const usesMermaid =
    /\bmermaid\b/i.test(rawHtml) || entries.some(([p]) => /\.(mmd|mermaid)$/i.test(p));
  const hasPython = pythonFiles.length > 0;

  // Garante sempre <div id="root"></div> quando há React/Babel e o HTML não possui root
  if (usesBabel && !/id=["'](?:root|app)["']/i.test(bodyContent)) {
    bodyContent = `<div id="root"></div>\n${bodyContent}`;
  }

  const safeBodyJs = bodyJs.replace(/<\/script>/gi, '<\\/script>');
  const userScriptBlock = bodyJs.trim()
    ? usesBabel
      ? `<script type="text/sara-tsx" id="__sara_babel_src">\n${safeBodyJs}\n</script>
<script>
  (function() {
    function runSaraBabelPreview() {
      var srcEl = document.getElementById('__sara_babel_src');
      if (!srcEl) return;
      var rawCode = srcEl.textContent || '';
      if (!rawCode.trim()) return;
      if (!window.Babel || typeof window.Babel.transform !== 'function') {
        if (typeof window.__saraShowPreviewError === 'function') {
          window.__saraShowPreviewError('Motor de compilação do preview indisponível.', 'index.html');
        }
        return;
      }
      try {
        var compiled = window.Babel.transform(rawCode, { presets: ['react', 'typescript'] }).code;
        (0, eval)(compiled);
      } catch (err) {
        var msg = (err && err.message) ? err.message : String(err);
        console.error('Erro de compilação/execução:', msg);
        if (typeof window.__saraShowPreviewError === 'function') {
          window.__saraShowPreviewError(msg);
        }
      }
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', runSaraBabelPreview);
    } else {
      runSaraBabelPreview();
    }
  })();
</script>`
      : useModuleScript
      ? `<script type="module">\ntry {\n${externalImports.join('\n')}\n\n${safeBodyJs}\n} catch (err) {\n  var m = (err && err.message) ? err.message : String(err);\n  console.error('Erro de execução:', m);\n  if (typeof window.__saraShowPreviewError === 'function') window.__saraShowPreviewError(m);\n}\n</script>`
      : `<script>\ntry {\n${safeBodyJs}\n} catch (err) {\n  var m = (err && err.message) ? err.message : String(err);\n  console.error('Erro de execução:', m);\n  if (typeof window.__saraShowPreviewError === 'function') window.__saraShowPreviewError(m);\n}\n</script>`
    : '';

  const reactRuntimeShims = usesBabel
    ? `<script>
  (function() {
    var R = window.React || {};
    var RD = window.ReactDOM || {};
    function clsxFn() {
      var out = [];
      for (var i = 0; i < arguments.length; i++) {
        var arg = arguments[i];
        if (!arg) continue;
        if (typeof arg === 'string' || typeof arg === 'number') out.push(String(arg));
        else if (Array.isArray(arg)) { var sub = clsxFn.apply(null, arg); if (sub) out.push(sub); }
        else if (typeof arg === 'object') {
          for (var k in arg) { if (Object.prototype.hasOwnProperty.call(arg, k) && arg[k]) out.push(k); }
        }
      }
      return out.join(' ');
    }
    var motionStrip = { initial: 1, animate: 1, exit: 1, transition: 1, whileHover: 1, whileTap: 1, whileInView: 1, viewport: 1, variants: 1, layout: 1, layoutId: 1 };
    var motionProxy = new Proxy({}, {
      get: function(_t, tag) {
        return function MotionEl(props) {
          var clean = {};
          for (var k in (props || {})) { if (!motionStrip[k]) clean[k] = props[k]; }
          return R.createElement(String(tag), clean, props && props.children);
        };
      }
    });
    var lucideProxy = new Proxy({}, {
      get: function(_t, name) {
        var iconKey = String(name);
        return function LucideIcon(props) {
          var p = props || {};
          var size = p.size || 18;
          var strokeWidth = p.strokeWidth || 2;
          var cls = ('lucide inline-block shrink-0 ' + (p.className || '')).trim();
          var iconsMap = (window.lucide && window.lucide.icons) || {};
          var def = iconsMap[iconKey] || iconsMap.Sparkles || iconsMap.Circle;
          var children = Array.isArray(def)
            ? def.map(function(node, idx) {
                var tag = Array.isArray(node) ? node[0] : 'path';
                var attrs = Array.isArray(node) && node[1] ? Object.assign({ key: idx }, node[1]) : { key: idx };
                return R.createElement(tag, attrs);
              })
            : [R.createElement('circle', { key: 0, cx: 12, cy: 12, r: 9 })];
          return R.createElement('svg', {
            xmlns: 'http://www.w3.org/2000/svg',
            width: size,
            height: size,
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: p.color || 'currentColor',
            strokeWidth: strokeWidth,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            className: cls,
            style: p.style
          }, children);
        };
      }
    });
    var createZustand = function(initializer) {
      var state = {};
      var listeners = new Set();
      var setState = function(partial, replace) {
        var next = typeof partial === 'function' ? partial(state) : partial;
        if (next !== state) {
          state = replace ? next : Object.assign({}, state, next);
          listeners.forEach(function(fn) { fn(state); });
        }
      };
      var getState = function() { return state; };
      state = initializer(setState, getState, { setState: setState, getState: getState });
      return function useStore(selector) {
        var tick = R.useState(0)[1];
        R.useEffect(function() {
          var fn = function() { tick(function(n) { return n + 1; }); };
          listeners.add(fn);
          return function() { listeners.delete(fn); };
        }, []);
        return typeof selector === 'function' ? selector(state) : state;
      };
    };
    var pad2 = function(n) { return String(n).padStart(2, '0'); };
    var formatDateFns = function(d, fmt) {
      var dt = d instanceof Date ? d : new Date(d);
      if (isNaN(dt.getTime())) return '';
      var out = String(fmt || 'yyyy-MM-dd');
      return out
        .replace(/yyyy/g, String(dt.getFullYear()))
        .replace(/MM/g, pad2(dt.getMonth() + 1))
        .replace(/dd/g, pad2(dt.getDate()))
        .replace(/HH/g, pad2(dt.getHours()))
        .replace(/mm/g, pad2(dt.getMinutes()))
        .replace(/ss/g, pad2(dt.getSeconds()));
    };
    var uuidV4 = function() {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        var r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });
    };
    var rechartsStub = new Proxy({}, {
      get: function(_t, comp) {
        if (comp === 'ResponsiveContainer') {
          return function RC(p) { return R.createElement('div', { className: p && p.className, style: { width: (p && p.width) || '100%', height: (p && p.height) || 260 } }, p && p.children); };
        }
        return function ChartBox(p) { return R.createElement('div', { className: 'sara-rechart-slot ' + ((p && p.className) || '') }, p && p.children); };
      }
    });
    window.__saraMods = {
      react: Object.assign({ default: R }, R),
      reactDom: Object.assign({ default: RD }, RD),
      lucideReact: lucideProxy,
      framerMotion: { motion: motionProxy, AnimatePresence: function AP(p) { return p && p.children ? p.children : null; } },
      recharts: rechartsStub,
      zustand: { default: createZustand, create: createZustand },
      zustandMiddleware: { persist: function(fn) { return fn; } },
      axios: window.axios || {},
      clsx: Object.assign(clsxFn, { default: clsxFn, clsx: clsxFn }),
      tailwindMerge: { twMerge: clsxFn },
      dateFns: { format: formatDateFns, formatDistanceToNow: function() { return 'agora mesmo'; }, addDays: function(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }, subDays: function(d, n) { var x = new Date(d); x.setDate(x.getDate() - n); return x; } },
      uuid: { v4: uuidV4 },
      chartJs: window.Chart || {},
      nextLink: function NextLink(p) { return R.createElement('a', { href: (p && p.href) || '#', className: p && p.className, onClick: function(e) { e.preventDefault(); if (p && p.onClick) p.onClick(e); } }, p && p.children); },
      nextImage: function NextImage(p) { return R.createElement('img', { src: p && p.src, alt: (p && p.alt) || '', className: p && p.className, width: p && p.width, height: p && p.height }); },
      nextNav: { useRouter: function() { return { push: function() {}, back: function() {} }; }, usePathname: function() { return '/'; } },
      firebaseStub: { initializeApp: function() { return {}; }, getAuth: function() { return {}; }, getFirestore: function() { return {}; } },
      geminiStub: { GoogleGenerativeAI: function() { return {}; } }
    };
  })();
</script>`
    : '';

  const optionalBabelScripts = usesBabel
    ? `
  <script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
  ${reactRuntimeShims}`
    : '';

  const optionalMermaidScript = usesMermaid
    ? `<script src="https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"></script>`
    : '';

  const pythonRuntimeBlock = hasPython
    ? `<script src="https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js"></script>
<script>
  (async function() {
    const outEl = document.getElementById('sara-py-output');
    const btnEl = document.getElementById('sara-run-py-btn');
    let pyInstance = null;
    async function execPython() {
      try {
        if (!pyInstance && typeof loadPyodide === 'function') {
          pyInstance = await loadPyodide();
        }
        if (!pyInstance) return;
        const filesMap = window.__SARA_PROJECT_FILES__ || {};
        const pyKeys = Object.keys(filesMap).filter((k) => k.endsWith('.py'));
        let output = '';
        pyInstance.setStdout({ batched: (msg) => { output += msg + '\\n'; } });
        pyInstance.setStderr({ batched: (msg) => { output += '[ERR] ' + msg + '\\n'; console.error(msg); } });
        for (const k of pyKeys) {
          await pyInstance.runPythonAsync(filesMap[k]);
        }
        if (outEl) outEl.textContent = output.trim() || 'Execução Python concluída sem saída no stdout.';
      } catch (err) {
        console.error('Python Error:', err && err.message ? err.message : err);
        if (outEl) outEl.textContent = 'Erro Python: ' + (err && err.message ? err.message : String(err));
      }
    }
    window.runPythonProject = execPython;
    if (btnEl) btnEl.addEventListener('click', execPython);
    if (outEl) execPython();
  })();
</script>`
    : '';

  const consoleForwarding = forDeploy
    ? ''
    : `
      const send = (level, args) => {
        try {
          const message = args.map((arg) => {
            if (arg instanceof Error) return arg.stack || arg.message;
            if (typeof arg === 'object' && arg !== null) {
              try { return JSON.stringify(arg, null, 2); } catch { return String(arg); }
            }
            return String(arg);
          }).join(' ');
          window.parent.postMessage({ source: 'sara-preview-console', level, message }, '*');
        } catch (e) {}
      };

      const origLog = console.log;
      const origInfo = console.info;
      const origWarn = console.warn;
      const origError = console.error;

      console.log = function(...args) { send('log', args); origLog.apply(console, args); };
      console.info = function(...args) { send('info', args); origInfo.apply(console, args); };
      console.warn = function(...args) { send('warn', args); origWarn.apply(console, args); };
      console.error = function(...args) { send('error', args); origError.apply(console, args); };

      window.addEventListener('error', function(event) {
        const loc = event.lineno ? ' (linha ' + event.lineno + ')' : '';
        send('error', [(event.message || 'Erro de execução') + loc]);
      });

      window.addEventListener('unhandledrejection', function(event) {
        const reason = event.reason ? (event.reason.message || String(event.reason)) : 'Promise rejeitada';
        send('error', ['Promise Error: ' + reason]);
      });

      window.addEventListener('message', function(event) {
        if (!event.data || event.data.target !== 'sara-preview-eval') return;
        try {
          const result = (0, eval)(event.data.code);
          if (result !== undefined) {
            send('success', [typeof result === 'object' ? JSON.stringify(result, null, 2) : String(result)]);
          } else {
            send('success', ['Executado.']);
          }
        } catch (err) {
          send('error', [err && err.message ? err.message : String(err)]);
        }
      });`;

  const bridgeScript = `
    (function() {
      window.__SARA_PROJECT_FILES__ = ${JSON.stringify(projectDataMap).replace(/<\/script>/gi, '<\\/script>')};
      var __saraPreviewHasError = false;
      window.__saraShowPreviewError = function(rawErr, explicitMissing) {
        if (__saraPreviewHasError) return;
        __saraPreviewHasError = true;
        var errText = String(rawErr || 'Erro inesperado no código');
        var missingMatch = errText.match(/([A-Za-z0-9_./-]+\\.(?:tsx?|jsx?|css|html))|ReferenceError:\\s*(\\w+)\\s+is not defined/i);
        var missingFile = explicitMissing || (missingMatch ? (missingMatch[1] || missingMatch[2]) : '');
        var friendlyMsg = missingFile
          ? 'O preview falhou porque falta ou tem erro em ' + missingFile + '. Vou corrigir agora.'
          : 'O preview falhou ao carregar (' + errText.slice(0, 140) + '). Vou corrigir agora.';
        try {
          if (${forDeploy ? 'false' : 'true'}) {
            window.parent.postMessage({
              source: 'sara-preview-error',
              message: errText,
              missingFile: missingFile || undefined,
              friendlyMessage: friendlyMsg
            }, '*');
          }
        } catch (e) {}
        try {
          var host = document.getElementById('root') || document.body;
          if (host) {
            host.innerHTML =
              '<div style="min-height:100vh;background:#090D16;color:#F8FAFC;display:flex;align-items:center;justify-content:center;padding:24px;font-family:Inter,system-ui,sans-serif;">' +
              '<div style="max-width:460px;width:100%;background:#111827;border:1px solid rgba(245,158,11,0.45);border-radius:16px;padding:20px;box-shadow:0 12px 32px rgba(0,0,0,0.5);">' +
              '<div style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#FBBF24;margin-bottom:8px;">ESTÚDIO SARA · Diagnóstico do Preview</div>' +
              '<div style="font-size:14px;font-weight:600;color:#FFFFFF;line-height:1.5;margin-bottom:10px;">' + friendlyMsg.replace(/</g, '&lt;') + '</div>' +
              '<div style="font-size:11px;font-family:monospace;color:#94A3B8;background:#05080F;border:1px solid #1E293B;border-radius:10px;padding:10px;word-break:break-word;">' + errText.slice(0, 260).replace(/</g, '&lt;') + '</div>' +
              '</div></div>';
          }
        } catch (renderErr) {}
      };
      ${consoleForwarding}

      window.addEventListener('error', function(e) {
        var target = e && e.target;
        if (target && target.tagName === 'IMG') return;
        if (e && e.message) {
          window.__saraShowPreviewError(e.message);
        }
      });

      // Fallback automático para qualquer <img> externa que falhe ao carregar
      window.addEventListener('error', function(e) {
        var target = e && e.target;
        if (!target || target.tagName !== 'IMG') return;
        if (target.dataset.saraImgFallback === 'done') return;
        if (!target.dataset.saraImgFallback) {
          target.dataset.saraImgFallback = 'picsum';
          var seed = encodeURIComponent((target.alt || 'design').slice(0, 24) || 'modern');
          target.src = 'https://picsum.photos/seed/' + seed + '/800/600';
        } else {
          target.dataset.saraImgFallback = 'done';
          target.src = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#2563eb"/><stop offset="100%" stop-color="#7c3aed"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/></svg>'
          );
        }
      }, true);

      function renderIcons() {
        if (window.lucide && typeof window.lucide.createIcons === 'function') {
          try { window.lucide.createIcons(); } catch (e) {}
        }
      }

      window.addEventListener('DOMContentLoaded', function() {
        renderIcons();
        if (window.mermaid && typeof window.mermaid.initialize === 'function') {
          try { window.mermaid.initialize({ startOnLoad: true, theme: 'dark' }); } catch (e) {}
        }
        if (typeof MutationObserver !== 'undefined' && document.body) {
          let timer = null;
          const obs = new MutationObserver(function() {
            clearTimeout(timer);
            timer = setTimeout(renderIcons, 60);
          });
          obs.observe(document.body, { childList: true, subtree: true });
        }
        setTimeout(function() {
          if (__saraPreviewHasError || !document.body) return;
          var hasVisibleText = (document.body.innerText || '').trim().length > 0;
          var hasVisualEl = Boolean(document.body.querySelector('canvas, svg, img, video, input, button, iframe'));
          if (!hasVisibleText && !hasVisualEl && ${isBlank ? 'false' : 'true'}) {
            window.__saraShowPreviewError('Nenhum componente foi montado no #root.', 'src/main.tsx');
          }
        }, 1250);
      });
    })();
  `;

  return `<!doctype html>
<html lang="pt">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlAttr(title)}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&family=Outfit:wght@500;600;700;800&family=Playfair+Display:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Poppins:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/apexcharts"></script>
  <script src="https://cdn.jsdelivr.net/npm/echarts@5/dist/echarts.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/axios/dist/axios.min.js"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  ${optionalMermaidScript}
  ${optionalBabelScripts}
  ${extraHeadTags}
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Poppins', 'Inter', 'Plus Jakarta Sans', system-ui, sans-serif; }
    .tabular-nums { font-variant-numeric: tabular-nums; }
    ${combinedCss}
  </style>
  <script>${bridgeScript}</script>
</head>
<body>
  ${bodyContent}
  ${userScriptBlock}
  ${pythonRuntimeBlock}
</body>
</html>`;
}

/**
 * Garante que o index.html exportado no Deploy (ZIP / GitHub / Cloudflare Pages)
 * tenha EXATAMENTE o mesmo motor visual e dependências do Preview ao Vivo:
 * - Se usar .jsx/.tsx/.ts/.py ou não tiver <!doctype>, gera o documento compilado completo.
 * - Se for HTML/CSS/JS com <!doctype>, preserva a estrutura multi-ficheiro e injeta CDNs em falta + Lucide auto-init.
 */
export function ensureDeployableIndexHtml(files: ProjectFiles, projectTitle = 'Projeto Estúdio SARA'): string {
  const entries = Object.entries(files || {});
  const rawIndex = files['index.html'] || '';
  const hasBabelFiles = entries.some(
    ([p, c]) => /\.(jsx|tsx|ts)$/i.test(p) && !isBundlerConfigFile(p) && Boolean(c?.trim())
  );
  const hasPythonOnly =
    entries.some(([p, c]) => p.toLowerCase().endsWith('.py') && Boolean(c?.trim())) && !rawIndex.trim();

  if (hasBabelFiles || hasPythonOnly || !/<!doctype/i.test(rawIndex)) {
    return buildPreviewSrcDoc(files, { forDeploy: true, title: projectTitle });
  }

  let html = rawIndex;
  const headInjections: string[] = [];

  if (!/charset=/i.test(html)) {
    headInjections.unshift('<meta charset="UTF-8" />');
  }
  if (!/name=["']viewport["']/i.test(html)) {
    headInjections.push('<meta name="viewport" content="width=device-width, initial-scale=1.0" />');
  }
  if (!/cdn\.tailwindcss\.com/i.test(html)) {
    headInjections.push('<script src="https://cdn.tailwindcss.com"></script>');
  }
  if (!/fonts\.googleapis\.com/i.test(html)) {
    headInjections.push(
      '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Poppins:wght@400;500;600;700;800&display=swap" rel="stylesheet" />'
    );
  }
  if (!/unpkg\.com\/lucide/i.test(html)) {
    headInjections.push('<script src="https://unpkg.com/lucide@latest"></script>');
  }
  if (!/chart\.js/i.test(html)) {
    headInjections.push('<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>');
  }

  // Garante que todos os CSS do projeto estejam ligados
  for (const [p, c] of entries) {
    if (p.toLowerCase().endsWith('.css') && c?.trim()) {
      const clean = p.replace(/^\/+/, '');
      if (!html.includes(clean)) {
        headInjections.push(`<link rel="stylesheet" href="./${clean}" />`);
      }
    }
  }

  if (headInjections.length > 0 && /<\/head>/i.test(html)) {
    html = html.replace(/<\/head>/i, `  ${headInjections.join('\n  ')}\n</head>`);
  }

  // Garante inicialização automática do Lucide + fallback de imagens mesmo em HTML estático
  const deployInitScript = `<script>
(function() {
  window.addEventListener('error', function(e) {
    var t = e && e.target;
    if (!t || t.tagName !== 'IMG' || t.dataset.saraImgFallback === 'done') return;
    if (!t.dataset.saraImgFallback) {
      t.dataset.saraImgFallback = 'picsum';
      t.src = 'https://picsum.photos/seed/' + encodeURIComponent((t.alt || 'design').slice(0, 24) || 'modern') + '/800/600';
    } else {
      t.dataset.saraImgFallback = 'done';
      t.src = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#2563eb"/><stop offset="100%" stop-color="#7c3aed"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/></svg>');
    }
  }, true);
  function initIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try { window.lucide.createIcons(); } catch (e) {}
    }
  }
  window.addEventListener('DOMContentLoaded', function() {
    initIcons();
    if (typeof MutationObserver !== 'undefined' && document.body) {
      var timer = null;
      new MutationObserver(function() {
        clearTimeout(timer);
        timer = setTimeout(initIcons, 60);
      }).observe(document.body, { childList: true, subtree: true });
    }
  });
})();
</script>`;

  const missingScripts: string[] = [];
  const jsEntries = sortScriptFilesForExecution(
    entries
      .filter(([p, c]) => /\.(js|mjs)$/i.test(p) && !isBundlerConfigFile(p) && Boolean(c?.trim()))
      .map(([p]) => p)
  );
  for (const jsPath of jsEntries) {
    const clean = jsPath.replace(/^\/+/, '');
    if (!html.includes(clean)) {
      const usesEsm = /^\s*(import|export)\b/m.test(files[jsPath] || '');
      missingScripts.push(
        usesEsm
          ? `<script type="module" src="./${clean}"></script>`
          : `<script src="./${clean}"></script>`
      );
    }
  }

  const bodyAppend = [...missingScripts, ...(html.includes('lucide.createIcons') ? [] : [deployInitScript])].join('\n  ');
  if (bodyAppend && /<\/body>/i.test(html)) {
    html = html.replace(/<\/body>/i, `  ${bodyAppend}\n</body>`);
  }

  return html;
}
