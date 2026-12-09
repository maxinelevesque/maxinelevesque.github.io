// Unit checks for the interactive essay format's Markdown plugins
// (src/lib/essay-format.mjs). The full pipeline, with the sample report and its
// figure code, is checked by scripts/build-essay-sample.mjs.
//   node scripts/check-essay-format.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import remarkMath from 'remark-math';
import { remarkEssayFormat, rehypeEssayBlocks, rehypeColumnNotes, parseFigureMarker } from '../src/lib/essay-format.mjs';
import remarkAbstract from '../src/lib/remark-abstract.mjs';
import { remarkSiteBlocks, parseEmbedMarker, parseListingMarker } from '../src/lib/site-blocks.mjs';

const make = (opts) => createMarkdownProcessor({
  syntaxHighlight: false, smartypants: false,
  remarkPlugins: [remarkMath, remarkAbstract, [remarkEssayFormat, opts]],
  rehypePlugins: [[rehypeEssayBlocks, opts], [rehypeColumnNotes, opts]],
});
const processor = await make({ always: true });
const render = async (md, p = processor) => (await p.render(md)).code;

// The sample report, with the layouts presentation.json would add.
const sample = readFileSync(new URL('../prototypes/essay-format/index.md', import.meta.url), 'utf8')
  .replace(/^---[\s\S]*?\n---\n/, '')
  .replace('#thirds-centered component="fraction-bar" value="1/3"', '#thirds-centered component="fraction-bar" value="1/3" layout="center"')
  .replace('#thirds-full component="fraction-bar" value="1/3"', '#thirds-full component="fraction-bar" value="1/3" layout="full"');
const code = await render(sample);
assert.equal((code.match(/<figure /g) ?? []).length, 3);
for (const [id, layout] of [['thirds-centered', 'center'], ['thirds', 'left'], ['thirds-full', 'full']]) {
  assert.match(code, new RegExp(`<figure id="${id}" class="interactive-figure" data-figure="fraction-bar" data-layout="${layout}" data-figure-attrs="{&#x22;value&#x22;:&#x22;1/3&#x22;}">`));
}
assert.equal((code.match(/<p class="figure-still"><img [^>]*alt="[^"]+"/g) ?? []).length, 3, 'Every figure keeps its still, with alt text.');
assert.equal((code.match(/<figcaption>/g) ?? []).length, 3);
assert.match(code, /<aside class="theorem" aria-label="Equal parts">\s*<p class="container-lead">Theorem\. Equal parts<\/p>/);
assert.match(code, /<details class="disclosure">\s*<summary class="container-lead">What is established<\/summary>/);
assert.match(code, /<details class="disclosure">\s*<summary class="container-lead">Every twelfth, with its proof<\/summary>\s*<div class="table-wrap">\s*<table>/, 'A box can hold a table, which gets its wrapper.');
assert.match(code, /<aside class="abstract" aria-label="Abstract">\s*<p><strong>Abstract\.<\/strong>/);
assert.doesNotMatch(code, /<!--\s*figure|\[!THEOREM\]|\[!DETAILS\]|\[!ESTABLISHED\]|aria-describedby="footnote-label"/);
assert.match(code, /class="footnotes essay-endnotes"/);
assert.match(code, />Notes and footnotes<\/h2>/);
assert.match(code, /data-note-ids="[^"]+"[^>]*hidden/);
assert.ok(code.indexOf('class="footnotes essay-endnotes"') > code.indexOf('This is only a destination'), 'Notes follow the whole article by default.');

// [!ESTABLISHED] is the box's older name: same box, any label.
const older = await render('> [!ESTABLISHED] By level of support\n>\n> Body.');
assert.match(older, /<details class="disclosure">\s*<summary class="container-lead">By level of support<\/summary>/);

// An essay-scale note count, with repeated references and backlinks.
const refs = Array.from({ length: 32 }, (_, i) => `Note ${i + 1}.[^n${i}]`).join(' ');
const definitions = Array.from({ length: 32 }, (_, i) => `[^n${i}]: Note body ${i + 1}.`).join('\n');
const dense = await render(`${refs}\n\nRepeated.[^n0]\n\nFinal paragraph.\n\n${definitions}`);
assert.equal((dense.match(/class="column-note"/g) ?? []).length, 32);
assert.ok(dense.indexOf('class="footnotes essay-endnotes"') > dense.indexOf('Final paragraph.'));
const ids = [...dense.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
assert.equal(new Set(ids).size, ids.length, 'Note and reference ids are unique.');
for (const [, target] of dense.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(target), `Missing anchor: ${target}`);
assert.match(dense, /Back to reference 1-2/);

// Abstracts vs. ordinary quotations (site-wide, unchanged).
const abstractCases = await render('> **Abstract.** A summary.\n>\n> A second paragraph.\n\n> **Observation.** An ordinary quotation.\n\n> A quotation about an **Abstract.**');
assert.equal((abstractCases.match(/<aside class="abstract"/g) ?? []).length, 1);
assert.equal((abstractCases.match(/<blockquote>/g) ?? []).length, 2);

// Outside the essay collections, nothing changes: footnotes, comments, and
// [!THEOREM] quotations render as plain Markdown.
const plain = await make({});
const essayLike = '<!-- figure #f component="x" -->\n\n![a](b.svg)\n\nCaption.\n\n> [!THEOREM] T\n>\n> Body.\n\nText.[^a]\n\n[^a]: Note.';
const outside = (await plain.render(essayLike, { fileURL: new URL('file:///site/src/content/writing/x.md') })).code;
assert.doesNotMatch(outside, /<figure|class="theorem"|essay-endnotes|noted-block/);
const inside = (await plain.render(essayLike, { fileURL: new URL('file:///site/src/content/research/x.md') })).code;
assert.match(inside, /<figure id="f"/);
assert.match(inside, /essay-endnotes/);

// The page switch's place, paragraphs that continue after a display, proof
// links and table wrappers.
const blocksCase = await render([
  'Intro.', '', '<!-- page-switch -->', '',
  'Before,', '', '$$', 'x = y', '$$', 'and after, continuing.', '',
  '$$', 'z', '$$', '', 'A new paragraph.', '',
  '```text', 'S K K x', '```', 'continuing after code.', '',
  'It is [proved](https://example.org/a/B.lean#L3-L9), and [this](https://example.org/a/B.md) is not.', '',
  '| a | b |', '|---|---|', '| 1 | 2 |',
].join('\n'));
assert.match(blocksCase, /<div class="page-switch-slot"><\/div>/);
assert.match(blocksCase, /<p class="continues">and after, continuing\.<\/p>/);
assert.match(blocksCase, /<p>A new paragraph\.<\/p>/);
assert.match(blocksCase, /<p class="continues">continuing after code\.<\/p>/);
assert.match(blocksCase, /<a href="https:\/\/example\.org\/a\/B\.lean#L3-L9" class="proof-link">proved<span class="proof-mark" aria-hidden="true">⊢<\/span><span class="visually-hidden"> \(machine-checked proof in Lean\)<\/span><\/a>/);
assert.match(blocksCase, /<a href="https:\/\/example\.org\/a\/B\.md">this<\/a>/);
const definition = await render('[The eager table](https://example.org/a/T.lean#L128 "Definition: Ix.TC.eagerTable") compiles terms.');
assert.match(definition, /class="proof-link definition">The eager table<span class="proof-mark" aria-hidden="true">:=<\/span><span class="visually-hidden"> \(definition in Lean\)<\/span><\/a>/);
assert.match(blocksCase, /<div class="table-wrap">\s*<table>/);
await assert.rejects(render('<!-- page-switch -->\n\nText.\n\n<!-- page-switch -->'), undefined, 'two switches');

// Cards: the marker goes, the list is the grid, each picture is the card's.
const cards = await render([
  'Before.', '', '<!-- cards -->', '',
  '- ![One.](a.svg) **First.** *Examples.* Text.',
  '- ![Two.](b.svg) **Second.** Text.[^c]', '',
  'After.', '', '[^c]: A note.',
].join('\n'));
assert.match(cards, /<ul class="cards">\s*<li class="card"><img src="a\.svg" alt="One\." class="card-picture"> <strong>First\.<\/strong>/);
assert.equal((cards.match(/<li class="card">/g) ?? []).length, 2);
assert.doesNotMatch(cards, /<!--\s*cards/);
for (const broken of [
  '<!-- cards -->\n\nNo list.',
  '<!-- cards -->\n\n1. ![A.](a.svg) **Ordered.** No.',
  '<!-- cards -->\n\n- **No picture.** Text.',
  '<!-- cards -->\n\n- ![](a.svg) **Empty alt.** Text.',
  '<!-- cards -->\n\n- ![A.](a.svg) No heading.',
]) await assert.rejects(render(broken), undefined, broken);

// Marker grammar.
assert.deepEqual(parseFigureMarker('<!-- figure #fig-reduction component="reduction" calc="tree" -->'),
  { id: 'fig-reduction', component: 'reduction', layout: 'left', attrs: { calc: 'tree' } });
assert.equal(parseFigureMarker('<!-- an ordinary comment -->'), null);
assert.equal(parseFigureMarker('<!-- figures are below -->'), null);
for (const bad of [
  '<!-- figure component="x" -->',                    // no id
  '<!-- figure #f -->',                               // no component
  '<!-- figure #f component="x" layout="wide" -->',   // unknown layout
  '<!-- figure #f component="x" calc=tree -->',       // unquoted value
  '<!-- figure #f #g component="x" -->',              // two ids
  '<!-- figure #f component="x" a="1" a="2" -->',     // repeated attribute
]) assert.throws(() => parseFigureMarker(bad), undefined, bad);

// Incomplete figures fail the build.
for (const broken of [
  '<!-- figure #f component="x" -->\n\nNo image here.\n\nCaption.',
  '<!-- figure #f component="x" -->\n\n![](still.svg)\n\nCaption.',            // empty alt
  '<!-- figure #f component="x" -->\n\n![Alt.](still.svg)',                      // no caption
  '<!-- figure #f component="x" -->\n\n![A.](a.svg)\n\nC.\n\n<!-- figure #f component="x" -->\n\n![A.](a.svg)\n\nC.', // duplicate id
]) await assert.rejects(render(broken), undefined, broken);

// Site-wide blocks: listings and embeds, in every collection.
const blocks = await createMarkdownProcessor({ syntaxHighlight: false, smartypants: false, remarkPlugins: [remarkSiteBlocks] });
const renderBlocks = async (md) => (await blocks.render(md)).code;
const listing = await renderBlocks('<!-- listing #lst-a -->\n\n```toml\nx = 1\n```\n\n**Listing 1. Sources.** A caption.');
assert.match(listing, /<figure id="lst-a" class="listing">\s*<pre><code class="language-toml">x = 1\n<\/code><\/pre>\s*<figcaption><strong>Listing 1\. Sources\.<\/strong> A caption\.<\/figcaption>\s*<\/figure>/);
assert.match(await renderBlocks('<!-- listing -->\n\n```\nx\n```\n\nCaption.'), /<figure class="listing">/, 'A listing id is optional.');
const embed = await renderBlocks('<!-- embed #fig-song src="https://www.udio.com/embed/abc" title="A song, on Udio" height="240" link="https://www.udio.com/songs/abc" -->\n\n**Figure 1. A song.** Caption.');
assert.match(embed, /<figure id="fig-song" class="embed-figure" data-embed="udio">\s*<div class="embed-frame"><iframe src="https:\/\/www\.udio\.com\/embed\/abc" title="A song, on Udio" height="240" style="height: 240px" loading="lazy"[^>]*sandbox="[^"]+"><\/iframe><\/div>\s*<p class="embed-link"><a href="https:\/\/www\.udio\.com\/songs\/abc">Open on Udio<\/a><\/p>\s*<figcaption><strong>Figure 1\. A song\.<\/strong> Caption\.<\/figcaption>/);
assert.equal(parseEmbedMarker('<!-- embed src="https://udio.com/x" title="T" -->').height, 228, 'A provider supplies a default height.');
const cloud = await renderBlocks('<!-- embed src="https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F1&visual=true" title="T" link="https://soundcloud.com/a/b" -->\n\nCaption.');
assert.match(cloud, /data-embed="soundcloud"[\s\S]*src="https:\/\/w\.soundcloud\.com\/player\/\?url=https%3A%2F%2Fapi\.soundcloud\.com%2Ftracks%2F1&#x26;visual=true"[^>]*height="300"[\s\S]*Open on SoundCloud/);
assert.throws(() => parseEmbedMarker('<!-- embed src="https://soundcloud.com/a/b" title="T" -->'), undefined, 'A track page is not the player.');
assert.equal(parseListingMarker('<!-- an ordinary comment -->'), null);
assert.equal(parseEmbedMarker('<!-- embedded below -->'), null);
for (const bad of [
  '<!-- listing #lst-a extra="1" -->',
  '<!-- embed src="https://example.com/player" title="T" -->',      // host not allowed
  '<!-- embed src="http://www.udio.com/embed/x" title="T" -->',     // not https
  '<!-- embed src="https://www.udio.com/embed/x" -->',              // no title
  '<!-- embed src="https://www.udio.com/embed/x" title="T" height="tall" -->',
  '<!-- embed src="https://www.udio.com/embed/x" title="T" autoplay="1" -->',
  '<!-- embed src="https://www.udio.com/embed/x" title="T" link="javascript:alert(1)" -->',
]) assert.throws(() => parseListingMarker(bad) ?? parseEmbedMarker(bad), undefined, bad);
for (const broken of [
  '<!-- listing -->\n\nNot code.\n\nCaption.',
  '<!-- listing -->\n\n```\nx\n```',
  '<!-- embed src="https://www.udio.com/embed/x" title="T" -->',
]) await assert.rejects(renderBlocks(broken), undefined, broken);

// Margin notes reach dialogues; the rest of the format doesn't.
const notes = await createMarkdownProcessor({ syntaxHighlight: false, smartypants: false,
  remarkPlugins: [remarkEssayFormat], rehypePlugins: [rehypeEssayBlocks, rehypeColumnNotes] });
const dialogue = (await notes.render('Text.[^a]\n\n> [!DETAILS] Box\n>\n> Body.\n\n[^a]: Note.', { fileURL: new URL('file:///site/src/content/dialogues/x.md') })).code;
assert.match(dialogue, /class="noted-block"/);
assert.match(dialogue, /class="footnotes essay-endnotes"/);
assert.doesNotMatch(dialogue, /class="disclosure"/, 'Dialogues get margin notes only.');

console.log('Essay format checks passed: figure markers and fallbacks, layouts, containers, abstracts, 32 margin notes, page switch, continuing paragraphs, proof and definition links, tables, cards, collection scoping; listings and embeds; dialogue margin notes.');
