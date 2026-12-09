// Blocks every collection can use (SPEC.md, "Site-wide"): captioned code
// listings and embedded players. A marker comment introduces each one, so the
// source stays readable Markdown and a malformed marker fails the build.
//
//   <!-- listing #lst-sources -->
//
//   ```toml
//   …
//   ```
//
//   **Listing 1. Title.** Caption …
//
// becomes <figure id="lst-sources" class="listing"> holding the code block and a
// <figcaption>. The id is optional; the caption paragraph is required.
//
//   <!-- embed #fig-song src="https://w.soundcloud.com/player/?url=…" title="Song, on SoundCloud" height="300" link="https://soundcloud.com/…" -->
//
//   **Figure 2. Title.** Caption …
//
// becomes <figure id="fig-song" class="embed-figure"> holding the provider's own
// player in an iframe, an optional link to the original, and a <figcaption>.
// `src` is copied from the provider's embed snippet and must be on a host in
// EMBED_PROVIDERS; `title` names the player for screen readers.

const NAME = /^[a-z][a-z0-9-]*$/;

// Providers whose players may be embedded, by host. `height` is the default
// iframe height in CSS pixels when the marker doesn't give one.
export const EMBED_PROVIDERS = {
  // SoundCloud's widget: src="https://w.soundcloud.com/player/?url=<track>&visual=true…",
  // as its Share → Embed (or oEmbed) gives it.
  'w.soundcloud.com': { name: 'SoundCloud', height: 300 },
  'www.udio.com': { name: 'Udio', height: 228 },
  'udio.com': { name: 'Udio', height: 228 },
};

function readMarker(html, kind) {
  const m = new RegExp(`^<!--\\s*${kind}\\b([\\s\\S]*?)-->\\s*$`).exec(html.trim());
  if (!m) return null;
  const out = { id: null, attrs: {} };
  const rest = m[1].replace(/\s*(?:#([^\s"]+)|([^\s=]+)="([^"]*)")\s*/g, (_, id, key, value) => {
    if (id !== undefined) {
      if (out.id) throw new Error(`${kind} marker has two ids: ${html}`);
      out.id = id;
    } else {
      if (key in out.attrs) throw new Error(`${kind} marker repeats "${key}"`);
      out.attrs[key] = value;
    }
    return '';
  });
  if (rest.trim()) throw new Error(`unreadable ${kind} marker (near "${rest.trim()}"): ${html}`);
  if (out.id !== null && !NAME.test(out.id)) throw new Error(`${kind} id must be lowercase letters, digits and hyphens: ${html}`);
  return out;
}

export function parseListingMarker(html) {
  const marker = readMarker(html, 'listing');
  if (marker && Object.keys(marker.attrs).length) throw new Error(`a listing marker takes only an #id: ${html}`);
  return marker;
}

export function parseEmbedMarker(html) {
  const marker = readMarker(html, 'embed');
  if (!marker) return null;
  const { src, title, height, link, ...extra } = marker.attrs;
  if (Object.keys(extra).length) throw new Error(`embed marker: unknown attribute(s) ${Object.keys(extra).join(', ')}: ${html}`);
  let url;
  try { url = new URL(src ?? ''); } catch { throw new Error(`embed marker needs src="https://…": ${html}`); }
  const provider = EMBED_PROVIDERS[url.host];
  if (url.protocol !== 'https:' || !provider) {
    throw new Error(`embed src must be https on ${Object.keys(EMBED_PROVIDERS).join(' or ')}: ${html}`);
  }
  if (!title?.trim()) throw new Error(`embed marker needs title="…" naming the player: ${html}`);
  if (height !== undefined && !/^\d{2,4}$/.test(height)) throw new Error(`embed height is a number of pixels: ${html}`);
  if (link !== undefined) {
    let linkUrl;
    try { linkUrl = new URL(link); } catch { throw new Error(`embed link must be a URL: ${html}`); }
    if (linkUrl.protocol !== 'https:') throw new Error(`embed link must be https: ${html}`);
  }
  return { id: marker.id, src: url.href, title: title.trim(), height: Number(height ?? provider.height), link, provider: provider.name };
}

const isCaption = (node) => node?.type === 'paragraph' && node.children[0]?.type !== 'image';
const span = (start, end) => start.position && end.position && { start: start.position.start, end: end.position.end };

export function remarkSiteBlocks() {
  return (tree, file) => {
    const nodes = tree.children;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (node.type !== 'html') continue;
      let listing, embed;
      try {
        listing = parseListingMarker(node.value);
        embed = listing ? null : parseEmbedMarker(node.value);
      } catch (e) { file.fail(e.message, node); }

      if (listing) {
        const code = nodes[i + 1];
        const caption = nodes[i + 2];
        if (code?.type !== 'code') file.fail('<!-- listing --> must be followed by a fenced code block.', node);
        if (!isCaption(caption)) file.fail('A listing\'s code block must be followed by its caption paragraph.', node);
        nodes.splice(i, 3, {
          type: 'listingFigure',
          // From the marker to the caption, so a comment on the listing has source lines.
          position: span(node, caption),
          data: { hName: 'figure', hProperties: { ...(listing.id && { id: listing.id }), className: ['listing'] } },
          children: [code, { ...caption, data: { hName: 'figcaption' } }],
        });
        continue;
      }

      if (embed) {
        const caption = nodes[i + 1];
        if (!isCaption(caption)) file.fail('An embed marker must be followed by its caption paragraph.', node);
        const children = [{
          type: 'embedFrame',
          data: {
            hName: 'div',
            hProperties: { className: ['embed-frame'] },
            hChildren: [{
              type: 'element',
              tagName: 'iframe',
              properties: {
                src: embed.src,
                title: embed.title,
                height: embed.height,
                style: `height: ${embed.height}px`,
                loading: 'lazy',
                allow: 'autoplay; encrypted-media; clipboard-write; fullscreen',
                referrerPolicy: 'strict-origin-when-cross-origin',
                sandbox: 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation',
              },
              children: [],
            }],
          },
        }];
        if (embed.link) {
          children.push({
            type: 'paragraph',
            // The marker's lines: a review comment on the link lands on the marker.
            position: node.position,
            data: { hProperties: { className: ['embed-link'] } },
            children: [{ type: 'link', url: embed.link, children: [{ type: 'text', value: `Open on ${embed.provider}` }] }],
          });
        }
        children.push({ ...caption, data: { hName: 'figcaption' } });
        nodes.splice(i, 2, {
          type: 'embedFigure',
          position: span(node, caption),
          data: {
            hName: 'figure',
            hProperties: { ...(embed.id && { id: embed.id }), className: ['embed-figure'], dataEmbed: embed.provider.toLowerCase() },
          },
          children,
        });
      }
    }
  };
}
