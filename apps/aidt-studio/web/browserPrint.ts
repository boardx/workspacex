/** Cloud Studio has no desktop PDF renderer. Preserve the print CSS, fonts and selectable text.
 * Run the user-authored markup inside a scriptless frame. Allow modals for window.print only.
 */
export async function printWorkshop(html: string, filename: string) {
  const frame = document.createElement('iframe');
  frame.title = filename;
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.style.cssText = 'position:fixed;top:0;left:-10000px;width:1024px;height:768px;border:0';
  const loaded = new Promise<void>((resolve, reject) => {
    frame.onload = () => resolve();
    frame.onerror = () => reject(new Error('Print preview failed'));
  });
  frame.srcdoc = html;
  document.body.appendChild(frame);
  try {
    await loaded;
    const view = frame.contentWindow!;
    await view.document.fonts.ready;
    view.document.title = filename.replace(/\.pdf$/i, '');
    view.addEventListener('afterprint', () => frame.remove(), { once: true });
    view.print();
    // Some mobile browsers never fire afterprint.
    window.setTimeout(() => frame.remove(), 120000);
  } catch (err) {
    frame.remove();
    throw err;
  }
}
