import { describe, it, expect, vi } from 'vitest';
import dgmoIntegration from '../src/index.js';

/** What these tests read back from the integration's `updateConfig` call. */
interface ConfigUpdate {
  markdown: {
    remarkPlugins: [
      unknown,
      { mode?: string; fold?: boolean; legacyClassNames?: string[] },
    ][];
    processor?: unknown;
  };
}
type UpdateConfig = (update: ConfigUpdate) => void;
type InjectScript = (stage: string, code: string) => void;

describe('astro-dgmo integration shim', () => {
  it('returns an Astro integration with name "astro-dgmo"', () => {
    const integration = dgmoIntegration();
    expect(integration.name).toBe('astro-dgmo');
    expect(integration.hooks).toBeDefined();
    expect(integration.hooks['astro:config:setup']).toBeInstanceOf(Function);
  });

  // The hook imports remark-dgmo and dgmo cold, which ran past vitest's 5 s
  // default on a loaded gate machine (0.11.19 release). The timeout only says
  // "must not hang"; it asserts nothing about speed.
  it(
    'registers remark-dgmo via updateConfig and injects the client script',
    { timeout: 60_000 },
    async () => {
      const integration = dgmoIntegration({ mode: 'showcase' });
      const updateConfig = vi.fn<UpdateConfig>();
      const injectScript = vi.fn<InjectScript>();
      await integration.hooks['astro:config:setup']!({
        updateConfig,
        injectScript,
      } as never);

      expect(updateConfig).toHaveBeenCalledOnce();
      const arg = updateConfig.mock.calls[0][0];
      expect(arg.markdown.remarkPlugins).toHaveLength(1);
      const [plugin, opts] = arg.markdown.remarkPlugins[0];
      expect(typeof plugin).toBe('function');
      // user-supplied options pass through…
      expect(opts.mode).toBe('showcase');
      // …and the legacy class-name shim is appended automatically
      expect(opts.legacyClassNames).toEqual(
        expect.arrayContaining(['astro-dgmo', 'astro-dgmo-card'])
      );

      // two injections: the client script, then the color-mode stylesheet
      expect(injectScript).toHaveBeenCalledTimes(2);
      const [stage, code] = injectScript.mock.calls[0];
      expect(stage).toBe('page');
      expect(typeof code).toBe('string');
      expect(code.length).toBeGreaterThan(0);
    }
  );

  // 🔴 Issue 507. Under the default `colorMode: 'auto'` every fence renders
  // TWO SVGs, and only `remark-dgmo/client.css` hides the one you are not in.
  // Importing it was a manual step in the consumer's own layout until 0.11.0,
  // so a site that did not know to add it printed the same diagram twice with
  // a green build and no warning. If these go red, that is back.
  describe('color-mode stylesheet (issue 507)', () => {
    async function stagesFor(options?: Parameters<typeof dgmoIntegration>[0]) {
      const injectScript = vi.fn<InjectScript>();
      await dgmoIntegration(options).hooks['astro:config:setup']!({
        updateConfig: vi.fn(),
        injectScript,
      } as never);
      return injectScript.mock.calls as [string, string][];
    }

    it('injects client.css on every page by default', async () => {
      const cssCalls = (await stagesFor()).filter(([, code]) =>
        code.includes('remark-dgmo/client.css')
      );
      expect(cssCalls).toHaveLength(1);
      // `page-ssr` imports the module into every page's frontmatter, which is
      // what makes Vite emit it as a real stylesheet. No other stage does.
      expect(cssCalls[0][0]).toBe('page-ssr');
      expect(cssCalls[0][1]).toContain('import');
    });

    it('skips it under injectClientCss: false, keeping the client script', async () => {
      const calls = await stagesFor({ injectClientCss: false });
      expect(calls.some(([, code]) => code.includes('client.css'))).toBe(false);
      expect(calls.filter(([stage]) => stage === 'page')).toHaveLength(1);
    });

    it('injects it explicitly under injectClientCss: true', async () => {
      const calls = await stagesFor({ injectClientCss: true });
      expect(calls.some(([, code]) => code.includes('client.css'))).toBe(true);
    });
  });

  // Fold in the page is opt-in (#1741): without `fold: true` the page gets
  // no fold code, so the bundler never reaches the renderer's chunks.
  describe('fold in the page (#1741)', () => {
    async function setup(options?: Parameters<typeof dgmoIntegration>[0]) {
      const injectScript = vi.fn<InjectScript>();
      const updateConfig = vi.fn<UpdateConfig>();
      await dgmoIntegration(options).hooks['astro:config:setup']!({
        updateConfig,
        injectScript,
      } as never);
      const [, opts] = updateConfig.mock.calls[0][0].markdown.remarkPlugins[0];
      const pageScripts = (injectScript.mock.calls as [string, string][])
        .filter(([stage]) => stage === 'page')
        .map(([, code]) => code);
      return { opts, pageScripts };
    }

    it('injects no fold code by default', async () => {
      const { opts, pageScripts } = await setup();
      expect(opts.fold).toBeUndefined();
      expect(pageScripts).toHaveLength(1);
      expect(pageScripts.some((c) => c.includes('dgmo:folded'))).toBe(false);
    });

    it('under fold: true passes it to the plugin and injects client-fold.js', async () => {
      const { opts, pageScripts } = await setup({ fold: true });
      expect(opts.fold).toBe(true);
      expect(pageScripts).toHaveLength(2);
      expect(pageScripts[1]).toContain('dgmo:folded');
      expect(pageScripts[0]).not.toContain('dgmo:folded');
    });
  });

  it('preserves user-supplied legacyClassNames in addition to the astro-dgmo aliases', async () => {
    const integration = dgmoIntegration({
      legacyClassNames: ['custom-alias'],
    });
    const updateConfig = vi.fn<UpdateConfig>();
    const injectScript = vi.fn<InjectScript>();
    await integration.hooks['astro:config:setup']!({
      updateConfig,
      injectScript,
    } as never);
    const [, opts] = updateConfig.mock.calls[0][0].markdown.remarkPlugins[0];
    expect(opts.legacyClassNames).toEqual([
      'custom-alias',
      'astro-dgmo',
      'astro-dgmo-card',
    ]);
  });
});

// 🔴 Astro 7 does not run remark plugins, and does it quietly — a green build
// with every diagram missing. These cover the three answers the hook can get
// when it asks what Markdown processor it has, because the difference between
// them is the difference between a page of diagrams and a page of nothing.
//
// `@astrojs/markdown-remark` is stubbed rather than installed-and-imported: the
// real module is an optional peer, so a test importing it directly would pass
// or fail on whether someone happened to install it.
describe('the Markdown processor Astro 7 hands us', () => {
  const setup = async (
    config: unknown,
    markdownRemark?: Record<string, unknown>
  ) => {
    vi.resetModules();
    if (markdownRemark) {
      vi.doMock('@astrojs/markdown-remark', () => markdownRemark);
    } else {
      vi.doMock('@astrojs/markdown-remark', () => {
        throw new Error('not installed');
      });
    }
    const { default: integration } = await import('../src/index.js');
    const updateConfig = vi.fn<UpdateConfig>();
    const injectScript = vi.fn<InjectScript>();
    const warn = vi.fn();
    await integration().hooks['astro:config:setup']!({
      config,
      updateConfig,
      injectScript,
      logger: { warn },
    } as never);
    return { updateConfig, warn };
  };

  const unifiedProcessor = (plugins: unknown[] = []) => ({
    name: 'unified',
    options: { remarkPlugins: plugins, rehypePlugins: [], remarkRehype: {} },
  });

  it('on Astro 4-6 there is no processor, so it registers a remark plugin as before', async () => {
    const { updateConfig, warn } = await setup({ markdown: {} });
    expect(updateConfig).toHaveBeenCalledOnce();
    expect(updateConfig.mock.calls[0][0].markdown.remarkPlugins).toHaveLength(
      1
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('joins a unified processor the site already chose, rather than replacing it', async () => {
    // Replacing would silently delete every other plugin the site configured,
    // which is the same class of quiet breakage this whole change exists for.
    const theirPlugin = () => {};
    const processor = unifiedProcessor([theirPlugin]);
    const { updateConfig, warn } = await setup(
      { markdown: { processor } },
      { unified: () => unifiedProcessor(), isUnifiedProcessor: () => true }
    );
    expect(processor.options.remarkPlugins).toHaveLength(2);
    expect(processor.options.remarkPlugins[0]).toBe(theirPlugin);
    expect(updateConfig).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('takes over a processor that cannot run us, and says so out loud', async () => {
    const built = unifiedProcessor();
    const { updateConfig, warn } = await setup(
      { markdown: { processor: { name: 'satteri' } } },
      {
        unified: (opts: { remarkPlugins: unknown[] }) => {
          built.options.remarkPlugins = opts.remarkPlugins;
          return built;
        },
        isUnifiedProcessor: () => false,
      }
    );
    expect(updateConfig).toHaveBeenCalledOnce();
    expect(updateConfig.mock.calls[0][0].markdown.processor).toBe(built);
    expect(built.options.remarkPlugins).toHaveLength(1);
    // The warning must name the processor it displaced — "something was
    // replaced" is not actionable, "satteri was replaced" is.
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toContain('satteri');
  });

  // 🔴 The takeover must carry what earlier integrations already registered.
  // Starlight pushes its aside/directive remark plugins into
  // `config.markdown.remarkPlugins`, where Sätteri never looks — and the first
  // version of this takeover rebuilt the pipeline as `[ourPlugin]` alone, so
  // every `:::note` on a Starlight site rendered as literal `:::` text while
  // the diagrams worked (issue 191). Theirs first, ours appended; rehype and
  // the site's own Markdown semantics ride along.
  it('carries previously registered plugins and settings into the takeover', async () => {
    const theirRemark = () => {};
    const theirRehype = () => {};
    const captured: Record<string, unknown> = {};
    const built = unifiedProcessor();
    const { updateConfig, warn } = await setup(
      {
        markdown: {
          processor: { name: 'satteri' },
          remarkPlugins: [theirRemark],
          rehypePlugins: [theirRehype],
          gfm: false,
          smartypants: false,
        },
      },
      {
        unified: (opts: Record<string, unknown>) => {
          Object.assign(captured, opts);
          return built;
        },
        isUnifiedProcessor: () => false,
      }
    );
    expect(updateConfig).toHaveBeenCalledOnce();
    expect(captured['remarkPlugins']).toHaveLength(2);
    expect((captured['remarkPlugins'] as unknown[])[0]).toBe(theirRemark);
    expect(captured['rehypePlugins']).toEqual([theirRehype]);
    expect(captured['gfm']).toBe(false);
    expect(captured['smartypants']).toBe(false);
    // And the warning counts what it carried, so a site owner reading it can
    // tell a full pipeline from an empty one.
    expect(warn.mock.calls[0][0]).toContain('1 remark');
    expect(warn.mock.calls[0][0]).toContain('1 rehype');
  });

  // 🔴 The trap the carry above CANNOT fix: an integration that ran before us
  // and registered into the Sätteri processor's OWN options (Starlight's
  // asides live in `mdastPlugins`). Those are lost with the processor, so the
  // takeover must say so and name the fix — list dgmo() first.
  it('warns when the replaced processor carries plugins we cannot save', async () => {
    const { warn } = await setup(
      {
        markdown: {
          processor: {
            name: 'satteri',
            options: {
              mdastPlugins: [() => {}, () => {}],
              hastPlugins: [() => {}],
            },
          },
        },
      },
      {
        unified: () => unifiedProcessor(),
        isUnifiedProcessor: () => false,
      }
    );
    const stranded = warn.mock.calls.find(
      (c: string[]) =>
        typeof c[0] === 'string' && c[0].includes('CANNOT be carried over')
    );
    expect(stranded).toBeDefined();
    expect(stranded![0]).toContain('3 plugin(s)');
    expect(stranded![0]).toContain('BEFORE');
  });
});
