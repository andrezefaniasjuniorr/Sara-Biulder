import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const ROOT_DIR = process.cwd();
const STORAGE_ROOT = path.resolve(ROOT_DIR, 'storage');
const DIRS = {
  docs: path.join(STORAGE_ROOT, 'docs'),
  slides: path.join(STORAGE_ROOT, 'slides'),
  images: path.join(STORAGE_ROOT, 'images'),
  uploads: path.join(STORAGE_ROOT, 'uploads'),
};
const INDEX_PATH = path.join(STORAGE_ROOT, 'index.json');

export function ensureStorageStructure() {
  if (!fs.existsSync(STORAGE_ROOT)) fs.mkdirSync(STORAGE_ROOT, { recursive: true });
  for (const dir of Object.values(DIRS)) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(INDEX_PATH)) {
    fs.writeFileSync(INDEX_PATH, JSON.stringify([], null, 2), 'utf8');
  }
  return { root: STORAGE_ROOT, dirs: DIRS, indexPath: INDEX_PATH };
}

export function readStorageIndex() {
  ensureStorageStructure();
  try {
    const raw = fs.readFileSync(INDEX_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeStorageIndex(entries) {
  ensureStorageStructure();
  const safeList = Array.isArray(entries) ? entries.slice(0, 300) : [];
  fs.writeFileSync(INDEX_PATH, JSON.stringify(safeList, null, 2), 'utf8');
  return safeList;
}

function sanitizeFilenameSegment(raw) {
  return (
    String(raw || 'Documento')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 56) || 'Documento'
  );
}

function resolveTargetFolder(tipo) {
  if (tipo === 'slides') return { folderKey: 'slides', dir: DIRS.slides, relDir: 'storage/slides' };
  if (tipo === 'image') return { folderKey: 'images', dir: DIRS.images, relDir: 'storage/images' };
  if (tipo === 'upload') return { folderKey: 'uploads', dir: DIRS.uploads, relDir: 'storage/uploads' };
  return { folderKey: 'docs', dir: DIRS.docs, relDir: 'storage/docs' };
}

export function saveToDiskStorage({
  id,
  titulo,
  tipo = 'pdf',
  tema = 'custom',
  ext,
  base64Data,
  blueprint,
  engineUsed,
  originalName,
  extraImages = [],
}) {
  ensureStorageStructure();

  const today = new Date().toISOString().slice(0, 10);
  const resolvedExt =
    ext ||
    (tipo === 'slides'
      ? 'pptx'
      : tipo === 'word'
      ? 'docx'
      : tipo === 'excel'
      ? 'xlsx'
      : tipo === 'image'
      ? 'png'
      : 'pdf');

  const safeSlug = sanitizeFilenameSegment(originalName || titulo || 'Documento');
  const tipoSuffix =
    tipo === 'slides'
      ? 'Slides'
      : tipo === 'word'
      ? 'Word'
      : tipo === 'excel'
      ? 'Excel'
      : tipo === 'image'
      ? 'Imagem'
      : tipo === 'upload'
      ? 'Upload'
      : 'PDF';

  const baseName =
    tipo === 'upload' && originalName
      ? `${today}_${safeSlug}`
      : `${today}_${safeSlug}_${tipoSuffix}.${resolvedExt.replace(/^\./, '')}`;

  const { dir, relDir } = resolveTargetFolder(tipo);
  let finalName = baseName;
  let fullPath = path.join(dir, finalName);
  if (fs.existsSync(fullPath)) {
    const suffix = String(Date.now()).slice(-4);
    const dotIdx = baseName.lastIndexOf('.');
    finalName =
      dotIdx > 0
        ? `${baseName.slice(0, dotIdx)}_${suffix}${baseName.slice(dotIdx)}`
        : `${baseName}_${suffix}`;
    fullPath = path.join(dir, finalName);
  }

  let sizeBytes = 0;
  if (typeof base64Data === 'string' && base64Data.length > 0) {
    const cleanB64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const buf = Buffer.from(cleanB64, 'base64');
    fs.writeFileSync(fullPath, buf);
    sizeBytes = buf.length;
  } else if (blueprint) {
    const jsonFallback = JSON.stringify(blueprint, null, 2);
    fs.writeFileSync(fullPath, jsonFallback, 'utf8');
    sizeBytes = Buffer.byteLength(jsonFallback, 'utf8');
  }

  // Salvar figuras/diagramas gerados em storage/images/
  const savedImages = [];
  if (Array.isArray(extraImages)) {
    extraImages.forEach((img, idx) => {
      if (!img?.base64 && !img?.dataUrl) return;
      const rawImg = img.dataUrl || img.base64;
      const cleanImgB64 = String(rawImg).includes(',') ? String(rawImg).split(',')[1] : String(rawImg);
      const imgName = `${today}_${safeSlug}_Figura_${idx + 1}.png`;
      const imgAbs = path.join(DIRS.images, imgName);
      try {
        fs.writeFileSync(imgAbs, Buffer.from(cleanImgB64, 'base64'));
        savedImages.push(`storage/images/${imgName}`);
      } catch {
        // ignore single image write error
      }
    });
  }

  const relPath = `${relDir}/${finalName}`;
  const entry = {
    id: id || `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    nome: finalName,
    titulo: String(titulo || finalName),
    tipo,
    data: today,
    createdAt: new Date().toISOString(),
    tema: String(tema || 'custom'),
    caminho: relPath,
    sizeBytes,
    engineUsed: engineUsed || 'SARA v4.0 Engine',
    savedImages,
    blueprint: blueprint || undefined,
  };

  const current = readStorageIndex().filter((e) => e?.caminho !== relPath && e?.id !== entry.id);
  const updated = writeStorageIndex([entry, ...current]);
  return { entry, totalCount: updated.length };
}

export function resolveSafeStorageFile(relOrName) {
  ensureStorageStructure();
  const clean = String(relOrName || '').replace(/^\/+/, '');
  const candidate = clean.startsWith('storage/')
    ? path.resolve(ROOT_DIR, clean)
    : path.resolve(STORAGE_ROOT, clean);
  if (!candidate.startsWith(STORAGE_ROOT + path.sep) && candidate !== INDEX_PATH) {
    return null;
  }
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
    return null;
  }
  return candidate;
}

export function deleteFromDiskStorage({ id, deleteLast = false }) {
  const current = readStorageIndex();
  if (current.length === 0) {
    return { deleted: null, remaining: [] };
  }
  const target = deleteLast ? current[0] : current.find((e) => e.id === id || e.caminho === id || e.nome === id);
  if (!target) {
    return { deleted: null, remaining: current };
  }

  const absFile = resolveSafeStorageFile(target.caminho);
  if (absFile) {
    try {
      fs.unlinkSync(absFile);
    } catch {
      // ignore unlink fail
    }
  }
  if (Array.isArray(target.savedImages)) {
    for (const imgRel of target.savedImages) {
      const absImg = resolveSafeStorageFile(imgRel);
      if (absImg) {
        try {
          fs.unlinkSync(absImg);
        } catch {
          // ignore
        }
      }
    }
  }

  const remaining = current.filter((e) => e.id !== target.id);
  writeStorageIndex(remaining);
  return { deleted: target, remaining };
}

let cachedDeps = null;
let cachedDepsAt = 0;

export async function inspectDocumentDependencies(forceRefresh = false) {
  if (!forceRefresh && cachedDeps && Date.now() - cachedDepsAt < 60_000) {
    return cachedDeps;
  }

  const pkgJsonPath = path.resolve(ROOT_DIR, 'package.json');
  let nodePackages = {};
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    for (const name of ['jspdf', 'pptxgenjs', 'docx', 'xlsx', 'file-saver', 'marked', 'html2canvas']) {
      nodePackages[name] = Boolean(allDeps[name]);
    }
  } catch {
    nodePackages = { jspdf: true, pptxgenjs: true, docx: true, xlsx: true, 'file-saver': true };
  }

  let pythonCheck = {
    available: false,
    pythonVersion: null,
    packages: {
      reportlab: false,
      weasyprint: false,
      'python-pptx': false,
      pillow: false,
      matplotlib: false,
      fpdf2: false,
      markdown: false,
      'python-docx': false,
      requests: false,
      PyPDF2: false,
      pdfplumber: false,
    },
    missing: [
      'reportlab',
      'weasyprint',
      'python-pptx',
      'pillow',
      'matplotlib',
      'fpdf2',
      'markdown',
      'python-docx',
      'requests',
      'PyPDF2',
      'pdfplumber',
    ],
    installCommand:
      'pip install reportlab weasyprint python-pptx pillow matplotlib fpdf2 markdown python-docx requests PyPDF2 pdfplumber',
  };

  const pyScript = path.resolve(ROOT_DIR, 'scripts', 'sara_doc_engine.py');
  if (fs.existsSync(pyScript)) {
    try {
      const { stdout } = await execFileAsync('python3', [pyScript, '--check'], { timeout: 4000 });
      const parsed = JSON.parse(String(stdout || '').trim());
      pythonCheck = {
        available: true,
        pythonVersion: parsed.pythonVersion || '3',
        packages: parsed.packages || pythonCheck.packages,
        missing: Array.isArray(parsed.missing) ? parsed.missing : [],
        installCommand: parsed.installCommand || pythonCheck.installCommand,
      };
    } catch {
      // keep pythonCheck defaults
    }
  }

  const pythonReady =
    pythonCheck.available &&
    Boolean(pythonCheck.packages?.reportlab) &&
    Boolean(pythonCheck.packages?.['python-pptx']) &&
    Boolean(pythonCheck.packages?.matplotlib);

  const result = {
    ok: true,
    activeEngine: pythonReady
      ? 'Python ReportLab + python-pptx + Matplotlib'
      : 'SARA v4.0 Native Motor (jsPDF Times/Platypus-Grade + PptxGenJS 16:9 + Canvas Charts + docx)',
    pythonReady,
    python: pythonCheck,
    nodePackages,
    storageReady: Boolean(ensureStorageStructure()),
    checkedAt: new Date().toISOString(),
  };

  cachedDeps = result;
  cachedDepsAt = Date.now();
  return result;
}
