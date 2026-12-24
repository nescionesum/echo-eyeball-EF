import { Capacitor } from '@capacitor/core';

export const isNative = () => Capacitor.isNativePlatform();

/** Android WebView cannot save browser downloads, so the app hands the file to the system share sheet. */
export async function saveFile(name: string, text: string, type: string): Promise<string> {
  if (isNative()) {
    const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    try { await Share.share({ title: name, files: [uri] }); } catch { return 'Export was closed.'; }
    return 'Export shared.';
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return `Saved ${name}.`;
}

/** The back button closes a dialog, then fullscreen, then goes back, then leaves the app. */
export async function wireBackButton() {
  if (!isNative()) return;
  const { App } = await import('@capacitor/app');
  await App.addListener('backButton', ({ canGoBack }) => {
    const d = document.querySelector<HTMLDialogElement>('dialog[open]');
    if (d) d.close();
    else if (document.documentElement.classList.contains('immersive')) document.dispatchEvent(new Event('ef-exit-fullscreen'));
    else if (canGoBack) history.back();
    else void App.minimizeApp();
  });
}
