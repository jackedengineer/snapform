import { build, defineConfig, type Plugin } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';

/**
 * The landing page is served without the app (ADR-029). Its script and styles
 * are built by themselves, because the app's build allows one entry, and join
 * the app's files under fixed names.
 */
const landingAssets: Plugin = {
  name: 'snapform-landing-assets',
  apply: 'build',
  applyToEnvironment: ({ name }) => name === 'client',
  async generateBundle(_, bundle) {
    const result = await build({
      root: import.meta.dirname,
      configFile: false,
      logLevel: 'warn',
      publicDir: false,
      build: {
        write: false,
        rolldownOptions: {
          input: ['src/landing/landing.ts', 'src/landing/landing.css'],
        },
      },
    });
    for (const file of 'output' in result ? result.output : []) {
      const source = file.type === 'chunk' ? file.code : file.source;
      const [extension] = file.fileName.match(/\.(js|css)$/) ?? [];
      if (extension && source.length > 1)
        this.emitFile({
          type: 'asset',
          fileName: `assets/landing${extension}`,
          source,
        });
      // The fonts are the app's own, already in its files under the same name.
      else if (!extension && !(file.fileName in bundle))
        throw new Error(`Unexpected landing file: ${file.fileName}`);
    }
  },
};

export default defineConfig(({ command, isPreview }) => ({
  // Auth capability paths must not appear in local request logs.
  logLevel: 'warn',
  plugins: [
    cloudflare({
      viteEnvironment: { name: 'ssr' },
      auxiliaryWorkers:
        command === 'build' || isPreview
          ? [
              { configPath: '../api/wrangler.jsonc' },
              { configPath: '../jobs/wrangler.jsonc' },
            ]
          : [],
      remoteBindings: false,
    }),
    tanstackStart(),
    react(),
    landingAssets,
  ],
  server: { strictPort: true },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: 'form-contracts',
                  test: /\/(?:packages\/contracts\/src\/(?:form|answers|rules|compile|evaluate|intake|draft|publication|public-form|responses|enquiries|response-display|response-csv|notifications)[^/]*\.ts|features\/(?:forms|intake|auth|workspaces)\/(?:api|response-export)\.ts)$/,
                },
                {
                  name: 'ui-runtime',
                  test: /\/(?:@tanstack\/(?:react-router|router-core|react-start-client|start-client-core|react-query|query-core)|react|react-dom|scheduler)\//,
                },
              ],
            },
          },
        },
      },
    },
  },
}));
