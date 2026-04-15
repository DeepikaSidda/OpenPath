import * as esbuild from 'esbuild';
import { readdirSync } from 'fs';
import { join } from 'path';

const handlersDir = join('src', 'handlers');
const handlers = readdirSync(handlersDir)
  .filter(f => f.endsWith('.ts'))
  .map(f => join(handlersDir, f));

await esbuild.build({
  entryPoints: handlers,
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outdir: 'dist/handlers',
  external: [
    '@aws-sdk/client-dynamodb',
    '@aws-sdk/lib-dynamodb',
    '@aws-sdk/client-s3',
    '@aws-sdk/client-bedrock-runtime',
  ],
  banner: {
    js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);",
  },
});

console.log('Lambda handlers bundled successfully');
