/** Saves text as a file through the browser's download (browser only, EXP-05). */
export function downloadText(name: string, text: string, mime = 'text/csv;charset=utf-8'): void {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    // Give the browser a moment to start the download before the address is dropped.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
