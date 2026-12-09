// The CN homepage is static Chinese HTML. Load the English document only for
// visitors who explicitly selected it, keeping the public homepage URL stable.
const preference = 'wsx.home.language';
const rootHomepage = ['/', '/index.html'].includes(location.pathname);
let preferred;
try { preferred = localStorage.getItem(preference); } catch { /* storage unavailable */ }

if (rootHomepage && preferred === 'en') {
  try {
    const response = await fetch('/en/');
    if (!response.ok) throw new Error('English homepage unavailable');
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (page.documentElement.lang !== 'en') throw new Error('Unexpected homepage language');
    page.querySelectorAll('script[src]').forEach(script => script.remove());
    document.documentElement.lang = 'en';
    document.head.replaceChildren(...page.head.childNodes);
    document.body.replaceWith(page.body);
  } catch { /* Keep the usable Chinese homepage and allow retry. */ }
}

document.addEventListener('click', event => {
  const link = event.target.closest?.('.langswitch__btn[hreflang], .langhint__go');
  if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const language = link.hreflang || link.closest('[lang]')?.lang;
  try { localStorage.setItem(preference, language === 'en' ? 'en' : 'zh'); }
  catch { return; } // The ordinary link still works.
  if (!rootHomepage) return;
  event.preventDefault();
  if (link.hash) history.replaceState(null, '', location.pathname + location.search + link.hash);
  location.reload();
});
await import('/assets/js/site.js');
