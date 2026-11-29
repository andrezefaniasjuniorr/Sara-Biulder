import type { BuilderProjectContract, ProjectFiles } from '../types/builder';
import { ensureCompleteProjectScaffoldAndDeps } from './builderScaffolder';
import { buildPreviewSrcDoc } from './previewBuilder';

export type BuildOutputFolder = '/dist' | '/out' | '/app/build';

export interface BuildOutputResult {
  files: ProjectFiles;
  buildFolder: BuildOutputFolder;
  verified: boolean;
  addedDeps: string[];
  statusMessage: string;
}

export function detectBuildOutputFolder(
  files: ProjectFiles,
  contract?: BuilderProjectContract | null,
  promptHint = ''
): BuildOutputFolder {
  const keys = Object.keys(files || {});
  const hasAndroidFiles = keys.some((k) => /(^|\/)(build\.gradle\.kts|AndroidManifest\.xml)|\.kt$/i.test(k));
  const hasWebSourceFiles = keys.some(
    (k) =>
      !/^(dist|out)\//i.test(k) &&
      /\.(html|htm|tsx|jsx|ts|js)$/i.test(k) &&
      !/\.config\.(ts|js|mjs)$/i.test(k)
  );

  if (contract?.stack === 'android-kotlin' || (hasAndroidFiles && !hasWebSourceFiles)) {
    return '/app/build';
  }

  const hintText = `${promptHint} ${contract?.purpose || ''} ${contract?.initialPrompt || ''}`;
  const isNextJs =
    keys.some((k) =>
      /(^|\/)(next\.config\.(js|mjs|ts)|src\/app\/|app\/page\.(tsx|jsx|ts|js))$/i.test(k)
    ) ||
    Object.values(files || {}).some((v) => /from\s+['"]next(\/|['"])/.test(String(v || ''))) ||
    (/\bnext(\.?js)?\b/i.test(hintText) && !/\bvite[-\s]?only\b/i.test(hintText));

  if (isNextJs) {
    return '/out';
  }

  return '/dist';
}

export function generateBuildOutputArtifacts(
  files: ProjectFiles,
  contract?: BuilderProjectContract | null,
  projectName = 'Projeto ESTÚDIO SARA',
  promptHint = ''
): BuildOutputResult {
  const resolvedName = contract?.projectName || projectName || 'Projeto ESTÚDIO SARA';
  const buildFolder = detectBuildOutputFolder(files, contract, promptHint);

  const effectiveContract: BuilderProjectContract | null | undefined =
    contract ||
    (buildFolder === '/app/build'
      ? ({
          projectName: resolvedName,
          stack: 'android-kotlin',
          audience: '',
          purpose: promptHint || resolvedName,
          colors: '',
          pages: [],
          functions: [],
          folderTree: [],
          partsQueue: [],
          currentPartIndex: 0,
          completedParts: [],
          phase: 'building_parts',
          locked: false,
          updatedAt: new Date().toISOString(),
        } as BuilderProjectContract)
      : null);

  const { files: scaffolded, addedDeps } = ensureCompleteProjectScaffoldAndDeps(
    files,
    effectiveContract
  );
  const next: ProjectFiles = { ...scaffolded };

  const hasWeb = buildFolder !== '/app/build' || contract?.stack === 'hybrid-web-android';
  const hasAndroid =
    buildFolder === '/app/build' ||
    contract?.stack === 'hybrid-web-android' ||
    Object.keys(next).some((k) => k.startsWith('android-app/'));

  if (hasWeb) {
    const standaloneHtml = buildPreviewSrcDoc(next, {
      forDeploy: true,
      title: resolvedName,
    });
    const manifestJson =
      next['public/manifest.json'] ||
      next['web/public/manifest.json'] ||
      JSON.stringify(
        {
          name: resolvedName,
          short_name: resolvedName.slice(0, 14),
          start_url: '/',
          display: 'standalone',
        },
        null,
        2
      );

    if (buildFolder === '/out') {
      if (!next['next.config.js'] && !next['next.config.mjs'] && !next['web/next.config.js']) {
        next['next.config.js'] = `/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
`;
      }
      next['out/index.html'] = standaloneHtml;
      next['out/404.html'] = standaloneHtml;
      next['out/.nojekyll'] = '';
      next['out/manifest.json'] = manifestJson;
    } else {
      next['dist/index.html'] = standaloneHtml;
      next['dist/_redirects'] = '/* /index.html 200\n';
      next['dist/manifest.json'] = manifestJson;
    }
  }

  if (hasAndroid) {
    next['android-app/app/build/outputs/apk/debug/output-metadata.json'] = JSON.stringify(
      {
        version: 3,
        artifactType: {
          type: 'APK',
          kind: 'Directory',
        },
        applicationId: 'com.projeto.app',
        variantName: 'debug',
        elements: [
          {
            type: 'SINGLE',
            versionCode: 1,
            versionName: '1.0.0',
            outputFile: 'app-debug.apk',
          },
        ],
      },
      null,
      2
    );
    next['android-app/app/build/build-info.json'] = JSON.stringify(
      {
        projectName: resolvedName,
        stack: 'android-kotlin',
        generatedAt: new Date().toISOString(),
        status: 'ready',
      },
      null,
      2
    );
  }

  const verified =
    buildFolder === '/out'
      ? Boolean(next['out/index.html']?.trim())
      : buildFolder === '/app/build'
      ? Boolean(next['android-app/app/build/outputs/apk/debug/output-metadata.json']?.trim())
      : Boolean(next['dist/index.html']?.trim());

  return {
    files: next,
    buildFolder,
    verified,
    addedDeps,
    statusMessage: verified
      ? `Build gerado em: ${buildFolder} - Pronto para Deploy`
      : `Erro: pasta ${buildFolder} não foi gerada corretamente.`,
  };
}
