import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { posix, relative as relativePath } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = (path) => new URL(path, import.meta.url);
const content = JSON.parse(await readFile(file('content.json'), 'utf8'));
const output = file('dist/');
const sorted = (records) => [...records].sort((a, b) => a.order - b.order);
const collections = sorted(content.collections);
const demos = sorted(content.demos);
const collectionRoute = (slug) => `simulations/${slug}/`;
const demoRoute = (demo) => `${collectionRoute(demo.collection)}${demo.slug}/`;
const topics = new Map(collections.map((collection) => [collection.slug, collection]));
const featured = demos.find((demo) => `${demo.collection}/${demo.slug}` === content.home.featured);
const assetPath = file('assets/');
const assetDirectory = fileURLToPath(assetPath);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 12);
const styleRevision = digest(await readFile(new URL('site.css', assetPath)));
const modulePaths = (await readdir(assetPath, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && /\.m?js$/.test(entry.name))
  .map((entry) => posix.join(relativePath(assetDirectory, entry.parentPath).replaceAll('\\', '/'), entry.name));
const moduleAssets = new Map(await Promise.all(modulePaths.sort().map(async (path) =>
  [path, await readFile(new URL(path, assetPath))])));
const moduleDirectory = `modules-${digest(JSON.stringify([...moduleAssets].map(([path, bytes]) => [path, digest(bytes)])))}`;

const escape = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

function relative(from, target) {
  const path = posix.relative(from || '.', target || '.');
  if (!path) return './';
  return !target || target.endsWith('/') ? `${path}/` : path;
}

const nav = [['Home', ''], ['Research', 'research/'], ['Simulations', 'simulations/'], ['About', 'about/']];

function layout(route, section, title, body, engine) {
  const home = relative(route, '');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(route ? `${title} | ${content.siteName}` : content.siteName)}</title>
  <meta name="theme-color" content="#f7f5f1">
  <link rel="stylesheet" href="${relative(route, 'assets/site.css')}?v=${styleRevision}">
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to content</a>
  <header class="site-header">
    <div class="shell header-inner">
      <a class="wordmark" href="${home}">${escape(content.siteName)}</a>
      <nav aria-label="Main navigation">
        <ul>${nav.map(([label, target]) => {
          const current = section === target ? ` aria-current="${route === target ? 'page' : 'location'}"` : '';
          return `<li><a href="${relative(route, target)}"${current}>${label}</a></li>`;
        }).join('')}</ul>
      </nav>
    </div>
  </header>
  <main id="main-content" class="shell ${route ? 'inner-page' : 'home-page'}" tabindex="-1">
    ${body}
  </main>
  <footer class="site-footer"><div class="shell footer-inner">
    <span>${escape(content.siteName)}</span><span>Soft matter &amp; statistical physics</span>
  </div></footer>
  ${engine ? `<script type="module" src="${escape(relative(route, `assets/${moduleDirectory}/${engine}`))}"></script>` : ''}
</body>
</html>
`;
}

function heading(title, description) {
  return `<header class="page-heading">
    <h1>${escape(title)}</h1>
    <p class="intro">${escape(description)}</p>
  </header>`;
}

function preview(route, record, eager = false) {
  return `<img src="${escape(relative(route, `assets/previews/${record.image}`))}" alt="${escape(record.alt ?? '')}" width="1200" height="660"${eager ? ' fetchpriority="high"' : ''}>`;
}

const arrow = '<span class="arrow" aria-hidden="true">↗</span>';

function card(route, target, record) {
  return `<article class="card">
    <a href="${relative(route, target)}">
      ${preview(route, record)}
      <div class="card-copy">
        <h2>${escape(record.title)}</h2>${arrow}
        <p>${escape(record.description)}</p>
      </div>
    </a>
  </article>`;
}

function breadcrumb(route, ancestors, title) {
  return `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>
    ${ancestors.map(([label, target]) => `<li><a href="${relative(route, target)}">${escape(label)}</a></li>`).join('')}
    <li aria-current="page">${escape(title)}</li>
  </ol></nav>`;
}

function references(items) {
  if (!items?.length) return '';
  return `<ul class="references">${items.map(({ title, url }) => `<li>${url
    ? `<a href="${escape(url)}">${escape(title)}</a>`
    : escape(title)}</li>`).join('')}</ul>`;
}

const routes = new Map();
function addPage(route, section, title, body, engine) {
  if (routes.has(route)) throw new Error(`Duplicate page route: /${route}`);
  routes.set(route, layout(route, section, title, body, engine));
}

const simulations = 'simulations/';
if (!featured) throw new Error('Choose an existing demo for home.featured.');
for (const record of [...collections, ...demos]) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(record.slug)) throw new Error(`Invalid slug: ${record.slug}`);
  await readFile(file(`assets/previews/${record.image}`));
}
for (const demo of demos) {
  if (!topics.has(demo.collection)) throw new Error(`Unknown collection for demo: ${demo.slug}`);
  if (demo.engine && !moduleAssets.has(demo.engine)) throw new Error(`Unknown simulation module: ${demo.engine}`);
}

addPage('', '', content.siteName, `
  <div class="home-layout">
    <section class="home-intro">
      <h1>${escape(content.siteName)}</h1>
      <p class="intro">${escape(content.home.intro)}</p>
      <div class="home-actions">
        <a class="button primary" href="${simulations}">Explore simulations <span aria-hidden="true">→</span></a>
        <a class="button secondary" href="research/">Research</a>
      </div>
    </section>
    <section class="featured" aria-label="Featured simulation">
      <div class="preview-label"><p class="eyebrow">Featured simulation</p><p>Schematic preview</p></div>
      <a class="feature-link" href="${demoRoute(featured)}">
        <div class="feature-image">${preview('', featured, true)}</div>
        <div class="card-copy">
          <h2>${escape(featured.title)}</h2>${arrow}
          <p>${escape(featured.description)}</p>
        </div>
      </a>
    </section>
  </div>`);

addPage('research/', 'research/', 'Research', `
  ${heading('Research', content.research.intro)}
  <div class="research-themes">
    ${content.research.themes.map((theme) => {
      const topic = topics.get(theme.collection);
      if (!topic) throw new Error(`Unknown collection for research theme: ${theme.collection}`);
      return `<section class="research-theme">
        <h2>${escape(theme.title)}</h2>
        <div class="prose">
          <p>${escape(theme.description)}</p>
          <a class="text-link" href="${relative('research/', collectionRoute(topic.slug))}">${escape(topic.title)} simulations <span aria-hidden="true">→</span></a>
          ${theme.publications?.length ? `<h3>Selected publications</h3>${references(theme.publications)}` : ''}
        </div>
      </section>`;
    }).join('')}
  </div>`);

addPage(simulations, simulations, 'Simulations', `
  ${heading('Simulations', content.simulationsIntro)}
  <div class="preview-label catalogue-label"><p class="eyebrow">Topic collections</p><p>Schematic previews</p></div>
  <div class="catalogue">${collections.map((collection) => card(simulations, collectionRoute(collection.slug), collection)).join('')}</div>`);

const profileFields = [['Academic email', 'email'], ['ORCID', 'orcid'], ['Google Scholar', 'scholar'], ['GitHub', 'github']];
const activeProfiles = profileFields.filter(([, key]) => content.about.profiles[key]);
addPage('about/', 'about/', 'About', `
  ${heading('About', content.about.intro)}
  ${activeProfiles.length ? `<section class="prose profile-block">
    <h2>Contact and profiles</h2>
    <ul>${activeProfiles.map(([label, key]) => {
      const value = content.about.profiles[key];
      return `<li><a class="text-link" href="${escape(key === 'email' ? `mailto:${value}` : value)}">${escape(key === 'email' ? value : label)}</a></li>`;
    }).join('')}</ul>
  </section>` : ''}`);

for (const collection of collections) {
  const route = collectionRoute(collection.slug);
  const entries = demos.filter((demo) => demo.collection === collection.slug);
  addPage(route, simulations, collection.title, `
    ${breadcrumb(route, [['Simulations', simulations]], collection.title)}
    ${heading(collection.title, collection.description)}
    ${entries.length ? `<div class="preview-label catalogue-label"><p class="eyebrow">Demos</p><p>Schematic previews</p></div>
      <div class="catalogue">${entries.map((demo) => card(route, demoRoute(demo), demo)).join('')}</div>` : ''}`);
}

for (const demo of demos) {
  const route = demoRoute(demo);
  const topic = topics.get(demo.collection);
  const { prompt, explanation, model, equations } = demo.page;
  addPage(route, simulations, demo.title, `
    ${breadcrumb(route, [['Simulations', simulations], [topic.title, collectionRoute(topic.slug)]], demo.title)}
    ${heading(demo.title, prompt ?? demo.description)}
    <div class="demo-stage"${demo.engine ? ' data-demo-engine' : ''}${demo.engineLayout ? ` data-engine-layout="${escape(demo.engineLayout)}"` : ''}>
      <figure class="demo-preview">
        ${preview(route, demo, true)}
        <figcaption><strong>Static preview</strong><span>Schematic illustration</span></figcaption>
      </figure>
    </div>
    <section class="prose demo-notes">
      <h2>What to look for</h2>
      <p>${escape(explanation)}</p>
      ${model || equations?.length || demo.publications?.length ? `
        <h2>${demo.publications?.length ? 'Model and references' : 'Model'}</h2>
        ${equations?.length ? `<ul class="model-equations">${equations.map((equation) => `<li>${escape(equation)}</li>`).join('')}</ul>` : ''}
        ${model ? [model].flat().map((paragraph) => `<p>${escape(paragraph)}</p>`).join('') : ''}
        ${references(demo.publications)}` : ''}
    </section>`, demo.engine);
}

await mkdir(output, { recursive: true });
for (const name of await readdir(output)) {
  await rm(new URL(encodeURIComponent(name), output), { recursive: true, force: true });
}
await cp(file('assets/'), new URL('assets/', output), { recursive: true });
await Promise.all([...moduleAssets].map(async ([path, bytes]) => {
  const destination = new URL(`assets/${moduleDirectory}/${path}`, output);
  await mkdir(new URL('./', destination), { recursive: true });
  await writeFile(destination, bytes);
}));
await writeFile(new URL('.nojekyll', output), '');
await Promise.all([...routes].map(async ([route, html]) => {
  const directory = new URL(route || './', output);
  await mkdir(directory, { recursive: true });
  await writeFile(new URL('index.html', directory), html);
}));
console.log(`Built ${routes.size} pages in dist/.`);
