import type {
  AdaptiveDocumentBlueprint,
  DocumentDependencyStatus,
  DocumentFormat,
  DocumentStorageEntry,
} from '../types/builder';

const LOCAL_STORAGE_INDEX_KEY = 'sara_v4_storage_index_v1';

function readLocalCache(): DocumentStorageEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_INDEX_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalCache(entries: DocumentStorageEntry[]): void {
  try {
    // Guardar até 40 entradas completas no cache local sem estourar quota
    const trimmed = entries.slice(0, 40).map((item, idx) => ({
      ...item,
      dataUrl: idx < 10 ? item.dataUrl : undefined,
    }));
    localStorage.setItem(LOCAL_STORAGE_INDEX_KEY, JSON.stringify(trimmed));
  } catch {
    try {
      const compact = entries.slice(0, 15).map((item) => ({
        ...item,
        dataUrl: undefined,
      }));
      localStorage.setItem(LOCAL_STORAGE_INDEX_KEY, JSON.stringify(compact));
    } catch {
      // ignore quota
    }
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(new Error('Falha ao converter ficheiro para base64.'));
    reader.readAsDataURL(blob);
  });
}

function sanitizeLocalSlug(raw: string): string {
  return (
    String(raw || 'Documento')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 52) || 'Documento'
  );
}

export async function checkDocumentDependencies(forceRefresh = false): Promise<DocumentDependencyStatus> {
  try {
    const res = await fetch(`/api/documents/dependencies${forceRefresh ? '?refresh=1' : ''}`);
    if (res.ok) {
      return (await res.json()) as DocumentDependencyStatus;
    }
  } catch {
    // fallback below
  }
  return {
    ok: true,
    activeEngine: 'SARA v4.0 Native Motor (jsPDF Times + PptxGenJS 16:9 + Canvas Charts + docx)',
    pythonReady: false,
    python: {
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
    },
    nodePackages: {
      jspdf: true,
      pptxgenjs: true,
      docx: true,
      xlsx: true,
      'file-saver': true,
    },
    storageReady: true,
    checkedAt: new Date().toISOString(),
  };
}

export async function listStorageDocuments(): Promise<DocumentStorageEntry[]> {
  const local = readLocalCache();
  try {
    const res = await fetch('/api/storage/index');
    if (res.ok) {
      const data = (await res.json()) as { items?: DocumentStorageEntry[] };
      const diskItems = Array.isArray(data?.items) ? data.items : [];
      const seen = new Set<string>();
      const merged: DocumentStorageEntry[] = [];
      for (const item of [...diskItems, ...local]) {
        const key = item.caminho || item.id;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        merged.push(item);
      }
      merged.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      writeLocalCache(merged);
      return merged;
    }
  } catch {
    // offline or serverless fallback
  }
  return local;
}

export async function saveGeneratedDocumentToStorage(params: {
  blueprint: AdaptiveDocumentBlueprint;
  binaryBlob?: Blob | null;
  extraImages?: Array<{ caption?: string; dataUrl: string }>;
}): Promise<DocumentStorageEntry> {
  const { blueprint, binaryBlob, extraImages = [] } = params;
  const today = new Date().toISOString().slice(0, 10);
  const ext =
    blueprint.format === 'slides'
      ? 'pptx'
      : blueprint.format === 'word'
      ? 'docx'
      : blueprint.format === 'excel'
      ? 'xlsx'
      : 'pdf';
  const suffix =
    blueprint.format === 'slides'
      ? 'Slides'
      : blueprint.format === 'word'
      ? 'Word'
      : blueprint.format === 'excel'
      ? 'Excel'
      : 'PDF';
  const folder = blueprint.format === 'slides' ? 'storage/slides' : 'storage/docs';
  const fallbackName = `${today}_${sanitizeLocalSlug(blueprint.title)}_${suffix}.${ext}`;

  let base64Data = '';
  if (binaryBlob) {
    try {
      base64Data = await blobToBase64(binaryBlob);
    } catch {
      base64Data = '';
    }
  }

  let savedEntry: DocumentStorageEntry | null = null;
  try {
    const res = await fetch('/api/storage/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: blueprint.id,
        titulo: blueprint.title,
        tipo: blueprint.format,
        tema: blueprint.themeCategory,
        ext,
        base64Data,
        blueprint,
        engineUsed: blueprint.engineUsed || 'SARA v4.0 Native Motor',
        extraImages: extraImages.map((img) => ({ dataUrl: img.dataUrl })),
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as { entry?: DocumentStorageEntry };
      if (json?.entry) savedEntry = json.entry;
    }
  } catch {
    // fallback to localStorage cache
  }

  if (!savedEntry) {
    savedEntry = {
      id: blueprint.id,
      nome: fallbackName,
      titulo: blueprint.title,
      tipo: blueprint.format,
      data: today,
      createdAt: new Date().toISOString(),
      tema: blueprint.themeCategory,
      caminho: `${folder}/${fallbackName}`,
      sizeBytes: binaryBlob?.size || 0,
      engineUsed: blueprint.engineUsed || 'SARA v4.0 Native Motor',
      blueprint,
    };
  }

  const prev = readLocalCache().filter(
    (item) => item.id !== savedEntry!.id && item.caminho !== savedEntry!.caminho
  );
  writeLocalCache([savedEntry, ...prev]);
  return savedEntry;
}

export async function saveUserUploadToStorage(params: {
  fileName: string;
  base64OrDataUrl?: string;
  textContent?: string;
  mimeType?: string;
}): Promise<DocumentStorageEntry | null> {
  const { fileName, base64OrDataUrl, textContent } = params;
  const today = new Date().toISOString().slice(0, 10);
  const extMatch = fileName.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch?.[1] || 'txt';

  let base64Data = '';
  if (base64OrDataUrl) {
    base64Data = base64OrDataUrl.includes(',')
      ? base64OrDataUrl.split(',')[1]
      : base64OrDataUrl;
  } else if (textContent) {
    try {
      base64Data = btoa(unescape(encodeURIComponent(textContent)));
    } catch {
      base64Data = '';
    }
  }

  let savedEntry: DocumentStorageEntry | null = null;
  try {
    const res = await fetch('/api/storage/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        titulo: fileName,
        originalName: fileName,
        tipo: 'upload',
        tema: 'upload_utilizador',
        ext,
        base64Data,
        engineUsed: 'Upload do Utilizador',
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as { entry?: DocumentStorageEntry };
      if (json?.entry) savedEntry = json.entry;
    }
  } catch {
    // ignore
  }

  if (!savedEntry) {
    savedEntry = {
      id: `up_${Date.now()}`,
      nome: `${today}_${sanitizeLocalSlug(fileName)}`,
      titulo: fileName,
      tipo: 'upload',
      data: today,
      createdAt: new Date().toISOString(),
      tema: 'upload_utilizador',
      caminho: `storage/uploads/${today}_${sanitizeLocalSlug(fileName)}`,
      dataUrl: base64OrDataUrl,
    };
  }

  const prev = readLocalCache().filter((i) => i.caminho !== savedEntry!.caminho);
  writeLocalCache([savedEntry, ...prev]);
  return savedEntry;
}

export async function findStorageDocument(opts: {
  recent?: boolean;
  dateFilter?: 'today' | 'yesterday';
  format?: DocumentFormat;
  query?: string;
}): Promise<DocumentStorageEntry | null> {
  const all = await listStorageDocuments();
  let pool = all.filter((item) => item.tipo !== 'upload' && item.tipo !== 'image');
  if (opts.format) {
    pool = pool.filter((item) => item.tipo === opts.format);
  }
  if (opts.dateFilter === 'yesterday') {
    const y = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
    pool = pool.filter((item) => item.data === y);
  } else if (opts.dateFilter === 'today') {
    const t = new Date().toISOString().slice(0, 10);
    pool = pool.filter((item) => item.data === t);
  }
  if (opts.query) {
    const q = opts.query.toLowerCase();
    const matched = pool.find(
      (item) =>
        item.titulo.toLowerCase().includes(q) ||
        item.nome.toLowerCase().includes(q) ||
        item.tema.toLowerCase().includes(q)
    );
    if (matched) return matched;
  }
  return pool[0] || null;
}

export async function deleteStorageDocument(opts: {
  id?: string;
  deleteLast?: boolean;
}): Promise<{ deleted: DocumentStorageEntry | null; remaining: DocumentStorageEntry[] }> {
  try {
    const qs = opts.deleteLast
      ? '?last=1'
      : `?id=${encodeURIComponent(opts.id || '')}`;
    const res = await fetch(`/api/storage/item${qs}`, { method: 'DELETE' });
    if (res.ok) {
      const json = (await res.json()) as {
        deleted?: DocumentStorageEntry | null;
        remaining?: DocumentStorageEntry[];
      };
      const local = readLocalCache();
      const deletedId = json.deleted?.id;
      const nextLocal = deletedId ? local.filter((i) => i.id !== deletedId) : local.slice(1);
      writeLocalCache(json.remaining || nextLocal);
      return {
        deleted: json.deleted || null,
        remaining: json.remaining || nextLocal,
      };
    }
  } catch {
    // fallback local
  }

  const local = readLocalCache();
  if (local.length === 0) return { deleted: null, remaining: [] };
  const target = opts.deleteLast
    ? local[0]
    : local.find((i) => i.id === opts.id || i.caminho === opts.id);
  const remaining = target ? local.filter((i) => i.id !== target.id) : local;
  writeLocalCache(remaining);
  return { deleted: target || null, remaining };
}
